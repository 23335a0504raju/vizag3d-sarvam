import {
  Axis,
  Cartesian2,
  Cartesian3,
  Color,
  HeadingPitchRoll,
  HorizontalOrigin,
  LabelCollection,
  LabelStyle,
  Math as CMath,
  Model,
  NearFarScalar,
  PointPrimitiveCollection,
  SceneTransforms,
  Transforms,
  VerticalOrigin,
  type CesiumWidget,
  type Label,
  type PointPrimitive,
} from 'cesium';
import { BUS_SHADER } from './busShader';
import { AXLE_M, metresBetween, type BusSchedule } from '../services/buses';
import { ageSeconds, fetchLive, liveRoute, loadLiveRoutes, pointOn, POLL_MS, snap, STALE_S, type LiveBus, type LivePath, type LiveRoutes } from '../services/liveBuses';
import { liveCardAnchor } from '../store/labelAnchor';
import { clear, coverBoxes, labelBox, setLiveLabelBoxes } from './labelRoom';
import { useCityStore } from '../store/useCityStore';
import { BUS_TYPE_COLORS } from './busColors';
import { BusRouteLine } from './busRouteLine';
import { pace } from './frameCost';
import { drawAfterPostProcess } from './overlayPass';

/** The ring and label colour that mean "live GPS", on buses only. */
const LIVE = Color.fromCssColorString('#15803d');
const LIVE_RING = Color.fromCssColorString('#22c55e');
/** For live buses that are on no city route of the timetable (mostly long-distance). */
const OTHER = '#57534e';
/**
 * Route-number labels fade out by this distance (m). About 250 buses are live at once, so from city height their labels
 * piled into an unreadable band; a narrow phone screen has room for fewer still.
 */
const LABEL_RANGE = typeof window !== 'undefined' && window.innerWidth < 768 ? 3000 : 5500;
const SHOW_THROUGH = 40_000;
/** How close (px) a tap or the mouse must be to a live bus. */
const HIT_PX = 18;
/** As the timetable buses (busLayer.ts): models within this distance, true size up close, dots beyond. */
const MODEL_RANGE = 1400;
const TRUE_SIZE_WITHIN = 220;
const MAX_SCALE = 2.2;
const DOT_BEYOND = 320;

interface Spot {
  lon: number;
  lat: number;
}

/** A bus on the map and the move it is making between its last two reports. */
interface Moving {
  bus: LiveBus;
  from: Spot;
  to: Spot;
  path?: LivePath;
  /** Metres along the path where the bus is drawn, and where its last report put it. */
  drawnAt?: number;
  reportAt?: number;
  started: number;
  duration: number;
  at: Spot;
  heading: number;
  colour: string;
  dot: PointPrimitive;
  label: Label;
  top: Cartesian3;
  model?: Model;
  loading?: boolean;
}

/** How long past its report a bus is carried on along its route (s), and the slowest speed that counts as moving. */
const CARRY_S = 120;
const MOVING_MPS = 1;
/** A report further behind the drawn bus than this (m) moves it back at once; a smaller gap, it waits. */
const BACK_M = 150;
/** A report this near its trip's path is drawn on the path (the GPS is a few tens of metres out); further off, it is a dot only. */
const SNAP_M = 100;

/**
 * Buses from live GPS (services/liveBuses.ts): a 3D bus near the camera, a ringed dot from further off, labelled
 * with the route number. Reports are a minute or more apart, so between them a bus that reported a speed is
 * carried on along its route at that speed, for at most CARRY_S. That part is an estimate. A bus off its path
 * only glides from one report to the next.
 */
export class LiveBusLayer {
  routes: LiveRoutes | undefined;
  private buses: LiveBus[] = [];
  private points: PointPrimitiveCollection | undefined;
  private labels: LabelCollection | undefined;
  private readonly drawn = new Map<string, Moving>();
  private poll = 0;
  private timer = 0;
  private abort: AbortController | undefined;
  private schedule: BusSchedule | undefined;
  private route: number | null = null;
  private line: BusRouteLine | undefined;
  private lineFor: string | null = null;
  private lastRender = 0;
  private lastDraw = 0;
  /** Buses whose number label has room on screen: not under a bar or card, nor on a nearer bus's label. */
  private roomy = new Set<string>();
  private lastDeclutter = 0;
  private declutterTimer = 0;
  private down: { x: number; y: number } | undefined;
  private readonly scratch = new Cartesian2();
  private readonly urls = new Map<string, Promise<string>>();
  private readonly listeners: [keyof HTMLElementEventMap, (e: PointerEvent) => void][];
  private readonly disposers: (() => void)[];

  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
    private readonly light: (model: Model) => void,
  ) {
    this.listeners = [
      ['pointerdown', (e) => (this.down = { x: e.clientX, y: e.clientY })],
      [
        'pointerup',
        (e) => {
          // A drag of the map is not a tap.
          if (!this.down || Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 6) return;
          const id = this.at(e);
          this.card(id, id !== null);
        },
      ],
      ['pointermove', (e) => e.pointerType !== 'touch' && !useCityStore.getState().livePinned && this.card(this.at(e), false)],
    ];
    for (const [type, fn] of this.listeners) widget.canvas.addEventListener(type, fn as EventListener);
    this.disposers = [
      widget.scene.postRender.addEventListener(() => {
        this.placeCard();
        this.declutterSoon();
      }),
      useCityStore.subscribe((s, prev) => s.liveRoute !== prev.liveRoute && this.showRoute()),
    ];
  }

  /** Polls while `active` (buses on, and the clock at the real time). */
  setState(active: boolean, schedule: BusSchedule | undefined, route: number | null) {
    this.schedule = schedule;
    this.route = route;
    if (!active) return this.stop();
    if (!this.poll) {
      this.poll = window.setInterval(() => void this.refresh(), POLL_MS);
      void loadLiveRoutes().then(
        (r) => {
          this.routes = r;
          this.sync();
        },
        () => undefined,
      );
      void this.refresh();
      this.tick();
    }
    this.sync();
  }

  /** The live buses recent enough to show. */
  fresh(): LiveBus[] {
    return this.buses.filter((b) => ageSeconds(b) <= STALE_S);
  }

  private async refresh() {
    if (document.hidden) return;
    this.abort?.abort();
    const abort = (this.abort = new AbortController());
    try {
      const { buses, status } = await fetchLive(abort.signal);
      if (abort.signal.aborted) return;
      this.buses = buses;
      useCityStore.setState({ liveStatus: status });
    } catch {
      if (abort.signal.aborted) return;
      useCityStore.setState({ liveStatus: { state: 'error' } });
    }
    this.sync();
  }

  /** Adds, removes and relabels buses after new reports, and starts their moves. */
  private sync() {
    if (this.widget.isDestroyed() || !this.poll) return;
    const { scene } = this.widget;
    this.points ??= scene.primitives.add(drawAfterPostProcess(new PointPrimitiveCollection())) as PointPrimitiveCollection;
    this.labels ??= scene.primitives.add(drawAfterPostProcess(new LabelCollection())) as LabelCollection;
    const fresh = this.fresh();
    const seen = new Set<string>();
    for (const bus of fresh) {
      seen.add(bus.id);
      let m = this.drawn.get(bus.id);
      if (!m) {
        const position = Cartesian3.fromDegrees(bus.lon, bus.lat);
        m = {
          bus,
          from: bus,
          to: bus,
          at: bus,
          started: 0,
          duration: 0,
          heading: CMath.toRadians(bus.bearing ?? 0),
          colour: OTHER,
          top: position,
          dot: this.points.add({ position, disableDepthTestDistance: SHOW_THROUGH }),
          label: this.labels.add({
            position,
            font: '700 12px "JetBrains Mono", ui-monospace, monospace',
            fillColor: Color.WHITE,
            style: LabelStyle.FILL,
            showBackground: true,
            backgroundColor: LIVE,
            backgroundPadding: new Cartesian2(5, 3),
            horizontalOrigin: HorizontalOrigin.CENTER,
            verticalOrigin: VerticalOrigin.BOTTOM,
            pixelOffset: new Cartesian2(0, -10),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            scaleByDistance: new NearFarScalar(400, 1, LABEL_RANGE, 0.8),
            translucencyByDistance: new NearFarScalar(LABEL_RANGE * 0.8, 1, LABEL_RANGE, 0),
          }),
        };
        this.drawn.set(bus.id, m);
      } else if (bus.seen > m.bus.seen) {
        this.move(m, bus);
      }
      if (!m.path) {
        m.path = this.routes?.path(bus);
        if (m.path) this.place(m);
      }
      const number = this.routes?.tag(bus) ?? bus.code;
      const city = this.schedule && liveRoute(bus, this.routes?.info(bus).code ?? bus.code, this.schedule);
      const colour = city === undefined ? OTHER : BUS_TYPE_COLORS[this.schedule!.routes[city].type];
      if (colour !== m.colour) this.dropModel(m);
      m.colour = colour;
      const age = ageSeconds(bus);
      m.label.text = `${number.startsWith('→') || number.startsWith('↔') ? '' : '● '}${number}${age > 90 ? ` · ${Math.round(age / 60)}m` : ''}`;
    }
    for (const [id, m] of this.drawn) {
      if (!seen.has(id)) this.remove(id, m);
    }
    useCityStore.setState({ liveBuses: fresh });
    this.showRoute();
    this.draw();
    scene.requestRender();
  }

  /** Starts the move from where the bus is drawn to its new report. */
  private move(m: Moving, bus: LiveBus) {
    const gap = bus.seen - m.bus.seen;
    m.bus = bus;
    if (m.path) this.place(m);
    if (m.reportAt !== undefined) {
      m.duration = 0;
      m.to = bus;
      return;
    }
    m.from = m.at;
    m.to = bus;
    m.started = performance.now();
    m.duration = Math.min(90, Math.max(5, gap)) * 1000;
    const straight = metresBetween(m.from, bus);
    // Far apart and off the path: a straight glide would cross blocks, so it simply appears there.
    if (straight > 400) m.duration = 0;
    if (straight > 8) m.heading = Math.atan2((bus.lon - m.from.lon) * Math.cos((bus.lat * Math.PI) / 180), bus.lat - m.from.lat);
    else if (bus.bearing !== undefined) m.heading = CMath.toRadians(bus.bearing);
  }

  /** Where the report falls on the trip's path, if it is on it. */
  private place(m: Moving) {
    const at = snap(m.path!, m.bus);
    m.reportAt = at.off < SNAP_M ? at.along : undefined;
    m.drawnAt ??= m.reportAt;
  }

  /** Moves a bus towards where its last report and speed put it now; returns the metres along its path. */
  private carry(m: Moving, seconds: number): number {
    const speed = m.bus.speed ?? 0;
    const length = m.path!.along[m.path!.along.length - 1];
    const ahead = speed >= MOVING_MPS ? speed * Math.min(CARRY_S, ageSeconds(m.bus)) : 0;
    const target = Math.min(length, m.reportAt! + ahead);
    const now = m.drawnAt ?? target;
    if (target < now - BACK_M) return (m.drawnAt = target);
    // Catches up smoothly, at up to twice the reported speed.
    return (m.drawnAt = now + Math.min(Math.max(0, target - now), Math.max(8, 2 * speed) * seconds));
  }

  /** Declutters at most every 150 ms while the map moves, and once more when it stops. */
  private declutterSoon() {
    window.clearTimeout(this.declutterTimer);
    if (!this.labels || this.widget.isDestroyed()) return;
    const now = performance.now();
    if (now - this.lastDeclutter > 150) this.declutter();
    else this.declutterTimer = window.setTimeout(() => this.declutter(), 160);
  }

  /** Shows a bus's label only where it is clear of the page's bars and cards and of nearer buses' labels. */
  private declutter() {
    if (!this.labels || this.widget.isDestroyed()) return;
    this.lastDeclutter = performance.now();
    const { scene, camera } = this.widget;
    const boxes = [...coverBoxes(scene.canvas)];
    const own: number[] = [];
    const height = scene.canvas.clientHeight;
    const width = scene.canvas.clientWidth;
    const chosen = useCityStore.getState().liveRoute;
    const order = [...this.drawn.entries()]
      .map(([id, m]) => ({ id, m, d: Cartesian3.distance(camera.positionWC, m.top) }))
      .filter((e) => e.d < LABEL_RANGE)
      .sort((a, b) => Number(b.id === chosen) - Number(a.id === chosen) || a.d - b.d);
    const roomy = new Set<string>();
    for (const { id, m, d } of order) {
      const s = scene.cartesianToCanvasCoordinates(m.top, this.scratch);
      if (!s) continue;
      const scale = d <= 400 ? 1 : 1 - 0.2 * Math.min(1, (d - 400) / (LABEL_RANGE - 400));
      const box = labelBox(s.x, s.y, m.label.text, scale, 10);
      // Whole labels only: one cut by the screen's edge reads as a stray code.
      if (box[0] < 0 || box[2] > width || box[1] < 0 || box[3] > height || !clear(boxes, ...box)) continue;
      boxes.push(...box);
      own.push(...box);
      roomy.add(id);
    }
    setLiveLabelBoxes(own);
    let changed = roomy.size !== this.roomy.size;
    for (const [id, m] of this.drawn) {
      const show = m.label.show ? roomy.has(id) : false;
      if (m.label.show !== show) changed = true;
      m.label.show = show;
      // A label that is now clear comes back at the next draw (which also knows whether its bus is faded).
      if (!m.label.show && roomy.has(id) && !this.roomy.has(id)) changed = true;
    }
    this.roomy = roomy;
    if (changed) {
      this.draw();
      scene.requestRender();
    }
  }

  /** Redraws often while a bus is moving and the camera is near, rarely otherwise. */
  private tick = () => {
    window.clearTimeout(this.timer);
    if (!this.poll || this.widget.isDestroyed()) return;
    const now = performance.now();
    const moving = [...this.drawn.values()].some((m) => now - m.started < m.duration || ((m.bus.speed ?? 0) >= MOVING_MPS && ageSeconds(m.bus) < CARRY_S));
    const near = this.widget.camera.positionCartographic.height < 3000;
    if (!document.hidden && this.widget.useDefaultRenderLoop) this.draw();
    this.timer = window.setTimeout(this.tick, pace(moving && near ? 50 : moving ? 300 : 1000));
  };

  private draw() {
    if (!this.points) return;
    const { scene, camera } = this.widget;
    const now = performance.now();
    const chosen = useCityStore.getState().liveRoute;
    const selected = this.route === null ? undefined : this.schedule?.routes[this.route].code;
    let changed = false;
    const seconds = Math.min(2, (now - this.lastDraw) / 1000);
    this.lastDraw = now;
    for (const [id, m] of this.drawn) {
      const t = m.duration ? Math.min(1, (now - m.started) / m.duration) : 1;
      let at: Spot;
      if (m.path && m.reportAt !== undefined) {
        const metres = this.carry(m, seconds);
        at = pointOn(m.path, metres);
        const front = pointOn(m.path, metres + AXLE_M);
        const back = pointOn(m.path, metres - AXLE_M);
        if (metresBetween(front, back) > 1) m.heading = Math.atan2((front.lon - back.lon) * Math.cos((at.lat * Math.PI) / 180), front.lat - back.lat);
      } else {
        at = { lon: m.from.lon + (m.to.lon - m.from.lon) * t, lat: m.from.lat + (m.to.lat - m.from.lat) * t };
      }
      changed ||= at.lon !== m.at.lon || at.lat !== m.at.lat;
      m.at = at;
      const ground = this.heightAt(at.lon, at.lat);
      const position = Cartesian3.fromDegrees(at.lon, at.lat, ground + 0.1);
      const distance = Cartesian3.distance(camera.positionWC, position);
      const faded = (selected !== undefined && (this.routes?.info(m.bus).code ?? m.bus.code) !== selected) || (chosen !== null && chosen !== id);
      // A bus that is off its path (or has none) stays a dot: its raw GPS point is often inside a building.
      const modelled = distance < MODEL_RANGE && !faded && m.reportAt !== undefined;
      if (modelled && !m.model && !m.loading) void this.addModel(m);
      if (m.model) {
        m.model.show = modelled;
        const dLat = (AXLE_M / 110_650) * Math.cos(m.heading);
        const dLon = (AXLE_M / 106_000) * Math.sin(m.heading);
        const pitch = Math.atan2(this.heightAt(at.lon + dLon, at.lat + dLat) - this.heightAt(at.lon - dLon, at.lat - dLat), 2 * AXLE_M);
        m.model.modelMatrix = Transforms.headingPitchRollToFixedFrame(position, new HeadingPitchRoll(m.heading - Math.PI / 2, pitch, 0));
        m.model.scale = Math.min(MAX_SCALE, Math.max(1, distance / TRUE_SIZE_WITHIN));
      }
      m.top = Cartesian3.fromDegrees(at.lon, at.lat, ground + 4);
      const colour = Color.fromCssColorString(m.colour);
      m.dot.position = m.top;
      m.dot.color = faded ? colour.withAlpha(0.3) : colour;
      m.dot.outlineColor = faded ? LIVE_RING.withAlpha(0.3) : LIVE_RING;
      m.dot.outlineWidth = 3;
      m.dot.pixelSize = faded ? 7 : 11;
      m.dot.show = !(m.model && modelled && distance < DOT_BEYOND);
      m.label.position = m.top;
      m.label.show = !faded && this.roomy.has(id);
    }
    if (changed || now - this.lastRender > 900) {
      this.lastRender = now;
      scene.requestRender();
    }
  }

  private async addModel(m: Moving) {
    m.loading = true;
    const colour = m.colour;
    try {
      let url = this.urls.get(colour);
      if (!url) this.urls.set(colour, (url = import('./busGeometry').then(async (g) => URL.createObjectURL(await g.buildBus(colour)))));
      const model = await Model.fromGltfAsync({ url: await url, upAxis: Axis.Z, forwardAxis: Axis.X, show: false, customShader: BUS_SHADER });
      if (this.widget.isDestroyed() || this.drawn.get(m.bus.id) !== m || m.colour !== colour) return void model.destroy();
      this.widget.scene.primitives.add(model);
      this.light(model);
      m.model = model;
      this.draw();
      this.widget.scene.requestRender();
    } catch (e) {
      console.warn('[vizag] bus model unavailable', e);
    } finally {
      m.loading = false;
    }
  }

  private dropModel(m: Moving) {
    if (m.model && !this.widget.isDestroyed()) this.widget.scene.primitives.remove(m.model);
    m.model = undefined;
  }

  private remove(id: string, m: Moving) {
    this.dropModel(m);
    this.points?.remove(m.dot);
    this.labels?.remove(m.label);
    this.drawn.delete(id);
    const s = useCityStore.getState();
    if (s.liveCard === id) useCityStore.setState({ liveCard: null, livePinned: false });
    if (s.liveRoute === id) useCityStore.setState({ liveRoute: null });
  }

  /** The chosen live bus's route and stops, from the feed's path. */
  private showRoute() {
    const id = useCityStore.getState().liveRoute;
    if (id === this.lineFor && (this.line || id === null)) return;
    this.line?.destroy();
    this.line = undefined;
    this.lineFor = id;
    const m = id ? this.drawn.get(id) : undefined;
    if (!m?.path || this.widget.isDestroyed()) return;
    this.line = new BusRouteLine(
      this.widget,
      { color: m.colour, paths: [m.path], stops: m.path.stops.map((s, i) => ({ lon: s.lon, lat: s.lat, name: s.name, number: i + 1 })) },
      this.heightAt,
    );
    this.draw();
  }

  private at(e: PointerEvent): string | null {
    const rect = this.widget.canvas.getBoundingClientRect();
    let best: string | null = null;
    let bestD = HIT_PX;
    for (const [id, m] of this.drawn) {
      const screen = SceneTransforms.worldToWindowCoordinates(this.widget.scene, m.top, this.scratch);
      if (!screen) continue;
      const d = Math.hypot(screen.x - (e.clientX - rect.left), screen.y - (e.clientY - rect.top));
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  private card(id: string | null, pinned: boolean) {
    const s = useCityStore.getState();
    if (s.liveCard !== id || s.livePinned !== pinned) useCityStore.setState({ liveCard: id, livePinned: pinned });
    this.widget.scene.requestRender();
  }

  private placeCard() {
    const el = liveCardAnchor.el;
    if (!el) return;
    const id = useCityStore.getState().liveCard;
    const m = id ? this.drawn.get(id) : undefined;
    const screen = m && SceneTransforms.worldToWindowCoordinates(this.widget.scene, m.top, this.scratch);
    if (!screen) {
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      return;
    }
    // Kept on screen: the card is up to 260 px wide.
    const x = Math.min(Math.max(screen.x, 134), this.widget.canvas.clientWidth - 134);
    el.style.transform = `translate3d(${x}px, ${screen.y - 30}px, 0)`;
    el.style.opacity = '1';
    el.style.visibility = 'visible';
  }

  private stop() {
    window.clearInterval(this.poll);
    window.clearTimeout(this.timer);
    window.clearTimeout(this.declutterTimer);
    setLiveLabelBoxes([]);
    this.roomy.clear();
    this.poll = 0;
    this.abort?.abort();
    this.buses = [];
    for (const [id, m] of this.drawn) this.remove(id, m);
    this.line?.destroy();
    this.line = undefined;
    this.lineFor = null;
    const s = useCityStore.getState();
    if (s.liveBuses.length || s.liveCard || s.liveRoute) useCityStore.setState({ liveBuses: [], liveCard: null, livePinned: false, liveRoute: null });
    if (s.liveStatus.state !== 'waiting') useCityStore.setState({ liveStatus: { state: 'waiting' } });
    if (this.widget.isDestroyed()) return;
    const { scene } = this.widget;
    if (this.points) scene.primitives.remove(this.points);
    if (this.labels) scene.primitives.remove(this.labels);
    this.points = this.labels = undefined;
    scene.requestRender();
  }

  destroy() {
    for (const [type, fn] of this.listeners) this.widget.canvas.removeEventListener(type, fn as EventListener);
    for (const dispose of this.disposers) dispose();
    this.stop();
  }
}
