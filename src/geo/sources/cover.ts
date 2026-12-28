import { fetchWithTimeout } from '../../utils/fetchWithTimeout';
/**
 * Land cover for ground the OpenStreetMap land use leaves blank: ESA WorldCover 2021 (CC BY 4.0), cut down and
 * cleared of everything OSM already paints by scripts/data/build_cover.py into an 8-bit PNG
 * (public/data/cover/vizag-cover.png). Pixel values: 0 nothing, 1 tree cover, 2 shrub, 3 grass, 4 cropland,
 * 5 wetland or mangrove. Cells are about 18 m, so the drawn map blends neighbours instead of showing squares.
 */
const URL = `${import.meta.env.BASE_URL}data/cover/vizag-cover.png`;

/** The area the PNG covers (scripts/data/build_cover.py). */
const WEST = 83.14;
const SOUTH = 17.58;
const EAST = 83.46;
const NORTH = 17.95;
/** Width of the fade at the edge of that area (degrees, about 1.5 km), so the cover doesn't end in a hard line. */
const FADE = 0.014;

/** Fill colour and opacity per code (over the shaded relief, which should stay visible). */
const PAINT: [number, number, number, number][] = [
  [0, 0, 0, 0],
  [157, 189, 139, 0.72], // tree cover
  [183, 201, 147, 0.7], // shrub
  [198, 220, 158, 0.62], // grass
  [226, 229, 182, 0.62], // cropland
  [178, 208, 192, 0.72], // wetland, mangrove
];

export const COVER_CREDIT = '© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium (CC BY 4.0)';

export class CoverIndex {
  constructor(
    private readonly codes: Uint8Array,
    private readonly cols: number,
    private readonly rows: number,
  ) {}

  /** Whether a tile rectangle touches the covered area. */
  touches(west: number, south: number, east: number, north: number): boolean {
    return east > WEST && west < EAST && north > SOUTH && south < NORTH;
  }

  /**
   * Colour and opacity at a point, blending the four nearest cells so edges are soft: premultiplied sums
   * into `out` (r, g, b, a), where a is the covered share times the class opacity.
   */
  sample(lon: number, lat: number, out: Float32Array, o: number): void {
    // Outside the area there is no data: don't stretch the edge cells outwards (they streaked the map).
    const edge = Math.min(lon - WEST, EAST - lon, lat - SOUTH, NORTH - lat);
    if (edge <= 0) {
      out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
      return;
    }
    const fx = ((lon - WEST) / (EAST - WEST)) * this.cols - 0.5;
    const fy = ((NORTH - lat) / (NORTH - SOUTH)) * this.rows - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    let r = 0, g = 0, b = 0, a = 0;
    for (let k = 0; k < 4; k++) {
      const x = Math.min(this.cols - 1, Math.max(0, x0 + (k & 1)));
      const y = Math.min(this.rows - 1, Math.max(0, y0 + (k >> 1)));
      const code = this.codes[y * this.cols + x];
      if (!code) continue;
      const w = (k & 1 ? tx : 1 - tx) * (k >> 1 ? ty : 1 - ty);
      const [pr, pg, pb, pa] = PAINT[code];
      r += w * pa * pr;
      g += w * pa * pg;
      b += w * pa * pb;
      a += w * pa;
    }
    out[o] = a ? r / a : 0;
    out[o + 1] = a ? g / a : 0;
    out[o + 2] = a ? b / a : 0;
    out[o + 3] = edge < FADE ? a * (edge / FADE) : a;
  }
}

let loading: Promise<CoverIndex> | undefined;

export function loadCover(): Promise<CoverIndex> {
  loading ??= (async () => {
    const res = await fetchWithTimeout(URL);
    if (!res.ok) throw new Error(`cover: HTTP ${res.status}`);
    const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
    const { width, height } = bitmap; // read before close(), which zeroes them
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const codes = new Uint8Array(width * height);
    for (let i = 0; i < codes.length; i++) codes[i] = rgba[i * 4];
    bitmap.close();
    return new CoverIndex(codes, width, height);
  })();
  loading.catch(() => (loading = undefined));
  return loading;
}
