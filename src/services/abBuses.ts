import { metresBetween, type BusPath, type BusSchedule } from './buses';
import { arrivalNear, snap, type LiveBus, type LiveRoutes } from './liveBuses';

/**
 * "Buses from A to B": every timetabled city route whose road path passes A and then B, in that order. Matching is
 * by path, not by stop name: the timetable's stops are sparse timing points (it has no stop called Urvasi), but its
 * paths follow the roads, so a bus that passes within a short walk of A and later of B serves the trip. For each
 * route-direction: the number on the bus (findmybus / OSM wiki table, by APSRTC code and route name), where to get
 * on and off, the stretch A -> B in metres along its path (to draw only that part), the next times at A and how
 * often it runs. Times at A are worked out between the timetable's timing points, so they are "about". Nothing is
 * routed on foot: walks are straight lines. No Cesium, so the panel, the guide and the map can all use it.
 */

/** A start or end: what the person called it, and the points it stands for (a place, its stop points). */
export interface AbEnd {
  label: string;
  points: { lon: number; lat: number }[];
}

export interface AbOption {
  /** Timetable route index (BusSchedule.routes). */
  route: number;
  /** The number on the bus where known ("28A"), else ''. */
  number: string;
  code: string;
  name: string;
  /** Where this direction is going (the pattern's destination). */
  destination: string;
  /** The path to draw, and the stretch of it from A to B (metres along it). */
  shape: number;
  fromM: number;
  toM: number;
  /** Where to get on and off: the nearest named stop to the path at that point, else A's or B's own name. */
  board: string;
  alight: string;
  /** Straight-line walks from A to the path and from the path to B, metres. */
  walkIn: number;
  walkOut: number;
  /** The bus passes B only at a walk (over DIRECT_M): listed after the direct ones. */
  near: boolean;
  /** Ride length (m) and time (min) from A to B. */
  rideM: number;
  rideMin: number;
  /** The next boarding times at A, minutes after midnight IST (above 1440 is tomorrow), soonest first. */
  next: number[];
  /** Trips a day passing A towards B, and the typical gap between them in the next few hours (min), if regular. */
  perDay: number;
  every?: number;
  /** Live buses of this route on the way to A right now (empty when the feed has none). */
  live: LiveBus[];
  /** When the first of them is expected at A (Unix s), where the feed says. */
  liveAt?: number;
}

/** The path must pass this close to A (m) for a bus to be boarded there. */
export const BOARD_M = 400;
/** Within this of B it drops you there; up to NEAR_M it is listed as "get off at X, then walk". */
export const DIRECT_M = 400;
export const NEAR_M = 1500;
/** A named stop this close to where the bus passes gives the board / get-off name. */
const NAME_M = 250;
/** A and B closer than this are the same place. */
const SAME_M = 500;
const NEXT = 3;
/** The look-ahead for "every N min" (min). */
const WINDOW = 180;

const M_LAT = 110_650;
const M_LON = 111_320 * Math.cos((17.73 * Math.PI) / 180);

/** Where the nearest of several points falls on a path: metres along it and metres off it. */
function nearest(path: { lon: Float64Array; lat: Float64Array; along: Float64Array }, points: { lon: number; lat: number }[]) {
  let best = { along: 0, off: Infinity };
  for (const p of points) {
    const s = snap({ ...path, stops: [] }, p);
    if (s.off < best.off) best = s;
  }
  return best;
}

/** A box round a path, to skip far-away paths without snapping to them. */
interface Box { w: number; e: number; s: number; n: number }
const boxes = new WeakMap<BusSchedule, Box[]>();
function boxesOf(schedule: BusSchedule): Box[] {
  let out = boxes.get(schedule);
  if (out) return out;
  out = schedule.shapes.map((sh) => {
    let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
    for (let i = 0; i < sh.lon.length; i++) {
      w = Math.min(w, sh.lon[i]); e = Math.max(e, sh.lon[i]);
      s = Math.min(s, sh.lat[i]); n = Math.max(n, sh.lat[i]);
    }
    return { w, e, s, n };
  });
  boxes.set(schedule, out);
  return out;
}
const within = (b: Box, p: { lon: number; lat: number }, metres: number) =>
  p.lon >= b.w - metres / M_LON && p.lon <= b.e + metres / M_LON && p.lat >= b.s - metres / M_LAT && p.lat <= b.n + metres / M_LAT;

/** Minutes after a trip's start at a distance along its pattern, between the timing points around it. */
function offsetAt(points: [number, number][], offsets: number[], metres: number): number {
  let i = 1;
  while (i < points.length - 1 && points[i][0] < metres) i++;
  const [m0, m1] = [points[i - 1][0], points[i][0]];
  const u = Math.min(1, Math.max(0, (metres - m0) / Math.max(1e-6, m1 - m0)));
  return offsets[i - 1] + (offsets[i] - offsets[i - 1]) * u;
}

/** The timetable stop the pattern calls at nearest to a distance along it (either side), within 600 m. */
function timingStop(schedule: BusSchedule, points: [number, number][], metres: number): string | undefined {
  let best: string | undefined;
  let d = 600;
  for (const [m, stop] of points) if (stop >= 0 && Math.abs(m - metres) < d) [d, best] = [Math.abs(m - metres), schedule.stops[stop].name];
  return best;
}

/** The name to give a point on the path: the nearest named stop within NAME_M, else the fallback. */
function stopName(at: { lon: number; lat: number }, stops: { lon: number; lat: number; name: string }[], fallback: string): string {
  let best: string | undefined;
  let d = NAME_M;
  for (const s of stops) {
    const m = metresBetween(s, at);
    if (m < d) [d, best] = [m, s.name];
  }
  return best ?? fallback;
}

/**
 * Every timetabled route-direction from A to B, best first: direct ones before "get off nearby", then the shortest
 * walk, those with a number on the bus, and the soonest bus. `minute` is the clock (minutes after midnight IST).
 * `stops` names the boarding and get-off points (timetable and OSM-mapped stops); `routes` gives the public numbers
 * and, with `live`, marks the buses on their way to A.
 */
export function busesAtoB(
  schedule: BusSchedule,
  from: AbEnd,
  to: AbEnd,
  minute: number,
  opts: { routes?: LiveRoutes; live?: LiveBus[]; stops?: { lon: number; lat: number; name: string }[] } = {},
): AbOption[] {
  if (!from.points.length || !to.points.length) return [];
  if (from.points.some((a) => to.points.some((b) => metresBetween(a, b) < SAME_M))) return [];
  const box = boxesOf(schedule);
  const stops = [...schedule.stops, ...(opts.stops ?? [])];
  /** Per route and destination: the best-placed pattern, and every trip's time at A. */
  const groups = new Map<string, { opt: Omit<AbOption, 'next' | 'perDay' | 'every' | 'live' | 'liveAt'>; best: number; times: Map<number, number>; rides: number[]; patterns: Map<number, number> }>();

  schedule.patterns.forEach((p, pi) => {
    const b = box[p.shape];
    if (!from.points.some((a) => within(b, a, BOARD_M)) || !to.points.some((t) => within(b, t, NEAR_M))) return;
    const path = schedule.shapes[p.shape];
    const a = nearest(path, from.points);
    if (a.off > BOARD_M) return;
    const z = nearest(path, to.points);
    if (z.off > NEAR_M || z.along <= a.along) return;
    // A path that loops back past A after B (or B before A again) is still A -> B in this order: snap() gives the
    // nearest pass, which is the one that counts here.
    const route = schedule.routes[p.route];
    const key = `${p.route}|${p.destination}`;
    const walk = a.off + z.off;
    const g = groups.get(key);
    const opt = {
      route: p.route,
      number: opts.routes?.numberFor(route.code, route.name) ?? '',
      code: route.code,
      name: route.name,
      destination: p.destination,
      shape: p.shape,
      fromM: a.along,
      toM: z.along,
      board: stopName(schedule.pointAt(p.shape, a.along), stops, from.label),
      alight: stopName(schedule.pointAt(p.shape, z.along), stops, z.off <= DIRECT_M ? to.label : timingStop(schedule, p.points, z.along) ?? `near ${to.label}`),
      walkIn: Math.round(a.off),
      walkOut: Math.round(z.off),
      near: z.off > DIRECT_M,
      rideM: z.along - a.along,
      rideMin: 0,
    };
    if (!g) groups.set(key, { opt, best: pi, times: new Map(), rides: [], patterns: new Map([[pi, a.along]]) });
    else {
      g.patterns.set(pi, a.along);
      if (walk < g.opt.walkIn + g.opt.walkOut) [g.opt, g.best] = [opt, pi];
    }
  });

  // Times: every trip on a matching pattern, at the point where it passes A (each pattern its own distance).
  schedule.trips.forEach((t) => {
    const p = schedule.patterns[t.pattern];
    const g = groups.get(`${p.route}|${p.destination}`);
    const fromM = g?.patterns.get(t.pattern);
    if (!g || fromM === undefined) return;
    const at = (t.start + offsetAt(p.points, t.offsets, fromM)) % 1440;
    // One timetable trip can be cut into several legs by the map's edge: keep its earliest time at A.
    const prev = g.times.get(t.timetable);
    if (prev === undefined || at < prev) g.times.set(t.timetable, at);
    if (t.pattern === g.best) g.rides.push(offsetAt(p.points, t.offsets, g.opt.toM) - offsetAt(p.points, t.offsets, g.opt.fromM));
  });

  const out: AbOption[] = [];
  for (const g of groups.values()) {
    // Two trips at the same minute (a duplicated service in the feed) are one time to a rider.
    const all = [...new Set([...g.times.values()].map(Math.round))].sort((x, y) => x - y);
    if (!all.length) continue;
    // Tomorrow's copies only to fill up, never repeating a time already listed.
    const next = [...all.filter((m) => m >= minute), ...all.map((m) => m + 1440)].slice(0, Math.min(NEXT, all.length));
    const soon = [...all.filter((m) => m >= minute), ...all.map((m) => m + 1440)].filter((m) => m <= minute + WINDOW);
    const gaps = soon.slice(1).map((m, i) => m - soon[i]).sort((x, y) => x - y);
    const every = gaps.length >= 2 ? Math.round(gaps[gaps.length >> 1]) : undefined;
    const r = g.rides.sort((x, y) => x - y);
    const rideMin = Math.max(1, Math.round(r[r.length >> 1] ?? g.opt.rideM / 300));
    const live = liveOnTheWay(g.opt, from, opts.routes, opts.live);
    out.push({ ...g.opt, rideMin, next, perDay: all.length, every, live, liveAt: liveArrival(live, from, opts.routes) });
  }
  const soonest = (o: AbOption) => o.next[0] ?? Infinity;
  return out.sort(
    (x, y) =>
      Number(x.near) - Number(y.near) ||
      Math.round((x.walkIn + x.walkOut) / 150) - Math.round((y.walkIn + y.walkOut) / 150) ||
      Number(y.live.length > 0) - Number(x.live.length > 0) ||
      Number(!x.number) - Number(!y.number) ||
      soonest(x) - soonest(y) ||
      y.perDay - x.perDay,
  );
}

/** A stop name as short as a map label can be: "APSRTC Complex South City Bus Stop" -> "APSRTC Complex South". */
const short = (name: string) => name.replace(/\s+(city\s+)?bus\s+(stop|stand|station)$/i, '').trim() || name;

/** What the map draws for one option: its path from where you board to where you get off, the two ends named. */
export function abPath(schedule: BusSchedule, o: AbOption): BusPath {
  const a = schedule.pointAt(o.shape, o.fromM);
  const b = schedule.pointAt(o.shape, o.toM);
  return {
    key: `ab:${o.route}:${o.shape}:${Math.round(o.fromM)}:${Math.round(o.toM)}`,
    route: o.route,
    shapes: [o.shape],
    span: { fromM: o.fromM, toM: o.toM },
    stops: [
      { ...a, name: `Board at ${short(o.board)}`, number: 0 },
      { ...b, name: `Get off at ${short(o.alight)}`, number: 0 },
    ],
  };
}

/** Live buses of the option's route (same code and name) still before A on a path that goes on to B. */
function liveOnTheWay(opt: { code: string; name: string }, from: AbEnd, routes?: LiveRoutes, live?: LiveBus[]): LiveBus[] {
  if (!routes || !live?.length) return [];
  return live.filter((b) => {
    const info = routes.info(b);
    if (info.code !== opt.code || info.name !== opt.name) return false;
    const path = routes.path(b);
    if (!path) return false;
    const a = nearest(path, from.points);
    const at = snap(path, b);
    return a.off <= BOARD_M && at.off <= 150 && at.along <= a.along + 50;
  });
}

/** When the first of these live buses is expected at A (Unix s); undefined when the feed gives no arrival for any. */
export function liveArrival(live: LiveBus[], from: AbEnd, routes?: LiveRoutes): number | undefined {
  let soonest: number | undefined;
  for (const b of live) {
    const path = routes?.path(b);
    if (!path) continue;
    const at = from.points.reduce((best, p) => (snap(path, p).off < snap(path, best).off ? p : best), from.points[0]);
    const a = arrivalNear(b, path, at)?.at;
    if (a !== undefined && (soonest === undefined || a < soonest)) soonest = a;
  }
  return soonest;
}

/** A place and the stop points that share its name nearby (both sides of the road), as one end. */
export function endAt(label: string, at: { lon: number; lat: number }, stops: { lon: number; lat: number; name: string }[] = [], opts: { area?: string } = {}): AbEnd {
  const key = (s: string) => s.toLowerCase().replace(/\b(bus\s*stop|bus\s*stand|junction|jn|theat(er|re))\b|[^a-z0-9]/g, '');
  const k = key(label);
  const same = k ? stops.filter((s) => key(s.name) === k && metresBetween(s, at) < 400) : [];
  // An area, a landmark or a named place, not one stop: its stops are spread out ("MVP Colony", "MVP", "MVP Colony
  // Bus Stop" lie 1 km apart, and only one bus passed 400 m from the suburb's middle; 15 pass its stops).
  const words = opts.area ? distinctive(opts.area) : [];
  const area = words.length ? stops.filter((s) => metresBetween(s, at) < AREA_M && words.some((w) => w.test(s.name))) : [];
  const seen = new Set<string>();
  const points = [at, ...same, ...area].map(({ lon, lat }) => ({ lon, lat })).filter((p) => !seen.has(`${p.lon},${p.lat}`) && seen.add(`${p.lon},${p.lat}`));
  return { label, points };
}

/** How far from an area's point its named stops may be (m). */
const AREA_M = 1500;
/** Words that name no place on their own ("New Gajuwaka", "MVP Colony", "Railway Station"). */
const COMMON = new Set(['new', 'old', 'sri', 'the', 'main', 'road', 'colony', 'nagar', 'beach', 'station', 'junction', 'jn', 'centre', 'center', 'circle', 'area', 'bus', 'stop', 'stand', 'complex', 'park', 'temple', 'theatre', 'theater', 'hill', 'hills', 'gate', 'cross', 'x', 'up', 'down', 'south', 'north', 'east', 'west', 'big', 'small', 'near', 'opp', 'and', 'of',
  // A stop sharing only one of these is another place ("Railway Newcolony" is 1 km from the railway station).
  'railway', 'rtc', 'apsrtc', 'market', 'hospital', 'school', 'college', 'university', 'office', 'post', 'police', 'church', 'mosque', 'masjid', 'bazar', 'bazaar', 'depot', 'gate', 'layout', 'peta', 'palem', 'puram']);
/** The whole name and each of its uncommon words, as whole-word patterns. */
function distinctive(name: string): RegExp[] {
  const words = name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  const keep = [words.join(' '), ...words.filter((w) => w.length >= 3 && !COMMON.has(w))].filter((w, i, all) => w && all.indexOf(w) === i);
  return keep.map((w) => new RegExp(`\\b${w.replace(/ /g, '\\s+')}\\b`, 'i'));
}
