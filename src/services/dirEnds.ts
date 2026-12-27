import { LANDMARKS } from '../data/landmarks';
import type { DirEnd } from '../store/useCityStore';
import type { Place } from './types';
import { endAt, type AbEnd } from './abBuses';
import type { BusSchedule } from './buses';
import { loadBuses } from './buses';
import { isOutside, resolvePlace } from './guide';
import type { LocalPlaces } from './localPlaces';
import { loadLocalPlaces } from './localPlaces';
import type { MappedBuses } from './osmBuses';
import { loadMappedBuses } from './osmBuses';
import { pointEndpoint, stopEndpoint, type Endpoint } from './planner';
import { hasIndicScript, toLatin } from './translit';

/**
 * The ends of directions (DirectionsPanel.tsx): what the pickers suggest for typed text, and what each end means to
 * the bus planner (stops within a walk) and to "buses from A to B" (the point and the stops of its name nearby).
 */

export interface EndOption {
  key: string;
  name: string;
  note: string;
  end: DirEnd;
}

/** Landmarks, timetabled stops, OSM-mapped stops (the only source with Urvasi), then named places. */
export function suggestEnds(text: string, schedule?: BusSchedule, mapped?: MappedBuses, places?: LocalPlaces): EndOption[] {
  // Telugu or Hindi letters ("కంచరపాలెం") are looked up in English letters.
  const raw = hasIndicScript(text) ? toLatin(text) : text;
  const q = raw.trim().toLowerCase();
  if (!q) return [];
  // "Beach Road" is RK Beach's seafront road (no roads in the place index).
  const named0 = /^(rk |the )?beach road$/.test(q) ? 'rk beach' : q;
  const landmarks = LANDMARKS.filter((l) => [l.name, l.shortName].some((s) => s.toLowerCase().includes(named0)))
    .slice(0, 3)
    .map((l) => ({ key: l.id, name: l.name, note: 'Landmark', end: { name: l.name, location: l.location, kind: 'landmark', landmark: l.id } }));
  const stops = (schedule?.searchStops(q) ?? []).slice(0, 5).map((p) => ({
    key: `s${p.id}`,
    name: p.name,
    note: 'Bus stop',
    end: { name: p.name, location: { lon: p.lon, lat: p.lat }, kind: 'bus stop', stop: p.id },
  }));
  const seen = new Set([...landmarks, ...stops].map((o) => o.name.toLowerCase()));
  const fresh = (name: string) => {
    const k = name.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };
  const mappedStops = (mapped?.stops ?? [])
    .filter((p) => p.name.toLowerCase().includes(q) && fresh(p.name))
    .slice(0, 3)
    .map((p) => ({ key: `m${p.id}`, name: p.name, note: 'Bus stop · mapped in OpenStreetMap', end: { name: p.name, location: { lon: p.lon, lat: p.lat }, kind: 'bus stop' } }));
  const named =
    q.length < 3 || !places
      ? []
      : places
          .search(q, 4)
          .filter((p) => fresh(p.name))
          .slice(0, 3)
          .map((p) => ({ key: `p${p.id}`, name: p.name, note: p.label || 'Place', end: { name: p.name, location: p.location, kind: p.kind ?? 'place' } }));
  return [...landmarks, ...stops, ...mappedStops, ...named];
}

/** The stops the timetable planner may use for an end: the stop itself, or those within a walk of the point. */
export function endpointOf(end: DirEnd, schedule: BusSchedule): Endpoint {
  const stop = end.stop !== undefined ? schedule.places()[end.stop] : undefined;
  return stop && stop.name === end.name ? stopEndpoint(stop) : pointEndpoint(end.name, end.location, schedule);
}

/** The points "buses from A to B" matches: the guide's own where it gave them, else the point and its named stops. */
export function abEndOf(end: DirEnd, schedule: BusSchedule, mapped?: MappedBuses): AbEnd {
  if (end.ab) return end.ab;
  return endAt(end.name, end.location, [...schedule.stops, ...(mapped?.stops ?? [])], { area: end.name });
}

/**
 * An end from text, as the guide finds places (aliases such as "Complex", misspellings, Telugu letters); else the
 * pickers' first suggestion. For "Urvasi to RTC Complex" typed in the top search.
 */
export async function resolveEnd(text: string): Promise<DirEnd | undefined> {
  const [schedule, mapped, places] = await Promise.all([
    loadBuses().catch(() => undefined),
    loadMappedBuses().catch(() => undefined),
    loadLocalPlaces().catch(() => undefined),
  ]);
  const p = await resolvePlace(text, schedule).catch(() => undefined);
  if (p && !p.stop && !p.landmark) {
    // A stop of the same bare name close by is what people mean ("Urvasi", not the cinema "Urvasi Theater").
    const stop = sameNamedStop([text, p.label], p.location, schedule, mapped);
    if (stop) return stop;
  }
  if (p) return { name: p.label, location: p.location, kind: p.kind, ...(p.stop && { stop: p.stop.id }), ...(p.landmark && { landmark: p.landmark.id }) };
  // A far city (Hyderabad) is not the first suggestion that starts with its name (the tea shop "Hyderabad Irani Chai").
  if (isOutside(text)) return undefined;
  return suggestEnds(text, schedule, mapped, places)[0]?.end;
}

const bare = (t: string) =>
  t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/ (junction|jn|area|road|circle|centre|center|side|theater|theatre|cinema|bus stop|bus stand)$/, '');

/** The nearest stop (timetabled, then OSM-mapped) within 1.5 km whose name is one of these names, bare. */
function sameNamedStop(names: string[], at: { lon: number; lat: number }, schedule?: BusSchedule, mapped?: MappedBuses): DirEnd | undefined {
  const keys = new Set(names.map(bare).filter(Boolean));
  const m = (s: { lon: number; lat: number }) => Math.hypot((s.lon - at.lon) * 106_000, (s.lat - at.lat) * 110_600);
  const timed = (schedule?.places() ?? []).filter((s) => keys.has(bare(s.name)) && m(s) < 1500).sort((x, y) => m(x) - m(y))[0];
  if (timed) return { name: timed.name, location: { lon: timed.lon, lat: timed.lat }, kind: 'bus stop', stop: timed.id };
  const osm = (mapped?.stops ?? []).filter((s) => keys.has(bare(s.name)) && m(s) < 1500).sort((x, y) => m(x) - m(y))[0];
  return osm && { name: osm.name, location: { lon: osm.lon, lat: osm.lat }, kind: 'bus stop' };
}

/** Straight-line metres between two ends. */
export function crowMetres(a: DirEnd, b: DirEnd): number {
  return Math.hypot((a.location.lon - b.location.lon) * 106_000, (a.location.lat - b.location.lat) * 110_600);
}

/**
 * An end as the road router takes it (routeRunner.ts), under an id fixed by its name and point, so the panel can tell
 * whether the route in the store is already the one for these ends (the guide routes before the panel looks).
 */
export function roadEnd(end: DirEnd, which: 'a' | 'b'): { kind: 'place'; place: Place } {
  return {
    kind: 'place',
    place: { id: `dir:${which}:${end.name}:${end.location.lon.toFixed(5)},${end.location.lat.toFixed(5)}`, name: end.name, label: end.kind ?? 'place', location: end.location, kind: end.kind },
  };
}
