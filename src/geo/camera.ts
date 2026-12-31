import {
  Camera,
  Cartesian2,
  Cartesian3,
  Cartographic,
  EasingFunction,
  HeadingPitchRange,
  Math as CMath,
  Matrix4,
  PerspectiveFrustum,
  Ray,
  CameraEventType,
  Transforms,
  type CesiumWidget,
} from 'cesium';
import type { CameraView, LonLat } from '../types';
import { useCityStore } from '../store/useCityStore';
import { reducedMotion } from '../utils/motion';

/** Eye height when walking (m), walking and running speed (m/s). */
const EYE_HEIGHT = 1.7;
const WALK_MS = 7;
const RUN_MS = 22;
/**
 * A walker stops this far from walls (m): more than the 0.3 m near plane, so the wall stays drawn, and clear of a
 * model's balcony or canopy overhang. The probe is BODY_WIDTH wide and runs PROBE_DROP below the eye, at waist height.
 */
const BODY_RADIUS = 1.0;
const BODY_WIDTH = 0.5;
/** Seconds between wall probes in one direction (see CameraController.blocked). */
const PROBE_EVERY = 0.12;
const PROBE_DROP = 0.8;

/** The camera never comes closer than this to the point it zooms towards (metres). */
const MIN_ZOOM_DISTANCE = 35;
/** Cesium's zoom speed for right-drag and touch pinch (its default is 5). The wheel has its own zoom below. */
const ZOOM_FACTOR = 9;
/** Touchpad pinch steps are much smaller than wheel notches; this scales them up (see the constructor). */
const PINCH_GAIN = 5;
/** One mouse-wheel notch (100 px of delta) brings the camera this share of the way to the point under the cursor. */
const WHEEL_NOTCH = 0.26;
const WHEEL_LOG_PER_PX = -Math.log(1 - WHEEL_NOTCH) / 100;
/** Time constant of the wheel zoom's glide (ms): about 95 % of a notch is covered in three of these. */
const WHEEL_EASE_MS = 90;
/** Largest delta taken from one wheel event (px), so a fast free-spinning wheel can't fling the camera. */
const WHEEL_MAX_PX = 300;
/** Minimum height of the camera above the terrain under it (metres). */
const GROUND_CLEARANCE = 15;
/**
 * Below this ellipsoidal height (metres) the globe's ground atmosphere is switched off. CesiumJS's
 * ground-atmosphere shader assumes the camera is above the WGS84 ellipsoid and paints the whole globe
 * black below it. In Vizag the ellipsoid lies about 72 m above sea level, so close views of the coast
 * are often below it. The atmosphere adds nothing visible at that range.
 */
const ATMOSPHERE_MIN_HEIGHT = 20;

/** Pixels the right-hand landmark panel covers on desktop (panel width + margins). */
const PANEL_PX = 444;
/** And what the bus list covers on the left (BusPanel.tsx), shown from 1024 px wide while a route is open. */
const LIST_PX = 340;
/** The directions panel on the left on desktop (DirectionsPanel.tsx: 360 px and its margin). */
const DIRECTIONS_PX = 396;
/** The button rail down the right of a phone (ControlRail.tsx, plus its margin). */
const RAIL_PX = 72;
/** Room at the sides for a stretch's end dots and the start of their names, which run inwards (busRouteLine.ts). */
const END_LABEL_PX = 24;
/** With directions' A and B pins too: their names sit centred over the pins, about 100 px wide (placeMarker.ts). */
const END_PIN_PX = 72;
const isDesktop = () => window.matchMedia('(min-width: 768px)').matches;
/**
 * On phones the cards are bottom sheets under a navbar about 64 px tall. They open at a peek (a line or two) and grow
 * to 52svh and 80svh (PhoneSheet.tsx); the target is framed clear of a sheet a third of the screen tall.
 */
const SHEET_SHARE = 0.33;
/** The Ask Vizag sheet on phones is taller (up to 70svh, GuidePanel.tsx). */
const GUIDE_SHARE = 0.68;

/** What covers part of the map while flying: a card (landmark, bus) or the guide's panel, or nothing. */
export type PanelCover = boolean | 'guide' | 'trip' | 'trip+right';
/** The trip plan panel on the left on desktop (TripPanel.tsx, plus margins). */
const TRIP_PX = 480;
/** A right-hand panel together with the rail of buttons that stands beside it. */
const GUIDE_RAIL_PX = 510;
const NAVBAR_PX = 64;

export class CameraController {
  private rotating = false;
  private lastTick = 0;
  private userActive = false;
  private mapTakesScroll = true;
  private flying = false;
  private tourToken = 0;
  /** Street level: eye height above the ground (m), the keys held, and the pose to return to. */
  private street = false;
  private readonly keys = new Set<string>();
  private streetReturn: { position: Cartesian3; heading: number; pitch: number } | undefined;
  /** Primitives a walker passes through (set by the engine: the trees). */
  walkExclude: () => object[] = () => [];
  private zoomRaf = 0;
  /** Wheel zoom still to cover (log of the distance factor; < 0 zooms in), its target point and screen position. */
  private wheelLog = 0;
  private wheelTarget: Cartesian3 | undefined;
  private wheelScreen = new Cartesian2(-1e4, -1e4);
  private wheelRaf = 0;
  private wheelLast = 0;
  private readonly removeTick: () => void;
  private readonly cleanupPointer: () => void;

  constructor(private readonly widget: CesiumWidget) {
    const { scene } = widget;
    const ctl = scene.screenSpaceCameraController;
    ctl.minimumZoomDistance = MIN_ZOOM_DISTANCE;
    ctl.maximumZoomDistance = 160_000;
    ctl.enableCollisionDetection = true; // never below terrain or buildings' ground
    ctl.zoomFactor = ZOOM_FACTOR;
    // The mouse wheel and touchpad pinch (a wheel event with Ctrl held) are handled below, as a smooth glide.
    // Cesium's own wheel zoom jumps a whole step per notch.
    ctl.zoomEventTypes = [CameraEventType.RIGHT_DRAG, CameraEventType.PINCH];
    scene.camera.percentageChanged = 0.01;

    this.removeTick = scene.preRender.addEventListener(() => this.tick());

    const canvas = widget.canvas;
    const down = () => {
      this.userActive = true;
      if (useCityStore.getState().tour) useCityStore.getState().toggleTour();
      this.stopWheel();
    };
    const up = () => (this.userActive = false);
    canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    // Wheel and touchpad pinch zoom towards the point under the cursor, gliding rather than jumping. Captured on
    // the widget so Cesium never sees them; preventDefault also stops the browser's page zoom on Ctrl+wheel.
    // A touchpad pinch (Ctrl held) is taken wherever the pointer is, even over a card or label drawn on top of the
    // map; otherwise the browser zooms and blurs the whole page.
    const wheel = (e: WheelEvent) => {
      if (e.target !== canvas && !(e.ctrlKey && this.mapTakesScroll)) return;
      // On the intro (before "Explore the city") the wheel scrolls the page, not the map. Cesium cancels every
      // wheel event that reaches the canvas, so it must not see this one.
      if (!this.mapTakesScroll || this.street) {
        e.stopPropagation();
        if (this.street) e.preventDefault();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      // A touchpad pinch's steps are much smaller than a mouse notch (a whole pinch is worth less than one).
      const px = Math.max(-WHEEL_MAX_PX, Math.min(WHEEL_MAX_PX, e.deltaY * unit * (e.ctrlKey ? PINCH_GAIN : 1)));
      if (!px) return;
      const rect = canvas.getBoundingClientRect();
      const pos = new Cartesian2(e.clientX - rect.left, e.clientY - rect.top);
      // Keep aiming at the same ground point while the cursor stays put and the direction doesn't change.
      const reversed = this.wheelLog !== 0 && Math.sign(this.wheelLog) !== Math.sign(px);
      if (reversed || Cartesian2.distance(pos, this.wheelScreen) > 6 || !this.wheelTarget) {
        if (reversed) this.wheelLog = 0;
        this.wheelScreen = pos;
        this.wheelTarget = this.pickAt(pos);
      }
      this.wheelLog += px * WHEEL_LOG_PER_PX;
      if (this.flying) this.widget.camera.cancelFlight();
      if (!this.wheelRaf) {
        this.wheelLast = performance.now();
        this.wheelRaf = requestAnimationFrame(this.wheelStep);
      }
    };
    window.addEventListener('wheel', wheel, { capture: true, passive: false });
    // Safari's pinch gestures zoom the page the same way.
    const gesture = (e: Event) => this.mapTakesScroll && e.preventDefault();
    document.addEventListener('gesturestart', gesture);
    document.addEventListener('gesturechange', gesture);
    const keydown = (e: KeyboardEvent) => {
      if (!this.street || (e.target instanceof HTMLElement && /INPUT|TEXTAREA/.test(e.target.tagName))) return;
      this.keys.add(e.key.toLowerCase());
      this.widget.scene.requestRender();
    };
    const keyup = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', () => this.keys.clear());
    this.cleanupPointer = () => {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('wheel', wheel, { capture: true });
      document.removeEventListener('gesturestart', gesture);
      document.removeEventListener('gesturechange', gesture);
    };
  }

  /**
   * Flies to `target` with the given heading/pitch/range. When the landmark
   * panel is open, the final pose is shifted so the target sits in the middle
   * of the visible map rather than behind the panel: sideways on desktop,
   * upwards on phones, where the panel is a bottom sheet.
   */
  flyTo(target: LonLat, height: number, view: CameraView, opts: { panel: PanelCover; duration?: number; bottomPx?: number }) {
    this.flyPose(this.pose(target, height, view, opts.panel, opts.bottomPx), opts.duration);
  }

  private flyPose(pose: Camera, duration = 2.4) {
    const { scene } = this.widget;
    this.dropStreet();
    scene.camera.cancelFlight();
    // Set before the flight: one of no length (reduced motion) completes inside flyTo.
    this.flying = true;
    scene.camera.flyTo({
      destination: Cartesian3.clone(pose.positionWC),
      orientation: { direction: Cartesian3.clone(pose.directionWC), up: Cartesian3.clone(pose.upWC) },
      duration: reducedMotion() ? 0 : duration,
      easingFunction: EasingFunction.QUADRATIC_IN_OUT,
      complete: () => (this.flying = false),
      cancel: () => (this.flying = false),
    });
    scene.requestRender();
  }

  /**
   * Frames a set of points (a route, a place) from the current heading, looking down at 45°. bottomPx: a card along
   * the bottom of the map on desktop (the place card), which the points are kept above.
   */
  flyToFit(points: LonLat[], height: number, opts: { panel: PanelCover; minRange?: number; bottomPx?: number }) {
    if (!points.length) return;
    let w = Infinity;
    let s = Infinity;
    let e = -Infinity;
    let n = -Infinity;
    for (const p of points) {
      w = Math.min(w, p.lon);
      e = Math.max(e, p.lon);
      s = Math.min(s, p.lat);
      n = Math.max(n, p.lat);
    }
    const centre = { lon: (w + e) / 2, lat: (s + n) / 2 };
    const spanM = Math.max((e - w) * 111_320 * Math.cos((centre.lat * Math.PI) / 180), (n - s) * 110_574);
    const heading = CMath.toDegrees(this.widget.camera.heading);
    this.flyTo(centre, height, { heading, pitch: -50, range: Math.max(opts.minRange ?? 600, spanM * (opts.panel === 'guide' && !isDesktop() ? 5 : opts.bottomPx ? 2.4 : 1.9)) }, { panel: opts.panel, bottomPx: opts.bottomPx });
  }

  /**
   * Flies to show a whole bus route, north up, in the part of the map its panels leave free: between the route
   * list and the route panel on wide screens, above the bottom sheet on phones (the guide's taller one when it is open).
   */
  frameRoute(points: LonLat[], height: number, guide = false, opts: { endLabels?: boolean; endPins?: boolean; directions?: boolean; trip?: boolean; rightFree?: boolean; bottomShare?: number } = {}) {
    const { canvas, camera } = this.widget.scene;
    const frustum = camera.frustum;
    if (!points.length || !(frustum instanceof PerspectiveFrustum) || frustum.fov === undefined) return;
    const lons = points.map((p) => p.lon);
    const lats = points.map((p) => p.lat);
    const [w, e, s, n] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
    const centre = { lon: (w + e) / 2, lat: (s + n) / 2 };
    const spanX = (e - w) * 111_320 * Math.cos((centre.lat * Math.PI) / 180);
    const spanY = (n - s) * 110_574;

    const width = canvas.clientWidth;
    const tall = canvas.clientHeight;
    const desktop = isDesktop();
    // Room for an A -> B stretch's end dots and names.
    // On a phone 72 px a side left the route 174 px of a 390 px screen: zoomed far out.
    const label = opts.endPins ? (desktop ? END_PIN_PX : 30) : opts.endLabels ? END_LABEL_PX : 0;
    const left = (desktop ? (opts.trip ? TRIP_PX : opts.directions ? DIRECTIONS_PX : width >= 1024 ? LIST_PX : 0) : 0) + label;
    // On a phone the rail of buttons covers the right edge: the route is framed in what is left.
    // Nothing open on the right (directions alone): only the rail of buttons there.
    const right = (desktop ? (opts.rightFree ? RAIL_PX + 24 : opts.trip ? GUIDE_RAIL_PX : PANEL_PX) : RAIL_PX) + label;
    const top = 90;
    const bottom = desktop ? 130 : tall * (opts.bottomShare ?? (guide ? GUIDE_SHARE : SHEET_SHARE));
    const aspect = width / Math.max(1, tall);
    const tanH = aspect >= 1 ? Math.tan(frustum.fov / 2) : Math.tan(frustum.fov / 2) * aspect;
    const tanV = tanH / aspect;
    const pitch = -60;
    const fitX = spanX / (2 * tanH * Math.max(0.25, (width - left - right) / width));
    const fitY = (spanY * Math.sin(CMath.toRadians(-pitch))) / (2 * tanV * Math.max(0.2, (tall - top - bottom) / tall));
    const range = Math.max(700, Math.max(fitX, fitY) * 1.3);

    const pose = this.pose(centre, height, { heading: 0, pitch, range }, desktop ? false : guide ? 'guide' : true, 0, opts.bottomShare);
    if (desktop) {
      const metresPerPx = (2 * range * tanH) / width;
      pose.moveRight(((right - left) / 2) * metresPerPx);
      pose.moveDown(((bottom - top) / 2) * metresPerPx);
    } else pose.moveRight(((right - left) / 2) * ((2 * range * tanH) / width));
    this.flyPose(pose);
  }

  /** The camera pose looking at `target`, shifted clear of the landmark panel when it is open. */
  private pose(target: LonLat, height: number, view: CameraView, panel: PanelCover, bottomPx = 0, share?: number): Camera {
    const { scene } = this.widget;
    const center = Cartesian3.fromDegrees(target.lon, target.lat, height);
    const hpr = new HeadingPitchRange(CMath.toRadians(view.heading), CMath.toRadians(view.pitch), view.range);

    const pose = new Camera(scene);
    pose.frustum = scene.camera.frustum.clone();
    pose.lookAt(center, hpr);
    pose.lookAtTransform(Matrix4.IDENTITY);

    if (panel && isDesktop()) {
      const frustum = scene.camera.frustum;
      const width = scene.canvas.clientWidth;
      if (frustum instanceof PerspectiveFrustum && frustum.fov !== undefined && width > PANEL_PX * 1.6) {
        const aspect = width / Math.max(1, scene.canvas.clientHeight);
        // Cesium's fov is horizontal when the view is wider than tall.
        const hfov = aspect >= 1 ? frustum.fov : 2 * Math.atan(Math.tan(frustum.fov / 2) * aspect);
        const metresPerPx = (2 * view.range * Math.tan(hfov / 2)) / width;
        // A panel on the right moves the target left of centre; the trip panel, on the left, moves it right.
        // With both open it goes to the middle of what is left between them.
        if (panel === 'trip+right') pose.moveLeft(((TRIP_PX - GUIDE_RAIL_PX) / 2) * metresPerPx);
        else if (panel === 'trip') pose.moveLeft((TRIP_PX / 2) * metresPerPx);
        else pose.moveRight((PANEL_PX / 2) * metresPerPx);
      }
    }
    if (bottomPx > 0 && isDesktop()) {
      // A card along the bottom: tilt so the target sits midway between the navbar and the card's top.
      const frustum = scene.camera.frustum;
      const h = scene.canvas.clientHeight;
      if (frustum instanceof PerspectiveFrustum && frustum.fov !== undefined && h > bottomPx * 2) {
        const aspect = scene.canvas.clientWidth / h;
        const vfov = aspect < 1 ? frustum.fov : 2 * Math.atan(Math.tan(frustum.fov / 2) / aspect);
        const focalPx = h / 2 / Math.tan(vfov / 2);
        pose.lookDown(Math.atan((h / 2 - (NAVBAR_PX + h - bottomPx) / 2) / focalPx));
      }
    } else if (panel && !isDesktop()) {
      const frustum = scene.camera.frustum;
      const height = scene.canvas.clientHeight;
      if (frustum instanceof PerspectiveFrustum && frustum.fov !== undefined && height > 0) {
        const aspect = scene.canvas.clientWidth / height;
        // Cesium's fov is vertical when the view is taller than wide.
        const vfov = aspect < 1 ? frustum.fov : 2 * Math.atan(Math.tan(frustum.fov / 2) / aspect);
        // Tilt down (rather than move down) so the camera keeps its height above the target. The trip plan opens at
        // a peek on phones (TripPanel.tsx), so it counts as a card here, not as the guide's taller sheet.
        const focalPx = height / 2 / Math.tan(vfov / 2);
        const visibleCentre = (NAVBAR_PX + height * (1 - (share ?? (panel === 'guide' ? GUIDE_SHARE : SHEET_SHARE)))) / 2;
        pose.lookDown(Math.atan((height / 2 - visibleCentre) / focalPx));
      }
    }
    return pose;
  }

  setView(target: LonLat, height: number, view: CameraView, panel = false) {
    if (!panel) {
      const center = Cartesian3.fromDegrees(target.lon, target.lat, height);
      this.widget.camera.lookAt(center, new HeadingPitchRange(CMath.toRadians(view.heading), CMath.toRadians(view.pitch), view.range));
      this.widget.camera.lookAtTransform(Matrix4.IDENTITY);
      return;
    }
    const pose = this.pose(target, height, view, true);
    this.widget.camera.setView({
      destination: Cartesian3.clone(pose.positionWC),
      orientation: { direction: Cartesian3.clone(pose.directionWC), up: Cartesian3.clone(pose.upWC) },
    });
  }

  /** factor < 1 zooms in (moves `1 - factor` of the way to the view centre); > 1 zooms out. */
  zoom(factor: number) {
    const { scene } = this.widget;
    const camera = scene.camera;
    const focus = this.pickCentre();
    const distance = focus ? Cartesian3.distance(camera.positionWC, focus) : camera.positionCartographic.height;
    // moveForward bypasses the controller's collision checks, so stop short of the focus point here.
    const total = factor < 1 ? Math.max(0, Math.min(distance * (1 - factor), distance - MIN_ZOOM_DISTANCE)) : -distance * (factor - 1);
    cancelAnimationFrame(this.zoomRaf);
    const start = performance.now();
    let done = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 420);
      const e = 1 - (1 - t) ** 3;
      const target = total * e;
      camera.moveForward(target - done);
      done = target;
      scene.requestRender();
      if (t < 1) this.zoomRaf = requestAnimationFrame(step);
    };
    this.zoomRaf = requestAnimationFrame(step);
  }

  /** One frame of the wheel zoom's glide: covers a share of what is left, then asks for the next frame. */
  private readonly wheelStep = (now: number) => {
    this.wheelRaf = 0;
    const { scene } = this.widget;
    const camera = scene.camera;
    const dt = Math.min(50, Math.max(1, now - this.wheelLast));
    this.wheelLast = now;
    let step = this.wheelLog * (1 - Math.exp(-dt / WHEEL_EASE_MS));
    if (Math.abs(this.wheelLog - step) < 0.003) step = this.wheelLog;
    this.wheelLog -= step;
    const height = camera.positionCartographic.height;
    if (step > 0 && height > scene.screenSpaceCameraController.maximumZoomDistance) {
      this.stopWheel();
      return;
    }
    const target = this.wheelTarget;
    if (target) {
      const distance = Cartesian3.distance(camera.positionWC, target);
      const next = Math.max(Math.min(distance, MIN_ZOOM_DISTANCE), distance * Math.exp(step));
      const dir = Cartesian3.normalize(Cartesian3.subtract(target, camera.positionWC, new Cartesian3()), new Cartesian3());
      camera.move(dir, distance - next);
      if (next <= MIN_ZOOM_DISTANCE && step < 0) this.wheelLog = 0;
    } else {
      // Nothing under the cursor (sky): move along the view direction by the same share of the height.
      camera.moveForward(Math.max(0, height) * (1 - Math.exp(step)));
    }
    scene.requestRender();
    if (this.wheelLog !== 0) this.wheelRaf = requestAnimationFrame(this.wheelStep);
  };

  private stopWheel() {
    this.wheelLog = 0;
    cancelAnimationFrame(this.wheelRaf);
    this.wheelRaf = 0;
  }

  /** The terrain point under a screen position (CSS pixels), if any. */
  private pickAt(pos: Cartesian2): Cartesian3 | undefined {
    const { scene } = this.widget;
    const ray = scene.camera.getPickRay(pos);
    return (ray && scene.globe.pick(ray, scene)) || scene.camera.pickEllipsoid(pos) || undefined;
  }

  /**
   * Whether the wheel and vertical swipes over the map move the map (explore mode) or scroll the page (the
   * intro). On the intro a vertical swipe on a phone scrolls the page (`touch-action: pan-y`), and a sideways
   * drag still turns the map.
   */
  setMapTakesScroll(on: boolean) {
    this.mapTakesScroll = on;
    // Cesium's CSS sets `touch-action: none` on the canvas and on its wrapper; the browser applies both.
    const canvas = this.widget.canvas;
    for (const el of [canvas, canvas.parentElement]) if (el) el.style.touchAction = on ? '' : 'pan-y';
    if (!on) this.stopWheel();
  }

  setAutoRotate(on: boolean) {
    this.rotating = on;
    this.lastTick = performance.now();
    if (on) this.widget.scene.requestRender();
  }

  /** Distance (m) from the camera to the ground under the middle of the screen, if it sees ground there. */
  focusDistance(): number | undefined {
    const p = this.pickCentre();
    return p ? Cartesian3.distance(this.widget.camera.positionWC, p) : undefined;
  }

  /** Longitude and latitude of the ground under the middle of the screen, if the camera sees ground there. */
  lookingAt(): LonLat | undefined {
    const p = this.pickCentre();
    if (!p) return undefined;
    const c = Cartographic.fromCartesian(p);
    return { lon: CMath.toDegrees(c.longitude), lat: CMath.toDegrees(c.latitude) };
  }

  private pickCentre(): Cartesian3 | undefined {
    const { scene } = this.widget;
    const centre = new Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2);
    const ray = scene.camera.getPickRay(centre);
    return ray ? scene.globe.pick(ray, scene) : undefined;
  }

  /** Auto-rotate: orbit slowly around the point in the centre of the view. */
  private tick() {
    this.matchAtmosphere();
    if (this.street) return this.walk();
    this.keepAboveGround();
    if (!this.rotating) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    const { scene } = this.widget;
    if (this.userActive || this.flying || this.wheelRaf) return;
    const centre = this.pickCentre();
    if (centre) {
      const camera = scene.camera;
      camera.lookAtTransform(Transforms.eastNorthUpToFixedFrame(centre));
      camera.rotateRight(CMath.toRadians(4) * dt);
      camera.lookAtTransform(Matrix4.IDENTITY);
    }
    scene.requestRender();
  }

  /** Ground atmosphere off while the camera is below the ellipsoid (see ATMOSPHERE_MIN_HEIGHT), at street level too. */
  private matchAtmosphere() {
    const { scene } = this.widget;
    const atmosphere = scene.camera.positionCartographic.height > ATMOSPHERE_MIN_HEIGHT;
    if (scene.globe.showGroundAtmosphere !== atmosphere) {
      scene.globe.showGroundAtmosphere = atmosphere;
      scene.requestRender();
    }
  }

  /**
   * Lifts the camera back above the terrain if it ends up below it (the zoom buttons move it directly, and
   * finer terrain tiles can load in higher than the coarse ones it was placed on).
   */
  private keepAboveGround() {
    const { scene } = this.widget;
    const camera = scene.camera;
    const carto = camera.positionCartographic;
    const ground = scene.globe.getHeight(carto);
    if (ground === undefined) return;
    const floor = ground + GROUND_CLEARANCE;
    if (carto.height >= floor) return;
    cancelAnimationFrame(this.zoomRaf);
    if (this.wheelLog < 0) this.stopWheel();
    camera.setView({
      destination: Cartesian3.fromRadians(carto.longitude, carto.latitude, floor),
      orientation: { heading: camera.heading, pitch: camera.pitch, roll: camera.roll },
    });
  }

  // ---------------------------------------------------------------- cinematic tour

  /**
   * Flies to a view along an arc (the camera climbs on the way, then descends), resolving true on arrival and
   * false if something else took the camera.
   */
  cinematicTo(target: LonLat, height: number, view: CameraView, duration: number): Promise<boolean> {
    const pose = this.pose(target, height, view, false);
    const { camera } = this.widget.scene;
    camera.cancelFlight();
    const hop = Cartesian3.distance(camera.positionWC, pose.positionWC);
    return new Promise((resolve) => {
      camera.flyTo({
        destination: Cartesian3.clone(pose.positionWC),
        orientation: { direction: Cartesian3.clone(pose.directionWC), up: Cartesian3.clone(pose.upWC) },
        duration: reducedMotion() ? 0 : duration,
        maximumHeight: Math.max(camera.positionCartographic.height, 600 + hop * 0.18),
        easingFunction: EasingFunction.SINUSOIDAL_IN_OUT,
        complete: () => resolve(true),
        cancel: () => resolve(false),
      });
      this.flying = true;
    }).finally(() => (this.flying = false)) as Promise<boolean>;
  }

  /** Circles the target for `ms`, turning `degrees` in all; resolves false if the tour was cancelled. */
  orbit(target: LonLat, height: number, view: CameraView, ms: number, degrees: number, token: number): Promise<boolean> {
    const { scene } = this.widget;
    const centre = Cartesian3.fromDegrees(target.lon, target.lat, height);
    const start = performance.now();
    return new Promise((resolve) => {
      const step = (now: number) => {
        if (token !== this.tourToken) return resolve(false);
        const t = Math.min(1, (now - start) / ms);
        const heading = view.heading + degrees * t;
        scene.camera.lookAt(centre, new HeadingPitchRange(CMath.toRadians(heading), CMath.toRadians(view.pitch), view.range));
        scene.camera.lookAtTransform(Matrix4.IDENTITY);
        scene.requestRender();
        if (t < 1) requestAnimationFrame(step);
        else resolve(true);
      };
      requestAnimationFrame(step);
    });
  }

  /** Runs `stops` in order: fly to each, circle it, move on; `onStop` reports the one being shown. Loops until stopped. */
  async startTour(
    stops: { location: LonLat; height: number; view: CameraView }[],
    onStop: (index: number) => void,
    /** Optional: resolves when the stop may end (its narration finished); the camera circles until then. */
    hold?: (index: number) => Promise<void>,
  ) {
    this.dropStreet();
    const token = ++this.tourToken;
    this.setAutoRotate(false);
    for (let i = 0; token === this.tourToken; i = (i + 1) % stops.length) {
      const s = stops[i];
      onStop(i);
      // Come in a little further out and lower than the landmark's own framing, then drift closer while circling.
      const view = { ...s.view, range: s.view.range * 1.15, pitch: Math.max(-35, s.view.pitch) };
      if (!(await this.cinematicTo(s.location, s.height, view, i === 0 ? 5 : 6.5)) || token !== this.tourToken) return;
      let held = !hold;
      const release = hold?.(i).then(() => (held = true));
      let heading = view.heading;
      // Circle for at least 7 s, then keep circling (40 degrees every 7 s) until the narration is done.
      do {
        if (!(await this.orbit(s.location, s.height, { ...view, heading }, 7000, reducedMotion() ? 0 : 40, token))) return;
        heading += reducedMotion() ? 0 : 40;
      } while (!held && token === this.tourToken);
      await release;
    }
  }

  stopTour() {
    this.tourToken++;
    this.widget.scene.camera.cancelFlight();
    this.flying = false;
  }

  // ---------------------------------------------------------------- street level

  /**
   * Drops to eye height at the point under the middle of the screen (or straight below the camera) and hands over
   * to the keys: W/S or arrows walk, A/D step sideways, Shift runs, dragging looks around (on touch screens,
   * StreetPad.tsx). Walls stop the walker, who slides along them (`blocked`); trees don't. Leaving flies back to the
   * pose it came from.
   */
  /** `move`: already at street level, walk over to `at` (the way back stays where street level began). */
  setStreet(on: boolean, at?: { lon: number; lat: number; heading: number }, move = false) {
    const { scene } = this.widget;
    const ctl = scene.screenSpaceCameraController;
    if (on === this.street && !(on && move)) return;
    this.stopTour();
    this.stopWheel();
    if (on) {
      const camera = scene.camera;
      if (!this.street) this.streetReturn = { position: Cartesian3.clone(camera.positionWC), heading: camera.heading, pitch: camera.pitch };
      const spot = at ? Cartesian3.fromDegrees(at.lon, at.lat, 0) : this.pickCentre() ?? Cartesian3.fromRadians(camera.positionCartographic.longitude, camera.positionCartographic.latitude, 0);
      const c = Cartographic.fromCartesian(spot);
      const ground = scene.globe.getHeight(c) ?? c.height;
      this.street = true;
      ctl.enableTranslate = ctl.enableZoom = ctl.enableTilt = ctl.enableRotate = false;
      ctl.enableLook = true;
      ctl.lookEventTypes = CameraEventType.LEFT_DRAG;
      this.flying = true;
      camera.flyTo({
        destination: Cartesian3.fromRadians(c.longitude, c.latitude, ground + EYE_HEIGHT),
        orientation: { heading: at ? at.heading : camera.heading, pitch: CMath.toRadians(2), roll: 0 },
        duration: reducedMotion() ? 0 : 2.5,
        easingFunction: EasingFunction.QUADRATIC_IN_OUT,
        complete: () => (this.flying = false),
        cancel: () => (this.flying = false),
      });
      this.lastTick = performance.now();
      scene.camera.frustum.near = 0.3;
    } else {
      const back = this.streetReturn;
      this.dropStreet();
      if (back) {
        scene.camera.flyTo({
          destination: back.position,
          orientation: { heading: back.heading, pitch: back.pitch, roll: 0 },
          duration: reducedMotion() ? 0 : 2.2,
          easingFunction: EasingFunction.QUADRATIC_IN_OUT,
        });
      }
    }
    scene.requestRender();
  }

  /**
   * Leaves street level where the camera is, because something else takes it (a route or place to show, the tour, a
   * followed bus). Without this the walker's feet pulled the camera down to eye height wherever the flight ended:
   * a route framed from over the bay left nothing but sea on the screen.
   */
  dropStreet() {
    if (!this.street) return;
    const { scene } = this.widget;
    const ctl = scene.screenSpaceCameraController;
    this.street = false;
    this.streetReturn = undefined;
    this.keys.clear();
    this.pad = null;
    ctl.enableTranslate = ctl.enableZoom = ctl.enableTilt = ctl.enableRotate = true;
    ctl.enableLook = false;
    scene.camera.frustum.near = 1;
    if (useCityStore.getState().street) useCityStore.setState({ street: false, streetAt: null, walkPad: null });
  }

  /** One frame of walking: move along the heading, stay at eye height above the ground. */
  private walk() {
    const { scene } = this.widget;
    const camera = scene.camera;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    const k = this.keys;
    const fwd = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
    const side = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
    const carto = camera.positionCartographic;
    const pad = this.pad;
    const fx = pad ? pad.x : 0;
    const fy = pad ? pad.y : 0;
    if (fwd || side || fx || fy) {
      const mps = k.has('shift') || (pad?.run ?? false) ? RUN_MS : WALK_MS;
      const speed = mps * dt;
      const h = camera.heading;
      const f = fwd || fy;
      const s = side || fx;
      let east = (Math.sin(h) * f + Math.cos(h) * s) * speed;
      let north = (Math.cos(h) * f - Math.sin(h) * s) * speed;
      // Walls: try the whole step, else slide along the wall on whichever axis is still free.
      if (this.blocked(east, north, mps)) {
        if (!this.blocked(east, 0, mps)) north = 0;
        else if (!this.blocked(0, north, mps)) east = 0;
        else return scene.requestRender(); // against a wall: keep the frame loop going while the key is held
      }
      const lat = carto.latitude + north / 6_371_000;
      const lon = carto.longitude + east / (6_371_000 * Math.cos(carto.latitude));
      const ground = scene.globe.getHeight(new Cartographic(lon, lat)) ?? carto.height - EYE_HEIGHT;
      camera.setView({
        destination: Cartesian3.fromRadians(lon, lat, ground + EYE_HEIGHT),
        orientation: { heading: h, pitch: camera.pitch, roll: 0 },
      });
      scene.requestRender();
    } else if (!this.flying) {
      // Standing still: keep the feet on the ground as finer terrain tiles load in.
      const ground = scene.globe.getHeight(carto);
      if (ground !== undefined && Math.abs(carto.height - ground - EYE_HEIGHT) > 0.5) {
        camera.setView({
          destination: Cartesian3.fromRadians(carto.longitude, carto.latitude, ground + EYE_HEIGHT),
          orientation: { heading: camera.heading, pitch: camera.pitch, roll: 0 },
        });
      }
    }
  }

  /** Touch walking (StreetPad.tsx): x steps right, y walks forward, each -1..1; null when not touched. */
  private pad: { x: number; y: number; run: boolean } | null = null;
  setWalkPad(pad: { x: number; y: number; run: boolean } | null) {
    this.pad = pad;
    this.lastTick = performance.now();
    this.widget.scene.requestRender();
  }

  /**
   * Whether walking towards (east, north) at `mps` metres a second would take the walker into a building or landmark
   * model within the next PROBE_EVERY seconds: a horizontal ray at waist height, through everything but the trees.
   * Terrain doesn't block (the feet follow it). A pick re-runs the scene update, so each direction (in 5° steps) is
   * probed at most every PROBE_EVERY seconds, far enough ahead to cover the distance walked until the next probe.
   */
  private blocked(east: number, north: number, mps: number): boolean {
    const len = Math.hypot(east, north);
    if (len < 1e-6) return false;
    const { scene } = this.widget;
    const origin = scene.camera.positionWC;
    const now = performance.now();
    const ahead = mps * PROBE_EVERY;
    const bucket = Math.round(Math.atan2(east, north) / (Math.PI / 36));
    const cached = this.probes.get(bucket);
    if (cached && now - cached.at < PROBE_EVERY * 1000 && Cartesian3.distance(cached.from, origin) <= ahead) return cached.blocked;
    const enu = Transforms.eastNorthUpToFixedFrame(origin, undefined, this.enuScratch);
    const dir = Matrix4.multiplyByPointAsVector(enu, new Cartesian3(east / len, north / len, 0), new Cartesian3());
    const up = Matrix4.multiplyByPointAsVector(enu, Cartesian3.UNIT_Z, new Cartesian3());
    const start = Cartesian3.add(origin, Cartesian3.multiplyByScalar(up, -PROBE_DROP, up), new Cartesian3());
    // Scene.pickFromRay is marked private in CesiumJS (no typings) but has been stable for years. It finds the first
    // object along an endless ray, and its hit position (read from a pick depth buffer) came back empty here, so the
    // range is limited instead: the ray's orthographic pick camera gets a far plane a body and a probe interval
    // ahead, and anything it still draws is in the way. Globe hits come back without an `object`, so slopes never
    // count as walls.
    const s = scene as unknown as {
      pickFromRay: (r: Ray, exclude: object[], width: number) => { object?: unknown } | undefined;
      _picking?: { _pickOffscreenView?: { camera?: { frustum?: { far: number } } } };
    };
    const frustum = s._picking?._pickOffscreenView?.camera?.frustum;
    if (!frustum) return false; // internals changed: walk freely, as before
    const far = frustum.far;
    frustum.far = Math.max(len, ahead) + BODY_RADIUS;
    let hit = false;
    try {
      hit = !!s.pickFromRay(new Ray(start, dir), this.walkExclude(), BODY_WIDTH)?.object;
    } catch {
      hit = false;
    } finally {
      frustum.far = far;
    }
    if (this.probes.size > 72) this.probes.clear();
    this.probes.set(bucket, { at: now, from: Cartesian3.clone(origin), blocked: hit });
    return hit;
  }
  private readonly probes = new Map<number, { at: number; from: Cartesian3; blocked: boolean }>();
  private readonly enuScratch = new Matrix4();

  destroy() {
    this.stopTour();
    cancelAnimationFrame(this.zoomRaf);
    this.stopWheel();
    this.removeTick();
    this.cleanupPointer();
  }
}
