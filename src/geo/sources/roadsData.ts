import { fetchWithTimeout } from '../../utils/fetchWithTimeout';
/**
 * The OpenStreetMap road network (public/data/roads, built by scripts/data/build_roads.py), decoded once and
 * indexed on a grid so a map tile can find the roads that cross it. Used by the drawn map, which paints the
 * roads into its tiles, and by RoadsLayer, which drapes them over aerial imagery.
 */

const URL = `${import.meta.env.BASE_URL}data/roads/vizag-roads.json`;

interface RoadsDoc {
  attribution: string;
  osmTimestamp?: string;
  classes: string[];
  roads: [number, string, number[], number?][];
}

/** Road classes in the file: 0 major, 1 secondary, 2 local, 3 service, 4 path. */
export const ROAD_CLASSES = 5;

/** Flag bits from build_roads.py: lanes in bits 0-3 (0 = not mapped), then these. */
export const ROAD_ONEWAY = 16;
export const ROAD_BRIDGE = 32;
export const ROAD_ZEBRA = 64;

export interface Road {
  cls: number;
  /** OpenStreetMap's name, '' when it has none. */
  name: string;
  flags: number;
  coords: Float64Array; // [lon, lat, lon, lat, ...]
  west: number;
  south: number;
  east: number;
  north: number;
}

const CELL = 0.01;

export class RoadsIndex {
  readonly roads: Road[] = [];
  private readonly grid = new Map<number, number[]>();
  /** Grid cells that hold roads: queries are clamped to them (a low-zoom tile spans millions of empty cells). */
  private cellW = Infinity;
  private cellS = Infinity;
  private cellE = -Infinity;
  private cellN = -Infinity;

  constructor(doc: RoadsDoc) {
    for (const [cls, name, flat, flags = 0] of doc.roads) {
      const coords = new Float64Array(flat.length);
      let x = 0;
      let y = 0;
      let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
      for (let i = 0; i < flat.length; i += 2) {
        x += flat[i];
        y += flat[i + 1];
        const lon = x / 1e5;
        const lat = y / 1e5;
        coords[i] = lon;
        coords[i + 1] = lat;
        if (lon < west) west = lon;
        if (lon > east) east = lon;
        if (lat < south) south = lat;
        if (lat > north) north = lat;
      }
      const idx = this.roads.push({ cls, name: name ?? "", flags, coords, west, south, east, north }) - 1;
      this.cellW = Math.min(this.cellW, Math.floor(west / CELL));
      this.cellE = Math.max(this.cellE, Math.floor(east / CELL));
      this.cellS = Math.min(this.cellS, Math.floor(south / CELL));
      this.cellN = Math.max(this.cellN, Math.floor(north / CELL));
      for (let i = Math.floor(west / CELL); i <= Math.floor(east / CELL); i++) {
        for (let j = Math.floor(south / CELL); j <= Math.floor(north / CELL); j++) {
          const key = i * 100000 + j;
          const list = this.grid.get(key);
          if (list) list.push(idx);
          else this.grid.set(key, [idx]);
        }
      }
    }
  }

  /** Roads whose bounding box overlaps the rectangle. */
  query(west: number, south: number, east: number, north: number): Road[] {
    const i0 = Math.max(this.cellW, Math.floor(west / CELL));
    const i1 = Math.min(this.cellE, Math.floor(east / CELL));
    const j0 = Math.max(this.cellS, Math.floor(south / CELL));
    const j1 = Math.min(this.cellN, Math.floor(north / CELL));
    if (i0 > i1 || j0 > j1) return [];
    // A box covering many cells: scanning every road once is cheaper than visiting the cells.
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > this.roads.length) {
      return this.roads.filter((r) => r.east >= west && r.west <= east && r.north >= south && r.south <= north);
    }
    const seen = new Set<number>();
    const out: Road[] = [];
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        for (const idx of this.grid.get(i * 100000 + j) ?? []) {
          if (seen.has(idx)) continue;
          const r = this.roads[idx];
          if (r.east >= west && r.west <= east && r.north >= south && r.south <= north) {
            seen.add(idx);
            out.push(r);
          }
        }
      }
    }
    return out;
  }
}

let loading: Promise<RoadsIndex> | undefined;

/** The decoded road network (cached; rejects if the file can't be loaded). */
export function loadRoads(): Promise<RoadsIndex> {
  loading ??= (async () => {
    const res = await fetchWithTimeout(URL);
    if (!res.ok) throw new Error(`roads: HTTP ${res.status}`);
    return new RoadsIndex((await res.json()) as RoadsDoc);
  })();
  loading.catch(() => (loading = undefined));
  return loading;
}
