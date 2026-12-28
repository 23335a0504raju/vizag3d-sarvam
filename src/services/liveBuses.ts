/**
 * Live bus positions (GPS), from /api/live (api/live.js). No Cesium, so the panel and the 3D layer can both use
 * it. A position is the last one the bus reported, often a minute or more old: nothing is predicted from it.
 */
import { metresBetween, type BusSchedule } from './buses';
import type { Timetable } from './timetable';
import { fetchData } from '../utils/fetchWithTimeout';

export interface LiveBus {
  /** The feed's trip id. */
  id: string;
  /** APSRTC route code and service number ("F017/9"), as the timetable writes them. */
  code: string;
  service: string;
  routeId: string;
  lon: number;
  lat: number;
  /** Degrees clockwise from north, as the bus reported it. */
  bearing?: number;
  /** Metres a second, as the bus reported it. */
  speed?: number;
  /** When the bus reported this position (Unix seconds). */
  seen: number;
  /** How late it runs against its timetable (s); absent when the feed gives no arrivals or the trip has not begun. */
  late?: number;
  /** Expected arrivals at the stops still ahead: stop_sequence, Unix seconds, and so on (see api/live.js). */
  eta?: number[];
}

/** Positions older than this are not shown (s). */
export const STALE_S = 300;
/** How often the page asks for new positions (ms). */
export const POLL_MS = 20_000;
/** A timetable bus of the same route code this close to a live one is taken to be the same bus (m). */
const SAME_BUS_M = 5000;

export const ageSeconds = (b: LiveBus, now = Date.now()) => Math.max(0, now / 1000 - b.seen);

export const ageText = (seconds: number) => (seconds < 90 ? `${Math.round(seconds / 10) * 10 || 10} s ago` : `${Math.round(seconds / 60)} min ago`);

const M_LAT = 110_650;
const M_LON = 111_320 * Math.cos((17.73 * Math.PI) / 180);

/** A trip's path inside the map and the stops on it (public/data/buses/vizag-live-routes.json). */
export interface LivePath {
  lon: Float64Array;
  lat: Float64Array;
  /** Metres from the start to each point. */
  along: Float64Array;
  stops: { name: string; lon: number; lat: number; along: number; seq?: number }[];
}

export class LiveRoutes {
  private readonly cache = new Map<number, LivePath>();

  constructor(
    private readonly doc: { routes: Record<string, [string, string, string, string?]>; trips: Record<string, number>; paths: [number[], [number, string, number?][]][] },
  ) {}

  /**
   * The route's number (the public one where the wiki table matches it, else APSRTC's code), APSRTC's code, name
   * and service type.
   */
  info(b: LiveBus): { number: string; code: string; name: string; type: string } {
    const r = this.doc.routes[b.routeId];
    return r ? { number: r[3] || r[0], code: r[0], name: r[1], type: r[2] } : { number: b.code, code: b.code, name: '', type: '' };
  }

  /**
   * What to write on a live bus: the number on the bus where known ("28A"), else where it is going ("→ Narsipatnam":
   * the last stop of its path, or the far end of its route's name). APSRTC's codes (B113, PM01, 9516) mean nothing to
   * a rider, and open data has a public number for only 58 of 243 city routes; intercity buses have none at all.
   */
  tag(b: LiveBus): string {
    const r = this.doc.routes[b.routeId];
    if (r?.[3]) return r[3];
    const ends = (r?.[1] ?? '').split(' – ');
    const stops = this.path(b)?.stops;
    if (ends.length === 2) {
      // Paths are cut at the map's edge, so the last stop of an intercity bus is where it leaves the city
      // ("Kurmannapalem" for Narsipatnam): the direction comes from the route's two ends where a stop names one.
      const k = (s: string) => s.toLowerCase().replace(/\bvsp\b|city\s*bus\s*(stop|station)|bus\s*(stop|station)|[^a-z0-9]/g, '');
      const is = (stop: string | undefined, end: string) => !!stop && (k(stop).includes(k(end)) || k(end).includes(k(stop)));
      const last = stops?.at(-1)?.name;
      const first = stops?.[0]?.name;
      const to = is(last, ends[1]) || is(first, ends[0]) ? ends[1] : is(last, ends[0]) || is(first, ends[1]) ? ends[0] : undefined;
      if (to) return `→ ${shortPlace(to)}`;
      // A city route's last mapped stop is still a place in the city.
      if (last && r?.[2].startsWith('City')) return `→ ${shortPlace(last)}`;
      const vizag = (s: string) => /visakhapatnam|^vizag|rtc complex/i.test(s);
      return `↔ ${shortPlace(vizag(ends[1]) && !vizag(ends[0]) ? ends[0] : ends[1])}`;
    }
    const last = stops?.at(-1)?.name;
    return last ? `→ ${shortPlace(last)}` : b.code;
  }

  /**
   * The number on the bus for a timetable route, by APSRTC code and route name (findmybus / OSM wiki table), or ''.
   * Both are needed: one code can carry two routes, and only one of them a number (G009: 541 one way only).
   */
  numberFor(code: string, name: string): string {
    const k = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    this.numbers ??= new Map(Object.values(this.doc.routes).map((r) => [`${r[0]}|${k(r[1])}`, r[3] ?? '']));
    return this.numbers.get(`${code}|${k(name)}`) ?? '';
  }
  private numbers: Map<string, string> | undefined;

  path(b: LiveBus): LivePath | undefined {
    const i = this.doc.trips[b.id];
    return i === undefined ? undefined : this.pathAt(i);
  }

  /**
   * The city routes (by APSRTC code) with a trip whose path passes within `metres` of every point, in any order: for
   * "buses through A and B". Each route once, with its number and name; those with a public number ("28A") first.
   * Intercity services are left out (through RTC Complex alone they were 60 % of 176 routes), and so are codes with
   * no entry in the route table (no name to give).
   */
  passingAll(points: { lon: number; lat: number }[], metres = 300): { number: string; code: string; name: string }[] {
    const byCode = new Map<string, [string, string, string, string?]>();
    for (const r of Object.values(this.doc.routes)) byCode.set(r[0], r);
    const pathCode = new Map<number, string>();
    for (const [trip, i] of Object.entries(this.doc.trips)) pathCode.has(i) || pathCode.set(i, trip.split('_')[0]);
    const found = new Map<string, { number: string; code: string; name: string }>();
    for (const [i, code] of pathCode) {
      if (found.has(code)) continue;
      const path = this.pathAt(i);
      const r = byCode.get(code);
      if (!r || r[2].startsWith('Intercity')) continue;
      if (points.every((p) => snap(path, p).off <= metres)) found.set(code, { number: r[3] || code, code, name: r[1] });
    }
    return [...found.values()].sort((a, b) => Number(b.number !== b.code) - Number(a.number !== a.code));
  }

  private pathAt(i: number): LivePath {
    let out = this.cache.get(i);
    if (out) return out;
    const [flat, marks] = this.doc.paths[i];
    const n = flat.length / 2;
    const made: LivePath = { lon: new Float64Array(n), lat: new Float64Array(n), along: new Float64Array(n), stops: [] };
    let x = 0;
    let y = 0;
    for (let k = 0; k < n; k++) {
      x += flat[2 * k];
      y += flat[2 * k + 1];
      made.lon[k] = x / 1e5;
      made.lat[k] = y / 1e5;
      if (k) made.along[k] = made.along[k - 1] + Math.hypot((made.lon[k] - made.lon[k - 1]) * M_LON, (made.lat[k] - made.lat[k - 1]) * M_LAT);
    }
    made.stops = marks.map(([k, name, seq]) => ({ name, seq, lon: made.lon[k], lat: made.lat[k], along: made.along[k] }));
    out = made;
    this.cache.set(i, out);
    return out;
  }
}

/** A stop or town name short enough for a bus's tag: "Rtc Complex Vsp" → "RTC Complex", "Visakhapatnam" → "Vizag". */
export function shortPlace(name: string): string {
  const s = name
    .replace(/\s*-?\s*vsp\b\.?/i, '')
    .replace(/\brtc\b/i, 'RTC')
    .replace(/visakhapatnam/i, 'Vizag')
    .replace(/\s*(city\s*)?bus\s*(stop|station|stand)$/i, '')
    .replace(/\s*(city\s*)?bus\s*(stop|station|stand)$/i, '')
    .replace(/(\D)\d+$/, '$1')
    .replace(/\btown\s*koth\w*\s*r\w*d\b/i, 'Town Kotha Road')
    .replace(/^gwk\b/i, 'Gajuwaka')
    .replace(/^mdwd\b/i, 'Madhurawada')
    .replace(/\bpost office\b/i, 'PO')
    .replace(/[-\s]+$/, '')
    .trim();
  if (s.length <= 18) return s;
  // Cut at a word, never mid-word: "Amaravathi Colony" reads better as "Amaravathi" than "Amaravathi Colo…".
  const words = s.split(/\s+/);
  let out = words[0];
  for (const w of words.slice(1)) if ((out + ' ' + w).length <= 18) out += ' ' + w; else break;
  return out;
}

/** Where a point falls on a path: metres along it and metres off it. */
export function snap(path: LivePath, p: { lon: number; lat: number }): { along: number; off: number } {
  let best = { along: 0, off: Infinity };
  for (let i = 1; i < path.lon.length; i++) {
    const ax = (path.lon[i - 1] - p.lon) * M_LON;
    const ay = (path.lat[i - 1] - p.lat) * M_LAT;
    const dx = (path.lon[i] - path.lon[i - 1]) * M_LON;
    const dy = (path.lat[i] - path.lat[i - 1]) * M_LAT;
    const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / Math.max(1e-9, dx * dx + dy * dy)));
    const off = Math.hypot(ax + t * dx, ay + t * dy);
    if (off < best.off) best = { along: path.along[i - 1] + t * (path.along[i] - path.along[i - 1]), off };
  }
  return best;
}

export function pointOn(path: LivePath, metres: number): { lon: number; lat: number } {
  let i = 1;
  while (i < path.along.length - 1 && path.along[i] < metres) i++;
  const t = Math.min(1, Math.max(0, (metres - path.along[i - 1]) / Math.max(1e-6, path.along[i] - path.along[i - 1])));
  return { lon: path.lon[i - 1] + (path.lon[i] - path.lon[i - 1]) * t, lat: path.lat[i - 1] + (path.lat[i] - path.lat[i - 1]) * t };
}

/** The first stop ahead of the bus, when it is near enough its path for that to mean something. */
export function nextStop(b: LiveBus, path: LivePath): string | undefined {
  const at = snap(path, b);
  return at.off > 80 ? undefined : path.stops.find((s) => s.along > at.along + 30)?.name;
}

/** A stop ahead of a live bus and when it is expected there (Unix s). */
export interface Arrival {
  name: string;
  along: number;
  at: number;
}

/**
 * The stops ahead of a bus with the time expected at each: its timetable plus how late it runs now. Estimates: good to
 * a few minutes for the next stops, looser further on. Stops the bus is past by its own position are left out.
 */
export function arrivals(b: LiveBus, path: LivePath, now = Date.now()): Arrival[] {
  if (!b.eta?.length || ageSeconds(b, now) > STALE_S) return [];
  const here = snap(path, b);
  if (here.off > 150) return [];
  const at = new Map<number, number>();
  for (let i = 0; i < b.eta.length; i += 2) at.set(b.eta[i], b.eta[i + 1]);
  const out: Arrival[] = [];
  for (const s of path.stops) {
    const t = s.seq === undefined ? undefined : at.get(s.seq);
    // A time a little past is a bus held up just short of the stop: due now.
    if (t !== undefined && s.along > here.along + 30) out.push({ name: s.name, along: s.along, at: Math.max(t, now / 1000) });
  }
  return out;
}

/** When a bus is expected where its path passes nearest a point: at the first stop there or after, within `metres` on. */
export function arrivalNear(b: LiveBus, path: LivePath, p: { lon: number; lat: number }, metres = 600): Arrival | undefined {
  const there = snap(path, p);
  let best: Arrival | undefined;
  for (const a of arrivals(b, path)) if (Math.abs(a.along - there.along) <= Math.min(metres, best ? Math.abs(best.along - there.along) - 1 : metres)) best = a;
  return best;
}

/** "16:20" in Vizag, for an expected arrival. */
export const arrivalClock = (at: number) => new Date(at * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** "about 12 min late", "on time": under 3 minutes is on time; nothing when the feed does not say. */
export function lateText(b: LiveBus): string | undefined {
  if (b.late === undefined) return undefined;
  const min = Math.round(b.late / 60);
  return min >= 3 ? `about ${min} min late` : min <= -3 ? `about ${-min} min early` : 'on time';
}

let routes: Promise<LiveRoutes> | undefined;

export function loadLiveRoutes(): Promise<LiveRoutes> {
  routes ??= (async () => {
    const res = await fetchData(`${import.meta.env.BASE_URL}data/buses/vizag-live-routes.json`);
    if (!res.ok) throw new Error(`live routes: HTTP ${res.status}`);
    return new LiveRoutes(await res.json());
  })();
  routes.catch(() => (routes = undefined));
  return routes;
}

/**
 * How live GPS is doing, for every place that talks about it (bus panel, Live tab, Control Room, the guide).
 * waiting: not asked yet. live: buses inside the map are reporting. quiet: buses report elsewhere in the state, none
 * inside the map. offline: no bus reports anywhere (since: when the feed's source last delivered, Unix s).
 * error: /api/live could not be reached.
 */
export type LiveState = 'waiting' | 'live' | 'quiet' | 'offline' | 'error';
export interface LiveStatus {
  state: LiveState;
  since?: number;
}

/** The last reading /api/live gave, for whoever asks next (the map's poll and the guide share it). */
let lastGood: { at: number; buses: LiveBus[]; status: LiveStatus } | undefined;

export async function fetchLive(signal?: AbortSignal): Promise<{ buses: LiveBus[]; status: LiveStatus }> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/live`, { signal });
  if (!res.ok) throw new Error(`live buses: HTTP ${res.status}`);
  const body = (await res.json()) as { buses: LiveBus[]; feed?: { state: 'live' | 'quiet' | 'offline'; since?: number } };
  const out = { buses: body.buses, status: { state: body.feed?.state ?? (body.buses.length ? 'live' : 'quiet'), since: body.feed?.since } satisfies LiveStatus };
  lastGood = { at: Date.now(), ...out };
  return out;
}

/** The server gives its source 20 s; past this the call itself has stalled. */
const LIVE_LIMIT_MS = 22_000;

/**
 * Positions for a single answer (the guide): a reading under `freshMs` old is used as it is; otherwise asked again,
 * once more if that fails (the feed's source can take 20 s and time out, and the next ask often finds the server's
 * copy), and, failing both, the last reading if its buses are not yet stale. Each position keeps its own time.
 */
export async function liveReading(freshMs = 25_000): Promise<{ buses: LiveBus[]; status: LiveStatus }> {
  if (lastGood && Date.now() - lastGood.at < freshMs) return lastGood;
  try {
    return await fetchLive(AbortSignal.timeout(LIVE_LIMIT_MS));
  } catch (e) {
    try {
      return await fetchLive(AbortSignal.timeout(LIVE_LIMIT_MS));
    } catch {
      if (lastGood && Date.now() - lastGood.at < STALE_S * 1000) return lastGood;
      throw e;
    }
  }
}

/** "12:37" today, else "24 Dec, 12:37" (IST). */
function sinceText(since: number): string {
  const ist = (ms: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...o }).format(ms);
  const at = since * 1000;
  const day = (ms: number) => ist(ms, { day: 'numeric', month: 'short' });
  const time = ist(at, { hour: '2-digit', minute: '2-digit', hour12: false });
  return day(at) === day(Date.now()) ? time : `${day(at)}, ${time}`;
}

/**
 * The words for the live state. short: a badge-sized line. note: one sentence saying what the buses on the map are.
 * timetableShown: whether timetable buses are drawn beside the live ones.
 * With no live bus, every bus drawn is where the published timetable puts it, and the words say so.
 */
export function liveStatusText(status: LiveStatus, live: number, timetableShown = true): { short: string; note: string } {
  const timetable = 'Buses shown are where the timetable puts them, not GPS.';
  if (live > 0) return { short: `● ${live} live by GPS`, note: timetableShown
        ? 'Green-ringed buses are live GPS from an unofficial feed. The small faint ones are where the timetable puts them.'
        : 'Only buses sending live GPS now are shown (unofficial feed). Other buses are running too, but send no fresh position.' };
  switch (status.state) {
    case 'offline':
      return { short: 'Live GPS offline', note: `Live GPS is offline${status.since ? ` (no positions since ${sinceText(status.since)} IST)` : ''}. ${timetable}` };
    case 'error':
      return { short: 'Live GPS unreachable', note: `Live GPS can't be reached. ${timetable}` };
    case 'waiting':
      return { short: 'Checking live GPS…', note: `Checking live GPS. ${timetable}` };
    default:
      return { short: 'No live GPS here now', note: `No bus inside the map is reporting GPS now. ${timetable}` };
  }
}

/** The city route of the timetable a live bus belongs to: by its service number if possible, else its code. */
export function liveRoute(b: LiveBus, number: string, schedule: BusSchedule, timetable?: Timetable): number | undefined {
  const codes = schedule.routes.map((r, i) => (r.code === number ? i : -1)).filter((i) => i >= 0);
  return codes.find((i) => timetable?.directions(i).some((d) => d.trips.some((t) => t.service === b.service))) ?? codes[0];
}

/**
 * The timetable trips (legs on the map) that live buses stand in for, so one bus isn't drawn twice: the same
 * service number, else the nearest running bus of the same route code. A guess where the two copies of the
 * timetable differ.
 */
export function replacedTrips(live: LiveBus[], routes: LiveRoutes | undefined, running: number[], minute: number, schedule: BusSchedule, timetable?: Timetable): Set<number> {
  const out = new Set<number>();
  for (const bus of live) {
    let best: number | undefined;
    let bestM = SAME_BUS_M;
    for (const i of running) {
      if (out.has(i)) continue;
      const trip = schedule.trips[i];
      const route = schedule.patterns[trip.pattern].route;
      if (schedule.routes[route].code !== (routes?.info(bus).code ?? bus.code)) continue;
      if (timetable?.directions(route).some((d) => d.trips.some((t) => t.id === trip.timetable && t.service === bus.service))) {
        best = i;
        break;
      }
      const at = schedule.position(i, minute);
      const m = at ? metresBetween(at, bus) : Infinity;
      if (m < bestM) {
        best = i;
        bestM = m;
      }
    }
    if (best !== undefined) out.add(best);
  }
  return out;
}
