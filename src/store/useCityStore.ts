import { create } from 'zustand';
import { LANDMARKS } from '../data/landmarks';
import {
  DEFAULT_SOURCES,
  type BuildingSourceId,
  type ImagerySourceId,
  type TerrainSourceId,
} from '../geo/config';
import { busClock, realClock, setPlayback, type BusPath } from '../services/buses';
import type { LiveBus, LiveStatus } from '../services/liveBuses';
import type { AbEnd } from '../services/abBuses';
import type { TripPlan } from '../services/tripPlan';
import { tripPoints, type TripRoute } from '../services/tripRoute';
import type { Place, Route, TravelMode } from '../services/types';
import type { CategoryId, LonLat, TimeOfDay } from '../types';
import { realisticAtStart } from '../utils/device';

export type CategoryFilter = CategoryId | 'all';

/**
 * What the camera should do next. The Cesium camera controller reacts to
 * changes of `key`, so asking for the same target twice still flies there.
 */
export type CameraRequest = (
  | { kind: 'overview' }
  | { kind: 'landmark'; id: string }
  | { kind: 'place'; location: LonLat }
  | { kind: 'route' }
  /** Several points in view at once (a day of a trip plan). */
  | { kind: 'fit'; points: LonLat[] }
) & { key: number };

export interface DataSources {
  terrain: TerrainSourceId;
  buildings: BuildingSourceId;
  imagery: ImagerySourceId;
}

/** Where a route starts or ends: one of the landmarks, or a place found by search. */
export type RouteEnd = { kind: 'landmark'; id: string } | { kind: 'place'; place: Place };

/** How the directions panel goes: by city bus, or on the road network (openrouteservice). */
export type DirMode = 'bus' | TravelMode;

/**
 * One end of directions: a name and a point, as the pickers, the search and the guide give it. `stop`: a timetable stop
 * (BusSchedule.places id) picked as such; `ab`: the points "buses from A to B" should match (the guide's own, with the
 * stops of that name nearby), else the panel works them out from the name and point.
 */
export interface DirEnd {
  name: string;
  location: LonLat;
  kind?: string;
  stop?: number;
  landmark?: string;
  ab?: AbEnd;
}

export interface DirectionsState {
  open: boolean;
  from: DirEnd | null;
  to: DirEnd | null;
  mode: DirMode;
  /** Goes up when the panel is asked to show itself again (a phone raises its sheet; the From box takes the focus). */
  key: number;
  /** The buses were on before the panel opened: closing it turns them off again only if it turned them on. */
  busesBefore: boolean;
}

/** How tall the directions sheet is on a phone: the map frames A and B above it. */
export type DirSheet = 'peek' | 'half' | 'full';

export interface RouteState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  from: RouteEnd | null;
  to: RouteEnd | null;
  mode: TravelMode;
  route?: Route;
  error?: string;
}

/** Attributes of a building the user clicked (open buildings carry where the height came from). */
export interface PickedBuilding {
  height?: number;
  heightSource?: string;
  footprint?: string;
  osmId?: string;
  name?: string;
  source: BuildingSourceId;
}

export type NoticeLevel = 'info' | 'warning' | 'error';
export interface Notice {
  id: string;
  level: NoticeLevel;
  text: string;
}

interface CityState {
  /** False while the intro hero is showing; pins and explore UI appear once true. */
  isExploring: boolean;
  selectedLandmarkId: string | null;
  hoveredLandmarkId: string | null;
  /** The bus trip under the mouse (its card follows it on the map). */
  hoveredBus: number | null;
  /** Live GPS buses now on the map, how the live feed is doing, and the one whose card is up. */
  liveBuses: LiveBus[];
  liveStatus: LiveStatus;
  /** Also draw the timetable's buses while live GPS is up. Off at first: they are estimates, and were taken for real buses. */
  timetableBuses: boolean;
  liveCard: string | null;
  /** The card stays (tapped, or picked from the list); the live bus whose route is drawn. */
  livePinned: boolean;
  liveRoute: string | null;
  /** Fly to a live bus and keep its card up. */
  focusLive: (id: string) => void;
  timeOfDay: TimeOfDay;
  isDrawerOpen: boolean;
  cameraRequest: CameraRequest;
  /** Loading: progress only reaches 1 once the initial terrain, imagery and building tiles have loaded. */
  isSceneReady: boolean;
  loadProgress: number;
  loadStep: string;
  /** True while terrain/imagery/building tiles are still streaming in. */
  tilesLoading: boolean;
  /** Terrain, buildings and imagery providers in use (see src/geo/config.ts). */
  sources: DataSources;
  /** OpenStreetMap road network drawn on the ground. */
  roads: boolean;
  /** Area, road and place names on the map. */
  mapLabels: boolean;
  /** Stylised 3D trees in OSM woods, parks and scrub, plus OSM-mapped trees. */
  trees: boolean;
  dataPanelOpen: boolean;
  /** Scheduled city buses: layer and panel. */
  busesOn: boolean;
  /** False while the Control Room is on and the bus sheet has not been asked for: on a phone the sheet then stays folded away. */
  busSheet: boolean;
  /** Minutes added to the current time in India for the bus positions (0 = now). */
  busOffset: number;
  /** How fast the bus clock runs: 1 is real time, 0 stops it. */
  busSpeed: number;
  busRoute: number | null;
  busTrip: number | null;
  busDirection: number | null;
  busDeparture: number | null;
  busPath: BusPath | null;
  /** The bus stop whose panel is open (an id of BusSchedule.places), over the route's if one is selected. */
  busStop: number | null;
  busFollow: boolean;
  /** The next path set should also move the camera to it. */
  busFrame: boolean;
  /** Changes when the camera should frame the selected route. */
  busFocus: number;
  /** A route known only from OpenStreetMap, by its public number (services/osmBuses.ts): no timetable. */
  mappedRoute: number | null;
  /** A named stop from OpenStreetMap whose sheet is open (an id of MappedBuses.stops). */
  mappedStop: number | null;
  /** A place picked from search (not a landmark): shown with a pin. */
  place: Place | null;
  /** Other places shown with it, each with its own pin (the guide's answer named several); the card is for `place`. */
  alsoPlaces: Place[];
  routing: RouteState;
  pickedBuilding: PickedBuilding | null;
  /** Data-source problems and setup messages, shown in a banner. */
  notices: Notice[];
  categoryFilter: CategoryFilter;
  autoRotate: boolean;
  /** Tilt-shift "miniature" lens for close views (visual only). */
  lens: boolean;
  /** Realistic look: shadows, reflections, bloom and PBR materials (realistic.ts). On at the start on computers. */
  realistic: boolean;
  /** Show the OpenStreetMap outlines (sanctuary boundary, parks). */
  outlines: boolean;
  /** Colour buildings by where their height comes from (recorded, levels, estimated). */
  buildingData: boolean;
  /** Goes up when the person asks to load failed data again; panels and map layers watch it. */
  retry: number;
  retryData: () => void;
  zoomRequest: { factor: number; key: number };
  isWorldVisible: boolean;
  /** Cinematic tour of the landmarks, with the stop now being shown (name and tagline). */
  tour: boolean;
  /** The tour reads each landmark's story aloud (Sarvam Bulbul). */
  tourVoice: boolean;
  setTourVoice: (on: boolean) => void;
  tourStop: { name: string; tagline: string; index: number; total: number } | null;
  /** Street level: walk the city at eye height (WASD and mouse look). */
  street: boolean;
  /** Where street level starts when asked for a place (the guide); null: the point in view. */
  streetAt: LonLat | null;
  /** Street level on a touch screen: the on-screen stick (StreetPad.tsx), x right, y forward, each -1..1. */
  walkPad: { x: number; y: number; run: boolean } | null;
  setWalkPad: (pad: { x: number; y: number; run: boolean } | null) => void;
  /** Control Room: the holographic city at night with live bus data. */
  control: boolean;
  /** Whether the buses were on when the Control Room was entered: leaving it turns them back off if it turned them on. */
  busesBeforeControl: boolean;
  /** Control Room: colour the hologram by population density (otherwise plain cyan). */
  controlPop: boolean;
  toggleControlPop: () => void;
  /** Discover panel, and where the camera is looking (updated when it stops moving). */
  discoverOpen: boolean;
  /** The "Ask Vizag" guide panel (Sarvam 105B). */
  guideOpen: boolean;
  /** The latest multi-day plan the guide made, and whether its panel is open. */
  tripPlan: TripPlan | null;
  tripOpen: boolean;
  setTrip: (plan: TripPlan | null, open: boolean) => void;
  /** The day of the plan drawn on the map (geo/tripLayer.ts) while its panel is open. */
  tripRoute: TripRoute | null;
  /** Draws a day and frames it. `clear`: asked for with a button, so a card or another route gives way to it. */
  showTripRoute: (route: TripRoute, clear: boolean) => void;
  /** Counts the presses of the buttons that ask for the plan on the map (TripPanel.tsx answers them). */
  tripAsked: number;
  askTripOnMap: () => void;
  setGuideOpen: (open: boolean) => void;
  viewCentre: LonLat | null;
  toggleDiscover: () => void;
  setViewCentre: (c: LonLat) => void;
  toggleTour: () => void;
  setTourStop: (stop: CityState['tourStop']) => void;
  toggleStreet: () => void;
  /** Street level on the nearest road to this point (again, from street level, moves there). */
  enterStreetAt: (at: LonLat) => void;
  toggleControl: () => void;

  startExploring: () => void;
  /** Selects a landmark and flies to it; `card: false` leaves its card closed (the guide's tools, so its answer stays). */
  selectLandmark: (id: string, opts?: { card?: boolean }) => void;
  stepLandmark: (direction: 1 | -1) => void;
  setHoveredLandmark: (id: string | null) => void;
  setHoveredBus: (trip: number | null) => void;
  setTimeOfDay: (time: TimeOfDay) => void;
  closeDrawer: () => void;
  resetView: () => void;
  setCategoryFilter: (filter: CategoryFilter) => void;
  toggleAutoRotate: () => void;
  toggleLens: () => void;
  toggleRealistic: () => void;
  toggleOutlines: () => void;
  toggleBuildingData: () => void;
  zoom: (factor: number) => void;
  setLoadProgress: (progress: number, step: string) => void;
  /** Hide the loader. `complete` is false when it is released on a timeout while tiles are still loading. */
  setSceneReady: (complete: boolean) => void;
  setTilesLoading: (loading: boolean) => void;
  setSource: <K extends keyof DataSources>(kind: K, id: DataSources[K]) => void;
  toggleRoads: () => void;
  toggleMapLabels: () => void;
  toggleTrees: () => void;
  setDataPanelOpen: (open: boolean) => void;
  toggleBuses: () => void;
  /** Closes the bus panel and keeps the buses on the map (the rail's bus button brings the panel back). */
  closeBusSheet: () => void;
  setBusOffset: (minutes: number) => void;
  /** Change the playback speed without moving the clock. */
  setBusSpeed: (speed: number) => void;
  /** Back to the real time, at real speed. */
  busNow: () => void;
  /** Select a route and frame it (null: all routes). */
  selectBusRoute: (route: number | null) => void;
  /** The direction shown in the route panel (null: the panel picks one). */
  setBusDirection: (direction: number) => void;
  /** The departure shown in the route panel (null: the one on the road now). */
  setBusDeparture: (departure: number | null) => void;
  /** What the map draws of the selected route; `frame` moves the camera to fit it. */
  setBusPath: (path: BusPath | null) => void;
  /**
   * Shows one bus's stretch from A to B (abBuses.ts abPath): buses on, that stretch drawn and framed, no route card;
   * `selectBusRoute` then shows the whole route. Null takes the stretch away.
   */
  showBusStretch: (path: BusPath | null) => void;
  /**
   * Directions: where you start (A) and where you go (B), as lettered pins on the map, the camera framing both and
   * the way between. Asked "Kancharapalem to RTC Complex", the guide opened only an RTC Complex card and the map
   * stayed on RK Beach. `path`: the bus stretch from A to B, drawn at once.
   */
  abEnds: { a: Place; b: Place } | null;
  /** Fills in the directions panel too (bus mode); `hints`: the guide's own A and B points for the bus list. */
  showDirections: (a: Place, b: Place, path?: BusPath | null, hints?: { a?: AbEnd; b?: AbEnd }) => void;
  /**
   * The directions panel (DirectionsPanel.tsx): From and To, swap, and Bus · Walk · Cycle · Drive. The guide, the top
   * search ("X to Y"), a place or landmark card, the rail and the bus panel's Plan a trip all open it filled in.
   */
  directions: DirectionsState;
  /** Opens the panel; an end left out stays as it was, null empties it. Both ends set: A and B pins, framed. */
  openDirections: (change?: { from?: DirEnd | null; to?: DirEnd | null; mode?: DirMode }) => void;
  closeDirections: () => void;
  dirSheet: DirSheet;
  setDirSheet: (size: DirSheet) => void;
  /** Keep the camera with the selected bus. */
  setBusFollow: (follow: boolean) => void;
  /** Open a stop's panel (null: close it); `location` also moves the camera there. */
  selectBusStop: (stop: number | null, location?: LonLat) => void;
  /** From a stop's panel: the route and departure of a bus calling there. */
  openBusDeparture: (route: number, departure: number) => void;
  /** Select a bus, and its route without moving the camera. */
  selectBusTrip: (trip: number | null, route?: number) => void;
  /** Open a route mapped in OpenStreetMap and frame it (null: close it). */
  selectMappedRoute: (route: number | null) => void;
  /** Open an OpenStreetMap stop's sheet; `location` also moves the camera there (null: close it). */
  selectMappedStop: (stop: number | null, location?: LonLat) => void;
  showPlace: (place: Place | null) => void;
  /** Pins for several places at once, the camera framing them all; the last one gets the card. */
  showPlaces: (places: Place[]) => void;
  setRouteEnds: (ends: Partial<Pick<RouteState, 'from' | 'to' | 'mode'>>) => void;
  setRouteResult: (r: Pick<RouteState, 'status' | 'route' | 'error'>) => void;
  clearRoute: () => void;
  focusRoute: () => void;
  setPickedBuilding: (b: PickedBuilding | null) => void;
  addNotice: (notice: Notice) => void;
  dismissNotice: (id: string) => void;
  setWorldVisible: (visible: boolean) => void;
  /** The person's own position from the browser (null: not shown), and whether it is being found. */
  me: MyLocation | null;
  meStatus: 'off' | 'finding' | 'on';
  setMe: (me: MyLocation | null, status: CityState['meStatus']) => void;
  /** Moves the camera to the person's position. */
  flyToMe: () => void;
}

export interface MyLocation extends LonLat {
  /** Metres, as the browser reports it. */
  accuracy: number;
}

/** A directions end as a pin (placeMarker.ts) and back. */
function endPlace(e: DirEnd, which: 'a' | 'b'): Place {
  return { id: `end:${which}:${e.name}`, name: e.name, label: e.kind ?? 'place', location: e.location, kind: e.landmark ? 'landmark' : e.kind };
}
function dirEnd(p: Place, ab?: AbEnd): DirEnd {
  const landmark = p.kind === 'landmark' ? LANDMARKS.find((l) => l.id === p.id || l.name === p.name || l.shortName === p.name)?.id : undefined;
  return { name: p.name, location: p.location, kind: p.kind ?? p.label, ...(landmark && { landmark }), ...(ab && { ab }) };
}

/** No bus route selected. */
const NO_ROUTE = { busRoute: null, busTrip: null, busDirection: null, busDeparture: null, busPath: null, busStop: null, busFollow: false, busFrame: false, mappedRoute: null, mappedStop: null };

const TIMES: readonly TimeOfDay[] = ['morning', 'sunset', 'night'];

const TIME_KEY = 'vizag3d.time';

/** The light for the hour on the visitor's clock: morning 05-16, sunset 16-19, night otherwise. */
export function timeForClock(hour = new Date().getHours()): TimeOfDay {
  return hour >= 5 && hour < 16 ? 'morning' : hour >= 16 && hour < 19 ? 'sunset' : 'night';
}

/** The light the visitor last picked, if any: it stays their default on later visits. */
function savedTime(): TimeOfDay | null {
  try {
    const t = window.localStorage.getItem(TIME_KEY);
    return TIMES.includes(t as TimeOfDay) ? (t as TimeOfDay) : null;
  } catch {
    return null;
  }
}

/** Deep links: ?time=night&landmark=kailasagiri&explore&buses&route=B011&stop=RTC%20Complex */
function initialFromUrl() {
  const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
  const time = params.get('time');
  const landmark = LANDMARKS.find((l) => l.id === params.get('landmark'));
  return {
    timeOfDay: TIMES.includes(time as TimeOfDay) ? (time as TimeOfDay) : typeof window === 'undefined' ? 'morning' : (savedTime() ?? timeForClock()),
    selectedLandmarkId: landmark?.id ?? null,
    isDrawerOpen: Boolean(landmark),
    isExploring: Boolean(landmark) || params.has('explore') || params.has('buses') || params.has('route') || params.has('stop') || params.has('from') || params.has('to'),
    busesOn: params.has('buses') || params.has('route') || params.has('stop'),
    busSheet: true,
    cameraRequest: (landmark ? { kind: 'landmark', id: landmark.id, key: 0 } : { kind: 'overview', key: 0 }) as CameraRequest,
  };
}

export const useCityStore = create<CityState>((set, get) => ({
  ...initialFromUrl(),
  hoveredLandmarkId: null,
  hoveredBus: null,
  liveBuses: [],
  liveStatus: { state: 'waiting' },
  timetableBuses: false,
  liveCard: null,
  livePinned: false,
  liveRoute: null,
  focusLive: (id) =>
    set((s) => {
      const bus = s.liveBuses.find((b) => b.id === id);
      return bus
        ? { liveCard: id, livePinned: true, busFollow: false, autoRotate: false, cameraRequest: { kind: 'place', location: { lon: bus.lon, lat: bus.lat }, key: s.cameraRequest.key + 1 } }
        : {};
    }),
  isSceneReady: false,
  loadProgress: 0.02,
  loadStep: 'Initialising the geographic engine',
  notices: [],
  tilesLoading: true,
  sources: { ...DEFAULT_SOURCES },
  // Roads are already visible in aerial imagery; draw them when the base map is not a photo.
  mapLabels: true,
  roads: DEFAULT_SOURCES.imagery === 'open-relief' || DEFAULT_SOURCES.imagery === 'natural-earth',
  trees: true,
  dataPanelOpen: false,
  busOffset: 0,
  busSpeed: 1,
  busDirection: null,
  busDeparture: null,
  busPath: null,
  abEnds: null,
  directions: { open: false, from: null, to: null, mode: 'bus', key: 0, busesBefore: false },
  dirSheet: 'peek',
  setDirSheet: (dirSheet) => set((s) => (s.dirSheet === dirSheet ? {} : { dirSheet })),
  busStop: null,
  busFollow: false,
  busFrame: false,
  busRoute: null,
  busTrip: null,
  busFocus: 0,
  mappedRoute: null,
  mappedStop: null,
  place: null,
  alsoPlaces: [],
  routing: { status: 'idle', from: null, to: null, mode: 'walk' },
  pickedBuilding: null,
  categoryFilter: 'all',
  autoRotate: false,
  lens: true,
  realistic: realisticAtStart(),
  outlines: true,
  buildingData: false,
  retry: 0,
  retryData: () => set((s) => ({ retry: s.retry + 1, notices: s.notices.filter((n) => n.id !== 'buses' && n.id !== 'mapped-buses') })),
  zoomRequest: { factor: 1, key: 0 },
  isWorldVisible: true,

  startExploring: () =>
    set((s) => (s.isExploring ? {} : { isExploring: true, cameraRequest: { kind: 'overview', key: s.cameraRequest.key + 1 } })),

  selectLandmark: (id, opts) => {
    if (!LANDMARKS.some((l) => l.id === id)) return;
    set((s) => ({
      isExploring: true,
      selectedLandmarkId: id,
      isDrawerOpen: opts?.card !== false,
      ...NO_ROUTE,
      autoRotate: false,
      cameraRequest: { kind: 'landmark', id, key: s.cameraRequest.key + 1 },
    }));
  },

  stepLandmark: (direction) => {
    const { selectedLandmarkId, categoryFilter, selectLandmark } = get();
    const pool = LANDMARKS.filter((l) => categoryFilter === 'all' || l.category === categoryFilter || l.id === selectedLandmarkId);
    const index = pool.findIndex((l) => l.id === selectedLandmarkId);
    const next = index < 0 ? 0 : (index + direction + pool.length) % pool.length;
    selectLandmark(pool[next].id);
  },

  setHoveredLandmark: (id) => set((s) => (s.hoveredLandmarkId === id ? {} : { hoveredLandmarkId: id })),
  setHoveredBus: (trip) => set((s) => (s.hoveredBus === trip ? {} : { hoveredBus: trip })),

  setTimeOfDay: (timeOfDay) => {
    try {
      window.localStorage.setItem(TIME_KEY, timeOfDay);
    } catch {
      /* private mode: the choice lasts this visit only */
    }
    set({ timeOfDay });
  },

  closeDrawer: () => set({ isDrawerOpen: false, selectedLandmarkId: null }),

  resetView: () =>
    set((s) => ({
      selectedLandmarkId: null,
      isDrawerOpen: false,
      cameraRequest: { kind: 'overview', key: s.cameraRequest.key + 1 },
    })),

  setCategoryFilter: (categoryFilter) => set({ categoryFilter }),

  toggleAutoRotate: () => set((s) => ({ autoRotate: !s.autoRotate })),

  toggleLens: () => set((s) => ({ lens: !s.lens })),
  toggleRealistic: () => set((s) => ({ realistic: !s.realistic })),

  discoverOpen: false,
  guideOpen: false,
  setGuideOpen: (guideOpen) => set({ guideOpen }),
  tripPlan: null,
  tripOpen: false,
  setTrip: (tripPlan, tripOpen) => set({ tripPlan, tripOpen: Boolean(tripPlan) && tripOpen }),
  tripRoute: null,
  showTripRoute: (tripRoute, clear) =>
    set((s) => ({
      ...(clear && { ...NO_ROUTE, isDrawerOpen: false, selectedLandmarkId: null, place: null, alsoPlaces: [], abEnds: null, directions: { ...s.directions, open: false } }),
      tripRoute,
      isExploring: true,
      autoRotate: false,
      cameraRequest: { kind: 'fit', points: tripPoints(tripRoute), key: s.cameraRequest.key + 1 },
    })),
  tripAsked: 0,
  askTripOnMap: () => set((s) => ({ tripAsked: s.tripAsked + 1 })),
  viewCentre: null,
  toggleDiscover: () => set((s) => ({ discoverOpen: !s.discoverOpen })),
  setViewCentre: (viewCentre) => set({ viewCentre }),
  tour: false,
  tourVoice: true,
  setTourVoice: (tourVoice) => set({ tourVoice }),
  tourStop: null,
  street: false,
  streetAt: null,
  walkPad: null,
  setWalkPad: (walkPad) => set({ walkPad }),
  control: false,
  busesBeforeControl: false,
  controlPop: true,
  toggleControlPop: () => set((s) => ({ controlPop: !s.controlPop })),
  toggleTour: () =>
    set((s) => (s.tour ? { tour: false, tourStop: null } : { tour: true, street: false, autoRotate: false, isDrawerOpen: false, selectedLandmarkId: null, dataPanelOpen: false })),
  setTourStop: (tourStop) => set({ tourStop }),
  toggleStreet: () => set((s) => (s.street ? { street: false, streetAt: null, walkPad: null } : { street: true, streetAt: null, tour: false, tourStop: null, autoRotate: false, busFollow: false, isDrawerOpen: false, selectedLandmarkId: null })),
  enterStreetAt: (at) => set({ street: true, streetAt: { ...at }, tour: false, tourStop: null, autoRotate: false, busFollow: false, isDrawerOpen: false, selectedLandmarkId: null }),
  toggleControl: () =>
    set((s) =>
      s.control
        ? // Leaving: buses the Control Room turned on go off again, unless their panel was opened meanwhile.
          s.busesBeforeControl || s.busSheet
          ? { control: false, busSheet: true }
          : { control: false, busSheet: true, busesOn: false }
        : { control: true, busesBeforeControl: s.busesOn, busesOn: true, busSheet: false, timeOfDay: s.timeOfDay === 'morning' ? 'sunset' : s.timeOfDay },
    ),

  toggleOutlines: () => set((s) => ({ outlines: !s.outlines })),

  toggleBuildingData: () => set((s) => ({ buildingData: !s.buildingData })),

  zoom: (factor) => set((s) => ({ zoomRequest: { factor, key: s.zoomRequest.key + 1 } })),

  setLoadProgress: (loadProgress, loadStep) =>
    set((s) => (s.isSceneReady ? {} : { loadProgress: Math.max(s.loadProgress, Math.min(loadProgress, 0.99)), loadStep })),

  setSceneReady: (complete) =>
    set((s) =>
      s.isSceneReady
        ? {}
        : complete
          ? { isSceneReady: true, loadProgress: 1, loadStep: 'Ready' }
          : { isSceneReady: true, loadStep: 'Map tiles are still streaming' },
    ),

  setTilesLoading: (tilesLoading) => set((s) => (s.tilesLoading === tilesLoading ? {} : { tilesLoading })),

  setSource: (kind, id) => set((s) => ({ sources: { ...s.sources, [kind]: id } })),

  toggleRoads: () => set((s) => ({ roads: !s.roads })),
  toggleMapLabels: () => set((s) => ({ mapLabels: !s.mapLabels })),
  toggleTrees: () => set((s) => ({ trees: !s.trees })),

  setDataPanelOpen: (dataPanelOpen) => set({ dataPanelOpen }),
  toggleBuses: () => {
    setPlayback(1);
    set((s) =>
      // With the buses on and their panel closed (or folded by the Control Room), the button shows the panel again.
      s.busesOn && !s.busSheet
        ? { busSheet: true }
        : { busesOn: !s.busesOn, busSheet: true, ...NO_ROUTE, abEnds: s.directions.open ? s.abEnds : null, busOffset: 0, busSpeed: 1 },
    );
  },
  closeBusSheet: () => set({ busSheet: false }),
  setBusOffset: (busOffset) => set({ busOffset }),
  setBusSpeed: (busSpeed) =>
    set((s) => {
      const now = Date.now();
      // Where the clock stands now, kept across the change of speed.
      const at = busClock(s.busOffset, now);
      setPlayback(busSpeed, now);
      return { busSpeed, busOffset: at - realClock(now) };
    }),
  busNow: () => {
    setPlayback(1);
    set({ busOffset: 0, busSpeed: 1 });
  },
  selectBusRoute: (busRoute) =>
    set((s) =>
      busRoute === null
        ? NO_ROUTE
        : { ...NO_ROUTE, abEnds: s.directions.open ? s.abEnds : null, busRoute, busesOn: true, busFrame: true, isExploring: true, autoRotate: false, isDrawerOpen: false, selectedLandmarkId: null, dataPanelOpen: false },
    ),
  selectBusTrip: (busTrip, route) =>
    set((s) =>
      route === undefined || route === s.busRoute
        ? { busTrip, busDeparture: null, busDirection: null, busFollow: false }
        : // A bus clicked on the map: open its route where it is, without moving the camera.
          { ...NO_ROUTE, busRoute: route, busTrip, isDrawerOpen: false, selectedLandmarkId: null },
    ),
  setBusDirection: (busDirection) => set({ busDirection, busDeparture: null, busTrip: null, busFollow: false, busFrame: true }),
  setBusDeparture: (busDeparture) => set({ busDeparture, busTrip: null, busFollow: false }),
  setBusPath: (busPath) => set((s) => (s.busPath?.key === busPath?.key ? {} : { busPath, busFocus: s.busFrame ? s.busFocus + 1 : s.busFocus, busFrame: false })),
  showBusStretch: (busPath) =>
    set((s) =>
      busPath === null
        ? s.busPath?.span || (s.abEnds && !s.directions.open)
          ? { busPath: s.busPath?.span ? null : s.busPath, abEnds: s.directions.open ? s.abEnds : null }
          : {}
        : { ...NO_ROUTE, busPath, busesOn: true, isExploring: true, autoRotate: false, isDrawerOpen: false, selectedLandmarkId: null, dataPanelOpen: false, busFocus: s.busFocus + 1 },
    ),
  showDirections: (a, b, busPath, hints) =>
    set((s) => ({
      abEnds: { a, b },
      // The same end again (a bus picked in the guide's list) keeps its object, so the panel's list stays as it is.
      directions: { open: true, from: s.directions.from?.name === a.name ? s.directions.from : dirEnd(a, hints?.a), to: s.directions.to?.name === b.name ? s.directions.to : dirEnd(b, hints?.b), mode: 'bus', key: s.directions.key + 1, busesBefore: s.directions.open ? s.directions.busesBefore : s.busesOn },
      tripOpen: false,
      // No place card: the two pins and the way between are the answer.
      place: null,
      alsoPlaces: [],
      isExploring: true,
      autoRotate: false,
      busFollow: false,
      ...(busPath
        ? { ...NO_ROUTE, busPath, busesOn: true, isDrawerOpen: false, selectedLandmarkId: null, dataPanelOpen: false, busFocus: s.busFocus + 1 }
        : { cameraRequest: { kind: 'fit' as const, points: [a.location, b.location], key: s.cameraRequest.key + 1 } }),
    })),
  openDirections: (change = {}) =>
    set((s) => {
      const from = change.from === undefined ? s.directions.from : change.from;
      const to = change.to === undefined ? s.directions.to : change.to;
      const mode = change.mode ?? s.directions.mode;
      const moved = from !== s.directions.from || to !== s.directions.to;
      const both = from && to;
      return {
        // Only a new end or a fresh opening counts as asking again (a tab changes the mode, not the sheet).
        directions: { open: true, from, to, mode, key: s.directions.key + (moved || !s.directions.open ? 1 : 0), busesBefore: s.directions.open ? s.directions.busesBefore : s.busesOn },
        isExploring: true,
        autoRotate: false,
        busFollow: false,
        tripOpen: false,
        dataPanelOpen: false,
        discoverOpen: false,
        // The place card's place becomes an end: its pin gives way to the A or B pin.
        place: null,
        alsoPlaces: [],
        abEnds: both ? { a: endPlace(from, 'a'), b: endPlace(to, 'b') } : null,
        // New ends: the old bus stretch and road route no longer belong to them.
        ...(moved && { ...(s.busPath?.span ? { busPath: null } : {}), routing: { status: 'idle' as const, from: null, to: null, mode: s.routing.mode } }),
        ...(moved && both && { cameraRequest: { kind: 'fit' as const, points: [from.location, to.location], key: s.cameraRequest.key + 1 } }),
        // On foot or by road the bus stretch goes, and the buses the directions turned on go off: their stops buried the route.
        ...(mode !== 'bus' && s.busPath?.span && { busPath: null }),
        ...(mode !== 'bus' && s.directions.open && !s.directions.busesBefore && s.busesOn && { busesOn: false, ...NO_ROUTE }),
      };
    }),
  closeDirections: () =>
    set((s) => ({
      directions: { ...s.directions, open: false },
      abEnds: null,
      ...(s.busPath?.span ? { busPath: null } : {}),
      routing: { status: 'idle', from: null, to: null, mode: s.routing.mode },
      // Buses the directions turned on go off with them, unless a route or stop of theirs is open now.
      ...(!s.directions.busesBefore && s.busRoute === null && s.busStop === null && { busesOn: false, ...NO_ROUTE }),
    })),
  setBusFollow: (busFollow) => set((s) => (s.busFollow === busFollow ? {} : { busFollow, autoRotate: false })),
  selectBusStop: (busStop, location) =>
    set((s) =>
      busStop === null
        ? { busStop }
        : {
            busStop,
            mappedStop: null,
            mappedRoute: null,
            busesOn: true,
            isExploring: true,
            busFollow: false,
            autoRotate: false,
            isDrawerOpen: false,
            selectedLandmarkId: null,
            dataPanelOpen: false,
            ...(location && { cameraRequest: { kind: 'place' as const, location, key: s.cameraRequest.key + 1 } }),
          },
    ),
  openBusDeparture: (route, departure) =>
    set((s) =>
      route === s.busRoute
        ? { busStop: null, busDeparture: departure, busTrip: null, busDirection: null, busFollow: false, busFocus: s.busFocus + 1 }
        : { ...NO_ROUTE, busRoute: route, busDeparture: departure, busFrame: true },
    ),

  selectMappedRoute: (mappedRoute) =>
    set(
      mappedRoute === null
        ? { mappedRoute }
        : { ...NO_ROUTE, mappedRoute, isExploring: true, autoRotate: false, isDrawerOpen: false, selectedLandmarkId: null, dataPanelOpen: false },
    ),
  selectMappedStop: (mappedStop, location) =>
    set((s) =>
      mappedStop === null
        ? { mappedStop }
        : {
            mappedStop,
            busStop: null,
            isExploring: true,
            busFollow: false,
            autoRotate: false,
            isDrawerOpen: false,
            selectedLandmarkId: null,
            dataPanelOpen: false,
            ...(location && { cameraRequest: { kind: 'place' as const, location, key: s.cameraRequest.key + 1 } }),
          },
    ),

  showPlace: (place) =>
    set((s) =>
      place
        ? // The camera stops riding with a bus, or it would cancel the flight to the place every frame.
          { place, alsoPlaces: [], abEnds: null, directions: { ...s.directions, open: false }, isExploring: true, autoRotate: false, busFollow: false, cameraRequest: { kind: 'place', location: place.location, key: s.cameraRequest.key + 1 } }
        : { place: null, alsoPlaces: [] },
    ),

  showPlaces: (places) =>
    places.length < 2
      ? get().showPlace(places[0] ?? null)
      : set((s) => ({
          place: places[places.length - 1],
          alsoPlaces: places.slice(0, -1),
          abEnds: null,
          directions: { ...s.directions, open: false },
          isExploring: true,
          autoRotate: false,
          busFollow: false,
          cameraRequest: { kind: 'fit', points: places.map((p) => p.location), key: s.cameraRequest.key + 1 },
        })),

  setRouteEnds: (ends) =>
    set((s) => ({ abEnds: s.directions.open ? s.abEnds : null, routing: { ...s.routing, ...ends, status: 'idle', route: undefined, error: undefined } })),

  setRouteResult: (r) => set((s) => ({ routing: { ...s.routing, ...r } })),

  clearRoute: () => set((s) => ({ routing: { status: 'idle', from: null, to: null, mode: s.routing.mode } })),

  focusRoute: () => set((s) => ({ autoRotate: false, cameraRequest: { kind: 'route', key: s.cameraRequest.key + 1 } })),

  setPickedBuilding: (pickedBuilding) => set({ pickedBuilding }),

  addNotice: (notice) => set((s) => ({ notices: [...s.notices.filter((n) => n.id !== notice.id), notice] })),

  dismissNotice: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),

  setWorldVisible: (isWorldVisible) => set({ isWorldVisible }),

  me: null,
  meStatus: 'off',
  setMe: (me, meStatus) => set({ me, meStatus }),
  flyToMe: () =>
    set((s) =>
      s.me ? { isExploring: true, autoRotate: false, busFollow: false, cameraRequest: { kind: 'place', location: { lon: s.me.lon, lat: s.me.lat }, key: s.cameraRequest.key + 1 } } : {},
    ),
}));

/**
 * A card on the right (landmark, bus route, bus stop, mapped route or stop). On a wide screen these and the guide share
 * one slot on the right; on a phone they are bottom sheets. Only one shows at a time.
 */
export const selectSheetOpen = (s: CityState) =>
  s.isDrawerOpen || s.busRoute !== null || s.busStop !== null || s.mappedRoute !== null || s.mappedStop !== null;

/** The right-hand slot is taken (a card or the guide): the rail, the landmark strip and the popovers move beside it. */
export const selectSlotTaken = (s: CityState) => s.guideOpen || selectSheetOpen(s);

/** Which card is open, so a different landmark or route counts as a new card. */
const sheetKey = (s: CityState) =>
  selectSheetOpen(s) ? `${s.isDrawerOpen ? s.selectedLandmarkId : ''}|${s.busRoute}|${s.busStop}|${s.mappedRoute}|${s.mappedStop}` : '';

// A card that opens (from the map or search) takes the slot: the guide folds to its bar, conversation kept. Opening the
// guide again only hides the card, so its landmark and route line stay on the map. The guide's own tools open cards
// without folding it (`withGuideKept`): it used to hide the answer the user was waiting for.
let keepGuide = false;
useCityStore.subscribe((s, prev) => {
  const key = sheetKey(s);
  if (!keepGuide && s.guideOpen && prev.guideOpen && key && key !== sheetKey(prev)) useCityStore.setState({ guideOpen: false });
});

/** Runs a store change that opens a card (a bus route) without folding the open guide; the card shows once it closes. */
export function withGuideKept(change: () => void) {
  keepGuide = true;
  try {
    change();
  } finally {
    keepGuide = false;
  }
}
