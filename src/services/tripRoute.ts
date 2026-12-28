/**
 * One day of a trip plan as the map draws it (geo/tripLayer.ts): the start, the numbered stops, the road each bus of the
 * day takes between boarding and getting off, and the walks. The bus paths are the timetable's own (each leg's stretch
 * of its trip's path); a hop with no path in the data is a straight dashed line, never an invented road.
 */
import { getLandmark } from '../data/landmarks';
import type { LonLat } from '../types';
import type { BusSchedule } from './buses';
import type { Leg } from './planner';
import type { TripPlan } from './tripPlan';

type Path = ReturnType<BusSchedule['cut']>;

export interface TripRoute {
  start: { label: string; location: LonLat };
  /** In visiting order: the first is number 1. */
  stops: { id: string; location: LonLat }[];
  buses: Path[];
  walks: [LonLat, LonLat][];
  /** Hops with no bus in the timetable (an auto or taxi), straight lines. */
  gaps: [LonLat, LonLat][];
}

/** The road a leg takes, from where it is boarded to where it is left; undefined when that stretch is not in the map. */
function legPath(leg: Leg, schedule: BusSchedule): Path | undefined {
  for (const index of schedule.legs(leg.route, leg.trip)) {
    const { shape, points } = schedule.patterns[schedule.trips[index].pattern];
    const calls = (k: number, place: number) => points[k][1] >= 0 && schedule.placeOf(schedule.stops[points[k][1]])?.id === place;
    const i = points.findIndex((_, k) => calls(k, leg.from.id));
    if (i < 0) continue;
    const j = points.findIndex((_, k) => k > i && calls(k, leg.to.id));
    if (j > i && points[j][0] > points[i][0]) return schedule.cut(shape, points[i][0], points[j][0]);
  }
  return undefined;
}

/** Without the timetable (it could not be loaded) the stops are still numbered, joined by straight lines. */
export function tripRoute(plan: TripPlan, day: number, schedule: BusSchedule | undefined): TripRoute | undefined {
  const d = plan.days[day];
  if (!d) return undefined;
  const out: TripRoute = { start: plan.start, stops: [], buses: [], walks: [], gaps: [] };
  let at = plan.start.location;
  for (const s of d.stops) {
    const l = getLandmark(s.landmark);
    if (!l) continue;
    const to = l.location;
    if (s.hop.kind === 'walk') out.walks.push([at, to]);
    else if (s.hop.kind === 'none' || !schedule) out.gaps.push([at, to]);
    else {
      const { legs } = s.hop.journey;
      out.walks.push([at, legs[0].from], [legs[legs.length - 1].to, to]);
      for (const leg of legs) {
        const path = legPath(leg, schedule);
        if (path) out.buses.push(path);
        else out.gaps.push([leg.from, leg.to]);
      }
    }
    out.stops.push({ id: l.id, location: to });
    at = to;
  }
  return out;
}

/** Everything the day touches, to frame it: the start, the stops and the roads between. */
export const tripPoints = (r: TripRoute): LonLat[] => [
  r.start.location,
  ...r.stops.map((s) => s.location),
  ...r.buses.flatMap((p) => Array.from(p.lon, (lon, i) => ({ lon, lat: p.lat[i] }))),
];
