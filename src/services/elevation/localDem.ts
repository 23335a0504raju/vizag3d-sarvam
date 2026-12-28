import type { LonLat } from '../../types';
import { fetchWithTimeout } from '../../utils/fetchWithTimeout';

/**
 * Copernicus GLO-30 terrain for Vizag, pre-processed by scripts/data/build_terrain.py
 * into two Int16 grids (decimetres of WGS84 ellipsoidal height):
 * - core:  1 arc-second (~30 m) over the city
 * - outer: 6 arc-seconds (~180 m) over the surrounding hills and coast
 * No API, no key, no quota: the files are served with the site.
 */

interface GridMeta {
  west: number;
  south: number;
  east: number;
  north: number;
  width: number;
  height: number;
  file: string;
  scale: number;
  geoid: number[][];
}

interface DemMeta {
  source: string;
  attribution: string;
  note: string;
  grids: { core: GridMeta; outer: GridMeta };
}

interface Grid extends GridMeta {
  data: Int16Array;
}

/** Raw access to one grid, for map rendering (relief imagery). */
export interface DemRaster {
  west: number;
  south: number;
  east: number;
  north: number;
  width: number;
  height: number;
  /** Ellipsoidal height in metres at column i, row j (row 0 = north). */
  at(i: number, j: number): number;
}

export interface LocalDem {
  readonly rasters: { core: DemRaster; outer: DemRaster };
  readonly attribution: string;
  readonly source: string;
  /** WGS84 ellipsoidal height in metres, or undefined outside the grids. */
  ellipsoidal(lon: number, lat: number): number | undefined;
  /** Height above mean sea level (EGM2008), metres. */
  aboveSeaLevel(lon: number, lat: number): number | undefined;
  /** Geoid undulation N (ellipsoidal = orthometric + N); about -72 m in Vizag. */
  undulation(lon: number, lat: number): number;
  covers(lon: number, lat: number): boolean;
  readonly bounds: { west: number; south: number; east: number; north: number };
}

const BASE = `${import.meta.env.BASE_URL}data/terrain/`;
let pending: Promise<LocalDem> | undefined;

export function loadLocalDem(): Promise<LocalDem> {
  pending ??= load().catch((e) => {
    pending = undefined;
    throw e;
  });
  return pending;
}

/**
 * fetch() with retries: core.bin is 1.5 MB gzipped and can take 10 s or more on mobile data, where one dropped
 * request used to leave the whole visit on a flat globe. Retries network errors and 5xx answers, 4 tries in all.
 */
async function fetchRetry(url: string): Promise<Response> {
  let last: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500 * 2 ** (attempt - 1)));
    try {
      // A stalled download (seen on a cold CDN edge) used to hang the loading screen at "Loading terrain" for good.
      const res = await fetchWithTimeout(url, 12_000, 1);
      if (res.ok || res.status < 500) return res;
      last = new Error(`HTTP ${res.status}`);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

async function load(): Promise<LocalDem> {
  const metaRes = await fetchRetry(`${BASE}vizag-dem.json`);
  if (!metaRes.ok) throw new Error(`terrain metadata: HTTP ${metaRes.status}`);
  const meta = (await metaRes.json()) as DemMeta;
  const grids = await Promise.all(
    (['core', 'outer'] as const).map(async (name) => {
      const g = meta.grids[name];
      let buf: ArrayBuffer | undefined;
      // The body can also break off mid-download: read it inside the retry.
      for (let attempt = 0; !buf; attempt++) {
        const res = await fetchRetry(`${BASE}${g.file}`);
        if (!res.ok) throw new Error(`terrain ${name}: HTTP ${res.status}`);
        try {
          buf = await res.arrayBuffer();
        } catch (e) {
          if (attempt >= 2) throw e;
        }
      }
      if (buf.byteLength !== g.width * g.height * 2) throw new Error(`terrain ${name}: unexpected size`);
      return { ...g, data: new Int16Array(buf) } as Grid;
    }),
  );
  return createDem(meta, grids[0], grids[1]);
}

function inside(g: GridMeta, lon: number, lat: number) {
  return lon >= g.west && lon <= g.east && lat >= g.south && lat <= g.north;
}

function bilinear(g: Grid, lon: number, lat: number): number {
  const fx = ((lon - g.west) / (g.east - g.west)) * (g.width - 1);
  const fy = ((g.north - lat) / (g.north - g.south)) * (g.height - 1);
  const x0 = Math.min(Math.max(Math.floor(fx), 0), g.width - 2);
  const y0 = Math.min(Math.max(Math.floor(fy), 0), g.height - 2);
  const tx = Math.min(Math.max(fx - x0, 0), 1);
  const ty = Math.min(Math.max(fy - y0, 0), 1);
  const i = y0 * g.width + x0;
  const d = g.data;
  const h =
    d[i] * (1 - tx) * (1 - ty) + d[i + 1] * tx * (1 - ty) + d[i + g.width] * (1 - tx) * ty + d[i + g.width + 1] * tx * ty;
  return h * g.scale;
}

function lattice(g: GridMeta, lon: number, lat: number): number {
  const n = g.geoid.length - 1;
  const fx = Math.min(Math.max(((lon - g.west) / (g.east - g.west)) * n, 0), n);
  const fy = Math.min(Math.max(((g.north - lat) / (g.north - g.south)) * n, 0), n);
  const x0 = Math.min(Math.floor(fx), n - 1);
  const y0 = Math.min(Math.floor(fy), n - 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const r = g.geoid;
  return (
    r[y0][x0] * (1 - tx) * (1 - ty) + r[y0][x0 + 1] * tx * (1 - ty) + r[y0 + 1][x0] * (1 - tx) * ty + r[y0 + 1][x0 + 1] * tx * ty
  );
}

function createDem(meta: DemMeta, core: Grid, outer: Grid): LocalDem {
  const ellipsoidal = (lon: number, lat: number) => {
    if (inside(core, lon, lat)) return bilinear(core, lon, lat);
    if (inside(outer, lon, lat)) return bilinear(outer, lon, lat);
    return undefined;
  };
  const undulation = (lon: number, lat: number) => lattice(outer, lon, lat);
  const raster = (g: Grid): DemRaster => ({
    west: g.west,
    south: g.south,
    east: g.east,
    north: g.north,
    width: g.width,
    height: g.height,
    at: (i, j) => g.data[j * g.width + i] * g.scale,
  });
  return {
    rasters: { core: raster(core), outer: raster(outer) },
    attribution: meta.attribution,
    source: meta.source,
    ellipsoidal,
    undulation,
    aboveSeaLevel(lon, lat) {
      const h = ellipsoidal(lon, lat);
      return h === undefined ? undefined : h - undulation(lon, lat);
    },
    covers: (lon, lat) => inside(outer, lon, lat),
    bounds: { west: outer.west, south: outer.south, east: outer.east, north: outer.north },
  };
}

export function demElevation(dem: LocalDem, p: LonLat) {
  return dem.aboveSeaLevel(p.lon, p.lat);
}
