/**
 * Live buses for the guide, described in words: which route, where it is (the next stop on its path and the area it
 * is in, from the bundled place index) and, for a place, whether its path still passes it and how many stops away.
 * Everything comes from the GPS feed and the app's data; the model only retells it.
 */
import { ageSeconds, arrivalClock, arrivalNear, arrivals, lateText, liveReading, loadLiveRoutes, nextStop, snap, STALE_S, type LiveBus, type LiveRoutes, type LiveStatus } from './liveBuses';
import { loadLocalPlaces, type LocalPlaces } from './localPlaces';
import type { LonLat } from '../types';

export interface LiveSeen {
  id: string;
  /** The number on the bus where known ("28A"), else APSRTC's code. */
  number: string;
  code: string;
  /** The route's ends, "Simhachalam – RK Beach". */
  name: string;
  nextStop?: string;
  /** The area the bus is in or nearest ("near Maddilapalem"). */
  area?: string;
  ageS: number;
  /** "about 12 min late" / "on time", and the clock time expected at the next stop. */
  late?: string;
  nextAt?: string;
  lon: number;
  lat: number;
  /** For a place asked about: stops still to go before it (0: at it), and metres along the road. */
  toPlace?: { stops: number; metres: number; stop: string; at?: string };
}

/** Numbers as people write them: "28 A" and "28a" are "28A". */
export const busKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** The public numbers a live route carries ("68K/28K" carries both). */
export const liveNumbers = (number: string) => number.split('/').map(busKey).filter(Boolean);

export interface LiveNow {
  buses: LiveBus[];
  routes: LiveRoutes;
  places?: LocalPlaces;
  status: LiveStatus;
}

/** Positions now: the map's last poll if under 25 s old, else asked again (see liveReading). */
export async function liveNow(): Promise<LiveNow> {
  const [{ buses, status }, routes, places] = await Promise.all([liveReading(), loadLiveRoutes(), loadLocalPlaces().catch(() => undefined)]);
  return { buses: buses.filter((b) => ageSeconds(b) <= STALE_S), routes, places, status };
}

export function describe(b: LiveBus, now: LiveNow, place?: LonLat): LiveSeen {
  const info = now.routes.info(b);
  const path = now.routes.path(b);
  const area = now.places?.area(b);
  const out: LiveSeen = {
    id: b.id,
    number: info.number,
    code: info.code,
    name: info.name,
    nextStop: path ? nextStop(b, path) : undefined,
    area: area ? (area.metres < 400 ? area.name : `near ${area.name}`) : undefined,
    ageS: Math.round(ageSeconds(b)),
    lon: b.lon,
    lat: b.lat,
    late: lateText(b),
  };
  const soon = path && arrivals(b, path)[0];
  if (soon && soon.name === out.nextStop) out.nextAt = arrivalClock(soon.at);
  if (place && path) {
    const at = snap(path, b);
    const there = snap(path, place);
    // Its path passes within 300 m of the place, still ahead of the bus.
    if (at.off < 150 && there.off < 300 && there.along > at.along - 30) {
      const ahead = path.stops.filter((s) => s.along > at.along + 30 && s.along <= there.along + 30);
      const stop = path.stops.reduce((best, s) => (Math.abs(s.along - there.along) < Math.abs(best.along - there.along) ? s : best), path.stops[0]);
      const due = arrivalNear(b, path, place);
      out.toPlace = { stops: ahead.length, metres: Math.round(there.along - at.along), stop: stop?.name ?? '', at: due && arrivalClock(due.at) };
    }
  }
  return out;
}

/** What the model is given about one live bus (no coordinates: it would only repeat them). */
export const forModel = (s: LiveSeen) => ({
  bus: s.number,
  route: s.name,
  where_now: [s.area, s.nextStop ? `next stop ${s.nextStop}${s.nextAt ? ` at about ${s.nextAt}` : ''}` : ''].filter(Boolean).join(', ') || 'position known, no stop near it',
  reported: s.ageS < 90 ? `${Math.max(10, Math.round(s.ageS / 10) * 10)} seconds ago` : `${Math.round(s.ageS / 60)} minutes ago`,
  ...(s.late ? { running: s.late } : {}),
  ...(s.toPlace?.at ? { expected_at_your_place_about: s.toPlace.at } : {}),
  ...(s.toPlace ? { towards_your_place: s.toPlace.stops === 0 ? `next stop is ${s.toPlace.stop}` : `${s.toPlace.stops} ${s.toPlace.stops === 1 ? 'stop' : 'stops'} before ${s.toPlace.stop}` } : {}),
});

/** The words for live GPS being unavailable, for the model. */
export function liveUnavailable(status: LiveStatus): string | undefined {
  if (status.state === 'offline') return 'Live GPS is offline right now: no bus is reporting its position.';
  if (status.state === 'error') return 'Live GPS could not be reached.';
  return undefined;
}
