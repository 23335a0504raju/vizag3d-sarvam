import { fetchData } from '../utils/fetchWithTimeout';
/**
 * Population density from Meta's High Resolution Population Density Maps (HRSL, CC BY 4.0), bundled at
 * public/data/population/ by scripts/data/build_population.py: people per 30 m cell over the 3D study area, modelled
 * from satellite-detected buildings and census totals. It is a good picture of density at street and ward scale and
 * not a count of the people in any one building. The grid is smoothed (about 100 m) before it is shown or read, so
 * a single cell's noise doesn't read as a fact.
 */
export interface PopulationMeta {
  source: string;
  url: string;
  west: number;
  south: number;
  east: number;
  north: number;
  width: number;
  height: number;
  scale: number;
  total: number;
}

/** Density stops, people per km², and their colours (RGB 0-1): blue, cyan, green-yellow, orange, magenta. */
const RAMP: [number, [number, number, number]][] = [
  [1500, [0.1, 0.45, 0.95]],
  [5000, [0.15, 0.85, 1.0]],
  [12000, [0.7, 0.95, 0.3]],
  [22000, [1.0, 0.65, 0.15]],
  [40000, [1.0, 0.2, 0.5]],
];
export const POP_LEGEND = RAMP.map(([d, c]) => ({ density: d, css: `rgb(${c.map((v) => Math.round(v * 255)).join(',')})` }));

export function rampColour(density: number): [number, number, number, number] {
  if (density <= 0) return [0, 0, 0, 0];
  const alpha = Math.min(1, density / 3000);
  if (density <= RAMP[0][0]) return [...RAMP[0][1], alpha];
  for (let i = 1; i < RAMP.length; i++) {
    if (density <= RAMP[i][0]) {
      const t = (density - RAMP[i - 1][0]) / (RAMP[i][0] - RAMP[i - 1][0]);
      const a = RAMP[i - 1][1];
      const b = RAMP[i][1];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, alpha];
    }
  }
  return [...RAMP[RAMP.length - 1][1], alpha];
}

/** Box blur of a grid along rows then columns, radius r cells, edges treated as empty. */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    let sum = 0;
    const row = y * w;
    for (let x = -r; x <= r; x++) if (x >= 0 && x < w) sum += src[row + x];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum * k;
      const add = x + r + 1;
      const del = x - r;
      if (add < w) sum += src[row + add];
      if (del >= 0) sum -= src[row + del];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) if (y >= 0 && y < h) sum += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum * k;
      const add = y + r + 1;
      const del = y - r;
      if (add < h) sum += tmp[add * w + x];
      if (del >= 0) sum -= tmp[del * w + x];
    }
  }
  return out;
}

export class Population {
  /** Smoothed density, people per km², rows north to south. */
  readonly density: Float32Array;

  private constructor(
    readonly meta: PopulationMeta,
    counts: Float32Array,
  ) {
    const { width: w, height: h, north, south, east, west } = meta;
    // Cell area at the middle latitude, km².
    const lat = (north + south) / 2;
    const cell = (((north - south) / h) * 110.574 * ((east - west) / w) * 111.32 * Math.cos((lat * Math.PI) / 180));
    // Two box passes of radius 2 cells (about 60 m) make a soft kernel about 100 m across.
    const smooth = blur(blur(counts, w, h, 2), w, h, 2);
    this.density = smooth.map((v) => v / cell);
  }

  static async load(): Promise<Population> {
    const base = `${import.meta.env.BASE_URL}data/population/`;
    const [metaRes, binRes] = await Promise.all([fetchData(`${base}vizag-pop.json`), fetchData(`${base}vizag-pop.bin`)]);
    if (!metaRes.ok || !binRes.ok) throw new Error(`population ${metaRes.status}/${binRes.status}`);
    const meta = (await metaRes.json()) as PopulationMeta;
    const raw = new Uint16Array(await binRes.arrayBuffer());
    const counts = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) counts[i] = raw[i] / meta.scale;
    return new Population(meta, counts);
  }

  /** People per km² around a point (smoothed over about 100 m); undefined outside the grid. */
  densityAt(lon: number, lat: number): number | undefined {
    const { west, east, north, south, width, height } = this.meta;
    if (lon < west || lon >= east || lat <= south || lat > north) return undefined;
    const x = Math.floor(((lon - west) / (east - west)) * width);
    const y = Math.floor(((north - lat) / (north - south)) * height);
    return this.density[y * width + x];
  }

  /** People modelled within `radius` metres of a point (smoothed grid, so approximate at the edge of the circle). */
  peopleWithin(lon: number, lat: number, radius: number): number | undefined {
    const { west, east, north, south, width, height } = this.meta;
    if (lon < west || lon >= east || lat <= south || lat > north) return undefined;
    const cx = ((lon - west) / (east - west)) * width;
    const cy = ((north - lat) / (north - south)) * height;
    const mx = ((east - west) / width) * 111_320 * Math.cos((lat * Math.PI) / 180);
    const my = ((north - south) / height) * 110_574;
    const rx = Math.ceil(radius / mx);
    const ry = Math.ceil(radius / my);
    let km2 = 0;
    let people = 0;
    for (let y = Math.max(0, Math.floor(cy) - ry); y <= Math.min(height - 1, Math.floor(cy) + ry); y++) {
      for (let x = Math.max(0, Math.floor(cx) - rx); x <= Math.min(width - 1, Math.floor(cx) + rx); x++) {
        if (Math.hypot((x + 0.5 - cx) * mx, (y + 0.5 - cy) * my) > radius) continue;
        people += this.density[y * width + x] * ((mx * my) / 1e6);
        km2 += (mx * my) / 1e6;
      }
    }
    return km2 ? people : undefined;
  }

  /** The colour texture for the shader: RGBA8, rows north to south, alpha = how much there is to show. */
  texture(): Uint8Array {
    const out = new Uint8Array(this.density.length * 4);
    for (let i = 0; i < this.density.length; i++) {
      const [r, g, b, a] = rampColour(this.density[i]);
      out.set([Math.round(r * 255), Math.round(g * 255), Math.round(b * 255), Math.round(a * 255)], i * 4);
    }
    return out;
  }
}

let loading: Promise<Population> | undefined;
export const loadPopulation = () => (loading ??= Population.load().catch((e) => ((loading = undefined), Promise.reject(e))));
