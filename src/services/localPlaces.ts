import type { Place } from './types';
import { fetchData } from '../utils/fetchWithTimeout';

/**
 * Named places from OpenStreetMap (settlements, colleges, hospitals, stations, temples, parks...),
 * bundled at public/data/places/vizag-places.json by scripts/data/build_places.py. It answers the
 * search box as you type, with no network call and no quota, and covers the whole box the place
 * search is limited to (83.0-83.6 E, 17.5-18.0 N), which is wider than the 3D study area.
 */

interface PlacesFile {
  source: string;
  kinds: string[];
  places: [name: string, lon: number, lat: number, kind: number, rank: number, near: string, osm: string, alias: string[]][];
}

interface Entry {
  name: string;
  lon: number;
  lat: number;
  kind: string;
  rank: number;
  near: string;
  osm: string;
  /** Lower-case, letters and digits only; the name first, then aliases. */
  keys: string[];
  /** Initials of the name's words ("nsrit"), without small joining words. */
  initials: string;
  /** The keys as they sound (see `sound`), for spellings that differ. */
  sounds: string[];
}

/** Visakhapatnam's centre, only to order places that match equally. */
const CITY = { lon: 83.3, lat: 17.72 };
const fromCentre = (e: { lon: number; lat: number }) => Math.hypot((e.lon - CITY.lon) * 0.95, e.lat - CITY.lat);
const AREA_KINDS = new Set(['Neighbourhood', 'Suburb', 'Village', 'Hamlet', 'Town', 'Locality']);
const SMALL_WORDS = new Set(['of', 'the', 'and', 'for', 'in', 'at', 'a']);
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * A spelling-blind key for Indian place names, written in English letters many ways: "Urvashi" / "Urvasi",
 * "Sinhachalam" / "Simhachalam", "Seethammadhara" / "Sitammadara", "Waltair" / "Valtair". The guide passes names as the
 * model or Saaras spelled them, and "Urvashi" found nothing though the index has "Urvasi Theater".
 */
export function sound(s: string): string {
  return norm(s)
    .replace(/[mn]h/g, 'nh')
    .replace(/([bcdgkpst])h/g, '$1')
    .replace(/ee|ie/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/y\b/g, 'i')
    .replace(/([a-z])\1+/g, '$1');
}

export class LocalPlaces {
  private constructor(private readonly entries: Entry[]) {}

  static async load(): Promise<LocalPlaces> {
    const res = await fetchData('/data/places/vizag-places.json');
    if (!res.ok) throw new Error(`places ${res.status}`);
    const f = (await res.json()) as PlacesFile;
    return new LocalPlaces(
      f.places.map(([name, lon, lat, kind, rank, near, osm, alias]) => {
        const words = norm(name).split(' ');
        return {
          name,
          lon,
          lat,
          kind: f.kinds[kind],
          rank,
          near,
          osm,
          keys: [norm(name), ...alias.map(norm)],
          initials: words.length > 2 ? words.filter((w) => !SMALL_WORDS.has(w)).map((w) => w[0]).join('') : '',
          sounds: [name, ...alias].map(sound),
        };
      }),
    );
  }

  /** Score of a query against one entry: lower is better, undefined when it doesn't match. */
  private static score(e: Entry, q: string, words: string[]): number | undefined {
    let best: number | undefined;
    for (const key of e.keys) {
      let s: number | undefined;
      if (key === q) s = 0;
      else if (key.startsWith(q)) s = 1;
      else if (key.split(' ').some((w) => w.startsWith(q))) s = 2;
      else if (words.length > 1 && words.every((w) => key.includes(w))) s = 3;
      else if (q.length >= 4 && key.includes(q)) s = 4;
      if (s !== undefined && (best === undefined || s < best)) best = s;
    }
    if (q.length >= 3 && !q.includes(' ') && e.initials === q) best = Math.min(best ?? 2, 2);
    // The whole name, spelled another way ("Seethammadhara" for the suburb Seethammadara): before a longer name that
    // only contains the typed spelling ("Padmaja Hospital - Seethammadhara" was found instead).
    if (q.length >= 5 && (best === undefined || best > 1)) {
      const sq = sound(q);
      if (e.sounds.some((k) => k === sq)) best = 1.5;
    }
    // Spelled differently: matched by sound, after every exact-spelling match.
    if (best === undefined && q.length >= 4) {
      const sq = sound(q);
      for (const key of e.sounds) {
        const s = key === sq ? 5 : key.startsWith(sq) || key.split(' ').some((w) => w.startsWith(sq)) ? 6 : undefined;
        if (s !== undefined && (best === undefined || s < best)) best = s;
      }
    }
    return best;
  }

  /**
   * Places of the given kinds inside a box (west, south, east, north), nearest to `from` first. Used by the Discover
   * panel; `all` ignores the box's edges for kinds that are rare enough to be worth the trip.
   */
  nearby(kinds: readonly string[], from: { lon: number; lat: number }, box: readonly [number, number, number, number], limit: number): Place[] {
    const [w, s, e, n] = box;
    const kx = Math.cos((from.lat * Math.PI) / 180);
    return this.entries
      .filter((x) => kinds.includes(x.kind) && x.lon >= w && x.lon <= e && x.lat >= s && x.lat <= n)
      .map((x) => ({ x, d: Math.hypot((x.lon - from.lon) * kx, x.lat - from.lat) * 111_320 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, limit)
      .map(({ x, d }) => ({
        id: `osm:${x.osm}`,
        name: x.name,
        label: `${x.kind}${x.near ? ` near ${x.near}` : ''}`,
        location: { lon: x.lon, lat: x.lat },
        kind: x.kind,
        distance: d,
      })) as Place[];
  }

  /**
   * The named area a point is in or nearest (neighbourhood, suburb, village...), within 3 km: "where is that bus" in
   * words people know.
   */
  area(p: { lon: number; lat: number }): { name: string; metres: number } | undefined {
    const kx = Math.cos((p.lat * Math.PI) / 180);
    let best: { name: string; metres: number } | undefined;
    for (const e of this.entries) {
      if (!AREA_KINDS.has(e.kind)) continue;
      const metres = Math.hypot((e.lon - p.lon) * kx, e.lat - p.lat) * 111_320;
      if (metres < 3000 && (!best || metres < best.metres)) best = { name: e.name, metres: Math.round(metres) };
    }
    return best;
  }

  /** The nearest named place that is not an area (a college, hospital, temple, shop...), within `max` metres. */
  nearest(p: { lon: number; lat: number }, max = 400): { name: string; kind: string; metres: number } | undefined {
    const kx = Math.cos((p.lat * Math.PI) / 180);
    let best: { name: string; kind: string; metres: number } | undefined;
    for (const e of this.entries) {
      if (AREA_KINDS.has(e.kind)) continue;
      const metres = Math.hypot((e.lon - p.lon) * kx, e.lat - p.lat) * 111_320;
      if (metres <= max && (!best || metres < best.metres)) best = { name: e.name, kind: e.kind, metres };
    }
    return best;
  }

  /** Places matching the typed text, best first. Settlements and institutions come before small features. */
  search(text: string, limit = 5): Place[] {
    const q = norm(text);
    if (q.length < 2) return [];
    const words = q.split(' ');
    const scored: { e: Entry; s: number }[] = [];
    for (const e of this.entries) {
      const s = LocalPlaces.score(e, q, words);
      if (s !== undefined) scored.push({ e, s });
    }
    // Equal matches: the kind of place first, then the one nearer the city (several villages share a name).
    scored.sort((a, b) => a.s - b.s || a.e.rank - b.e.rank || fromCentre(a.e) - fromCentre(b.e) || a.e.name.length - b.e.name.length);
    return scored.slice(0, limit).map(({ e }) => ({
      id: `osm:${e.osm}`,
      name: e.name,
      label: `${e.kind}${e.near ? ` near ${e.near}` : ''}`,
      location: { lon: e.lon, lat: e.lat },
      kind: e.kind,
    }));
  }
}

let loading: Promise<LocalPlaces> | undefined;
export const loadLocalPlaces = () => (loading ??= LocalPlaces.load().catch((e) => ((loading = undefined), Promise.reject(e))));
