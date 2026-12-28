import { breather } from '../../utils/breathe';
import { fetchWithTimeout } from '../../utils/fetchWithTimeout';
/**
 * Building pads: the terrain is levelled under buildings on uneven ground, the way a real site is cut into a
 * slope. The data (scripts/data/build_pads.py) gives each pad's footprint and its ground height, the same
 * height the building is drawn at, so walls meet the ground evenly all round and the roof is not buried.
 *
 * The 30 m terrain model is only a base: a pad is applied to a terrain tile only where the mesh is fine
 * enough to show it (samples closer than MAX_SPACING metres), and is blended into the natural height over
 * BLEND metres outside the footprint. Pads are layout, not survey: where a building really stands on a
 * terrace or a cut, the terrace is a guess from the 30 m model.
 */

const URL = `${import.meta.env.BASE_URL}data/buildings-pads.json`;
const LARGE_URL = `${import.meta.env.BASE_URL}data/buildings-pads-large.json`;
const Q = 1e5;
const MY = 110_650;
const MX = 111_320 * Math.cos((17.73 * Math.PI) / 180);
/**
 * Pads are applied to terrain tiles whose samples are this close (m) or closer. A coarser tile can't draw a house-sized
 * pad, but it can draw a big one (the cricket ground, about 200 m across): a pad at least LARGE samples wide is applied
 * at any spacing, or on a phone's coarser far tiles the natural slope pokes up through the field.
 */
const MAX_SPACING = 6;
const LARGE = 8;
/** Distance (m) over which the pad blends into the natural terrain. */
const BLEND = 5;
const CELL = 0.001; // degrees, for the spatial index

interface Pad {
  height: number;
  /** The footprint's smaller side of its bounding box (m). */
  size: number;
  /** lon, lat pairs. */
  ring: Float64Array;
  west: number;
  south: number;
  east: number;
  north: number;
}

export class PadIndex {
  private readonly pads: Pad[] = [];
  private readonly grid = new Map<number, number[]>();
  private largest = 0;

  /** Built in slices: thousands of footprints at once held a phone for half a second. */
  static async from(data: { pads: number[][] }): Promise<PadIndex> {
    const index = new PadIndex();
    const breathe = breather();
    for (const e of data.pads) {
      index.add(e);
      const pause = breathe();
      if (pause) await pause;
    }
    return index;
  }

  private add(e: number[]) {
    const n = (e.length - 1) / 2;
    const ring = new Float64Array(n * 2);
    let x = 0;
    let y = 0;
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    for (let k = 0; k < n; k++) {
      x += e[1 + k * 2];
      y += e[2 + k * 2];
      const lon = x / Q;
      const lat = y / Q;
      ring[k * 2] = lon;
      ring[k * 2 + 1] = lat;
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
    const size = Math.min((east - west) * MX, (north - south) * MY);
    const idx = this.pads.push({ height: e[0] / 10, size, ring, west, south, east, north }) - 1;
    this.largest = Math.max(this.largest, size);
    for (let i = Math.floor(west / CELL); i <= Math.floor(east / CELL); i++) {
      for (let j = Math.floor(south / CELL); j <= Math.floor(north / CELL); j++) {
        const key = i * 100000 + j;
        const list = this.grid.get(key);
        if (list) list.push(idx);
        else this.grid.set(key, [idx]);
      }
    }
  }

  get size() {
    return this.pads.length;
  }

  /**
   * Levels `out` (an n×n grid of ellipsoidal heights, north row first, covering the rectangle) under the pads.
   * Returns true if anything changed.
   */
  apply(out: Float32Array, west: number, south: number, east: number, north: number, n: number): boolean {
    const spacing = ((north - south) * MY) / (n - 1);
    const minSize = spacing > MAX_SPACING ? spacing * LARGE : 0;
    if (minSize > this.largest) return false;
    const mx = BLEND / MX;
    const my = BLEND / MY;
    const seen = new Set<number>();
    for (let i = Math.floor((west - mx) / CELL); i <= Math.floor((east + mx) / CELL); i++) {
      for (let j = Math.floor((south - my) / CELL); j <= Math.floor((north + my) / CELL); j++) {
        for (const p of this.grid.get(i * 100000 + j) ?? []) if (this.pads[p].size >= minSize) seen.add(p);
      }
    }
    if (!seen.size) return false;
    const natural = Float32Array.from(out);
    const best = new Float32Array(out.length);
    const dx = (east - west) / (n - 1);
    const dy = (north - south) / (n - 1);
    let changed = false;
    for (const idx of seen) {
      const p = this.pads[idx];
      const i0 = Math.max(0, Math.ceil((p.west - mx - west) / dx));
      const i1 = Math.min(n - 1, Math.floor((p.east + mx - west) / dx));
      const j0 = Math.max(0, Math.ceil((north - (p.north + my)) / dy));
      const j1 = Math.min(n - 1, Math.floor((north - (p.south - my)) / dy));
      for (let j = j0; j <= j1; j++) {
        const y = (north - j * dy) * MY;
        for (let i = i0; i <= i1; i++) {
          const x = (west + i * dx) * MX;
          const d = distanceOutside(p.ring, x, y);
          if (d >= BLEND) continue;
          const t = d <= 0 ? 1 : 1 - d / BLEND;
          const w = t * t * (3 - 2 * t);
          const k = j * n + i;
          if (w > best[k]) {
            best[k] = w;
            out[k] = natural[k] + (p.height - natural[k]) * w;
            changed = true;
          }
        }
      }
    }
    return changed;
  }
}

/** Distance (m) from (x, y), in lon·MX / lat·MY metres, to the polygon's outside: 0 inside it. */
function distanceOutside(ring: Float64Array, x: number, y: number): number {
  let inside = false;
  let best = Infinity;
  for (let k = 0, j = ring.length - 2; k < ring.length; j = k, k += 2) {
    const x1 = ring[j] * MX, y1 = ring[j + 1] * MY, x2 = ring[k] * MX, y2 = ring[k + 1] * MY;
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
    const ex = x2 - x1, ey = y2 - y1;
    const t = Math.min(1, Math.max(0, ((x - x1) * ex + (y - y1) * ey) / (ex * ex + ey * ey || 1)));
    const d = Math.hypot(x - x1 - ex * t, y - y1 - ey * t);
    if (d < best) best = d;
  }
  return inside ? 0 : best;
}

const load = (url: string) => {
  let loading: Promise<PadIndex | undefined> | undefined;
  return () =>
    (loading ??= (async () => {
      try {
        const res = await fetchWithTimeout(url);
        if (!res.ok) return undefined;
        return await PadIndex.from((await res.json()) as { pads: number[][] });
      } catch (e) {
        console.warn('[vizag] building pads unavailable', e);
        return undefined;
      }
    })());
};

/** Every pad (1.4 MB), for ground seen up close; undefined if the file can't be loaded (the terrain is left as it is). */
export const loadPads = load(URL);
/** The pads wide enough to show from afar (scripts/data/split_pads.py): all the opening view needs. */
export const loadLargePads = load(LARGE_URL);
/** Whether a terrain tile with samples this far apart (m) shows small pads too, and so needs the whole file. */
export const needsAllPads = (spacing: number) => spacing <= MAX_SPACING;
