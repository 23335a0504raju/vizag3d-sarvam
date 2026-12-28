import { Credit, Event, GeographicTilingScheme, ImageryLayer, Rectangle, type ImageryProvider } from 'cesium';
import type { LocalDem } from '../../services/elevation/localDem';
import { coastLattice, paintBeaches, paintBunker, paintSea } from './beachPaint';
import { slowFrames, viewMoving } from '../frameCost';
import { loadLanduse, type LanduseIndex, type Poly } from './landuse';
import { COVER_CREDIT, loadCover, type CoverIndex } from './cover';
import { loadRoads, ROAD_BRIDGE, ROAD_ONEWAY, ROAD_ZEBRA, type Road, type RoadsIndex } from './roadsData';

/**
 * "Drawn map": the miniature-model ground. Each imagery tile is painted in the
 * browser at its own resolution, so coastlines and land-use edges stay crisp
 * at any zoom:
 * 1. relief: land tinted by height and hill-shaded from the Copernicus grid
 *    (sampled per tile, so shading is smooth rather than 30 m blocks);
 * 2. sea from the OpenStreetMap coastline (inside the study area) or from the
 *    DEM's 0 m line (outside it);
 * 3. land cover (./cover.ts, ESA WorldCover) where OpenStreetMap maps no land use, then the land-use fills from
 *    OpenStreetMap (./landuse.ts), with soft edges at close range;
 * 4. the shore (./beachPaint.ts): stylised shallows that lighten towards the coast, beaches with wet sand,
 *    grain and ripples, and a lighter rim inside lakes;
 * 5. the OpenStreetMap roads (optional). Painting them into the tiles costs nothing per frame; draping
 *    26,000 roads as ground polylines cut the frame rate from about 53 to 16 fps.
 * Nothing is fetched at runtime beyond the site's own files.
 */

const TILE = 256;

/**
 * Road style per class (major, secondary, local, service, path): asphalt colour, carriageway width in metres
 * for a two-way road and for one carriageway of a one-way or divided road (used when OSM maps no `lanes`),
 * the narrowest it is drawn in pixels, and the coarsest tile (metres per pixel) at which the class is drawn.
 * Roads look like real ones: grey asphalt, light footpath kerbs on the main roads, and close up white edge
 * lines, dashed centre and lane lines, zebra crossings where OSM maps them, and flyovers with a shadow.
 * Widths follow OSM `lanes` (3.4 m a lane) where mapped (582 ways), otherwise the class default; markings
 * follow the lanes and one-way tags, so they are a likely layout, not a survey of the paint on the road.
 */
const ROAD_STYLE: { colour: string; metres: number; oneway: number; minPx: number; maxMpp: number }[] = [
  { colour: '#74777b', metres: 14, oneway: 7.5, minPx: 1.6, maxMpp: Infinity },
  { colour: '#7e8084', metres: 10, oneway: 6.5, minPx: 1.3, maxMpp: Infinity },
  { colour: '#96989a', metres: 6, oneway: 5, minPx: 0.9, maxMpp: 7 },
  { colour: '#abacaa', metres: 4, oneway: 3.5, minPx: 0.8, maxMpp: 3.5 },
  { colour: 'rgba(176,156,120,0.75)', metres: 2, oneway: 2, minPx: 0.8, maxMpp: 3 },
];
const LANE_M = 3.4;
/** Footpath and kerb either side of major and secondary roads (decoration: OSM maps few sidewalks here). */
const KERB = '#d7dce2';
const KERB_M = 1.8;
/** Multiplies the night tile (see paint); lighting.ts brightens the layer by about its inverse. */
const NIGHT_DARKEN = 'rgb(100,104,122)';
const MARK = 'rgb(248,247,240)';
/** Road markings are painted on tiles finer than this (metres per pixel: zoom levels 18 to 20). */
const MARK_MPP = 0.8;

interface RoadPx {
  r: Road;
  metres: number;
  w: number;
  px: Float32Array;
}

/** Carriageway width in metres: from OSM `lanes` where mapped, else the class default. */
function roadMetres(r: Road): number {
  const s = ROAD_STYLE[r.cls];
  if (r.cls >= 4) return s.metres;
  const lanes = r.flags & 15;
  const oneway = (r.flags & ROAD_ONEWAY) !== 0;
  if (lanes) return Math.max(lanes * LANE_M, oneway ? 3 : 5.5);
  return oneway ? s.oneway : s.metres;
}

/** Traces a polyline (pixel pairs) shifted sideways by `d` pixels (left of travel for d > 0). */
function traceOffset(ctx: CanvasRenderingContext2D, p: Float32Array, d: number) {
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    let nx = 0;
    let ny = 0;
    let ax = 0;
    let ay = 0;
    if (i > 0) {
      const dx = p[2 * i] - p[2 * i - 2];
      const dy = p[2 * i + 1] - p[2 * i - 1];
      const l = Math.hypot(dx, dy) || 1;
      nx += dy / l;
      ny -= dx / l;
    }
    if (i < n - 1) {
      const dx = p[2 * i + 2] - p[2 * i];
      const dy = p[2 * i + 3] - p[2 * i + 1];
      const l = Math.hypot(dx, dy) || 1;
      ax = dy / l;
      ay = -dx / l;
      nx += ax;
      ny += ay;
    }
    const l = Math.hypot(nx, ny) || 1;
    nx /= l;
    ny /= l;
    // Keep the offset line parallel through bends (miter), limited on sharp turns.
    const k = i > 0 && i < n - 1 ? 1 / Math.max(0.5, nx * ax + ny * ay) : 1;
    const x = p[2 * i] + nx * d * k;
    const y = p[2 * i + 1] + ny * d * k;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

type RGB = [number, number, number];
const SEA: RGB = [150, 199, 204];

/**
 * How the map is toned for the time of day. The globe is lit by multiplying the map's colours by the light's,
 * and the Sunset sun is orange (lighting.ts, #ffc08a): the cyan sea came out olive. For Sunset the water is
 * painted divided by that light (and scaled to fit 0-255), so under it the sea looks about as it does by day.
 * Only the water: the land is meant to take the warm light. A tile-time change, so it costs nothing per frame.
 */
export type MapTone = 'day' | 'sunset' | 'night';
const SUNSET_LIGHT: RGB = [1, 0xc0 / 255, 0x8a / 255];
const SUNSET_SCALE = 0.7;
const toneWater = (tone: MapTone) =>
  tone === 'sunset'
    ? (c: RGB): RGB => [0, 1, 2].map((i) => Math.min(255, Math.round((c[i] * SUNSET_SCALE) / SUNSET_LIGHT[i]))) as RGB
    : (c: RGB): RGB => c;
const hex = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const unhex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const SEA_EDGE = 'rgba(255,255,255,0.4)';
/** Lakes and reservoirs: a lighter rim inside the shore. */
const LAKE_RIM: [number, string][] = [
  [14, '#acd3d8'],
  [5, '#c2e0df'],
];

/** Fill colour and opacity of each land-use class (over the shaded relief). Sea and beaches: ./beachPaint.ts. */
const FILL: Record<string, [string, number]> = {
  residential: ['#e7ebef', 0.75],
  commercial: ['#e3e6ee', 0.8],
  industrial: ['#dadde2', 0.8],
  institutional: ['#e9e6da', 0.8],
  farmland: ['#e2e5b6', 0.7],
  aerodrome: ['#e2e5e9', 0.8],
  forest: ['#93b882', 0.85],
  scrub: ['#b7c993', 0.75],
  grass: ['#c6dc9e', 0.75],
  park: ['#a3cf8a', 0.9],
  cemetery: ['#bcd0a5', 0.85],
  pitch: ['#98cf84', 0.95],
  wetland: ['#b2d0c0', 0.85],
  water: ['#9cc9d3', 1],
  parking: ['#dcdfe3', 0.85],
  pier: ['#d1d5da', 1],
};

/** Classes drawn over the beaches (they follow 'beach' in the land-use file's drawing order). */
const OVER_BEACH = new Set(['wetland', 'water', 'parking', 'pier']);

const TINTS: [number, RGB][] = [
  [0, [236, 239, 241]],
  [40, [230, 235, 234]],
  [120, [220, 227, 210]],
  [300, [204, 210, 174]],
  [700, [186, 196, 156]],
  [1400, [214, 205, 180]],
];

function tint(h: number): RGB {
  for (let k = 1; k < TINTS.length; k++) {
    if (h <= TINTS[k][0]) {
      const [h0, c0] = TINTS[k - 1];
      const [h1, c1] = TINTS[k];
      const t = Math.max(0, (h - h0) / (h1 - h0));
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return TINTS[TINTS.length - 1][1];
}

/** `tint` tabulated every 0.5 m from 0 to 1,400 m (below 0 it is the 0 m colour, above 1,400 m the top one). */
const TINT_STEP = 0.5;
const TINT_LUT = (() => {
  const n = Math.round(1400 / TINT_STEP) + 1;
  const lut = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const [r, g, b] = tint(k * TINT_STEP);
    lut[k * 3] = r;
    lut[k * 3 + 1] = g;
    lut[k * 3 + 2] = b;
  }
  return lut;
})();
const TINT_MAX = TINT_LUT.length / 3 - 1;

/**
 * Tiles are painted on the main thread (a few ms to a few tens of ms each). Cesium asks for many at once when
 * the view changes, and painting them all inside one frame stalled zooming. Instead each request joins a queue
 * that is worked through between frames, PAINT_BUDGET_MS at a time, newest first (the tiles for where the
 * camera is now, rather than where it was a moment ago). On a phone that draws slowly, one tile and then a pause while
 * the view moves: the coarser ground already there stays up, and the finger gets the frames.
 */
const PAINT_BUDGET_MS = 8;
const PAINT_PAUSE_MS = 120;
const paintJobs: (() => void)[] = [];
let paintPending = false;
const paintChannel = new MessageChannel();
paintChannel.port1.onmessage = () => {
  paintPending = false;
  const start = performance.now();
  const gently = slowFrames() && viewMoving();
  do paintJobs.pop()?.();
  while (!gently && paintJobs.length && performance.now() - start < PAINT_BUDGET_MS);
  if (!paintJobs.length) return;
  if (!gently) return schedulePaint();
  paintPending = true;
  window.setTimeout(() => {
    paintPending = false;
    schedulePaint();
  }, PAINT_PAUSE_MS);
};
function schedulePaint() {
  if (paintPending) return;
  paintPending = true;
  paintChannel.port2.postMessage(0);
}
function queuePaint<T>(job: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    paintJobs.push(() => {
      try {
        resolve(job());
      } catch (e) {
        reject(e);
      }
    });
    schedulePaint();
  });
}

/** One small canvas reused for every tile's cover lattice (painting is one tile at a time). */
let coverScratch: HTMLCanvasElement | undefined;
function coverCanvas(size: number): HTMLCanvasElement {
  coverScratch ??= document.createElement('canvas');
  coverScratch.width = size;
  coverScratch.height = size;
  return coverScratch;
}

class DrawnMapProvider {
  readonly tilingScheme = new GeographicTilingScheme();
  readonly tileWidth = TILE;
  readonly tileHeight = TILE;
  readonly minimumLevel = 0;
  readonly maximumLevel = 20;
  readonly tileDiscardPolicy = undefined;
  readonly errorEvent = new Event();
  readonly hasAlphaChannel = false;
  readonly proxy = undefined;
  readonly credit: Credit;
  readonly rectangle: Rectangle;

  /** Water colours for this tone (see MapTone). */
  private readonly water: (c: RGB) => RGB;
  private readonly sea: RGB;
  /** Night: main roads glow with sodium street lighting (paintRoads). */
  private readonly night: boolean;
  private readonly seaCss: string;
  private readonly lakeCss: string;
  private readonly lakeRim: [number, string][];

  constructor(
    private readonly dem: LocalDem,
    private readonly landuse: LanduseIndex | undefined,
    osmTimestamp: string | undefined,
    private readonly roads: RoadsIndex | undefined,
    private readonly cover: CoverIndex | undefined,
    tone: MapTone = 'day',
  ) {
    this.night = tone === 'night';
    this.water = toneWater(tone);
    this.sea = this.water(SEA);
    this.seaCss = `rgb(${this.sea.join(',')})`;
    this.lakeCss = hex(this.water(unhex(FILL.water[0])));
    this.lakeRim = LAKE_RIM.map(([m, c]) => [m, hex(this.water(unhex(c)))]);
    const b = dem.bounds;
    this.rectangle = Rectangle.fromDegrees(b.west, b.south, b.east, b.north);
    this.credit = new Credit(
      `Drawn map: relief from Copernicus DEM GLO-30${landuse ? `; coastline and land use © OpenStreetMap contributors${osmTimestamp ? ` (${osmTimestamp.slice(0, 10)})` : ''}` : ''}${cover ? `; ground cover ${COVER_CREDIT}` : ''}`,
    );
  }

  getTileCredits() {
    return [];
  }

  pickFeatures() {
    return undefined;
  }

  requestImage(x: number, y: number, level: number): Promise<HTMLCanvasElement> {
    const r = this.tilingScheme.tileXYToRectangle(x, y, level);
    const deg = 180 / Math.PI;
    return queuePaint(() => this.paint(r.west * deg, r.south * deg, r.east * deg, r.north * deg));
  }

  private paint(west: number, south: number, east: number, north: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = TILE;
    canvas.height = TILE;
    const ctx = canvas.getContext('2d')!;
    this.paintRelief(ctx, west, south, east, north);
    if (this.cover?.touches(west, south, east, north)) this.paintCover(ctx, west, south, east, north);
    if (this.landuse) this.paintLanduse(ctx, west, south, east, north);
    // Night: the ground is darkened here and the lamp glow painted on top of it at full strength, then the layer is
    // brightened to match (lighting.ts, NIGHT_MAP_BOOST). Net, the ground looks as before and the lights glow.
    let darkened = false;
    const darken = () => {
      if (!this.night || darkened) return;
      darkened = true;
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = NIGHT_DARKEN;
      ctx.fillRect(0, 0, TILE, TILE);
      ctx.restore();
    };
    if (this.roads) this.paintRoads(ctx, west, south, east, north, darken);
    darken();
    return canvas;
  }

  /** Height tint and hill shading, computed on a coarse lattice and interpolated per pixel. */
  private paintRelief(ctx: CanvasRenderingContext2D, west: number, south: number, east: number, north: number) {
    const dem = this.dem;
    const G = 33; // lattice points per side (every 8 px)
    const step = TILE / (G - 1);
    const heights = new Float32Array(G * G);
    const shades = new Float32Array(G * G);
    const midLat = (south + north) / 2;
    const N = dem.undulation((west + east) / 2, midLat);
    const d = 0.00025; // ~27 m: gradient over about one DEM cell, so shading looks the same at every zoom
    const mx = d * 111_320 * Math.cos((midLat * Math.PI) / 180);
    const my = d * 110_574;
    const az = (315 * Math.PI) / 180;
    const alt = (45 * Math.PI) / 180;
    const lx = Math.sin(az) * Math.cos(alt);
    const ly = Math.cos(az) * Math.cos(alt);
    const lz = Math.sin(alt);
    const H = (lon: number, lat: number) => (dem.ellipsoidal(lon, lat) ?? N) - N;
    for (let j = 0; j < G; j++) {
      const lat = north - ((north - south) * j) / (G - 1);
      for (let i = 0; i < G; i++) {
        const lon = west + ((east - west) * i) / (G - 1);
        const h = H(lon, lat);
        const gx = (H(lon + d, lat) - H(lon - d, lat)) / (2 * mx);
        const gy = (H(lon, lat + d) - H(lon, lat - d)) / (2 * my);
        const shade = (-gx * lx - gy * ly + lz) / Math.hypot(gx, gy, 1);
        heights[j * G + i] = h;
        shades[j * G + i] = Math.max(0.6, Math.min(1.1, 0.64 + (shade / lz) * 0.38));
      }
    }
    const lu = this.landuse;
    const img = ctx.createImageData(TILE, TILE);
    const data = img.data;
    // Hot loop (65,536 pixels a tile): no closures or arrays per pixel.
    const seaKnown = lu !== undefined;
    const sea = this.sea;
    for (let py = 0; py < TILE; py++) {
      const fy = py / step;
      const j0 = Math.min(G - 2, Math.floor(fy));
      const ty = fy - j0;
      const lat = north - ((north - south) * (py + 0.5)) / TILE;
      for (let px = 0; px < TILE; px++) {
        const fx = px / step;
        const i0 = Math.min(G - 2, Math.floor(fx));
        const tx = fx - i0;
        const k = j0 * G + i0;
        const w00 = (1 - tx) * (1 - ty), w01 = tx * (1 - ty), w10 = (1 - tx) * ty, w11 = tx * ty;
        const h = heights[k] * w00 + heights[k + 1] * w01 + heights[k + G] * w10 + heights[k + G + 1] * w11;
        const o = (py * TILE + px) * 4;
        if (h < 0.8 && !(seaKnown && lu.seaFromData(west + ((east - west) * (px + 0.5)) / TILE, lat))) {
          data[o] = sea[0];
          data[o + 1] = sea[1];
          data[o + 2] = sea[2];
        } else {
          const sh = shades[k] * w00 + shades[k + 1] * w01 + shades[k + G] * w10 + shades[k + G + 1] * w11;
          const t = h <= 0 ? 0 : Math.min(TINT_MAX, Math.round(h / TINT_STEP)) * 3;
          data[o] = Math.min(255, TINT_LUT[t] * sh);
          data[o + 1] = Math.min(255, TINT_LUT[t + 1] * sh);
          data[o + 2] = Math.min(255, TINT_LUT[t + 2] * sh);
        }
        data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  /**
   * Land cover under the OpenStreetMap fills: sampled on a lattice every 4 px (blending the 18 m cells) and
   * stretched over the tile, so edges are soft and the cost is small at any zoom. The sea and OSM's own land use
   * are painted over it afterwards; the data has those areas cleared already.
   */
  private paintCover(ctx: CanvasRenderingContext2D, west: number, south: number, east: number, north: number) {
    const G = 65;
    const step = TILE / (G - 1);
    const rgba = new Float32Array(4);
    const img = new ImageData(G, G);
    for (let j = 0; j < G; j++) {
      const lat = north - ((north - south) * j) / (G - 1);
      for (let i = 0; i < G; i++) {
        this.cover!.sample(west + ((east - west) * i) / (G - 1), lat, rgba, 0);
        const o = (j * G + i) * 4;
        img.data[o] = rgba[0];
        img.data[o + 1] = rgba[1];
        img.data[o + 2] = rgba[2];
        img.data[o + 3] = rgba[3] * 255;
      }
    }
    const small = coverCanvas(G);
    small.getContext('2d')!.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, -step / 2, -step / 2, TILE + step, TILE + step);
    ctx.restore();
  }

  private paintRoads(ctx: CanvasRenderingContext2D, west: number, south: number, east: number, north: number, beforeGlow: () => void) {
    const sx = TILE / (east - west);
    const sy = TILE / (north - south);
    const m = ((east - west) * 111_320 * Math.cos((((south + north) / 2) * Math.PI) / 180)) / TILE;
    // Look a little beyond the tile so a road just outside it still paints its edge (widest roads ~30 m).
    const pad = (Math.max(3, (30 + 2 * KERB_M) / m) + 3) / sx;
    const found = this.roads!.query(west - pad, south - pad, east + pad, north + pad);
    if (!found.length) return;

    const items: RoadPx[] = [];
    for (const r of found) {
      const s = ROAD_STYLE[r.cls];
      if (m >= s.maxMpp) continue;
      const c = r.coords;
      const px: number[] = [];
      let lx = Infinity;
      let ly = Infinity;
      for (let k = 0; k < c.length; k += 2) {
        const x = (c[k] - west) * sx;
        const y = (north - c[k + 1]) * sy;
        // Skip vertices under half a pixel apart (keep the last one so the line ends where it should).
        if (Math.abs(x - lx) + Math.abs(y - ly) < 0.5 && k < c.length - 2) continue;
        px.push(x, y);
        lx = x;
        ly = y;
      }
      if (px.length < 4) continue;
      const metres = roadMetres(r);
      items.push({ r, metres, w: Math.max(s.minPx, metres / m), px: Float32Array.from(px) });
    }

    const trace = (p: Float32Array) => {
      ctx.moveTo(p[0], p[1]);
      for (let k = 2; k < p.length; k += 2) ctx.lineTo(p[k], p[k + 1]);
    };
    /** Strokes the roads in one colour, batched by width. */
    const stroke = (list: RoadPx[], width: (it: RoadPx) => number, colour: string) => {
      const groups = new Map<number, RoadPx[]>();
      for (const it of list) {
        const w = Math.round(width(it) * 4) / 4;
        const g = groups.get(w);
        if (g) g.push(it);
        else groups.set(w, [it]);
      }
      ctx.strokeStyle = colour;
      for (const [w, g] of groups) {
        ctx.beginPath();
        for (const it of g) trace(it.px);
        ctx.lineWidth = w;
        ctx.stroke();
      }
    };

    const marks = m < MARK_MPP;
    const markPx = Math.max(0.6, 0.15 / m);
    const markAlpha = Math.min(1, 0.15 / m / 0.6 + 0.35);
    const dash = [3 / m, 4.5 / m];
    /** Edge lines, centre line and lane lines on major and secondary roads (and any road with lanes mapped). */
    const markings = (list: RoadPx[]) => {
      ctx.save();
      ctx.lineCap = 'butt';
      ctx.strokeStyle = MARK;
      ctx.globalAlpha = markAlpha;
      ctx.lineWidth = markPx;
      const solid: [Float32Array, number][] = [];
      const dashed: [Float32Array, number][] = [];
      for (const it of list) {
        const { r, metres } = it;
        if (r.cls > 2 || metres < 5.5 || (r.cls === 2 && !(r.flags & 15))) continue;
        const half = (metres / 2 - 0.35) / m;
        const oneway = (r.flags & ROAD_ONEWAY) !== 0;
        if (r.cls <= 1) {
          solid.push([it.px, half], [it.px, -half]);
        }
        const lanes = Math.max(oneway ? 1 : 2, (r.flags & 15) || Math.round(metres / LANE_M));
        // Lane lines across the carriageway; a two-way road's centre line is one of them.
        for (let k = 1; k < lanes; k++) dashed.push([it.px, (-metres / 2 + (k * metres) / lanes) / m]);
      }
      ctx.beginPath();
      for (const [p, d] of solid) traceOffset(ctx, p, d);
      ctx.stroke();
      ctx.setLineDash(dash);
      ctx.beginPath();
      for (const [p, d] of dashed) traceOffset(ctx, p, d);
      ctx.stroke();
      ctx.restore();
    };

    /** Footpath kerbs (close up), then asphalt, minor classes first so major roads sit on top. */
    const surface = (list: RoadPx[]) => {
      if (m < 6) {
        const kerbed = list.filter((it) => it.r.cls <= 1);
        stroke(kerbed, (it) => it.w + Math.max(1.4, (2 * KERB_M) / m), KERB);
      }
      for (let c = ROAD_STYLE.length - 1; c >= 0; c--) {
        const list2 = list.filter((it) => it.r.cls === c);
        if (list2.length) stroke(list2, (it) => it.w, ROAD_STYLE[c].colour);
      }
    };

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const ground = items.filter((it) => !(it.r.flags & ROAD_BRIDGE));
    const bridges = items.filter((it) => it.r.flags & ROAD_BRIDGE && it.r.cls <= 3);
    surface(ground);
    if (marks) {
      markings(ground);
      // Zebra crossings: a 3 m band of 0.5 m stripes along the mapped crossing.
      const zebras = items.filter((it) => it.r.flags & ROAD_ZEBRA);
      if (zebras.length) {
        ctx.save();
        ctx.lineCap = 'butt';
        ctx.setLineDash([0.5 / m, 0.5 / m]);
        ctx.globalAlpha = markAlpha;
        stroke(zebras, () => 3 / m, MARK);
        ctx.restore();
      }
    }
    if (bridges.length) {
      // Flyovers and bridges on top, with a soft shadow to the south-east and a light parapet edge.
      const off = Math.min(6, Math.max(1, 3 / m));
      ctx.save();
      ctx.translate(off * 0.6, off);
      stroke(bridges, (it) => it.w + 1, 'rgba(45,35,25,0.28)');
      ctx.restore();
      stroke(bridges, (it) => it.w + Math.max(1, 1.2 / m), '#e3e7ec');
      surface(bridges.map((it) => it));
      if (marks) markings(bridges);
    }
    if (this.night) {
      ctx.restore();
      beforeGlow();
      ctx.save();
      this.paintStreetLights(ctx, ground.concat(bridges), m);
    }
    ctx.restore();
  }

  /**
   * Night: street lighting on the main roads. Added to the colours already painted ('lighter'), so it glows
   * rather than covers. A soft warm halo and a brighter core on every major and secondary road, and from about
   * 1.5 m a pixel, lamp points either side of the carriageway every 35 m (the spacing is a typical one, not a
   * survey: the lamps' real positions are not mapped). The globe's own light dims the tile, hence the strong values.
   */
  private paintStreetLights(ctx: CanvasRenderingContext2D, items: RoadPx[], m: number) {
    const lit = items.filter((it) => it.r.cls <= 2);
    if (!lit.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash([]);
    // Roads of one width go into one path, so overlapping roads and junctions don't add their glow twice.
    const stroke = (list: RoadPx[], width: (it: RoadPx) => number, colour: string) => {
      const groups = new Map<number, RoadPx[]>();
      for (const it of list) {
        const w = Math.round(width(it) * 2) / 2;
        const g = groups.get(w);
        if (g) g.push(it);
        else groups.set(w, [it]);
      }
      ctx.strokeStyle = colour;
      for (const [w, g] of groups) {
        ctx.lineWidth = w;
        ctx.beginPath();
        for (const it of g) {
          ctx.moveTo(it.px[0], it.px[1]);
          for (let k = 2; k < it.px.length; k += 2) ctx.lineTo(it.px[k], it.px[k + 1]);
        }
        ctx.stroke();
      }
    };
    const major = lit.filter((it) => it.r.cls <= 1);
    const secondary = lit.filter((it) => it.r.cls === 2);
    // The cool night light and its dark base turned yellow-amber olive; measured, these colours come out amber.
    // Halo about 9 m either side on main roads, 5 m on secondary ones; then the lit carriageway.
    stroke(major, (it) => it.w + Math.max(3, 18 / m), 'rgba(255,120,25,0.16)');
    stroke(secondary, (it) => it.w + Math.max(2, 10 / m), 'rgba(255,120,25,0.11)');
    stroke(major, (it) => it.w * 1.05 + 1, 'rgba(255,155,45,0.55)');
    stroke(secondary, (it) => it.w * 1.05 + 1, 'rgba(255,150,40,0.42)');
    if (m < 1.5) {
      const gap = 35 / m;
      const r = Math.max(1.3, 0.9 / m);
      for (const it of lit) {
        const side = it.w / 2 + Math.max(1, (it.r.cls <= 1 ? KERB_M : 0.8) / m);
        let next = gap / 2;
        let travelled = 0;
        for (let k = 0; k + 3 < it.px.length; k += 2) {
          const x0 = it.px[k], y0 = it.px[k + 1];
          const dx = it.px[k + 2] - x0, dy = it.px[k + 3] - y0;
          const len = Math.hypot(dx, dy);
          if (!len) continue;
          const nx = -dy / len, ny = dx / len;
          for (; next < travelled + len; next += gap) {
            const d = next - travelled;
            const x = x0 + (dx * d) / len, y = y0 + (dy * d) / len;
            for (const sgn of [-1, 1]) {
              const lx = x + nx * side * sgn, ly = y + ny * side * sgn;
              const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, r * 5);
              g.addColorStop(0, 'rgba(255,190,90,0.6)');
              g.addColorStop(1, 'rgba(255,120,25,0)');
              ctx.fillStyle = g;
              ctx.fillRect(lx - r * 5, ly - r * 5, r * 10, r * 10);
              ctx.fillStyle = 'rgba(255,225,150,1)';
              ctx.beginPath();
              ctx.arc(lx, ly, r, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          travelled += len;
        }
      }
    }
    ctx.restore();
  }

  private paintLanduse(ctx: CanvasRenderingContext2D, west: number, south: number, east: number, north: number) {
    const sx = TILE / (east - west);
    const sy = TILE / (north - south);
    const minArea = 1.5 / (sx * sy); // skip polygons smaller than ~1.5 px
    const metresPerPx = ((east - west) * 111_320) / TILE;
    const close = metresPerPx < 4;
    const trace = (p: Poly) => {
      ctx.beginPath();
      for (const ring of p.rings) {
        ctx.moveTo((ring[0] - west) * sx, (north - ring[1]) * sy);
        for (let k = 2; k < ring.length; k += 2) ctx.lineTo((ring[k] - west) * sx, (north - ring[k + 1]) * sy);
        ctx.closePath();
      }
    };
    // Like trace(), but leaves out sea edges that run along the cut of the study area (not a real shore).
    const lu = this.landuse!;
    const onCut = (x: number, y: number) =>
      Math.abs(x - lu.seaWest) < 1e-6 || Math.abs(x - lu.seaEast) < 1e-6 || Math.abs(y - lu.seaSouth) < 1e-6 || Math.abs(y - lu.seaNorth) < 1e-6;
    const traceShore = (p: Poly) => {
      ctx.beginPath();
      for (const ring of p.rings) {
        ctx.moveTo((ring[0] - west) * sx, (north - ring[1]) * sy);
        for (let k = 2; k < ring.length; k += 2) {
          const x = (ring[k] - west) * sx;
          const y = (north - ring[k + 1]) * sy;
          const cut = p.cls === 'sea' && onCut(ring[k - 2], ring[k - 1]) && onCut(ring[k], ring[k + 1]);
          if (cut) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
    };
    /** Bands inside a water polygon, `d` metres from its shore, widest first. */
    const bands = (p: Poly, list: [number, string][]) => {
      ctx.save();
      trace(p);
      ctx.clip('evenodd');
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.globalAlpha = 1;
      for (const [d, colour] of list) {
        const w = (2 * d) / metresPerPx;
        if (w < 1.5) continue;
        traceShore(p);
        ctx.strokeStyle = colour;
        ctx.lineWidth = w;
        ctx.stroke();
      }
      ctx.restore();
    };
    const polys = lu.query(west, south, east, north);
    const tile = { west, south, east, north };
    let lattice: Float32Array | undefined;
    const coast = () => (lattice ??= coastLattice(lu, tile));
    // Beaches are painted together, including any just outside the tile whose sand reaches into it.
    let beachesDone = false;
    const beaches = () => {
      if (beachesDone) return;
      beachesDone = true;
      const pad = 40 / 110_650;
      const near = lu.query(west - pad, south - pad, east + pad, north + pad);
      const sand = near.filter((p) => p.cls === 'beach' && (p.east - p.west) * (p.north - p.south) >= minArea);
      if (sand.length) paintBeaches(ctx, tile, sand, near.filter((p) => p.cls === 'sea'), coast());
    };
    // Shaded land shows through the fills a little, so hills keep their relief.
    for (const p of polys) {
      if (OVER_BEACH.has(p.cls)) beaches();
      if (p.cls === 'beach' || (p.east - p.west) * (p.north - p.south) < minArea) continue;
      // Groynes are modelled in 3D (groyneLayer.ts); the sea shows around them.
      if (p.cls === 'groyne') continue;
      if (p.cls === 'bunker') {
        paintBunker(ctx, tile, p);
        continue;
      }
      if (p.cls === 'sea') {
        trace(p);
        ctx.globalAlpha = 1;
        ctx.fillStyle = this.seaCss;
        ctx.fill('evenodd');
        if (metresPerPx < 60) {
          ctx.save();
          ctx.clip('evenodd');
          paintSea(ctx, coast(), this.water);
          ctx.restore();
        }
        if (metresPerPx < 20) {
          // Surf: a bright line along the shore.
          ctx.save();
          trace(p);
          ctx.clip('evenodd');
          traceShore(p);
          ctx.lineJoin = 'round';
          ctx.strokeStyle = SEA_EDGE;
          ctx.lineWidth = Math.max(1.2, 2.5 / metresPerPx);
          ctx.stroke();
          ctx.restore();
        }
        continue;
      }
      const [fill, alpha] = FILL[p.cls] ?? ['#e5e8eb', 0.6];
      const colour = p.cls === 'water' ? this.lakeCss : fill;
      trace(p);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colour;
      ctx.fill('evenodd');
      if (p.cls === 'water' && metresPerPx < 6) bands(p, this.lakeRim);
      if (close && p.cls !== 'residential' && p.cls !== 'water') {
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#6c7580';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    beaches();
    ctx.globalAlpha = 1;
  }
}

/**
 * Loads the land-use file (optional: without it the map is relief and DEM coastline only) and, with
 * `roads`, the road network to paint into the tiles (if it fails to load, the map is drawn without it).
 */
export async function createDrawnMap(dem: LocalDem, opts: { roads: boolean; tone?: MapTone }): Promise<ImageryLayer> {
  const [landuse, roads, cover] = await Promise.all([
    loadLanduse(),
    opts.roads
      ? loadRoads().catch((e) => {
          console.warn('[vizag] roads unavailable', e);
          return undefined;
        })
      : undefined,
    loadCover().catch((e) => {
      console.warn('[vizag] land cover unavailable', e);
      return undefined;
    }),
  ]);
  const provider = new DrawnMapProvider(dem, landuse, landuse?.osmTimestamp, roads, cover, opts.tone) as unknown as ImageryProvider;
  return new ImageryLayer(provider);
}
