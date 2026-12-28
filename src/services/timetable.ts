import { metresBetween } from './buses';
import { fetchData } from '../utils/fetchWithTimeout';

/**
 * The published timetable of the map's bus routes (public/data/buses/vizag-timetable.json, built by
 * scripts/data/build_buses.py): every trip with its service number and the time at every stop, including stops
 * outside the map, exactly as the feed gives them. Loaded only when a route is opened.
 */
const URL = `${import.meta.env.BASE_URL}data/buses/vizag-timetable.json`;

interface TimetableDoc {
  types: string[];
  stops: [number, number, string][];
  routes: { seqs: number[][]; trips: [number, string, number, number[]][] }[];
}

export interface TimetableStop {
  lon: number;
  lat: number;
  name: string;
}
export interface TimetableTrip {
  /** Index among the route's trips (the map's buses refer to it). */
  id: number;
  /** APSRTC's service number. */
  service: string;
  type: string;
  stops: TimetableStop[];
  /** Published minutes after midnight IST, one per stop. */
  times: number[];
  /** The same, never going backwards (runs past midnight carry on above 1440), for working out progress. */
  run: number[];
}
/** The trips of a route that run between the same two ends. */
export interface Direction {
  from: string;
  to: string;
  trips: TimetableTrip[];
}

/** A bus calling at a stop and going on from it. */
export interface Call {
  route: number;
  /** Index among the route's trips. */
  trip: number;
  service: string;
  destination: string;
  /** Published minutes after midnight IST at this stop. */
  time: number;
}

/** One trip as the planner sees it: the stop place at each stop (-1 outside the map) and the running times. */
export interface FlatTrip {
  route: number;
  /** Index among the route's trips. */
  trip: number;
  service: string;
  places: Int32Array;
  /** Minutes after midnight, never going backwards (runs past midnight carry on above 1440). */
  run: number[];
}

/** Times that never go backwards, carrying on past midnight. */
function runTimes(times: number[]): number[] {
  const run = [times[0]];
  for (let i = 1; i < times.length; i++) {
    let t = times[i];
    while (t < run[i - 1] - 720) t += 1440;
    run.push(Math.max(t, run[i - 1]));
  }
  return run;
}

export class Timetable {
  private readonly stops: TimetableStop[];
  private readonly cache = new Map<number, Direction[]>();
  private readonly callCache = new Map<string, Call[]>();
  private flatTrips: FlatTrip[] | undefined;

  constructor(private readonly doc: TimetableDoc) {
    this.stops = doc.stops.map(([x, y, name]) => ({ lon: x / 1e5, lat: y / 1e5, name }));
  }

  /**
   * Every departure of the day from the stop points of this name within reach of `at`, in order of time.
   * A bus ending its run there is not one to board, so it is left out.
   */
  callsAt(at: { name: string; lon: number; lat: number }): Call[] {
    const key = `${at.name}|${at.lon}|${at.lat}`;
    let out = this.callCache.get(key);
    if (out) return out;
    const here = this.stops.map((s) => s.name === at.name && metresBetween(s, at) < 200);
    out = [];
    for (const [route, { seqs, trips }] of this.doc.routes.entries()) {
      for (const [trip, [seq, service, , times]] of trips.entries()) {
        const stops = seqs[seq];
        const i = stops.findIndex((s, n) => n < stops.length - 1 && here[s]);
        if (i < 0) continue;
        out.push({ route, trip, service, destination: this.stops[stops[stops.length - 1]].name, time: times[i] % 1440 });
      }
    }
    out.sort((a, b) => a.time - b.time);
    this.callCache.set(key, out);
    return out;
  }

  /** Every trip of every route, with the stop place (see BusSchedule.places) at each of its stops. */
  flat(placeOf: (stop: TimetableStop) => number): FlatTrip[] {
    if (this.flatTrips) return this.flatTrips;
    const place = this.stops.map(placeOf);
    this.flatTrips = this.doc.routes.flatMap(({ seqs, trips }, route) =>
      trips.map(([seq, service, , times], trip) => ({ route, trip, service, places: Int32Array.from(seqs[seq], (s) => place[s]), run: runTimes(times) })),
    );
    return this.flatTrips;
  }

  /** A route's directions, the busiest first; each one's trips in order of departure. */
  directions(route: number): Direction[] {
    let out = this.cache.get(route);
    if (out) return out;
    const { seqs, trips } = this.doc.routes[route];
    const byEnds = new Map<string, Direction>();
    trips.forEach(([seq, service, type, times], id) => {
      const stops = seqs[seq].map((i) => this.stops[i]);
      const run = runTimes(times);
      const from = stops[0].name;
      const to = stops[stops.length - 1].name;
      const key = `${from}|${to}`;
      let dir = byEnds.get(key);
      if (!dir) byEnds.set(key, (dir = { from, to, trips: [] }));
      dir.trips.push({ id, service, type: this.doc.types[type], stops, times, run });
    });
    out = [...byEnds.values()].sort((a, b) => b.trips.length - a.trips.length || a.from.localeCompare(b.from));
    this.cache.set(route, out);
    return out;
  }
}

export interface Progress {
  state: 'waiting' | 'running' | 'arrived';
  /** The last stop reached (0 while waiting). */
  stop: number;
  /** How far towards the next stop, 0 to 1. */
  fraction: number;
}

/** Where a trip is by the timetable at a time of day. */
export function progress(trip: TimetableTrip, minute: number): Progress {
  const { run } = trip;
  const start = run[0];
  const end = run[run.length - 1];
  const since = (((minute - start) % 1440) + 1440) % 1440;
  if (since > end - start) return { state: minute < start ? 'waiting' : 'arrived', stop: minute < start ? 0 : run.length - 1, fraction: 0 };
  const now = start + since;
  let stop = 0;
  while (stop < run.length - 2 && run[stop + 1] <= now) stop++;
  return { state: 'running', stop, fraction: Math.min(1, Math.max(0, (now - run[stop]) / Math.max(1e-6, run[stop + 1] - run[stop]))) };
}

/** The trip to show first: the one on the road that left last, else the next to leave, else the first of the day. */
export function currentTrip(dir: Direction, minute: number): TimetableTrip {
  const running = dir.trips.filter((t) => progress(t, minute).state === 'running');
  return running[running.length - 1] ?? dir.trips.find((t) => t.run[0] >= minute) ?? dir.trips[0];
}

let loading: Promise<Timetable> | undefined;

export function loadTimetable(): Promise<Timetable> {
  loading ??= (async () => {
    const res = await fetchData(URL);
    if (!res.ok) throw new Error(`timetable: HTTP ${res.status}`);
    return new Timetable((await res.json()) as TimetableDoc);
  })();
  loading.catch(() => (loading = undefined));
  return loading;
}
