import './cesiumSetup';
import {
  Cartesian2,
  Cartesian3,
  Cartesian4,
  Cartographic,
  Cesium3DTileFeature,
  CesiumWidget,
  EllipsoidTerrainProvider,
  Ion,
  sampleTerrainMostDetailed,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  SkyBox,
  TextureMagnificationFilter,
  TextureMinificationFilter,
  TextureUniform,
  type Cesium3DTileset,
  type ImageryLayer,
} from 'cesium';
import { LANDMARKS, OVERVIEW, getLandmark } from '../data/landmarks';
import { narrateStop, stopTourVoice } from '../services/tourVoice';
import type { TimeOfDay } from '../types';
import type { LocalDem } from '../services/elevation/localDem';
import { selectSlotTaken, useCityStore, type CameraRequest, type DataSources } from '../store/useCityStore';
import { lowPower } from '../utils/device';
import { reducedMotion } from '../utils/motion';
import { BusLayer, type BusId } from './busLayer';
import type { StopId } from './busStopsLayer';
import { CameraController } from './camera';
import { loadBuses, type BusPath } from '../services/buses';
import { TiltShift } from './tiltShift';
import { FX_ENABLED, GEO_MODE, ION_AVAILABLE, ION_TOKEN, type BuildingSourceId, type ImagerySourceId, type TerrainSourceId } from './config';
import { watchFrameCost } from './frameCost';
import { compileInBackground, groundShadersPending } from './shaderWarmup';
import { loadPads } from './sources/pads';
import { LandmarkLayer } from './landmarkLayer';
import { LandmarkModels, MODELS_CREDIT } from './landmarkModels';
import { describeIonError } from './layers';
import { LightingController, TRANSITION_MS } from './lighting';
import { MappedRouteLayer } from './mappedRouteLayer';
import { OverlayLayer } from './overlays';
import { PlaceMarker } from './placeMarker';
import type { Place } from '../services/types';
import { MyLocationLayer } from './myLocationLayer';
import { MapLabels } from './mapLabels';
import { RoadsLayer } from './roadsLayer';
import { RouteLayer } from './routeLayer';
import { TripLayer } from './tripLayer';
import { GroyneLayer } from './groyneLayer';
import { SurfLayer } from './surfLayer';
import { RealisticLook } from './realistic';
import { TreesLayer } from './treesLayer';
import { buildingStyle, createBuildings, FACADE_SHADER, OPEN_BUILDINGS_CREDIT } from './sources/buildings';
import { createTerrain } from './sources/terrain';
import { createDrawnMap, type MapTone } from './sources/drawnMap';
import { HoloZone } from './holoZone';
import { loadRoads } from './sources/roadsData';
import { loadPopulation } from '../services/population';
import { loadLocalDem } from '../services/elevation/localDem';
import { createImagery, createNightLights } from './sources/imagery';

type State = ReturnType<typeof useCityStore.getState>;
type NoticeLevel = 'info' | 'warning' | 'error';

/** Longest the loading screen waits for tiles before handing over (tiles keep streaming, with an indicator). */
const LOADER_TIMEOUT_MS = 25_000;
/** The place card and the landmark strip under it, from the bottom of the map on desktop (MapCards, LandmarkDock). */
const PLACE_CARD_PX = 260;
/** Share of a phone screen the directions sheet covers at half height (52svh and its margin, PhoneSheet.tsx). */
const DIR_HALF_SHARE = 0.58;
const dirShare = (st: { dirSheet: string; directions: { open: boolean } }) =>
  st.directions.open && st.dirSheet === 'half' && !window.matchMedia('(min-width: 768px)').matches ? DIR_HALF_SHARE : undefined;

/** The trip day on the map: while its panel is open and no other route, tour or street view has the map. */
const tripShown = (s: State) =>
  s.tripOpen && s.isExploring && !s.busPath && s.mappedRoute === null && !s.directions.open && !s.tour && !s.street ? s.tripRoute : null;

/**
 * Rejects if `work` takes longer than `ms`. Cesium's own requests (the Natural Earth backdrop's tilemapresource.xml)
 * have no timeout: one that stalled left the loading screen at "Loading imagery 28%" for good.
 */
function within<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer = 0;
  return Promise.race([work, new Promise<never>((_, reject) => (timer = window.setTimeout(() => reject(new Error(`${what} timed out after ${ms / 1000} s`)), ms)))]).finally(() =>
    window.clearTimeout(timer),
  );
}

/**
 * Owns the CesiumJS widget for the lifetime of one React mount. React
 * components only talk to it through the Zustand store, so UI re-renders
 * never recreate or reload the 3D scene.
 *
 * Terrain, imagery and buildings come from interchangeable sources
 * (src/geo/sources); the engine only deals with Cesium's generic
 * TerrainProvider, ImageryLayer and Cesium3DTileset types.
 */
const toneFor = (time: TimeOfDay): MapTone => (time === 'sunset' ? 'sunset' : time === 'night' ? 'night' : 'day');

export class GeoEngine {
  readonly widget: CesiumWidget;
  private readonly camera: CameraController;
  private readonly lighting: LightingController;
  private readonly landmarks: LandmarkLayer;
  private readonly overlays: OverlayLayer;
  private readonly roads: RoadsLayer;
  private readonly trees: TreesLayer;
  private readonly buses: BusLayer;
  private readonly mapped: MappedRouteLayer;
  private readonly surf: SurfLayer;
  private readonly groynes: GroyneLayer;
  private readonly models: LandmarkModels;
  private modelsLoaded = false;
  private maxGlobe = 0;
  private readonly routeLayer: RouteLayer;
  private readonly placeMarker: PlaceMarker;
  private readonly trip: TripLayer;
  private readonly myLocation: MyLocationLayer;
  private readonly mapLabels: MapLabels;
  private readonly lowPower: boolean;
  private readonly clickHandler: ScreenSpaceEventHandler;
  private buildings: Cesium3DTileset | undefined;
  private buildingsId: BuildingSourceId = 'none';
  private buildingsPending = 0;
  private removeBuildingsProgress: (() => void) | undefined;
  /** The base imagery: one layer, or several for the open relief map. */
  private baseLayers: ImageryLayer[] = [];
  /** The drawn map among baseLayers (it may have no backdrop under it). */
  private drawnLayer: ImageryLayer | undefined;
  /** Base maps being replaced, still drawn until the new one has loaded (dropOldLayers). */
  private readonly oldLayers: ImageryLayer[] = [];
  private oldLayersTimer = 0;
  private dem: LocalDem | undefined;
  private active: DataSources;
  private tiltShift: TiltShift | undefined;
  private readonly realistic: RealisticLook;
  /** Whether the drawn map's tiles include the roads (undefined when the drawn map isn't the base). */
  private drawnRoads: boolean | undefined;
  /** The drawn map's water tone (MapTone), rebuilt when the time of day moves to or from Sunset. */
  private drawnTone: MapTone | undefined;
  private retoneTimer = 0;
  private readonly holo: HoloZone;
  private destroyed = false;
  private initialised = false;
  /** The ground is on screen: the buildings may load. */
  private groundShown = false;
  /** The store as the engine was made: what changed until it was ready is applied then (catchUp). */
  private atStart: State | undefined;
  private loaderTimer = 0;
  private maxPending = 1;
  private readonly disposers: (() => void)[] = [];

  constructor(container: HTMLElement, creditContainer: HTMLElement) {
    this.lowPower = lowPower();

    if (GEO_MODE === 'ion') Ion.defaultAccessToken = ION_TOKEN;
    // Never fall back to CesiumJS's bundled evaluation token without an explicit dev opt-in.
    else if (GEO_MODE === 'offline') Ion.defaultAccessToken = '';

    this.widget = new CesiumWidget(container, {
      baseLayer: false,
      // The star skybox is 870 kB of images that only show when looking up: added once the city is on screen.
      skyBox: false,
      terrainProvider: new EllipsoidTerrainProvider(),
      creditContainer,
      // No flat map here: shapes are not prepared for one (over 2 s of a phone's load).
      scene3DOnly: true,
      shouldAnimate: false,
      requestRenderMode: true,
      maximumRenderTimeChange: Number.POSITIVE_INFINITY,
      msaaSamples: this.lowPower ? 1 : 4,
      showRenderLoopErrors: false,
      // Render at device pixels (sharp on 125-150 % Windows scaling and retina screens); CSS pixels in low-power mode.
      useBrowserRecommendedResolution: this.lowPower,
    });
    // Cap very dense screens at 2x device pixels: past that the cost grows with no visible gain.
    if (!this.lowPower && window.devicePixelRatio > 2) this.widget.resolutionScale = 2 / window.devicePixelRatio;
    // Fewer pixels than the screen has are smoothed as they are scaled up: Cesium asks for hard blocks, which made names
    // and buildings jagged on a phone.
    if (this.lowPower) this.widget.canvas.style.imageRendering = 'auto';
    // Phones: CSS pixels looked soft on 3x screens, so render at up to 1.5x, and fall back if that is slow.
    if (this.lowPower && window.devicePixelRatio > 1) this.sharpenIfFast();
    if (this.lowPower) this.restWhenIdle();
    this.disposers.push(watchFrameCost(this.widget.scene));
    this.disposers.push(compileInBackground(this.widget.scene, () => useCityStore.getState().isSceneReady));

    const { scene } = this.widget;
    scene.globe.depthTestAgainstTerrain = true;
    scene.globe.maximumScreenSpaceError = this.lowPower ? 3 : 1.5;
    scene.postProcessStages.fxaa.enabled = this.lowPower;
    // Depth picking makes Cesium read the depth buffer back from the GPU on every frame of a zoom (to zoom
    // towards the point under the cursor), which stalls until the GPU finishes: 70-130 ms a frame here.
    // Without it, zoom aims at the terrain under the cursor (a ray pick on the CPU).
    scene.useDepthPicking = false;
    scene.renderError.addEventListener((_s, error) => {
      this.notice('render', 'error', `Rendering stopped: ${describeIonError(error)}`);
    });

    // Where the camera is looking, for the Discover panel: the ground point under the middle of the screen.
    this.disposers.push(
      scene.camera.moveEnd.addEventListener(() => {
        const c = this.camera.lookingAt();
        if (c) useCityStore.getState().setViewCentre(c);
        this.fitHolo();
      }),
    );
    this.holo = new HoloZone(this.widget);
    this.lighting = new LightingController(this.widget);
    this.camera = new CameraController(this.widget);
    this.overlays = new OverlayLayer(this.widget);
    this.roads = new RoadsLayer(this.widget);
    this.models = new LandmarkModels(this.widget);
    this.realistic = new RealisticLook(
      this.widget,
      {
        buildings: () => this.buildings,
        trees: () => this.trees?.primitive,
        setModelShadows: (on) => this.models.setShadows(on),
        chimneys: () => (this.modelsLoaded ? this.models.chimneys.map((c) => ({ ...c, top: this.heightAt(c.lon, c.lat) + c.height })) : []),
        relight: () => this.lighting.refreshImagery(),
        // The sea is flat at sea level only on our own terrain.
        seaLevel: (lon, lat) => (this.active.terrain === 'copernicus' ? this.dem?.undulation(lon, lat) : undefined),
      },
      reducedMotion(),
    );
    this.trees = new TreesLayer(this.widget, this.lowPower, (tileset) => {
      this.lighting.setTrees(tileset);
      this.realistic.refresh();
    });
    // Walking stops at walls but passes through trees (most are a decorative scatter, not real trunks).
    this.camera.walkExclude = () => (this.trees.primitive ? [this.trees.primitive] : []);
    this.routeLayer = new RouteLayer(this.widget);
    this.buses = new BusLayer(
      this.widget,
      (lon, lat) => this.heightAt(lon, lat),
      (model) => this.lighting.addModel(model),
      () => useCityStore.getState().setBusFollow(false),
      (trip) => useCityStore.getState().setHoveredBus(trip),
    );
    this.placeMarker = new PlaceMarker(this.widget, (lon, lat) => this.heightAt(lon, lat));
    this.myLocation = new MyLocationLayer(this.widget, (lon, lat) => this.heightAt(lon, lat));
    this.mapped = new MappedRouteLayer(this.widget, (lon, lat) => this.heightAt(lon, lat));
    // 30 frames a second while surf is in view (20 on low-power devices).
    this.groynes = new GroyneLayer(this.widget, () => this.dem);
    this.surf = new SurfLayer(this.widget, this.lowPower ? 50 : 33, () => this.dem, useCityStore.getState().timeOfDay);
    this.landmarks = new LandmarkLayer(this.widget, {
      hover: (id) => useCityStore.getState().setHoveredLandmark(id),
      select: (id) => useCityStore.getState().selectLandmark(id),
    });
    // After the landmarks, so its numbered pins are drawn over theirs.
    this.trip = new TripLayer(this.widget, (lon, lat) => this.heightAt(lon, lat));
    // Area, road and place names; they keep clear of the landmarks' pins.
    this.mapLabels = new MapLabels(this.widget, (lon, lat) => this.heightAt(lon, lat), () =>
      LANDMARKS.map((l) => Cartesian3.fromDegrees(l.location.lon, l.location.lat, this.landmarks.heightOf(l.id))),
    );
    this.mapLabels.setNight(useCityStore.getState().timeOfDay === 'night');

    // Clicking a building shows where its footprint and height come from.
    this.clickHandler = new ScreenSpaceEventHandler(this.widget.canvas);
    this.clickHandler.setInputAction((e: { position: Cartesian2 }) => this.pickBuilding(e.position), ScreenSpaceEventType.LEFT_CLICK);

    if (FX_ENABLED) {
      const tilt = new TiltShift(scene);
      this.tiltShift = tilt;
      tilt.enabled = useCityStore.getState().lens && !this.lowPower;
      if (this.lowPower) useCityStore.setState({ lens: false });
      this.disposers.push(scene.preRender.addEventListener(() => tilt.enabled && tilt.update()));
      this.disposers.push(() => tilt.destroy());
    }

    const st = useCityStore.getState();
    this.active = { ...st.sources };
    this.lighting.apply(st.timeOfDay, false);
    this.models.setNight(st.timeOfDay === 'night');
    this.realistic.setTime(st.timeOfDay);
    // Before the first frame: switched on later, every shader would compile twice and the picture would jump.
    this.realistic.setEnabled(st.realistic);
    this.applyCamera(st.cameraRequest, st, true);
    this.sync(st, undefined);
    this.disposers.push(useCityStore.subscribe((s, prev) => this.initialised && this.sync(s, prev)));
    this.atStart = st;
  }

  private notice(id: string, level: NoticeLevel, text: string) {
    if (!this.destroyed) useCityStore.getState().addNotice({ id, level, text });
  }

  /** Loads the layers in order, reporting honest progress. Safe to abandon midway (destroy). */
  async init(): Promise<void> {
    const store = useCityStore.getState();
    const step = (p: number, label: string) => !this.destroyed && store.setLoadProgress(p, label);
    const sources = store.sources;

    step(0.08, 'Initialising the geographic engine');
    if (GEO_MODE === 'offline') {
      this.notice(
        'setup',
        'info',
        'Running on open data: Copernicus terrain, open 3D buildings and OpenStreetMap roads. For sharp aerial imagery add VITE_CESIUM_ION_TOKEN or VITE_ARCGIS_API_KEY to .env.local (see README).',
      );
    } else if (GEO_MODE === 'eval') {
      this.notice('eval', 'info', 'Development mode: using CesiumJS’s bundled evaluation token. Set your own VITE_CESIUM_ION_TOKEN before publishing.');
    }

    step(0.15, 'Loading terrain');
    await this.setTerrain(sources.terrain);
    if (this.destroyed) return;

    step(0.28, 'Loading imagery');
    await this.setImagery(sources.imagery);
    if (this.destroyed) return;
    if (ION_AVAILABLE) {
      try {
        const lights = await createNightLights();
        if (this.destroyed) return;
        this.widget.imageryLayers.add(lights);
        this.lighting.setNightLights(lights);
      } catch (e) {
        const reason = describeIonError(e);
        this.notice(
          'night',
          'info',
          /not available to this account/i.test(reason)
            ? 'Night city lights aren’t in this Cesium ion account yet, so Night uses lighting only.'
            : `Night city lights couldn’t load (${reason}), so Night uses lighting only.`,
        );
      }
    }

    step(0.4, 'Loading 3D buildings');
    await this.setBuildings(sources.buildings);
    if (this.destroyed) return;

    step(0.5, 'Positioning landmarks');
    await this.sampleLandmarkHeights();
    if (this.destroyed) return;

    // The city shows as soon as the ground under the camera is drawn; buildings, landmark models, outlines, roads and
    // trees then stream in. Waiting for all of them kept the loading screen up for 15-18 s on the live site.
    step(0.58, 'Preparing the camera');
    const st = useCityStore.getState();
    this.applyCamera(st.cameraRequest, st, true);
    this.initialised = true;
    this.watchTiles();
    this.catchUp(st);
    void this.loadDetails();
  }

  /**
   * The page works while the map loads, so a landmark, bus route, directions, street level or a layer may be open
   * already: all of it is applied now, as one change from the app's starting state. The camera is already in place
   * unless a route or a pair of places is to be framed (those need the panels' layout).
   */
  private catchUp(st: State) {
    const start = useCityStore.getInitialState();
    const framed = st.cameraRequest.kind === 'landmark' || st.cameraRequest.kind === 'overview';
    this.sync(st, { ...start, timeOfDay: this.atStart!.timeOfDay, lens: this.lowPower ? false : start.lens, sources: this.atStart!.sources, zoomRequest: st.zoomRequest, busesOn: false, busRoute: null, busStop: null, isExploring: false, ...(framed ? { cameraRequest: st.cameraRequest } : { cameraRequest: { ...start.cameraRequest, key: -1 } }) });
    this.syncMapLabels();
  }

  /** Everything that can appear after the city is on screen, in the order it matters to the view. */
  private async loadDetails() {
    this.syncRoads();
    try {
      await this.models.load();
      if (this.destroyed) return;
      this.modelsLoaded = true;
      await this.placeModels();
      this.widget.creditDisplay.addStaticCredit(MODELS_CREDIT);
    } catch (e) {
      // The footprints the models stand in for (66 of 242,709) stay hidden; the landmark pins remain.
      console.warn('[vizag] landmark models unavailable', e);
    }
    if (this.destroyed) return;
    try {
      await this.overlays.load();
      if (this.destroyed) return;
      this.overlays.setVisible(useCityStore.getState().outlines);
    } catch (e) {
      this.notice('overlays', 'warning', `Map outlines could not be loaded (${e instanceof Error ? e.message : String(e)}).`);
    }
    if (this.destroyed) return;
    void this.trees.setVisible(useCityStore.getState().trees).catch((e) => this.notice('trees', 'warning', `Trees could not be loaded (${String(e)}).`));
    this.widget.scene.requestRender();
  }

  // ---------------------------------------------------------------- sources

  private async setTerrain(id: TerrainSourceId, retry = 0) {
    const order: TerrainSourceId[] = [id, ...(['copernicus', 'ellipsoid'] as const).filter((x) => x !== id)];
    for (const candidate of order) {
      try {
        const { provider, dem } = await createTerrain(candidate);
        if (this.destroyed) return;
        this.widget.terrainProvider = provider;
        this.dem = dem ?? this.dem;
        this.active.terrain = candidate;
        if (candidate === id && retry > 0 && !this.destroyed) useCityStore.getState().dismissNotice('terrain');
        if (candidate !== id) this.notice('terrain', 'warning', `The selected terrain could not be loaded, so ${candidate === 'copernicus' ? 'Copernicus GLO-30' : 'a flat globe'} is shown instead.`);
        // On a flat globe (usually a dropped download on mobile data), try the real terrain again a little later and
        // swap it in quietly if it arrives.
        if (candidate === 'ellipsoid' && retry < 3) {
          window.setTimeout(() => {
            if (!this.destroyed && this.active.terrain === 'ellipsoid') void this.setTerrain(id, retry + 1);
          }, 8000 * (retry + 1));
        }
        break;
      } catch (e) {
        console.warn('[vizag] terrain failed', candidate, e);
        if (candidate === id) this.notice('terrain', 'error', `Terrain could not be loaded (${describeIonError(e)}).`);
      }
    }
    this.syncSurf();
    this.widget.scene.requestRender();
  }

  private async setImagery(id: ImagerySourceId) {
    let drawnRoads = false;
    let drawnTone: MapTone = 'day';
    const order: ImagerySourceId[] = [id, ...(['open-relief', 'natural-earth'] as const).filter((x) => x !== id)];
    for (const candidate of order) {
      try {
        let layers: ImageryLayer[];
        let drawn: ImageryLayer | undefined;
        if (candidate === 'open-relief') {
          // The low-resolution backdrop (seen only past the drawn map's edge) loads alongside and may be skipped; the
          // drawn map's own downloads retry stalls themselves (fetchWithTimeout).
          const backdrop = within(createImagery('natural-earth'), 6000, 'Natural Earth backdrop').catch((e) => {
            console.warn('[vizag] backdrop skipped', e);
            return undefined;
          });
          drawn = await createDrawnMap((this.dem ??= await loadLocalDem()), { roads: (drawnRoads = useCityStore.getState().roads), tone: (drawnTone = toneFor(useCityStore.getState().timeOfDay)) });
          const back = await backdrop;
          layers = back ? [back, drawn] : [drawn];
        } else {
          layers = [await within(createImagery(candidate), 20_000, candidate)];
        }
        if (this.destroyed) return;
        // The old map stays between the new one and its low-resolution backdrop until the new tiles are painted;
        // removed at once, it left the bare dark globe showing whenever the light changed.
        this.oldLayers.push(...this.baseLayers);
        const under = this.oldLayers.length;
        layers.forEach((layer, i) => this.widget.imageryLayers.add(layer, layers.length > 1 && i === 0 ? 0 : under + i));
        this.dropOldLayers();
        this.baseLayers = layers;
        this.drawnLayer = drawn;
        this.active.imagery = candidate;
        this.drawnRoads = candidate === 'open-relief' ? drawnRoads : undefined;
        this.drawnTone = candidate === 'open-relief' ? drawnTone : undefined;
        if (candidate !== id) this.notice('imagery', 'error', 'The selected imagery could not be loaded, so a fallback map is shown instead.');
        break;
      } catch (e) {
        console.warn('[vizag] imagery failed', candidate, e);
      }
    }
    this.lighting.setDrawnMap(this.active.imagery === 'open-relief' ? this.drawnLayer : undefined);
    this.lighting.refreshImagery(this.active.imagery === 'bing-aerial' || this.active.imagery === 'arcgis-imagery');
    if (this.initialised) this.syncRoads();
    this.syncSurf();
    this.widget.scene.requestRender();
  }

  /** Removes replaced base maps once the globe has loaded its tiles, or after 12 s if the camera never rests. */
  private dropOldLayers() {
    window.clearInterval(this.oldLayersTimer);
    if (!this.oldLayers.length) return;
    const start = performance.now();
    this.oldLayersTimer = window.setInterval(() => {
      if (this.destroyed) return window.clearInterval(this.oldLayersTimer);
      const waited = performance.now() - start;
      // The new layer's requests take a frame or two to be counted.
      if (waited < 12_000 && (waited < 600 || !this.widget.scene.globe.tilesLoaded)) return;
      window.clearInterval(this.oldLayersTimer);
      for (const old of this.oldLayers.splice(0)) this.widget.imageryLayers.remove(old, true);
      this.widget.scene.requestRender();
    }, 200);
  }

  private syncSurf() {
    const onDrawnMap = this.active.imagery === 'open-relief' && this.active.terrain === 'copernicus';
    void this.surf.setEnabled(onDrawnMap);
    this.groynes.setEnabled(onDrawnMap);
  }

  /**
   * Roads: on the drawn map they are painted into its tiles (free per frame), so the map is rebuilt when the
   * toggle changes. Over other imagery they are draped as ground polylines, which costs frame rate.
   */
  private syncRoads() {
    const want = useCityStore.getState().roads;
    const drawn = this.active.imagery === 'open-relief';
    void this.roads
      .setVisible(want && !drawn)
      .catch((e) => this.notice('roads', 'warning', `Roads could not be loaded (${String(e)}).`));
    if (drawn && this.drawnRoads !== want) void this.setImagery('open-relief');
  }

  private async setBuildings(id: BuildingSourceId) {
    if (this.buildings) {
      this.removeBuildingsProgress?.();
      this.widget.scene.primitives.remove(this.buildings);
      this.buildings = undefined;
      this.lighting.setBuildings(undefined);
    }
    if (this.buildingsId === 'vizag-open') this.widget.creditDisplay.removeStaticCredit(OPEN_BUILDINGS_CREDIT);
    this.buildingsId = 'none';
    this.buildingsPending = 0;
    if (id === 'none') {
      this.widget.scene.requestRender();
      return;
    }
    const order: Exclude<BuildingSourceId, 'none'>[] = id === 'vizag-open' ? [id] : [id, 'vizag-open'];
    for (const candidate of order) {
      try {
        const tileset = await createBuildings(candidate, this.lowPower);
        if (this.destroyed) return;
        tileset.style = buildingStyle(candidate, useCityStore.getState().buildingData);
        tileset.tileFailed.addEventListener((err: { message?: string }) => {
          this.notice('tile', 'warning', `Some building tiles failed to load${err?.message ? `: ${err.message}` : ''}.`);
        });
        this.removeBuildingsProgress = tileset.loadProgress.addEventListener((requests: number, processing: number) => {
          this.buildingsPending = requests + processing;
        });
        // The ground first: the building tiles (4 MB for the opening view) took every download slot, and on a slow phone the
        // last pieces of ground waited 20 s behind them.
        tileset.show = this.groundShown;
        this.widget.scene.primitives.add(tileset);
        this.buildings = tileset;
        this.lighting.setBuildings(tileset);
        this.realistic.refresh();
        this.buildingsId = candidate;
        this.active.buildings = candidate;
        if (candidate === 'vizag-open') this.widget.creditDisplay.addStaticCredit(OPEN_BUILDINGS_CREDIT);
        if (candidate !== id) this.notice('buildings', 'warning', 'The selected buildings could not be loaded, so the open buildings are shown instead.');
        break;
      } catch (e) {
        console.warn('[vizag] buildings failed', candidate, e);
        if (candidate === order[order.length - 1]) this.notice('buildings', 'error', `3D buildings could not be loaded (${describeIonError(e)}).`);
      }
    }
    this.widget.scene.requestRender();
  }

  /** Ground heights (ellipsoidal metres) at the given points on the active terrain. */
  private async groundHeights(points: { lon: number; lat: number }[]): Promise<number[]> {
    const provider = this.widget.terrainProvider;
    if (this.active.terrain === 'copernicus' && this.dem) return points.map((p) => this.dem!.ellipsoidal(p.lon, p.lat) ?? 0);
    if (provider instanceof EllipsoidTerrainProvider) return points.map(() => 0);
    try {
      const sampled = await sampleTerrainMostDetailed(provider, points.map((p) => Cartographic.fromDegrees(p.lon, p.lat)));
      return sampled.map((c) => (Number.isFinite(c.height) ? c.height : 0));
    } catch (e) {
      console.warn('[vizag] terrain sampling failed', e);
      return points.map(() => 0);
    }
  }

  /** Ground heights under each landmark, so pins and camera targets sit on the terrain. */
  private async sampleLandmarkHeights() {
    (window as unknown as { __vizag?: unknown }).__vizag = import.meta.env.DEV ? this.widget : undefined;
    (window as unknown as { __vizagEngine?: unknown }).__vizagEngine = import.meta.env.DEV ? this : undefined;
    const hs = await this.groundHeights(LANDMARKS.map((l) => l.location));
    this.landmarks.setHeights(new Map(LANDMARKS.map((l, i) => [l.id, hs[i]])));
  }

  private async placeModels() {
    if (!this.modelsLoaded) return;
    const hs = await this.groundHeights(this.models.points());
    if (!this.destroyed) await this.models.place(hs, this.active.terrain === 'copernicus');
    if (!this.destroyed) this.realistic.refresh();
  }

  /**
   * Even with nothing to draw, CesiumJS goes over every building tile 60 times a second (about a third of a slow phone's
   * time). After a second without a new frame, look ten times a second instead; a touch or any call for a frame
   * brings the full rate back at once.
   */
  private restWhenIdle() {
    const { scene, canvas } = this.widget;
    let timer = 0;
    const wake = () => {
      this.widget.targetFrameRate = undefined as unknown as number;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => !this.widget.isDestroyed() && (this.widget.targetFrameRate = 10), 1000);
    };
    const request = scene.requestRender.bind(scene);
    scene.requestRender = () => {
      wake();
      request();
    };
    const off = scene.postRender.addEventListener(wake);
    const inputs = ['pointerdown', 'pointermove', 'touchstart', 'touchmove', 'wheel'] as const;
    for (const type of inputs) canvas.addEventListener(type, wake, { passive: true });
    window.addEventListener('keydown', wake);
    wake();
    this.disposers.push(() => {
      off();
      window.clearTimeout(timer);
      for (const type of inputs) canvas.removeEventListener(type, wake);
      window.removeEventListener('keydown', wake);
    });
  }

  /**
   * Low-power devices render at CSS pixels (useBrowserRecommendedResolution). On a dense screen, start at 1.5x that
   * instead (2.25x the pixels) and watch the frames drawn while the camera moves, 16 at a time: each time their median
   * is over 30 ms (under about 33 fps) take the next step down, to 0.85x and coarser ground at the last. Only moving
   * frames count: the surf redraws a still view 15-20 times a second, which read as a slow phone at every beach.
   * The lower steps are for moving only: a view at rest is always drawn at the first, so the map is never left blurred.
   */
  private sharpenIfFast() {
    const { scene } = this.widget;
    const steps = [Math.min(window.devicePixelRatio, 1.5), 1.2, 1, 0.85].filter((v, i, all) => i === 0 || v < all[0]);
    let step = 0;
    this.widget.resolutionScale = steps[0];
    const gaps: number[] = [];
    const lastAt = new Cartesian3();
    const lastDir = new Cartesian3();
    let previous = 0;
    let wasMoving = false;
    // Once found slow: a rougher picture (fewer pixels, coarser tiles) while the view moves, the full one as it rests.
    let rough = false;
    let rest = 0;
    const setRough = (on: boolean) => {
      if (this.widget.isDestroyed() || rough === on) return;
      rough = on;
      this.widget.resolutionScale = on ? steps[step] * 0.8 : steps[0];
      scene.globe.maximumScreenSpaceError = on ? (step === steps.length - 1 ? 6 : 4.5) : 3;
      if (this.buildings) this.buildings.maximumScreenSpaceError = on ? 40 : 24;
      scene.requestRender();
    };
    const off = scene.postRender.addEventListener(() => {
      const now = performance.now();
      const gap = now - previous;
      previous = now;
      const { positionWC, directionWC } = scene.camera;
      const moving = !Cartesian3.equalsEpsilon(positionWC, lastAt, 0, 0.01) || !Cartesian3.equalsEpsilon(directionWC, lastDir, 0, 1e-6);
      Cartesian3.clone(positionWC, lastAt);
      Cartesian3.clone(directionWC, lastDir);
      const counts = moving && wasMoving && gap <= 600;
      if (step && moving && wasMoving) {
        setRough(true);
        window.clearTimeout(rest);
        rest = window.setTimeout(() => setRough(false), 350);
      }
      wasMoving = moving;
      if (!counts || step === steps.length - 1) return;
      gaps.push(gap);
      if (gaps.length < 16) return;
      const median = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
      // Fast enough: keep watching. The opening flight ran fast, then with buses on a phone panned at 10 fps.
      gaps.length = 0;
      // The last step softens the names on the map: only for a phone still under about 16 fps.
      if (median <= (step === steps.length - 2 ? 60 : 30)) return;
      step++;
      rough = false;
      setRough(true);
      window.clearTimeout(rest);
      rest = window.setTimeout(() => setRough(false), 350);
    });
    this.disposers.push(off, () => window.clearTimeout(rest));
  }

  private heightAt(lon: number, lat: number): number {
    if (this.active.terrain === 'ellipsoid') return 0;
    const h = this.dem?.ellipsoidal(lon, lat);
    if (h !== undefined) return h;
    const g = this.widget.scene.globe.getHeight(Cartographic.fromDegrees(lon, lat));
    return g ?? 0;
  }

  private syncBuses() {
    const s = useCityStore.getState();
    void this.buses
      .setState({ on: s.busesOn, offset: s.busOffset, route: s.busRoute, trip: s.busTrip, path: s.busPath, stop: s.busStop, follow: s.busFollow })
      .catch((e) => this.notice('buses', 'warning', `The bus timetable could not be loaded (${e instanceof Error ? e.message : String(e)}).`));
  }

  private syncMapped() {
    const s = useCityStore.getState();
    void this.mapped
      .show(s.mappedRoute, s.mappedStop)
      .then((points) => {
        if (this.destroyed || !points?.length) return;
        const mid = points[Math.floor(points.length / 2)];
        this.camera.frameRoute(points, this.heightAt(mid.lon, mid.lat), useCityStore.getState().guideOpen);
      })
      .catch((e) => this.notice('mapped-buses', 'warning', `The mapped bus routes could not be loaded (${e instanceof Error ? e.message : String(e)}).`));
  }

  /** Directions' A and B pins; an end beside the stretch's own named end goes without its name. */
  private showEnds(ends: { a: Place; b: Place } | null, path: BusPath | null) {
    const stops = path?.span ? path.stops : [];
    const near = (p: Place, i: number) => {
      const s = stops[i];
      return Boolean(s) && Math.hypot((s.lon - p.location.lon) * 106_000, (s.lat - p.location.lat) * 110_600) < 150;
    };
    // A landmark's own pin and name are there already.
    const named = (p: Place, i: number) => p.kind !== 'landmark' && !near(p, i);
    this.placeMarker.showEnds(ends, ends ? { a: named(ends.a, 0), b: named(ends.b, 1) } : undefined);
    // By bus: walk from A to where the bus is boarded, and from where it is left on to B.
    const first = stops[0];
    const last = stops[stops.length - 1];
    this.placeMarker.showWalks(ends && first && last ? [[ends.a.location, first], [last, ends.b.location]] : []);
  }

  private async frameBusRoute(path: BusPath) {
    const ends = useCityStore.getState().abEnds;
    // Directions: both ends in view with the stretch, the walks to and from it included.
    const points = [...(await this.buses.routePoints(path)), ...(ends && path.span ? [ends.a.location, ends.b.location] : [])];
    if (this.destroyed || !points.length) return;
    const mid = points[Math.floor(points.length / 2)];
    const st = useCityStore.getState();
    this.camera.frameRoute(points, this.heightAt(mid.lon, mid.lat), st.guideOpen, { endLabels: Boolean(path.span), endPins: Boolean(ends && path.span), directions: st.directions.open, rightFree: st.directions.open && !selectSlotTaken(st), bottomShare: dirShare(st) });
  }

  /**
   * Control Room: the city outside a circle around the point in view becomes a hologram (holoZone.ts), coloured by
   * population density (services/population.ts) or plain cyan; inside the circle it stays the real model.
   */
  private syncControl(on: boolean, byPopulation: boolean) {
    const { scene } = this.widget;
    this.lighting.setHolo(on);
    FACADE_SHADER.setUniform('u_popOn', on && byPopulation ? 1 : 0);
    if (on && byPopulation) {
      void loadPopulation()
        .then((pop) => {
          if (this.destroyed) return;
          const m = pop.meta;
          FACADE_SHADER.setUniform('u_pop', new TextureUniform({ typedArray: pop.texture(), width: m.width, height: m.height, repeat: false, minificationFilter: TextureMinificationFilter.LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR }));
          FACADE_SHADER.setUniform('u_popBox', new Cartesian4(m.west, m.south, m.east, m.north));
          scene.requestRender();
        })
        .catch((e) => this.notice('population', 'warning', `Population density could not be loaded (${e instanceof Error ? e.message : String(e)}).`));
    }
    this.holo.setActive(on);
    if (on) this.fitHolo(true);
    scene.requestRender();
  }

  /** Centres the Control Room's hologram circle on the point in view, with a radius of about 45 % of the distance to it. */
  private fitHolo(force = false) {
    if (!useCityStore.getState().control) return;
    const c = this.camera.lookingAt() ?? OVERVIEW.target;
    const d = this.camera.focusDistance() ?? this.widget.camera.positionCartographic.height;
    this.holo.update(c, Math.min(6000, Math.max(180, d * 0.45)), force);
  }

  /**
   * Street level starts on the nearest mapped road within 250 m of the point in view (so it is not inside a building),
   * facing along the road in the direction the camera already looks. With no road that close it looks up to 4 km
   * away (the middle of the screen may be the harbour or the sea); near a place asked for by name, it stays there.
   */
  private async startStreet(on: boolean, move = false) {
    if (!on) return this.camera.setStreet(false);
    const asked = useCityStore.getState().streetAt;
    const here = asked ?? this.camera.lookingAt();
    if (!here) return this.camera.setStreet(true);
    const look = this.widget.camera.heading;
    try {
      const index = await loadRoads();
      const kx = 111_320 * Math.cos((here.lat * Math.PI) / 180);
      let best: { lon: number; lat: number; heading: number } | undefined;
      for (const reach of asked ? [250] : [250, 1000, 4000]) {
        const pad = reach / 110_574;
        let bestD = Infinity;
        for (const r of index.query(here.lon - pad, here.lat - pad, here.lon + pad, here.lat + pad)) {
          if (r.cls > 3) continue;
          const c = r.coords;
          for (let k = 0; k + 3 < c.length; k += 2) {
            const d = Math.hypot((c[k] - here.lon) * kx, (c[k + 1] - here.lat) * 110_574);
            if (d >= bestD) continue;
            bestD = d;
            let heading = Math.atan2((c[k + 2] - c[k]) * kx, (c[k + 3] - c[k + 1]) * 110_574);
            if (Math.cos(heading - look) < 0) heading += Math.PI;
            best = { lon: c[k], lat: c[k + 1], heading };
          }
        }
        if (best) break;
      }
      if (useCityStore.getState().street) this.camera.setStreet(true, best, move);
    } catch {
      if (useCityStore.getState().street) this.camera.setStreet(true, undefined, move);
    }
  }

  /** Starts or stops the cinematic tour: the landmarks in turn, each flown to along an arc and circled. */
  private syncTour(on: boolean) {
    const store = useCityStore.getState();
    if (!on) {
      this.camera.stopTour();
      stopTourVoice();
      return;
    }
    const stops = LANDMARKS.map((l) => ({ location: l.location, height: this.landmarks.heightOf(l.id), view: l.view }));
    void this.camera.startTour(stops, (i) => {
      const l = LANDMARKS[i];
      store.setTourStop({ name: l.name, tagline: l.tagline, index: i, total: LANDMARKS.length });
    }, (i) => (useCityStore.getState().tourVoice ? narrateStop(LANDMARKS[i]) : Promise.resolve()));
  }

  private pickBuilding(position: Cartesian2) {
    const picked = this.widget.scene.pick(position);
    const store = useCityStore.getState();
    const stop = (picked?.id as StopId | undefined)?.stop;
    if (typeof stop === 'number') {
      // On a phone the panel covers the lower screen, so bring the stop up above it.
      if (window.matchMedia('(max-width: 767px)').matches) {
        void loadBuses().then((b) => {
          const { lon, lat } = b.places()[stop];
          useCityStore.getState().selectBusStop(stop, { lon, lat });
        });
      } else store.selectBusStop(stop);
      return;
    }
    const bus = (picked?.id as BusId | undefined)?.bus;
    if (typeof bus === 'number') {
      void loadBuses().then((b) => useCityStore.getState().selectBusTrip(bus, b.patterns[b.trips[bus].pattern].route));
      return;
    }
    if (typeof picked?.id === 'string' && getLandmark(picked.id)) {
      // A landmark model: open its landmark.
      store.selectLandmark(picked.id);
      return;
    }
    if (picked instanceof Cesium3DTileFeature) {
      const get = (name: string) => {
        const v = picked.getProperty(name);
        return v === undefined || v === null || v === '' ? undefined : v;
      };
      const levels = get('building:levels');
      store.setPickedBuilding({
        source: this.buildingsId,
        height: Number(get('height') ?? get('cesium#estimatedHeight')) || undefined,
        heightSource: get('heightSource') ?? (get('height') !== undefined ? 'osm-height' : levels !== undefined ? 'osm-levels' : 'default'),
        footprint: get('footprint') ?? 'osm',
        osmId: get('osmId') ?? (get('elementId') !== undefined ? `${String(get('elementType') ?? 'w')[0]}${get('elementId')}` : undefined),
        name: get('name'),
      });
    } else if (store.pickedBuilding) {
      store.setPickedBuilding(null);
    }
  }

  // ---------------------------------------------------------------- loading

  private addSkyBox() {
    if (this.destroyed || this.widget.scene.skyBox) return;
    this.widget.scene.skyBox = SkyBox.createEarthSkyBox();
    this.widget.scene.requestRender();
  }

  private showBuildings() {
    this.groundShown = true;
    if (this.buildings) this.buildings.show = true;
    this.widget.scene.requestRender();
    // Every building pad, for the ground up close: not wanted before now, wanted soon.
    if (this.active.terrain === 'copernicus') void loadPads();
  }

  /** Progress after the setup stages comes from the real tile queues; the loader closes when they empty. */
  private watchTiles() {
    const { scene } = this.widget;
    const store = useCityStore.getState();
    let globeQueue = 0;
    this.disposers.push(scene.globe.tileLoadProgressEvent.addEventListener((q: number) => (globeQueue = q)));
    this.loaderTimer = window.setTimeout(() => {
      useCityStore.getState().setSceneReady(false);
      this.showBuildings();
      this.addSkyBox();
    }, LOADER_TIMEOUT_MS);

    let settledFrames = 0;
    this.disposers.push(
      scene.postRender.addEventListener(() => {
        const pending = globeQueue + this.buildingsPending;
        this.maxPending = Math.max(this.maxPending, pending);
        const loaded = scene.globe.tilesLoaded && (!this.buildings || this.buildings.tilesLoaded) && this.trees.tilesLoaded;
        store.setTilesLoading(!loaded);
        if (useCityStore.getState().isSceneReady) return;
        // The loading screen waits for the ground (terrain and imagery) only; buildings fill in on screen.
        this.maxGlobe = Math.max(this.maxGlobe, globeQueue);
        store.setLoadProgress(0.6 + 0.39 * (1 - globeQueue / Math.max(1, this.maxGlobe)), 'Drawing the ground');
        settledFrames = scene.globe.tilesLoaded && !groundShadersPending() ? settledFrames + 1 : 0;
        if (settledFrames > 2) {
          window.clearTimeout(this.loaderTimer);
          store.setSceneReady(true);
          this.showBuildings();
          this.addSkyBox();
        } else {
          scene.requestRender();
        }
      }),
    );
    scene.requestRender();
  }

  /** Names on the map: while exploring, unless switched off; not at street level, where they float over the walls. */
  private syncMapLabels() {
    const s = useCityStore.getState();
    this.mapLabels.setVisible(s.isExploring && s.mapLabels && !s.street);
  }

  // ---------------------------------------------------------------- camera

  private applyCamera(req: CameraRequest, st: State, instant: boolean) {
    // A card covers part of the map; without one, the guide's panel may (its tools move the map while it is open).
    // The trip plan stands on the left, with or without one of those on the right.
    const cover = (card: boolean) => (st.tripOpen ? (card || st.guideOpen ? ('trip+right' as const) : ('trip' as const)) : card ? true : st.guideOpen ? ('guide' as const) : false);
    if (req.kind === 'landmark') {
      const l = getLandmark(req.id);
      if (!l) return;
      const h = this.landmarks.heightOf(l.id);
      if (instant) this.camera.setView(l.location, h, l.view, st.isDrawerOpen);
      else this.camera.flyTo(l.location, h, l.view, { panel: cover(st.isDrawerOpen) });
    } else if (req.kind === 'place') {
      const h = this.heightAt(req.location.lon, req.location.lat);
      this.camera.flyTo(req.location, h, { heading: 0, pitch: -40, range: st.busRoute === null && st.busStop === null && st.mappedStop === null ? 1400 : 500 }, { panel: cover(st.busRoute !== null || st.busStop !== null || st.mappedStop !== null || st.mappedRoute !== null) });
    } else if (req.kind === 'fit' && st.directions.open && st.abEnds) {
      // Directions' two ends: framed in the map the panel (left) and the guide or a card (right) leave free.
      if (!req.points.length) return;
      const mid = req.points[Math.floor(req.points.length / 2)];
      this.camera.frameRoute(req.points, this.heightAt(mid.lon, mid.lat), st.guideOpen, { endPins: true, directions: true, rightFree: !selectSlotTaken(st), bottomShare: dirShare(st) });
    } else if (req.kind === 'fit') {
      if (!req.points.length) return;
      const mid = req.points[Math.floor(req.points.length / 2)];
      // Several places the guide named: the last one's card runs along the bottom, so they are framed above it.
      const placeCard = st.place !== null && st.alsoPlaces.length > 0;
      // A day of the trip plan: in what its panel and the guide leave free of the map.
      if (st.tripOpen && !placeCard) this.camera.frameRoute(req.points, this.heightAt(mid.lon, mid.lat), false, { endPins: true, trip: true, rightFree: !selectSlotTaken(st) });
      else this.camera.flyToFit(req.points, this.heightAt(mid.lon, mid.lat), { panel: cover(false), minRange: 1500, ...(placeCard && { bottomPx: PLACE_CARD_PX }) });
    } else if (req.kind === 'route') {
      const route = st.routing.route;
      if (!route) return;
      const pts = route.coordinates.map(([lon, lat]) => ({ lon, lat }));
      const mid = pts[Math.floor(pts.length / 2)];
      if (st.directions.open) this.camera.frameRoute(pts, this.heightAt(mid.lon, mid.lat), st.guideOpen, { endPins: Boolean(st.abEnds), directions: true, rightFree: !selectSlotTaken(st), bottomShare: dirShare(st) });
      else this.camera.flyToFit(pts, this.heightAt(mid.lon, mid.lat), { panel: cover(st.isDrawerOpen) });
    } else if (instant) {
      this.camera.setView(OVERVIEW.target, 0, OVERVIEW.view);
    } else {
      this.camera.flyTo(OVERVIEW.target, 0, OVERVIEW.view, { panel: false, duration: 2.8 });
    }
  }

  // ---------------------------------------------------------------- store sync

  private sync(s: State, prev: State | undefined) {
    if (
      !prev ||
      s.isExploring !== prev.isExploring ||
      s.categoryFilter !== prev.categoryFilter ||
      s.selectedLandmarkId !== prev.selectedLandmarkId ||
      s.hoveredLandmarkId !== prev.hoveredLandmarkId ||
      tripShown(s) !== tripShown(prev)
    ) {
      const trip = tripShown(s);
      this.landmarks.update({
        isExploring: s.isExploring,
        filter: s.categoryFilter,
        selectedId: s.selectedLandmarkId,
        hoveredId: s.hoveredLandmarkId,
        trip: trip && new Set(trip.stops.map((x) => x.id)),
      });
    }
    if (!prev) {
      this.camera.setAutoRotate(s.autoRotate || (!s.isExploring && !reducedMotion()));
      this.camera.setMapTakesScroll(s.isExploring);
      return;
    }
    if (s.timeOfDay !== prev.timeOfDay) {
      this.lighting.apply(s.timeOfDay, true);
      this.models.setNight(s.timeOfDay === 'night');
      this.surf.setTime(s.timeOfDay);
      this.realistic.setTime(s.timeOfDay);
      // Re-tone the water when the light changes colour, at the end of the transition, not before it.
      window.clearTimeout(this.retoneTimer);
      this.retoneTimer = window.setTimeout(() => {
        const time = useCityStore.getState().timeOfDay;
        if (!this.destroyed && this.drawnTone !== undefined && this.drawnTone !== toneFor(time)) void this.setImagery('open-relief');
      }, TRANSITION_MS);
    }
    if (s.cameraRequest.key !== prev.cameraRequest.key) this.applyCamera(s.cameraRequest, s, !this.initialised);
    if (s.zoomRequest.key !== prev.zoomRequest.key) this.camera.zoom(s.zoomRequest.factor);
    if (s.autoRotate !== prev.autoRotate || s.isExploring !== prev.isExploring) {
      this.camera.setAutoRotate(s.autoRotate || (!s.isExploring && !reducedMotion()));
    }
    if (s.isExploring !== prev.isExploring) this.camera.setMapTakesScroll(s.isExploring);
    if (this.initialised && (s.isExploring !== prev.isExploring || s.mapLabels !== prev.mapLabels || s.street !== prev.street)) this.syncMapLabels();
    if (s.timeOfDay !== prev.timeOfDay) this.mapLabels.setNight(s.timeOfDay === 'night');
    if (s.guideOpen !== prev.guideOpen || s.busesOn !== prev.busesOn || s.isDrawerOpen !== prev.isDrawerOpen || s.place !== prev.place || s.busRoute !== prev.busRoute || s.busStop !== prev.busStop || s.dataPanelOpen !== prev.dataPanelOpen) this.mapLabels.refresh();
    if (s.busFollow && !prev.busFollow) this.camera.dropStreet();
    if (s.tour !== prev.tour) this.syncTour(s.tour);
    if (s.street !== prev.street || (s.street && s.streetAt !== prev.streetAt)) {
      void this.startStreet(s.street, s.street && prev.street);
      if (this.tiltShift) this.tiltShift.enabled = s.lens && !s.street;
    }
    if (s.walkPad !== prev.walkPad) this.camera.setWalkPad(s.street ? s.walkPad : null);
    if (s.control !== prev.control || s.controlPop !== prev.controlPop) this.syncControl(s.control, s.controlPop);
    if ((s.lens !== prev.lens) && this.tiltShift) {
      this.tiltShift.enabled = s.lens && !s.street;
      this.widget.scene.requestRender();
    }
    if (s.realistic !== prev.realistic) this.realistic.setEnabled(s.realistic);
    if (s.outlines !== prev.outlines) this.overlays.setVisible(s.outlines);
    if (s.roads !== prev.roads) this.syncRoads();
    if (s.trees !== prev.trees) void this.trees.setVisible(s.trees);
    if (s.buildingData !== prev.buildingData && this.buildings) {
      this.buildings.style = buildingStyle(this.buildingsId, s.buildingData);
      this.widget.scene.requestRender();
    }
    if (s.me !== prev.me) this.myLocation.show(s.me);
    if (s.place !== prev.place || s.alsoPlaces !== prev.alsoPlaces) this.placeMarker.show(s.place ? [...s.alsoPlaces, s.place] : []);
    if (tripShown(s) !== tripShown(prev)) this.trip.show(tripShown(s), s.selectedLandmarkId);
    else if (s.selectedLandmarkId !== prev.selectedLandmarkId) this.trip.select(s.selectedLandmarkId);
    if (s.abEnds !== prev.abEnds || s.busPath !== prev.busPath) this.showEnds(s.abEnds, s.busPath);
    if (this.initialised && (s.busesOn !== prev.busesOn || s.busOffset !== prev.busOffset || s.busSpeed !== prev.busSpeed || s.busRoute !== prev.busRoute || s.busTrip !== prev.busTrip || s.busPath !== prev.busPath || s.busStop !== prev.busStop || s.busFollow !== prev.busFollow || (s.retry !== prev.retry && s.busesOn))) {
      this.syncBuses();
    }
    if (s.busFocus !== prev.busFocus && s.busPath) void this.frameBusRoute(s.busPath);
    // The directions sheet grown to half on a phone: A, B and the way between framed above it again.
    if (s.dirSheet !== prev.dirSheet && s.dirSheet === 'half' && s.directions.open && s.abEnds && !s.guideOpen) {
      if (s.busPath?.span) void this.frameBusRoute(s.busPath);
      else if (s.routing.route) this.applyCamera({ kind: 'route', key: 0 }, s, false);
      else this.applyCamera({ kind: 'fit', points: [s.abEnds.a.location, s.abEnds.b.location], key: 0 }, s, false);
    }
    if (this.initialised && (s.mappedRoute !== prev.mappedRoute || s.mappedStop !== prev.mappedStop || (s.retry !== prev.retry && (s.mappedRoute !== null || s.mappedStop !== null)))) this.syncMapped();
    if (s.routing.route !== prev.routing.route) this.routeLayer.show(s.routing.route);
    if (this.initialised) {
      if (s.sources.terrain !== prev.sources.terrain)
        void this.setTerrain(s.sources.terrain).then(() => Promise.all([this.sampleLandmarkHeights(), this.placeModels()]).then(() => this.mapLabels.reground()));
      if (s.sources.imagery !== prev.sources.imagery) void this.setImagery(s.sources.imagery);
      if (s.sources.buildings !== prev.sources.buildings) void this.setBuildings(s.sources.buildings);
    }
    if (s.isWorldVisible !== prev.isWorldVisible) this.widget.useDefaultRenderLoop = s.isWorldVisible;
  }

  destroy() {
    window.clearTimeout(this.retoneTimer);
    window.clearInterval(this.oldLayersTimer);
    if (this.destroyed) return;
    this.destroyed = true;
    window.clearTimeout(this.loaderTimer);
    for (const dispose of this.disposers.splice(0)) dispose();
    this.removeBuildingsProgress?.();
    this.clickHandler.destroy();
    this.landmarks.destroy();
    this.overlays.destroy();
    this.roads.destroy();
    this.holo.destroy();
    this.trees.destroy();
    this.realistic.destroy();
    this.models.destroy();
    this.routeLayer.destroy();
    this.buses.destroy();
    this.mapped.destroy();
    this.surf.destroy();
    this.groynes.destroy();
    this.placeMarker.destroy();
    this.trip.destroy();
    this.myLocation.destroy();
    this.mapLabels.destroy();
    this.camera.destroy();
    this.lighting.destroy();
    if (!this.widget.isDestroyed()) this.widget.destroy();
  }
}
