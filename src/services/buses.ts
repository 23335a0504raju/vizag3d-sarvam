import { fetchData } from '../utils/fetchWithTimeout';
/**
 * Scheduled city buses (public/data/buses, built by scripts/data/build_buses.py from reclaim.city's APSRTC
 * feed, ODbL). Positions are worked out from the timetable: there is no GPS here. The paths are already snapped to
 * OpenStreetMap roads and moved into the left-hand lane (scripts/data/match_roads.py). No Cesium, so the panel
 * and the 3D layer can both use it.
 */
const URL = `${import.meta.env.BASE_URL}data/buses/vizag-buses.json`;

interface BusDoc {
  types: string[];
  stops: [number, number, string][];
  routes: [string, number, string, string][];
  shapes: number[][];
  patterns: [number, number, string, number, [number, number][]][];
  trips: [number, number, number[], number][];
}

export interface BusStop {
  lon: number;
  lat: number;
  name: string;
}
/** The stop points that share a name and stand together (often the two sides of a road), shown as one. */
export interface StopPlace extends BusStop {
  id: number;
}
/** Same-named stop points closer than this are one place (m). */
const SAME_STOP_M = 150;
export interface BusRoute {
  name: string;
  /** Index into `types`: City Ordinary, Metro Express, Metro Luxury. */
  type: number;
  /**
   * The number on the bus ("28A"; "68K/28K" where it carries two), '' where no open source has one. Written by
   * scripts/data/apply_route_numbers.py from findmybus.live and the OpenStreetMap wiki, by APSRTC code and route name
   * (56 of 221 routes). The field keeps its old name; it was once guessed from OSM routes on the same path.
   */
  osmRef: string;
  /** APSRTC's route code, as the timetable feed gives it. */
  code: string;
}
interface Shape {
  lon: Float64Array;
  lat: Float64Array;
  /** Metres from the start to each point. */
  along: Float64Array;
}
/** The stretch of a trip inside the map: its path, destination and the points (stops, map edge) it passes. */
interface Pattern {
  route: number;
  shape: number;
  destination: string;
  /** The trip comes in from outside the map / carries on beyond it. */
  enters: boolean;
  leaves: boolean;
  points: [metres: number, stop: number][];
}
interface Trip {
  pattern: number;
  /** Minutes after midnight IST. */
  start: number;
  /** Minutes after `start` at each of the pattern's points. */
  offsets: number[];
  /** Which of the route's timetable trips this is (services/timetable.ts). */
  timetable: number;
}
/** What the map shows of a selected route: one direction's paths and stops. */
export interface BusPath {
  /** Changes when the drawing should. */
  key: string;
  route: number;
  shapes: number[];
  stops: (BusStop & { number: number })[];
  /** Only this stretch of the first shape is drawn and framed (metres along it): a trip from A to B (abBuses.ts). */
  span?: { fromM: number; toM: number };
}
/** The study area (scripts/data/build_buses.py). */
export const inMap = ({ lon, lat }: { lon: number; lat: number }) => lon >= 83.15 && lon <= 83.45 && lat >= 17.6 && lat <= 17.93;

export interface BusPosition {
  lon: number;
  lat: number;
  /** Radians clockwise from north. */
  heading: number;
  /** Index of the next point of the pattern. */
  next: number;
}

const M_LAT = 110_650;
const M_LON = 111_320 * Math.cos((17.73 * Math.PI) / 180);
/** Half the distance between the road points that set a bus's heading and slope (about its wheelbase), metres. */
export const AXLE_M = 3.2;

/** How long a bus stands at a stop before moving on, minutes. Not in the feed. */
export const DWELL_MIN = 0.3;

/** How long a bus takes to pull away from a stop or brake into one, minutes (invented, about 10 s). */
export const BRAKE_MIN = 0.17;

/**
 * Distance covered (0..1) after a share `u` (0..1) of a stretch's running time, speeding up over the first share `a`
 * and slowing over the last share `b` (constant acceleration, a trapezoid of speed); a = b = 0 is a constant speed.
 */
export function eased(u: number, a: number, b: number): number {
  const v = 1 / (1 - a / 2 - b / 2);
  if (a > 0 && u < a) return (v * u * u) / (2 * a);
  if (b > 0 && u > 1 - b) return 1 - (v * (1 - u) * (1 - u)) / (2 * b);
  return v * (u - a / 2);
}

export const metresBetween = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) =>
  Math.hypot((a.lon - b.lon) * M_LON, (a.lat - b.lat) * M_LAT);

export class BusSchedule {
  readonly types: string[];
  readonly stops: BusStop[];
  readonly routes: BusRoute[];
  readonly shapes: Shape[];
  readonly patterns: Pattern[];
  readonly trips: Trip[];
  private stopIndex: string[] | undefined;
  private stopPlaces: StopPlace[] | undefined;
  private perDay: number[] | undefined;

  constructor(doc: BusDoc) {
    this.types = doc.types;
    this.stops = doc.stops.map(([x, y, name]) => ({ lon: x / 1e5, lat: y / 1e5, name }));
    this.routes = doc.routes.map(([name, type, osmRef, code]) => ({ name, type, osmRef, code }));
    this.shapes = doc.shapes.map((flat) => {
      const n = flat.length / 2;
      const s: Shape = { lon: new Float64Array(n), lat: new Float64Array(n), along: new Float64Array(n) };
      let x = 0;
      let y = 0;
      for (let i = 0; i < n; i++) {
        x += flat[2 * i];
        y += flat[2 * i + 1];
        s.lon[i] = x / 1e5;
        s.lat[i] = y / 1e5;
        if (i) s.along[i] = s.along[i - 1] + Math.hypot((s.lon[i] - s.lon[i - 1]) * M_LON, (s.lat[i] - s.lat[i - 1]) * M_LAT);
      }
      return s;
    });
    this.patterns = doc.patterns.map(([route, shape, destination, flags, points]) => ({
      route, shape, destination, enters: Boolean(flags & 1), leaves: Boolean(flags & 2), points,
    }));
    this.trips = doc.trips.map(([pattern, start, offsets, timetable]) => ({ pattern, start, offsets, timetable }));
  }

  /** Minutes since the trip's leg began, or undefined if it isn't on the road at `minute`. */
  private elapsed(trip: Trip, minute: number): number | undefined {
    const e = (((minute - trip.start) % 1440) + 1440) % 1440;
    return e <= trip.offsets[trip.offsets.length - 1] ? e : undefined;
  }

  /** Indices of the trips on the road at a time of day. */
  running(minute: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.trips.length; i++) if (this.elapsed(this.trips[i], minute) !== undefined) out.push(i);
    return out;
  }

  /** Where a trip is along its path (metres) and the index of the next point, or undefined if off the road. */
  progress(index: number, minute: number): { metres: number; next: number; shape: number } | undefined {
    const trip = this.trips[index];
    const e = trip && this.elapsed(trip, minute);
    if (trip === undefined || e === undefined) return undefined;
    const { points, shape } = this.patterns[trip.pattern];
    let next = 1;
    while (next < points.length - 1 && trip.offsets[next] < e) next++;
    const t0 = trip.offsets[next - 1];
    const span = trip.offsets[next] - t0;
    // A short wait at a stop (invented: the feed gives one time per stop), when the stretch is long enough.
    const dwell = points[next - 1][1] >= 0 && span > 3 * DWELL_MIN ? DWELL_MIN : 0;
    const run = Math.max(1e-6, span - dwell);
    const u = Math.min(1, Math.max(0, (e - t0 - dwell) / run));
    // Brake into a stop and pull away from one instead of changing speed at once (invented: the feed has no speeds).
    const f = eased(u, points[next - 1][1] >= 0 ? Math.min(0.25, BRAKE_MIN / run) : 0, points[next][1] >= 0 ? Math.min(0.25, BRAKE_MIN / run) : 0);
    return { metres: points[next - 1][0] + (points[next][0] - points[next - 1][0]) * f, next, shape };
  }

  /** The point a given distance along a path (held at its ends). */
  pointAt(shape: number, metres: number): { lon: number; lat: number } {
    const s = this.shapes[shape];
    let lo = 0;
    let hi = s.along.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (s.along[mid] <= metres) lo = mid;
      else hi = mid;
    }
    const g = Math.min(1, Math.max(0, (metres - s.along[lo]) / Math.max(1e-6, s.along[hi] - s.along[lo])));
    return { lon: s.lon[lo] + (s.lon[hi] - s.lon[lo]) * g, lat: s.lat[lo] + (s.lat[hi] - s.lat[lo]) * g };
  }

  /** The stretch of a path between two distances along it, cut where they fall (for drawing part of a route). */
  cut(shape: number, fromM: number, toM: number): { lon: Float64Array; lat: Float64Array; along: Float64Array } {
    const s = this.shapes[shape];
    const lon = [this.pointAt(shape, fromM).lon];
    const lat = [this.pointAt(shape, fromM).lat];
    const along = [0];
    for (let i = 0; i < s.along.length; i++) {
      if (s.along[i] <= fromM || s.along[i] >= toM) continue;
      lon.push(s.lon[i]);
      lat.push(s.lat[i]);
      along.push(s.along[i] - fromM);
    }
    const end = this.pointAt(shape, toM);
    lon.push(end.lon);
    lat.push(end.lat);
    along.push(Math.max(along[along.length - 1] + 1e-3, toM - fromM));
    return { lon: Float64Array.from(lon), lat: Float64Array.from(lat), along: Float64Array.from(along) };
  }

  /**
   * How a bus stands at a distance along its path: its middle, and the road points under its front and back.
   * The heading runs from back to front, so a bus turns gradually round a corner.
   */
  pose(shape: number, metres: number) {
    const length = this.shapes[shape].along[this.shapes[shape].along.length - 1];
    const middle = Math.min(Math.max(metres, AXLE_M), Math.max(AXLE_M, length - AXLE_M));
    const front = this.pointAt(shape, middle + AXLE_M);
    const back = this.pointAt(shape, middle - AXLE_M);
    const at = this.pointAt(shape, metres);
    const heading = Math.atan2((front.lon - back.lon) * M_LON, (front.lat - back.lat) * M_LAT);
    return { lon: at.lon, lat: at.lat, heading, front, back };
  }

  position(index: number, minute: number): BusPosition | undefined {
    const at = this.progress(index, minute);
    if (!at) return undefined;
    const { lon, lat, heading } = this.pose(at.shape, at.metres);
    return { lon, lat, heading, next: at.next };
  }

  /** The map's trips (legs inside the map) of one timetable trip. */
  legs(route: number, timetable: number): number[] {
    const out: number[] = [];
    this.trips.forEach((t, i) => {
      if (t.timetable === timetable && this.patterns[t.pattern].route === route) out.push(i);
    });
    return out;
  }

  /**
   * The paths a set of timetable trips takes through the map: those of the most usual variant, so that rare
   * diversions don't clutter the drawing.
   */
  pathsOf(route: number, timetable: ReadonlySet<number>): number[] {
    const variants = new Map<string, { shapes: number[]; count: number }>();
    const legs = new Map<number, number[]>();
    for (const t of this.trips) {
      if (!timetable.has(t.timetable) || this.patterns[t.pattern].route !== route) continue;
      const shapes = legs.get(t.timetable) ?? [];
      shapes.push(this.patterns[t.pattern].shape);
      legs.set(t.timetable, shapes);
    }
    for (const shapes of legs.values()) {
      const unique = [...new Set(shapes)].sort((a, b) => a - b);
      const v = variants.get(unique.join()) ?? { shapes: unique, count: 0 };
      v.count++;
      variants.set(unique.join(), v);
    }
    return [...variants.values()].sort((a, b) => b.count - a.count)[0]?.shapes ?? [];
  }

  /** The names of the stops inside the map that each route calls at, lower case, for searching. */
  stopNames(): string[] {
    const names = this.routes.map(() => new Set<string>());
    for (const p of this.patterns) for (const [, stop] of p.points) if (stop >= 0) names[p.route].add(this.stops[stop].name.toLowerCase());
    return names.map((set) => [...set].join('|'));
  }

  /** How many trips a route runs in a day (each trip counted once, however many times it crosses the map). */
  tripsPerDay(route: number): number {
    if (!this.perDay) {
      const seen = this.routes.map(() => new Set<number>());
      for (const t of this.trips) seen[this.patterns[t.pattern].route].add(t.timetable);
      this.perDay = seen.map((s) => s.size);
    }
    return this.perDay[route];
  }

  /** Other routes with the same route code (APSRTC reuses one code for several variants), busiest first. */
  siblings(route: number): number[] {
    const code = this.routes[route].code;
    return this.routes
      .map((_, i) => i)
      .filter((i) => i !== route && this.routes[i].code === code)
      .sort((a, b) => this.tripsPerDay(b) - this.tripsPerDay(a));
  }

  /** Whether another route has this one's name or code, so that the list needs more than the name to tell them apart. */
  confusable(route: number): boolean {
    const r = this.routes[route];
    return this.routes.some((o, i) => i !== route && (o.code === r.code || o.name === r.name));
  }

  /**
   * When the map's bus passes each stop inside the map on one timetable trip (minutes after midnight, as the map
   * animates it). These can differ from the published time where the feed's times would need an impossible speed.
   */
  mapStopTimes(route: number, timetable: number): { stop: BusStop; minute: number }[] {
    return this.legs(route, timetable).flatMap((i) => {
      const trip = this.trips[i];
      return this.patterns[trip.pattern].points.flatMap(([, stop], k) => (stop >= 0 ? [{ stop: this.stops[stop], minute: trip.start + trip.offsets[k] }] : []));
    });
  }

  /** Every stop inside the map, same-named neighbours merged, at the middle of its points. */
  places(): StopPlace[] {
    if (this.stopPlaces) return this.stopPlaces;
    const groups: BusStop[][] = [];
    const byName = new Map<string, BusStop[][]>();
    for (const stop of this.stops.filter(inMap)) {
      const same = byName.get(stop.name) ?? [];
      byName.set(stop.name, same);
      let group = same.find((g) => g.some((o) => metresBetween(o, stop) < SAME_STOP_M));
      if (!group) {
        group = [];
        same.push(group);
        groups.push(group);
      }
      group.push(stop);
    }
    this.stopPlaces = groups.map((g, id) => ({
      id,
      name: g[0].name,
      lon: g.reduce((a, s) => a + s.lon, 0) / g.length,
      lat: g.reduce((a, s) => a + s.lat, 0) / g.length,
    }));
    return this.stopPlaces;
  }

  /** The place a stop point belongs to. */
  placeOf(stop: BusStop): StopPlace | undefined {
    let best: StopPlace | undefined;
    for (const p of this.places()) {
      if (p.name === stop.name && (!best || metresBetween(p, stop) < metresBetween(best, stop))) best = p;
    }
    return best && metresBetween(best, stop) < SAME_STOP_M ? best : undefined;
  }

  /** Stops whose name contains the query, those starting with it first. */
  searchStops(query: string): StopPlace[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const starts = (p: StopPlace) => (p.name.toLowerCase().startsWith(q) ? 0 : 1);
    return this.places()
      .filter((p) => p.name.toLowerCase().includes(q))
      .sort((a, b) => starts(a) - starts(b) || a.name.localeCompare(b.name));
  }

  /** Routes matching a place, route code or route number, best first (name and number before a stop on the way). */
  search(query: string): number[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    this.stopIndex ??= this.stopNames();
    const rank = (r: BusRoute, i: number) =>
      numbersOf(r).includes(q) || r.code.toLowerCase() === q ? 0 : r.name.toLowerCase().includes(q) ? 1 : r.code.toLowerCase().startsWith(q) || this.stopIndex![i].includes(q) ? 2 : 3;
    return this.routes
      .map((r, i) => [rank(r, i), i])
      .filter(([score]) => score < 3)
      .sort((a, b) => a[0] - b[0] || this.routes[a[1]].name.localeCompare(this.routes[b[1]].name))
      .map(([, i]) => i);
  }
}

let loading: Promise<BusSchedule> | undefined;

export function loadBuses(): Promise<BusSchedule> {
  loading ??= (async () => {
    const res = await fetchData(URL);
    if (!res.ok) throw new Error(`buses: HTTP ${res.status}`);
    return new BusSchedule((await res.json()) as BusDoc);
  })();
  loading.catch(() => (loading = undefined));
  return loading;
}

/**
 * Playback: the clock runs `speed` times as fast as real time since `since` (a real Date.now), so 1 is real time,
 * 0 stops it. `offset` (the store's busOffset) is where it stood at that moment, as a shift from the real clock.
 */
let playback = { speed: 1, since: 0 };
export function setPlayback(speed: number, since = Date.now()) {
  playback = { speed, since };
}
export const playbackSpeed = () => playback.speed;

/** The real time of day in India (UTC+5:30, no daylight saving), in minutes. */
export const realClock = (now = Date.now()) => (((now / 60_000 + 330) % 1440) + 1440) % 1440;

/** The time of day the buses show, in minutes: India's time shifted by `offset`, running at the playback speed. */
export function busClock(offset: number, now = Date.now()): number {
  const sped = playback.speed === 1 ? 0 : (playback.speed - 1) * Math.max(0, now - playback.since) / 60_000;
  return (((now / 60_000 + 330 + offset + sped) % 1440) + 1440) % 1440;
}

/** The number written on a bus: the public route number where one is known, otherwise APSRTC's code. */
export const busNumber = (route: { osmRef: string; code: string }) => route.osmRef || route.code;

/** A route's public numbers, lower case, one per number it carries ("68K/28K" is 68k and 28k). */
export const numbersOf = (route: { osmRef: string }) => route.osmRef.toLowerCase().split('/').map((n) => n.trim()).filter(Boolean);

export function formatClock(minute: number): string {
  const m = ((Math.floor(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
