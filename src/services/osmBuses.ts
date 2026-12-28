/**
 * Bus routes by their public numbers (28A, 222V, 900K) and named bus stops, as mapped in OpenStreetMap
 * (public/data/buses/vizag-osm-routes.json, built by scripts/data/build_osm_bus.py, ODbL). These are the numbers
 * the timetable feed doesn't carry. OSM maps the path, the stops in order and the ends: no times, no frequency.
 * No Cesium here, so the search box, the sheet and the map layer can all use it.
 */
import { metresBetween } from './buses';
import { fetchData } from '../utils/fetchWithTimeout';

const URL = `${import.meta.env.BASE_URL}data/buses/vizag-osm-routes.json`;

interface Doc {
  attribution: string;
  timestamp: string | null;
  stops: [number, number, string][];
  routes: [string, string, string, number[], number[][], string][];
}

export interface MappedStop {
  id: number;
  lon: number;
  lat: number;
  name: string;
}
export interface MappedRoute {
  id: number;
  /** The number on the bus, '' where OSM maps none. */
  ref: string;
  from: string;
  to: string;
  /** Stop ids in the order the bus calls. */
  stops: number[];
  /** The path inside the map, in the direction of travel, as one or more pieces. */
  paths: { lon: Float64Array; lat: Float64Array; along: Float64Array }[];
  /** OSM relation, e.g. r123. */
  osm: string;
}

export class MappedBuses {
  readonly stops: MappedStop[];
  readonly routes: MappedRoute[];
  readonly timestamp: string | null;
  /** Routes calling at each stop. */
  private readonly calling: number[][];

  constructor(doc: Doc) {
    this.timestamp = doc.timestamp;
    this.stops = doc.stops.map(([lon, lat, name], id) => ({ id, lon: lon / 1e5, lat: lat / 1e5, name }));
    this.routes = doc.routes.map(([ref, from, to, stops, paths, osm], id) => ({
      id,
      ref,
      from,
      to,
      stops,
      osm,
      paths: paths.map((flat) => {
        const n = flat.length / 2;
        const lon = new Float64Array(n);
        const lat = new Float64Array(n);
        const along = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          lon[i] = flat[2 * i] / 1e5;
          lat[i] = flat[2 * i + 1] / 1e5;
          if (i) along[i] = along[i - 1] + metresBetween({ lon: lon[i - 1], lat: lat[i - 1] }, { lon: lon[i], lat: lat[i] });
        }
        return { lon, lat, along };
      }),
    }));
    this.calling = this.stops.map(() => []);
    this.routes.forEach((r) => new Set(r.stops).forEach((s) => this.calling[s].push(r.id)));
  }

  /** "28A: RK Beach → Pendurthi". */
  label(route: number): string {
    const r = this.routes[route];
    return `${r.from} → ${r.to}`;
  }

  /** The other directions mapped under the same number. */
  sameNumber(route: number): number[] {
    const ref = this.routes[route].ref;
    return ref ? this.routes.filter((r) => r.id !== route && r.ref === ref).map((r) => r.id) : [];
  }

  routesAt(stop: number): number[] {
    return this.calling[stop];
  }

  /** Routes by number (exact or start), then by a stop or end name. */
  search(query: string): number[] {
    const q = norm(query);
    if (!q) return [];
    const rank = (r: MappedRoute) => {
      const ref = norm(r.ref);
      if (ref && ref === q) return 0;
      if (ref && ref.startsWith(q) && /\d/.test(q)) return 1;
      if (norm(r.from).includes(q) || norm(r.to).includes(q)) return 2;
      if (q.length >= 3 && r.stops.some((s) => norm(this.stops[s].name).includes(q))) return 3;
      return 9;
    };
    return this.routes
      .map((r) => [rank(r), r.id])
      .filter(([s]) => s < 9)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .map(([, id]) => id);
  }

  searchStops(query: string): number[] {
    const q = norm(query);
    if (q.length < 2) return [];
    const starts = (s: MappedStop) => (norm(s.name).startsWith(q) ? 0 : 1);
    return this.stops
      .filter((s) => norm(s.name).includes(q))
      .sort((a, b) => starts(a) - starts(b) || this.calling[b.id].length - this.calling[a.id].length || a.name.localeCompare(b.name))
      .map((s) => s.id);
  }
}

/** Lower case without spaces, dots or dashes, so "28 A", "28-a" and "28A" match. */
const norm = (s: string) => s.toLowerCase().replace(/[\s.\-–]/g, '');

let loading: Promise<MappedBuses> | undefined;

export function loadMappedBuses(): Promise<MappedBuses> {
  loading ??= (async () => {
    const res = await fetchData(URL);
    if (!res.ok) throw new Error(`mapped buses: HTTP ${res.status}`);
    return new MappedBuses((await res.json()) as Doc);
  })();
  loading.catch(() => (loading = undefined));
  return loading;
}
