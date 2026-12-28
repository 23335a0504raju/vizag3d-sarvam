import { pace } from './frameCost';
import { drawAfterPostProcess } from './overlayPass';
import { BUS_SHADER } from './busShader';
import {
  Axis,
  Cartesian3,
  Color,
  Cartesian2,
  Credit,
  HeadingPitchRange,
  HorizontalOrigin,
  LabelCollection,
  LabelStyle,
  NearFarScalar,
  HeadingPitchRoll,
  Math as CMath,
  Matrix4,
  Model,
  PerspectiveFrustum,
  PointPrimitiveCollection,
  SceneTransforms,
  Transforms,
  VerticalOrigin,
  type CesiumWidget,
  type Label,
  type PointPrimitive,
} from 'cesium';
import { AXLE_M, busClock, loadBuses, playbackSpeed, type BusPath, type BusSchedule } from '../services/buses';
import { replacedTrips, shortPlace } from '../services/liveBuses';
import { clear, coverBoxes, labelBox, liveLabelBoxes } from './labelRoom';
import { loadTimetable, type Timetable } from '../services/timetable';
import type { LonLat } from '../types';
import { busCardAnchor } from '../store/labelAnchor';
import { useCityStore } from '../store/useCityStore';
import { BUS_TYPE_COLORS } from './busColors';
import { setPointer } from './cursor';
import { BusRouteLine } from './busRouteLine';
import { BusStopsLayer } from './busStopsLayer';
import { LiveBusLayer } from './liveBusLayer';

/**
 * Buses on the map. Live GPS buses are drawn by liveBusLayer.ts and stand in for their timetable bus. While any is live the
 * others are drawn only when asked for (the store's timetableBuses) or on the picked route. Each is a dot coloured by service type; near the camera it is
 * also a 3D bus (busGeometry.ts), turned and tilted to the road, and close up the dot goes. Positions come from
 * the timetable (services/buses.ts), at the time of day in India shifted by the panel's offset.
 */
export const BUS_CREDIT = new Credit(
  'Buses: live GPS (unofficial) where ringed green, otherwise timetable positions. Data © reclaim.city, github.com/reclaimchennai/apsrtc (ODbL 1.0), from APSRTC Live Track; route numbers also from findmybus.live and the OSM wiki; paths © OpenStreetMap contributors; bus models are stylised',
);

/** Models are drawn within this distance of the camera (metres), the nearest first. */
const MODEL_RANGE = 1400;
const MAX_MODELS = 60;
/** Models are true size this close (m); further off they grow with distance, up to MAX_SCALE. */
const TRUE_SIZE_WITHIN = 220;
const MAX_SCALE = 2.2;
/** A modelled bus keeps its dot beyond this distance (m), where the model alone is easy to miss. */
const DOT_BEYOND = 320;
/** Buses closer than this (m) and going the same way are drawn one behind another. */
const QUEUE_GAP = 12;
/** The following camera: distance behind the bus (m), angle down, and how long it takes to swing into place. */
const FOLLOW_RANGE = 120;
const FOLLOW_PITCH = CMath.toRadians(-32);
const FOLLOW_IN_MS = 1400;
/** Width the route panel covers on desktop (px), so a followed bus sits in the middle of what's left. */
const PANEL_PX = 444;
/** Dots are drawn over terrain and buildings up to this distance: depth-testing them cuts them in half from high up. */
const SHOW_THROUGH = 40_000;
/** Route numbers are written over the buses within this distance of the camera (m), at most LABEL_MAX, nearest first. */
const LABEL_RANGE = 6000;
const LABEL_MAX = 45;
/** The bus model's height (m), busGeometry.ts. */
const BUS_HEIGHT_M = 3.2;
/** Half the bus's length (m), and the smallest target for the mouse (px) when it is only a dot. */
const HALF_LENGTH_M = 5.5;
const MIN_HIT_PX = 9;

/** Milliseconds between moves from high up: buses move more per second when time runs fast, so update more often. */
const tickFar = (speed: number) => (speed === 1 ? 300 : speed >= 60 ? 66 : speed >= 10 ? 100 : 150);
/** Parsed once: update() runs about 30 times a second for every bus on the road. */
const DOT_COLORS = BUS_TYPE_COLORS.map((c) => Color.fromCssColorString(c));
const FADED_COLORS = DOT_COLORS.map((c) => c.withAlpha(0.25));
const INK = Color.fromCssColorString('#0b1f33');
/** Timetable buses beside live ones: fainter and smaller, so an estimate is not taken for a real bus. */
const GUESS_COLORS = DOT_COLORS.map((c) => c.withAlpha(0.45));
/** Turned on, the map waits this long (ms) for live GPS before it falls back to the timetable's buses. */
const LIVE_WAIT_MS = 6000;
const FADED_OUTLINE = Color.WHITE.withAlpha(0.3);

export interface BusId {
  bus: number;
}

/** A bus as drawn in the last update, for hovering. */
interface Placed {
  trip: number;
  /** Middle of the bus at road level. */
  position: Cartesian3;
  lon: number;
  lat: number;
  height: number;
  /** How much larger than life the model is drawn (1 when only a dot shows). */
  scale: number;
  distance: number;
}

interface Spot {
  lon: number;
  lat: number;
  /** Ground height, ellipsoidal metres. */
  height: number;
  /** Radians clockwise from north. */
  heading: number;
  pitch: number;
  position: Cartesian3;
}

export class BusLayer {
  private schedule: BusSchedule | undefined;
  private timetable: Timetable | undefined;
  private readonly live: LiveBusLayer;
  /** Timetable trips that live buses stand in for, worked out once a second. */
  private replaced = { at: 0, trips: new Set<number>() };
  private on = false;
  /** When the buses were turned on or the clock came back to the present. */
  private presentSince = 0;
  private offset = 0;
  private route: number | null = null;
  private trip: number | null = null;
  private path: BusPath | null = null;
  private stop: number | null = null;
  private stops: BusStopsLayer | undefined;
  private follow = false;
  /** Heading of the following camera, and where it swung in from. */
  private chase: { heading: number; started: number; from: Cartesian3; direction: Cartesian3; up: Cartesian3 } | undefined;
  private line: BusRouteLine | undefined;
  private drawn = '';
  private timer = 0;
  private raf = 0;
  private readonly stopFollowing: () => void;
  private points: PointPrimitiveCollection | undefined;
  private readonly dots = new Map<number, PointPrimitive>();
  private labels: LabelCollection | undefined;
  private readonly numbers = new Map<number, Label>();
  /** Buses drawn in the last update, the pointer over the map (mouse only), and the bus under it. */
  private placed: Placed[] = [];
  private pointer: Cartesian2 | undefined;
  private hovered: number | null = null;
  private moveRaf = 0;
  private readonly scratch = new Cartesian2();
  private readonly onPointerMove: (e: PointerEvent) => void;
  private readonly onPointerLeave: () => void;
  private readonly removePostRender: () => void;
  private readonly models = new Map<number, { model: Model; type: number }>();
  /** Hidden models waiting to stand for another trip, by service type. */
  private readonly spare: Model[][] = BUS_TYPE_COLORS.map(() => []);
  private readonly loading = BUS_TYPE_COLORS.map(() => 0);
  private readonly urls: Promise<string>[] = [];

  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
    private readonly light: (model: Model) => void,
    onFollowEnd: () => void,
    private readonly onHover: (trip: number | null) => void,
  ) {
    this.live = new LiveBusLayer(widget, heightAt, light);
    // Taking hold of the map lets go of the bus.
    this.stopFollowing = () => this.follow && onFollowEnd();
    widget.canvas.addEventListener('pointerdown', this.stopFollowing);
    widget.canvas.addEventListener('wheel', this.stopFollowing, { passive: true });
    widget.container.addEventListener('wheel', this.stopFollowing, { passive: true, capture: true });
    this.followEnded = onFollowEnd;

    // Hovering a bus shows its card (BusHoverCard). Hit-tested in screen space against the buses drawn: scene.pick
    // would re-render the whole scene into a pick buffer on every mouse move.
    this.onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const rect = widget.canvas.getBoundingClientRect();
      this.pointer = new Cartesian2(e.clientX - rect.left, e.clientY - rect.top);
      this.moveRaf ||= requestAnimationFrame(() => {
        this.moveRaf = 0;
        this.hitTest();
      });
    };
    this.onPointerLeave = () => {
      this.pointer = undefined;
      this.hitTest();
    };
    widget.canvas.addEventListener('pointermove', this.onPointerMove);
    widget.canvas.addEventListener('pointerleave', this.onPointerLeave);
    // The card follows the bus as the camera moves.
    this.removePostRender = widget.scene.postRender.addEventListener(() => this.placeCard());
  }

  /** The bus under the pointer, if any: the nearest whose drawn size (model or dot) covers it. */
  private hitTest() {
    let best: number | null = null;
    if (this.pointer && this.on) {
      const { scene } = this.widget;
      const camera = scene.camera;
      const frustum = camera.frustum as PerspectiveFrustum;
      // Pixels per metre at 1 m from the camera.
      const pxPerM = scene.canvas.clientHeight / (2 * Math.tan((frustum.fovy ?? 1) / 2));
      let bestD = Infinity;
      for (const bus of this.placed) {
        const lifted = Cartesian3.fromDegrees(bus.lon, bus.lat, bus.height + (BUS_HEIGHT_M * bus.scale) / 2);
        const screen = SceneTransforms.worldToWindowCoordinates(scene, lifted, this.scratch);
        if (!screen) continue;
        const radius = Math.max(MIN_HIT_PX, (HALF_LENGTH_M * bus.scale * pxPerM) / Math.max(1, bus.distance));
        const d = Math.hypot(screen.x - this.pointer.x, screen.y - this.pointer.y);
        if (d <= radius && d / radius < bestD) {
          bestD = d / radius;
          best = bus.trip;
        }
      }
    }
    setPointer(this.widget.canvas, 'bus', best !== null);
    if (best !== this.hovered) {
      this.hovered = best;
      this.onHover(best);
    }
    this.placeCard();
  }

  /** Puts the hovered bus's card just above the bus. */
  private placeCard() {
    const el = busCardAnchor.el;
    if (!el) return;
    const bus = this.hovered === null ? undefined : this.placed.find((b) => b.trip === this.hovered);
    const top = bus && Cartesian3.fromDegrees(bus.lon, bus.lat, bus.height + BUS_HEIGHT_M * bus.scale + 1);
    const screen = top && SceneTransforms.worldToWindowCoordinates(this.widget.scene, top, this.scratch);
    if (!screen) {
      el.style.opacity = '0';
      return;
    }
    el.style.transform = `translate3d(${screen.x}px, ${screen.y - 12}px, 0)`;
    el.style.opacity = '1';
  }

  private readonly followEnded: () => void;

  async setState(next: { on: boolean; offset: number; route: number | null; trip: number | null; path: BusPath | null; stop: number | null; follow: boolean }) {
    const toggled = next.on !== this.on;
    if (toggled || (next.offset === 0 && this.offset !== 0)) this.presentSince = performance.now();
    ({ on: this.on, offset: this.offset, route: this.route, trip: this.trip, path: this.path, stop: this.stop, follow: this.follow } = next);
    if (!this.follow) this.chase = undefined;
    if (toggled) {
      if (this.on) this.widget.creditDisplay.addStaticCredit(BUS_CREDIT);
      else this.widget.creditDisplay.removeStaticCredit(BUS_CREDIT);
    }
    if (!this.on) return this.clear();
    this.schedule = await loadBuses();
    // Only sharpens which timetable bus a live one replaces, so nothing waits for it.
    if (!this.timetable) void loadTimetable().then((t) => (this.timetable = t), () => undefined);
    if (this.widget.isDestroyed() || !this.on) return;
    // Live positions belong to the present: none with the clock moved or running fast.
    this.live.setState(this.offset === 0 && playbackSpeed() === 1, this.schedule, this.focus());
    this.replaced.at = 0;
    this.stops ??= new BusStopsLayer(this.widget, this.schedule.places(), this.heightAt);
    // With a route on the map its own numbered stops stand for the rest.
    this.stops.show(this.path === null, this.stop);
    this.showRoute();
    this.tick();
  }

  /** The route whose buses stand out (the others fade): the selected one, else the one whose A -> B stretch is drawn. */
  private focus(): number | null {
    return this.route ?? (this.path?.span ? this.path.route : null);
  }

  /** The points of the drawn route, for framing it (only its stretch from A to B when it has one). */
  async routePoints(path: BusPath): Promise<LonLat[]> {
    const schedule = await loadBuses();
    return this.pathsOf(schedule, path).flatMap((s) => Array.from(s.lon, (lon, i) => ({ lon, lat: s.lat[i] })));
  }

  private pathsOf(schedule: BusSchedule, path: BusPath) {
    if (path.span) return [schedule.cut(path.shapes[0], path.span.fromM, path.span.toM)];
    return path.shapes.map((i) => schedule.shapes[i]);
  }

  /** Moves the buses, then sleeps: often when close (smooth motion), rarely from high up. */
  private tick = () => {
    window.clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    if (!this.on || this.widget.isDestroyed()) return;
    const height = this.widget.camera.positionCartographic.height;
    if (!document.hidden && this.widget.useDefaultRenderLoop) this.update();
    // Every frame while the camera rides with a bus.
    if (this.follow) this.raf = requestAnimationFrame(this.tick);
    // Close in, about as often as a bus takes to cross half a pixel: 30 a second near the street, 6 from 3 km up.
    else this.timer = window.setTimeout(this.tick, pace(height < 3000 ? Math.max(33, Math.min(170, (height * 0.06) / playbackSpeed())) : tickFar(playbackSpeed())));
  };

  private update() {
    const schedule = this.schedule!;
    const { scene, camera } = this.widget;
    const minute = busClock(this.offset);
    this.points ??= scene.primitives.add(drawAfterPostProcess(new PointPrimitiveCollection())) as PointPrimitiveCollection;

    const seen = new Set<number>();
    const near: (Spot & { trip: number; distance: number; type: number })[] = [];
    const placed: Placed[] = [];
    /** Places already taken by nearby buses, so that buses waiting at the same spot stand in a queue. */
    const taken: Spot[] = [];
    const running = schedule.running(minute);
    if (performance.now() - this.replaced.at > 1000) {
      this.replaced = { at: performance.now(), trips: replacedTrips(this.live.fresh(), this.live.routes, running, minute, schedule, this.timetable) };
    }
    // While live GPS is up the timetable's buses stay off the map unless asked for, or their route is picked.
    const present = this.offset === 0 && playbackSpeed() === 1;
    const liveUp = present && this.live.fresh().length > 0;
    const waiting = present && useCityStore.getState().liveStatus.state === 'waiting' && performance.now() - this.presentSince < LIVE_WAIT_MS;
    const liveOnly = (liveUp || waiting) && !useCityStore.getState().timetableBuses;
    for (const trip of running) {
      // The bus the person picked stays, so that its panel and the camera keep their subject.
      if (this.replaced.trips.has(trip) && trip !== this.trip) continue;
      const at = schedule.progress(trip, minute)!;
      const route = schedule.patterns[schedule.trips[trip].pattern].route;
      const type = schedule.routes[route].type;
      const chosen = trip === this.trip;
      const focus = this.focus();
      const faded = focus !== null && route !== focus;
      if (liveOnly && !chosen && (focus === null || faded)) continue;
      seen.add(trip);

      let spot = this.spot(at.shape, at.metres);
      if (chosen && this.follow) this.ride(spot);
      let distance = Cartesian3.distance(camera.positionWC, spot.position);
      const modelled = distance < MODEL_RANGE && !faded;
      if (modelled) {
        // The followed bus keeps its true place; the others queue round it.
        const free = chosen && this.follow ? spot : this.freeSpot(at.shape, at.metres, spot, taken);
        if (free) {
          spot = free;
          distance = Cartesian3.distance(camera.positionWC, spot.position);
          taken.push(spot);
          near.push({ ...spot, trip, distance, type });
        }
      }

      let dot = this.dots.get(trip);
      if (!dot) {
        dot = this.points.add({ id: { bus: trip } satisfies BusId, position: spot.position, disableDepthTestDistance: SHOW_THROUGH });
        this.dots.set(trip, dot);
      }
      // Lifted clear of the roof, so the selected bus's marker doesn't cover it.
      dot.position = Cartesian3.fromDegrees(spot.lon, spot.lat, spot.height + (chosen ? 9 : 4));
      dot.color = faded ? FADED_COLORS[type] : liveUp && !chosen ? GUESS_COLORS[type] : DOT_COLORS[type];
      dot.pixelSize = chosen ? 15 : faded ? 6 : liveUp ? 7 : 9;
      dot.outlineColor = chosen ? INK : faded ? FADED_OUTLINE : Color.WHITE;
      dot.outlineWidth = chosen ? 3 : 1.5;
      // The camera riding with a bus needs no marker on it.
      dot.show = !(chosen && this.follow);
      if (!faded) {
        const scale = modelled ? Math.min(MAX_SCALE, Math.max(1, distance / TRUE_SIZE_WITHIN)) : 1;
        placed.push({ trip, position: spot.position, lon: spot.lon, lat: spot.lat, height: spot.height, scale, distance });
      }
    }
    this.placed = placed;
    this.updateNumbers(placed);
    for (const [trip, dot] of this.dots) {
      if (seen.has(trip)) continue;
      this.points.remove(dot);
      this.dots.delete(trip);
    }

    // The followed bus has left the map: move on to its next stretch inside it, or let go.
    if (this.follow && (this.trip === null || !seen.has(this.trip))) this.followEnded();

    near.sort((a, b) => a.distance - b.distance);
    const modelled = new Set<number>();
    for (const bus of near.slice(0, MAX_MODELS)) {
      const model = this.modelFor(bus.trip, bus.type);
      if (!model) continue;
      modelled.add(bus.trip);
      model.modelMatrix = Transforms.headingPitchRollToFixedFrame(bus.position, new HeadingPitchRoll(bus.heading - Math.PI / 2, bus.pitch, 0));
      // A little larger than life further off, so a bus doesn't shrink to a few pixels.
      model.scale = Math.min(MAX_SCALE, Math.max(1, bus.distance / TRUE_SIZE_WITHIN));
      model.show = true;
      // Close up the model is enough; the selected bus keeps its marker.
      if (bus.distance < DOT_BEYOND && bus.trip !== this.trip) this.dots.get(bus.trip)!.show = false;
    }
    for (const [trip, used] of this.models) {
      if (modelled.has(trip)) continue;
      used.model.show = false;
      this.spare[used.type].push(used.model);
      this.models.delete(trip);
    }
    // A bus can drive out from under a still mouse, or into it.
    if (this.pointer || this.hovered !== null) this.hitTest();
    scene.requestRender();
  }

  /** Route numbers over the nearest buses (not the one the camera rides with). */
  private lastRoom = 0;
  private readonly roomScratch = new Cartesian2();

  /** What a timetable bus's label says: the number on the bus where known ("28A"), else where it is going. */
  private labelText(trip: number): string {
    const schedule = this.schedule!;
    const pattern = schedule.patterns[schedule.trips[trip].pattern];
    const route = schedule.routes[pattern.route];
    return route.osmRef || `→ ${shortPlace(pattern.destination)}`;
  }

  private updateNumbers(placed: Placed[]) {
    const schedule = this.schedule!;
    this.labels ??= this.widget.scene.primitives.add(drawAfterPostProcess(new LabelCollection())) as LabelCollection;
    const chosen = placed
      .filter((b) => b.distance < LABEL_RANGE && !(b.trip === this.trip && this.follow))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, LABEL_MAX);
    const keep = new Set<number>();
    for (const bus of chosen) {
      keep.add(bus.trip);
      const route = schedule.routes[schedule.patterns[schedule.trips[bus.trip].pattern].route];
      let label = this.numbers.get(bus.trip);
      if (!label) {
        label = this.labels.add({
          position: bus.position,
          text: this.labelText(bus.trip),
          font: '700 12px "JetBrains Mono", ui-monospace, monospace',
          fillColor: Color.WHITE,
          style: LabelStyle.FILL,
          showBackground: true,
          backgroundColor: DOT_COLORS[route.type],
          backgroundPadding: new Cartesian2(5, 3),
          horizontalOrigin: HorizontalOrigin.CENTER,
          verticalOrigin: VerticalOrigin.BOTTOM,
          pixelOffset: new Cartesian2(0, -6),
          show: false,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          scaleByDistance: new NearFarScalar(400, 1, LABEL_RANGE, 0.8),
          translucencyByDistance: new NearFarScalar(LABEL_RANGE * 0.8, 1, LABEL_RANGE, 0),
        });
        this.numbers.set(bus.trip, label);
      }
      label.position = Cartesian3.fromDegrees(bus.lon, bus.lat, bus.height + BUS_HEIGHT_M * bus.scale + 0.5);
    }
    // Every 150 ms at most: a label shows only clear of the bars and cards, the live buses' labels and nearer buses' labels.
    const now = performance.now();
    if (now - this.lastRoom > 150 || keep.size !== this.numbers.size) {
      this.lastRoom = now;
      const { scene } = this.widget;
      const boxes = [...coverBoxes(scene.canvas), ...liveLabelBoxes];
      const width = scene.canvas.clientWidth;
      const height = scene.canvas.clientHeight;
      for (const bus of chosen) {
        const label = this.numbers.get(bus.trip)!;
        const s = scene.cartesianToCanvasCoordinates(label.position, this.roomScratch);
        let show = false;
        if (s) {
          const scale = bus.distance <= 400 ? 1 : 1 - 0.2 * Math.min(1, (bus.distance - 400) / (LABEL_RANGE - 400));
          const box = labelBox(s.x, s.y, label.text, scale, 6);
          show = box[0] >= 0 && box[2] <= width && box[1] >= 0 && box[3] <= height && clear(boxes, ...box);
          if (show) boxes.push(...box);
        }
        label.show = show;
      }
    }
    for (const [trip, label] of this.numbers) {
      if (keep.has(trip)) continue;
      this.labels.remove(label);
      this.numbers.delete(trip);
    }
  }

  /** Keeps the camera behind and above the followed bus, swinging in gently and turning after it. */
  private ride(spot: Spot) {
    const { camera, scene } = this.widget;
    this.chase ??= {
      heading: spot.heading,
      started: performance.now(),
      from: Cartesian3.clone(camera.positionWC),
      direction: Cartesian3.clone(camera.directionWC),
      up: Cartesian3.clone(camera.upWC),
    };
    const chase = this.chase;
    chase.heading += CMath.negativePiToPi(spot.heading - chase.heading) * 0.04;
    camera.cancelFlight();
    camera.lookAt(spot.position, new HeadingPitchRange(chase.heading, FOLLOW_PITCH, FOLLOW_RANGE));
    camera.lookAtTransform(Matrix4.IDENTITY);
    const width = scene.canvas.clientWidth;
    if (window.matchMedia('(min-width: 768px)').matches && camera.frustum instanceof PerspectiveFrustum) {
      camera.moveRight((PANEL_PX / 2) * ((2 * FOLLOW_RANGE * Math.tan(camera.frustum.fov! / 2)) / width));
    }
    const t = Math.min(1, (performance.now() - chase.started) / FOLLOW_IN_MS);
    if (t >= 1) return;
    const e = t * t * (3 - 2 * t);
    const mix = (a: Cartesian3, b: Cartesian3) => Cartesian3.lerp(a, b, e, new Cartesian3());
    camera.setView({
      destination: mix(chase.from, camera.positionWC),
      orientation: {
        direction: Cartesian3.normalize(mix(chase.direction, camera.directionWC), new Cartesian3()),
        up: Cartesian3.normalize(mix(chase.up, camera.upWC), new Cartesian3()),
      },
    });
  }

  /** Position, heading and slope of a bus at a distance along its path. */
  private spot(shape: number, metres: number): Spot {
    const { lon, lat, heading, front, back } = this.schedule!.pose(shape, metres);
    const ahead = this.heightAt(front.lon, front.lat);
    const behind = this.heightAt(back.lon, back.lat);
    const height = (ahead + behind) / 2;
    return {
      lon,
      lat,
      height,
      heading,
      pitch: Math.atan2(ahead - behind, 2 * AXLE_M),
      position: Cartesian3.fromDegrees(lon, lat, height + 0.1),
    };
  }

  /** The bus's own spot, or one just behind or ahead if another bus going the same way is standing there. */
  private freeSpot(shape: number, metres: number, own: Spot, taken: Spot[]): Spot | undefined {
    const length = this.schedule!.shapes[shape].along.at(-1)!;
    const blocked = (s: Spot) =>
      taken.some((o) => Math.cos(o.heading - s.heading) > 0.5 && Cartesian3.distanceSquared(o.position, s.position) < QUEUE_GAP ** 2);
    if (!blocked(own)) return own;
    for (let i = 1; i <= 4; i++) {
      for (const at of [metres - i * (QUEUE_GAP + 0.5), metres + i * (QUEUE_GAP + 0.5)]) {
        if (at < 0 || at > length) continue;
        const spot = this.spot(shape, at);
        if (!blocked(spot)) return spot;
      }
    }
    return undefined; // too crowded: this one stays a dot
  }

  /** The model standing for a trip: its own, a spare one of its colour, or a new one (ready in a moment). */
  private modelFor(trip: number, type: number): Model | undefined {
    const used = this.models.get(trip);
    if (used) return used.model;
    const model = this.spare[type].pop();
    if (model) {
      model.id = { bus: trip } satisfies BusId;
      this.models.set(trip, { model, type });
      return model;
    }
    if (this.loading[type] < 4) void this.load(type);
    return undefined;
  }

  private async load(type: number) {
    this.loading[type]++;
    try {
      this.urls[type] ??= import('./busGeometry').then(async (m) => URL.createObjectURL(await m.buildBus(BUS_TYPE_COLORS[type])));
      const model = await Model.fromGltfAsync({
        url: await this.urls[type],
        upAxis: Axis.Z,
        forwardAxis: Axis.X,
        show: false,
        customShader: BUS_SHADER,
      });
      if (this.widget.isDestroyed() || !this.on) return model.destroy();
      this.widget.scene.primitives.add(model);
      this.light(model);
      this.spare[type].push(model);
    } catch (e) {
      console.warn('[vizag] bus model unavailable', e);
    } finally {
      this.loading[type]--;
    }
  }

  /** The selected direction of the selected route, drawn on the ground (busRouteLine.ts). */
  private showRoute() {
    const key = this.path?.key ?? '';
    if (key === this.drawn) return;
    this.clearRoute();
    this.drawn = key;
    if (!this.path || !this.schedule) return;
    const schedule = this.schedule;
    this.line = new BusRouteLine(
      this.widget,
      {
        color: BUS_TYPE_COLORS[schedule.routes[this.path.route].type],
        paths: this.pathsOf(schedule, this.path),
        inward: Boolean(this.path.span),
        stops: this.path.stops.map((s) => ({ ...s, place: schedule.placeOf(s)?.id })),
      },
      this.heightAt,
    );
  }

  private clearRoute() {
    this.drawn = '';
    this.line?.destroy();
    this.line = undefined;
  }

  private clear() {
    this.live.setState(false, this.schedule, null);
    window.clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    this.clearRoute();
    if (this.widget.isDestroyed()) return;
    this.stops?.destroy();
    this.stops = undefined;
    const { scene } = this.widget;
    if (this.points) scene.primitives.remove(this.points);
    this.points = undefined;
    this.dots.clear();
    if (this.labels) scene.primitives.remove(this.labels);
    this.labels = undefined;
    this.numbers.clear();
    this.placed = [];
    this.hitTest();
    for (const { model } of this.models.values()) scene.primitives.remove(model);
    this.models.clear();
    for (const list of this.spare) for (const model of list.splice(0)) scene.primitives.remove(model);
    scene.requestRender();
  }

  destroy() {
    this.on = false;
    this.widget.canvas.removeEventListener('pointerdown', this.stopFollowing);
    this.widget.canvas.removeEventListener('wheel', this.stopFollowing);
    this.widget.container.removeEventListener('wheel', this.stopFollowing, { capture: true });
    this.widget.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.widget.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    cancelAnimationFrame(this.moveRaf);
    this.removePostRender();
    this.clear();
    this.live.destroy();
  }
}
