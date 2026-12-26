import { metresBetween, type BusSchedule, type StopPlace } from './buses';
import type { FlatTrip, Timetable } from './timetable';

/**
 * Bus journeys from the published timetable: direct buses, and trips with one change at a stop that both buses
 * call at. Walking is not routed: a place that isn't a stop is joined to its nearest stops by straight-line
 * distance, and the planner says so. Nothing is live.
 */

/** A start or end: the stop places it can use, with the straight-line walk to each. */
export interface Endpoint {
  label: string;
  stops: { place: StopPlace; metres: number }[];
  /** The point picked (the stop itself, or the place): "buses from A to B" matches road paths against it. */
  at?: { lon: number; lat: number };
}

/** Stops within this distance (m) of a place that isn't itself a stop, nearest first, at most NEAREST of them. */
const WALK_MAX_M = 1200;
const NEAREST = 3;
/** The time to change buses at one stop: at least MIN_CHANGE, at most MAX_CHANGE minutes. */
const MIN_CHANGE = 3;
const MAX_CHANGE = 40;
/** Boarding times looked at, minutes ahead of the clock. */
const HORIZON = 240;
const WALK_M_PER_MIN = 75;

export const walkMinutes = (metres: number) => Math.max(1, Math.round(metres / WALK_M_PER_MIN));

export function stopEndpoint(place: StopPlace): Endpoint {
  return { label: place.name, stops: [{ place, metres: 0 }], at: { lon: place.lon, lat: place.lat } };
}

/** The stops within walking distance of a point; wider (maxMetres, nearest) only where nothing closer has a bus. */
export function pointEndpoint(label: string, at: { lon: number; lat: number }, schedule: BusSchedule, maxMetres = WALK_MAX_M, nearest = NEAREST): Endpoint {
  const stops = schedule
    .places()
    .map((place) => ({ place, metres: metresBetween(place, at) }))
    .filter((s) => s.metres <= maxMetres)
    .sort((a, b) => a.metres - b.metres)
    .slice(0, nearest);
  return { label, stops, at: { lon: at.lon, lat: at.lat } };
}

export interface Leg {
  route: number;
  trip: number;
  service: string;
  from: StopPlace;
  to: StopPlace;
  /** Published times at the boarding and the alighting stop, minutes after midnight (above 1440 when after midnight). */
  board: number;
  alight: number;
  /** Stops passed between them, not counting either end. */
  between: number;
}
export interface Journey {
  legs: Leg[];
  /** Walk to the first stop and from the last, metres (straight line). */
  walkIn: number;
  walkOut: number;
  depart: number;
  arrive: number;
}

/** The soonest copy of a time of day at or after `minute`, as a shift to add to the trip's times. */
function shiftFor(time: number, minute: number): number {
  for (const d of [-1440, 0, 1440]) if (time + d >= minute) return d;
  return 1440;
}

/**
 * The best journeys leaving at or after `minute` (minutes after midnight IST): direct buses first, then
 * one-change trips, each list ordered by arrival.
 */
export function plan(timetable: Timetable, schedule: BusSchedule, from: Endpoint, to: Endpoint, minute: number): { direct: Journey[]; change: Journey[] } {
  const trips = timetable.flat((s) => schedule.placeOf(s)?.id ?? -1);
  const places = schedule.places();
  const origin = new Map(from.stops.map((s) => [s.place.id, s.metres]));
  const target = new Map(to.stops.map((s) => [s.place.id, s.metres]));

  const leg = (t: FlatTrip, i: number, j: number, d: number): Leg => ({
    route: t.route,
    trip: t.trip,
    service: t.service,
    from: places[t.places[i]],
    to: places[t.places[j]],
    board: t.run[i] + d,
    alight: t.run[j] + d,
    between: j - i - 1,
  });
  const journey = (legs: Leg[]): Journey => ({
    legs,
    walkIn: origin.get(legs[0].from.id)!,
    walkOut: target.get(legs[legs.length - 1].to.id)!,
    depart: legs[0].board,
    arrive: legs[legs.length - 1].alight,
  });

  const direct: Journey[] = [];
  /** Trips that end at the destination, with where each calls (for the changes). */
  const reaching: { t: FlatTrip; at: Map<number, number>; end: number }[] = [];
  for (const t of trips) {
    const last = t.places.length - 1;
    let end = -1;
    for (let j = last; j > 0; j--) {
      if (target.has(t.places[j])) {
        end = j;
        break;
      }
    }
    if (end < 0) continue;
    const at = new Map<number, number>();
    for (let k = 0; k < end; k++) if (t.places[k] >= 0 && !at.has(t.places[k])) at.set(t.places[k], k);
    reaching.push({ t, at, end });
    // Direct: board at the first of the origin stops, get off at the first destination stop after it.
    const i = t.places.findIndex((p, k) => k < end && origin.has(p));
    if (i < 0) continue;
    const j = t.places.findIndex((p, k) => k > i && target.has(p));
    const d = shiftFor(t.run[i], minute);
    if (t.run[i] + d > minute + HORIZON) continue;
    direct.push(journey([leg(t, i, j, d)]));
  }

  const change: Journey[] = [];
  for (const t1 of trips) {
    const i = t1.places.findIndex((p) => origin.has(p));
    if (i < 0 || i === t1.places.length - 1) continue;
    const d1 = shiftFor(t1.run[i], minute);
    if (t1.run[i] + d1 > minute + HORIZON) continue;
    for (let k = i + 1; k < t1.places.length; k++) {
      const x = t1.places[k];
      if (x < 0 || origin.has(x) || target.has(x)) continue;
      const arrive1 = t1.run[k] + d1;
      for (const { t: t2, at, end } of reaching) {
        const m = at.get(x);
        if (m === undefined || t2.route === t1.route) continue;
        // The second bus's own day: its soonest copy that leaves at least MIN_CHANGE after the first arrives.
        const shift = [-1440, 0, 1440].find((s) => t2.run[m] + s >= arrive1 + MIN_CHANGE);
        if (shift === undefined) continue;
        const wait = t2.run[m] + shift - arrive1;
        if (wait > MAX_CHANGE) continue;
        const j = t2.places.findIndex((p, n) => n > m && target.has(p) && n <= end);
        change.push(journey([leg(t1, i, k, d1), leg(t2, m, j, shift)]));
      }
    }
  }

  const best = (list: Journey[], max: number) => {
    list.sort((a, b) => a.arrive - b.arrive || a.depart - b.depart);
    const seen = new Set<string>();
    const out: Journey[] = [];
    for (const j of list) {
      // One suggestion per bus (or pair of buses) and boarding time.
      const key = j.legs.map((l) => `${l.route}:${l.trip}`).join('>');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(j);
      if (out.length === max) break;
    }
    return out;
  };
  const directBest = best(direct, 8);
  // A change is only worth showing if it gets there before the best direct bus, or when there is no direct one.
  const bestDirect = directBest[0]?.arrive ?? Infinity;
  return { direct: directBest, change: best(change.filter((j) => j.arrive < bestDirect), 5) };
}
