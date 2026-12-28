import { fetchWithTimeout } from '../../utils/fetchWithTimeout';
/**
 * OpenStreetMap land use for Vizag (public/data/landuse, built by scripts/data/build_landuse.py): the sea
 * from the OSM coastline and 17 land-use classes, in drawing order. Used by the drawn map (fills) and the
 * Copernicus terrain (flat water). Loaded once.
 */

const URL = `${import.meta.env.BASE_URL}data/landuse/vizag-landuse.json`;

export interface Poly {
  cls: string;
  rings: Float64Array[]; // [lon, lat, lon, lat, ...]
  west: number;
  south: number;
  east: number;
  north: number;
}

interface LanduseData {
  classes: string[];
  polys: (number | number[])[][];
  osmTimestamp?: string;
}

const CELL = 0.01;

export class LanduseIndex {
  readonly polys: Poly[] = [];
  private readonly grid = new Map<number, number[]>();
  /** Grid cells that hold data: queries are clamped to them (a low-zoom tile spans millions of empty cells). */
  private cellW = Infinity;
  private cellS = Infinity;
  private cellE = -Infinity;
  private cellN = -Infinity;
  /** Area where the sea comes from the OSM coastline (elsewhere: DEM 0 m line). */
  seaWest = Infinity;
  seaSouth = Infinity;
  seaEast = -Infinity;
  seaNorth = -Infinity;

  readonly osmTimestamp: string | undefined;

  constructor(data: LanduseData) {
    this.osmTimestamp = data.osmTimestamp;
    for (const entry of data.polys) {
      const cls = data.classes[entry[0] as number];
      const rings = (entry.slice(1) as number[][]).map((r) => {
        const out = new Float64Array(r.length);
        let x = 0;
        let y = 0;
        for (let k = 0; k < r.length; k += 2) {
          x += r[k];
          y += r[k + 1];
          out[k] = x / 1e5;
          out[k + 1] = y / 1e5;
        }
        return out;
      });
      const o = rings[0];
      let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
      for (let k = 0; k < o.length; k += 2) {
        west = Math.min(west, o[k]);
        east = Math.max(east, o[k]);
        south = Math.min(south, o[k + 1]);
        north = Math.max(north, o[k + 1]);
      }
      const idx = this.polys.push({ cls, rings, west, south, east, north }) - 1;
      if (cls === 'sea') {
        this.seaWest = Math.min(this.seaWest, west);
        this.seaEast = Math.max(this.seaEast, east);
        this.seaSouth = Math.min(this.seaSouth, south);
        this.seaNorth = Math.max(this.seaNorth, north);
      }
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

  /** Polygons overlapping the rectangle, in drawing order. */
  query(west: number, south: number, east: number, north: number): Poly[] {
    const i0 = Math.max(this.cellW, Math.floor(west / CELL));
    const i1 = Math.min(this.cellE, Math.floor(east / CELL));
    const j0 = Math.max(this.cellS, Math.floor(south / CELL));
    const j1 = Math.min(this.cellN, Math.floor(north / CELL));
    if (i0 > i1 || j0 > j1) return [];
    const hit = (p: Poly) => p.east >= west && p.west <= east && p.north >= south && p.south <= north;
    // A box covering many cells: scanning every polygon once is cheaper than visiting the cells.
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > this.polys.length) return this.polys.filter(hit);
    const seen = new Set<number>();
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        for (const idx of this.grid.get(i * 100000 + j) ?? []) if (hit(this.polys[idx])) seen.add(idx);
      }
    }
    return [...seen].sort((a, b) => a - b).map((k) => this.polys[k]);
  }

  /** The class drawn on top at a point (the last polygon containing it), or undefined. */
  classAt(lon: number, lat: number): string | undefined {
    let top: string | undefined;
    for (const p of this.query(lon, lat, lon, lat)) {
      if (lon < p.west || lon > p.east || lat < p.south || lat > p.north) continue;
      let inside = false;
      for (const ring of p.rings) {
        for (let k = 0, j = ring.length - 2; k < ring.length; j = k, k += 2) {
          const yi = ring[k + 1];
          const yj = ring[j + 1];
          if (yi > lat !== yj > lat && lon < ((ring[j] - ring[k]) * (lat - yi)) / (yj - yi) + ring[k]) inside = !inside;
        }
      }
      if (inside) top = p.cls;
    }
    return top;
  }

  /**
   * The top class at every point of a regular grid (row-major, north to south, west to east, as the
   * terrain heightmap is laid out): the same answer as `classAt` per point, but each polygon's edges
   * are walked once per row instead of once per point. Unclassified points are -1; `classes` maps the
   * returned indices to class names.
   */
  classGrid(
    west: number,
    south: number,
    east: number,
    north: number,
    nx: number,
    ny: number,
    /** If given, skip the work (empty grid) when no polygon of these classes overlaps the area. */
    needs?: readonly string[],
  ): { grid: Int16Array; classes: string[] } {
    const grid = new Int16Array(nx * ny).fill(-1);
    const classes: string[] = [];
    const polys = this.query(west, south, east, north);
    if (needs && !polys.some((p) => needs.includes(p.cls))) return { grid, classes };
    const dx = nx > 1 ? (east - west) / (nx - 1) : 0;
    const dy = ny > 1 ? (north - south) / (ny - 1) : 0;
    const xs: number[] = [];
    for (const p of polys) {
      let ci = classes.indexOf(p.cls);
      if (ci < 0) ci = classes.push(p.cls) - 1;
      const j0 = Math.max(0, Math.ceil((north - p.north) / (dy || 1) - 1e-9));
      const j1 = Math.min(ny - 1, Math.floor((north - p.south) / (dy || 1) + 1e-9));
      const i0 = Math.max(0, Math.ceil((p.west - west) / (dx || 1) - 1e-9));
      const i1 = Math.min(nx - 1, Math.floor((p.east - west) / (dx || 1) + 1e-9));
      if (j0 > j1 || i0 > i1) continue;
      for (let j = j0; j <= j1; j++) {
        const lat = north - dy * j;
        // Every crossing of this row by the polygon's rings (all rings: even-odd, like classAt).
        xs.length = 0;
        const bands = bandsOf(p);
        const edges = bands.edges[Math.min(bands.n - 1, Math.max(0, Math.floor((lat - p.south) / bands.h)))];
        for (let e = 0; e < edges.length; e += 4) {
          const xi = edges[e], yi = edges[e + 1], xj = edges[e + 2], yj = edges[e + 3];
          if (yi > lat !== yj > lat) xs.push(((xj - xi) * (lat - yi)) / (yj - yi) + xi);
        }
        if (xs.length < 2) continue;
        xs.sort((u, v) => u - v);
        // classAt counts crossings strictly right of the point (lon < x); walk the row west to east.
        let c = 0;
        for (let i = i0; i <= i1; i++) {
          const lon = west + dx * i;
          while (c < xs.length && xs[c] <= lon) c++;
          if ((xs.length - c) % 2 === 1) grid[j * nx + i] = ci;
        }
      }
    }
    return { grid, classes };
  }

  /**
   * Distance in metres from each point of a regular grid (laid out as in `classGrid`) to the OSM coastline,
   * up to `max`; points further away read `max`. Edges where the study area cuts the sea are not coast.
   */
  coastDistance(west: number, south: number, east: number, north: number, nx: number, ny: number, max: number): Float32Array {
    const out = new Float32Array(nx * ny).fill(max);
    const mx = 111_320 * Math.cos((17.73 * Math.PI) / 180);
    const my = 110_650;
    const dx = (east - west) / (nx - 1);
    const dy = (north - south) / (ny - 1);
    const padX = max / mx;
    const padY = max / my;
    const onCut = (x: number, y: number) =>
      Math.abs(x - this.seaWest) < 1e-6 || Math.abs(x - this.seaEast) < 1e-6 || Math.abs(y - this.seaSouth) < 1e-6 || Math.abs(y - this.seaNorth) < 1e-6;
    for (const p of this.query(west - padX, south - padY, east + padX, north + padY)) {
      if (p.cls !== 'sea') continue;
      for (const ring of p.rings) {
        for (let k = 0, m = ring.length - 2; k < ring.length; m = k, k += 2) {
          const x1 = ring[m], y1 = ring[m + 1], x2 = ring[k], y2 = ring[k + 1];
          // Only the points within `max` of this edge's bounding box can be nearer than they already are.
          const i0 = Math.max(0, Math.ceil((Math.min(x1, x2) - padX - west) / dx));
          const i1 = Math.min(nx - 1, Math.floor((Math.max(x1, x2) + padX - west) / dx));
          const j0 = Math.max(0, Math.ceil((north - Math.max(y1, y2) - padY) / dy));
          const j1 = Math.min(ny - 1, Math.floor((north - Math.min(y1, y2) + padY) / dy));
          if (i0 > i1 || j0 > j1 || (onCut(x1, y1) && onCut(x2, y2))) continue;
          const ex = (x2 - x1) * mx;
          const ey = (y2 - y1) * my;
          const len2 = ex * ex + ey * ey || 1;
          for (let j = j0; j <= j1; j++) {
            const py = (north - dy * j - y1) * my;
            for (let i = i0; i <= i1; i++) {
              const px = (west + dx * i - x1) * mx;
              const t = Math.min(1, Math.max(0, (px * ex + py * ey) / len2));
              const d = Math.hypot(px - ex * t, py - ey * t);
              if (d < out[j * nx + i]) out[j * nx + i] = d;
            }
          }
        }
      }
    }
    return out;
  }

  seaFromData(lon: number, lat: number) {
    return lon >= this.seaWest && lon <= this.seaEast && lat >= this.seaSouth && lat <= this.seaNorth;
  }
}

/** A polygon's edges bucketed by latitude band, so a scanline only visits edges near its row. Built on first use. */
interface Bands {
  n: number;
  h: number;
  /** Per band: x1, y1, x2, y2 for each edge that spans the band. */
  edges: number[][];
}
const BANDS = new WeakMap<Poly, Bands>();

function bandsOf(p: Poly): Bands {
  let b = BANDS.get(p);
  if (b) return b;
  const vertices = p.rings.reduce((n, r) => n + r.length / 2, 0);
  const n = Math.max(1, Math.min(1024, Math.ceil(vertices / 8)));
  const h = (p.north - p.south) / n || 1;
  const edges: number[][] = Array.from({ length: n }, () => []);
  for (const ring of p.rings) {
    for (let k = 0, m = ring.length - 2; k < ring.length; m = k, k += 2) {
      const x1 = ring[m], y1 = ring[m + 1], x2 = ring[k], y2 = ring[k + 1];
      const b0 = Math.max(0, Math.floor((Math.min(y1, y2) - p.south) / h));
      const b1 = Math.min(n - 1, Math.floor((Math.max(y1, y2) - p.south) / h));
      // Same orientation as classAt's (k, j) pair: yi/xi is the edge's end, yj/xj its start.
      for (let q = b0; q <= b1; q++) edges[q].push(x2, y2, x1, y1);
    }
  }
  b = { n, h, edges };
  BANDS.set(p, b);
  return b;
}

let loading: Promise<LanduseIndex | undefined> | undefined;

/** The land-use index, or undefined if the file can't be loaded (callers fall back gracefully). */
export function loadLanduse(): Promise<LanduseIndex | undefined> {
  loading ??= (async () => {
    try {
      const res = await fetchWithTimeout(URL);
      if (!res.ok) return undefined;
      return new LanduseIndex((await res.json()) as LanduseData);
    } catch (e) {
      console.warn('[vizag] land use unavailable', e);
      return undefined;
    }
  })();
  return loading;
}
