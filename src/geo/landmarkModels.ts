import {
  BoundingSphere,
  BoxGeometry,
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  ComponentDatatype,
  Credit,
  CylinderGeometry,
  EllipsoidGeometry,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  GeometryInstance,
  Math as CMath,
  Matrix3,
  Matrix4,
  PerInstanceColorAppearance,
  ShadowMode,
  PolygonGeometry,
  PolygonHierarchy,
  Primitive,
  PrimitiveType,
  Transforms,
  type CesiumWidget,
} from 'cesium';
import { breather, nextFrame } from '../utils/breathe';
import { stadiumParts, type StadiumDoc } from './stadiumModel';
import { stationParts, type StationDoc } from './stationModel';
import { apartmentParts, type ApartmentsDoc } from './apartmentModel';
import { fetchData } from '../utils/fetchWithTimeout';

/**
 * Simple 3D models of the landmark objects, built in code (no third-party models). Positions, headings
 * and sizes come from the objects' own OpenStreetMap outlines, measured by scripts/data/build_landmarks.py
 * (public/data/landmarks/vizag-landmark-objects.json). The shapes themselves (sail, wings, decks, tiers,
 * figures) are stylised. The building footprints these models stand in for are hidden in the tiles.
 */
const URL = `${import.meta.env.BASE_URL}data/landmarks/vizag-landmark-objects.json`;
const STATUES_URL = `${import.meta.env.BASE_URL}data/beach/vizag-beach-statues.json`;
const STADIUM_URL = `${import.meta.env.BASE_URL}data/landmarks/vizag-stadium.json`;
const STATION_URL = `${import.meta.env.BASE_URL}data/landmarks/vizag-station.json`;
const APARTMENTS_URL = `${import.meta.env.BASE_URL}data/landmarks/vizag-apartments.json`;
const ATTRACTIONS_URL = `${import.meta.env.BASE_URL}data/landmarks/vizag-attractions.json`;

export const MODELS_CREDIT = new Credit('Landmark models: stylised, built in code; positions, outlines and headings from OpenStreetMap (ODbL)');

interface ObjectDoc {
  kind: 'submarine' | 'aircraft' | 'wreck' | 'memorial' | 'lighthouse' | 'temple' | 'statue';
  osm: string;
  lon: number;
  lat: number;
  heading: number;
  length?: number;
  width?: number;
  outline?: [number, number][];
  towerHeight?: number | null;
  height?: number;
}
interface Doc {
  objects: ObjectDoc[];
  tanks: { lon: number; lat: number; diameter: number; height: number }[];
  cranes: { lon: number; lat: number; heading: number }[];
  /** Since 2026-12-18 (the industrial belt): chimneys and goods conveyors. */
  chimneys?: { lon: number; lat: number; height: number; diameter: number }[];
  conveyors?: { osm: string; line: [number, number][] }[];
}

/**
 * Tanks and cranes inside the port's own box open the Vizag Port card; those at the refinery, Gangavaram port and the
 * steel plant open nothing (no card describes them yet).
 */
const inPort = (lon: number, lat: number) => lat >= 17.67 && lat <= 17.72 && lon >= 83.25 && lon <= 83.31;
const industryOf = (lon: number, lat: number) => (inPort(lon, lat) ? 'vizag-port' : 'industry');

/** The landmark (drawer) each object belongs to. */
const LANDMARK_OF: Record<ObjectDoc['kind'], string> = {
  submarine: 'ins-kursura',
  aircraft: 'tu-142',
  memorial: 'victory-at-sea',
  statue: 'kailasagiri',
  wreck: 'tenneti-park',
  lighthouse: 'dolphins-nose',
  temple: 'simhachalam',
}; // tanks, cranes, chimneys and conveyors: industryOf()

type Shape =
  | { box: [number, number, number] }
  | { cyl: { length: number; top: number; bottom: number; slices?: number } }
  | { ell: [number, number, number] }
  /** A surface of its own: triangle corners, x y z repeated (drawn two-sided). */
  | { tri: number[] };

/** One part in the model's frame: x right, y forward (the heading), z up, metres; `at` is the part's centre. */
export interface Part {
  shape: Shape;
  at: [number, number, number];
  /** Degrees: yaw about z (counter-clockwise), pitch about x (90 lays a cylinder's top along -y; positive tilts +y upwards), roll about y (negative tilts +x upwards). */
  yaw?: number;
  pitch?: number;
  roll?: number;
  color: string;
  /** Drawn unshaded, so it stays bright at Night (floodlamps). */
  glow?: boolean;
  /** Drawn unshaded and only at Night (lit windows). */
  night?: boolean;
}

const VF = PerInstanceColorAppearance.VERTEX_FORMAT;

/** Flat-shaded triangles as a geometry: each triangle gets its own normal. */
function surface(tri: number[]): Geometry {
  const normals = new Float32Array(tri.length);
  const e1 = new Cartesian3();
  const e2 = new Cartesian3();
  const n = new Cartesian3();
  for (let i = 0; i < tri.length; i += 9) {
    Cartesian3.fromElements(tri[i + 3] - tri[i], tri[i + 4] - tri[i + 1], tri[i + 5] - tri[i + 2], e1);
    Cartesian3.fromElements(tri[i + 6] - tri[i], tri[i + 7] - tri[i + 1], tri[i + 8] - tri[i + 2], e2);
    Cartesian3.cross(e1, e2, n);
    // A sliver with no area (two corners together) still needs a normal.
    if (Cartesian3.magnitudeSquared(n) < 1e-9) Cartesian3.clone(Cartesian3.UNIT_Z, n);
    Cartesian3.normalize(n, n);
    for (let k = 0; k < 9; k += 3) normals.set([n.x, n.y, n.z], i + k);
  }
  const attributes = new GeometryAttributes();
  attributes.position = new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: Float64Array.from(tri) });
  attributes.normal = new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: normals });
  // Sequential indices: Cesium can't batch geometries with and without indices into one primitive (the night
  // lights mix window panes with boxes and slabs).
  const count = tri.length / 3;
  const indices = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
  for (let i = 0; i < count; i++) indices[i] = i;
  return new Geometry({ attributes, indices, primitiveType: PrimitiveType.TRIANGLES, boundingSphere: BoundingSphere.fromVertices(tri) });
}

function geometry(shape: Shape): Geometry | undefined {
  if ('tri' in shape) return surface(shape.tri);
  if ('box' in shape) return BoxGeometry.createGeometry(BoxGeometry.fromDimensions({ dimensions: new Cartesian3(...shape.box), vertexFormat: VF }));
  if ('cyl' in shape) {
    const c = shape.cyl;
    return CylinderGeometry.createGeometry(new CylinderGeometry({ length: c.length, topRadius: c.top, bottomRadius: c.bottom, slices: c.slices ?? 14, vertexFormat: VF }));
  }
  return EllipsoidGeometry.createGeometry(new EllipsoidGeometry({ radii: new Cartesian3(...shape.ell), stackPartitions: 10, slicePartitions: 14, vertexFormat: VF }));
}

// ------------------------------------------------------------------ the models

function submarine(o: ObjectDoc): Part[] {
  const L = o.length ?? 90;
  const R = 3.75; // beam 7.5 m (see the INS Kursura facts)
  const z = R + 1.2;
  const hull = '#3d4550';
  const Lm = 0.68 * L;
  const yc = 0.02 * L;
  return [
    { shape: { cyl: { length: Lm, top: R, bottom: R, slices: 16 } }, at: [0, yc, z], pitch: 90, color: hull },
    { shape: { ell: [R, 0.12 * L, R] }, at: [0, yc + Lm / 2, z], color: hull },
    { shape: { cyl: { length: 0.2 * L, top: 0.5, bottom: R, slices: 16 } }, at: [0, yc - Lm / 2 - 0.1 * L, z], pitch: 90, color: hull },
    { shape: { box: [2.4, Lm * 1.05, 1.0] }, at: [0, yc, z + R - 0.1], color: '#4a535f' },
    { shape: { box: [2.6, 0.13 * L, 5.5] }, at: [0, 0.1 * L, z + R + 2.6], color: hull },
    { shape: { box: [0.4, 3, 4] }, at: [0, -0.5 * L, z + 1.5], color: hull },
    ...[-0.25, 0, 0.25].map((f): Part => ({ shape: { box: [R * 2.2, 2, 1.6] }, at: [0, f * L, 0.8], color: '#cfc8bb' })),
  ];
}

function aircraft(o: ObjectDoc): Part[] {
  const L = o.length ?? 49.5;
  const W = o.width ?? 50;
  const r = 1.5;
  const z = 4.6;
  const skin = '#d3d6da';
  const dark = '#5a5f66';
  const sweep = 35;
  const tan = Math.tan(CMath.toRadians(sweep));
  const cos = Math.cos(CMath.toRadians(sweep));
  const root = 0.05 * L;
  const half = W / 2 - 1.2;
  const parts: Part[] = [
    { shape: { cyl: { length: 0.78 * L, top: r, bottom: r } }, at: [0, 0.02 * L, z], pitch: 90, color: skin },
    { shape: { ell: [r, 0.09 * L, r] }, at: [0, 0.41 * L, z], color: skin },
    { shape: { cyl: { length: 0.14 * L, top: 0.35, bottom: r } }, at: [0, -0.44 * L, z], pitch: 90, color: skin },
    // Fin, leaning back, and the main and nose gear.
    { shape: { box: [0.45, 7, 8.5] }, at: [0, -0.4 * L, z + r + 3.6], pitch: 30, color: skin },
    { shape: { box: [0.6, 0.6, z - r] }, at: [0, 0.38 * L, (z - r) / 2], color: dark },
    { shape: { box: [1.0, 3, z - r + 0.2] }, at: [4, 0, (z - r) / 2], color: dark },
    { shape: { box: [1.0, 3, z - r + 0.2] }, at: [-4, 0, (z - r) / 2], color: dark },
  ];
  for (const s of [1, -1]) {
    // Wing: a thin box along the swept span.
    const len = half / cos;
    parts.push({
      shape: { box: [len, 5.2, 0.45] },
      at: [s * (1.2 + half / 2), root - (half / 2) * tan, z - 0.2],
      yaw: -s * sweep,
      color: skin,
    });
    // Tailplane, swept 30°, low on the tail.
    parts.push({
      shape: { box: [7.4 / Math.cos(CMath.toRadians(30)), 3.0, 0.35] },
      at: [s * 3.7, -0.43 * L - 3.7 * Math.tan(CMath.toRadians(30)), z + 0.2],
      yaw: -s * 30,
      color: skin,
    });
    // Two engines per side with contra-rotating propellers (shown as discs).
    for (const f of [0.26, 0.52]) {
      const x = s * (1.2 + f * half);
      const y = root - f * half * tan;
      parts.push({ shape: { cyl: { length: 7, top: 0.85, bottom: 0.85, slices: 10 } }, at: [x, y + 1.2, z - 0.6], pitch: 90, color: skin });
      parts.push({ shape: { cyl: { length: 0.25, top: 2.6, bottom: 2.6, slices: 16 } }, at: [x, y + 5.0, z - 0.6], pitch: 90, color: dark });
    }
  }
  return parts;
}

function wreck(o: ObjectDoc): Part[] {
  const L = o.length ?? 80;
  const w = o.width ?? 12;
  const rb = w * 0.577; // triangle with side w
  const hullFront = -0.07 * L + 0.41 * L;
  return [
    { shape: { box: [w, 0.82 * L, 7] }, at: [0, -0.07 * L, 2], color: '#7d4f36' },
    { shape: { cyl: { length: 7, top: rb, bottom: rb, slices: 3 } }, at: [0, hullFront + rb / 2, 2], yaw: 90, color: '#7d4f36' },
    { shape: { box: [w * 0.82, 0.14 * L, 7] }, at: [0, -0.36 * L, 9], color: '#d9d2c3' },
    { shape: { box: [w * 0.66, 0.09 * L, 3] }, at: [0, -0.36 * L, 14], color: '#e6e0d3' },
    { shape: { cyl: { length: 5, top: 1.2, bottom: 1.4 } }, at: [0, -0.42 * L, 16.5], color: '#9a6a48' },
    { shape: { box: [0.5, 0.5, 10] }, at: [0, 0.2 * L, 10.5], color: '#9a6a48' },
  ];
}

function lighthouse(o: ObjectDoc): Part[] {
  const H = o.towerHeight ?? 12.8;
  const shaft = H - 3;
  return [
    { shape: { cyl: { length: shaft, top: 2.2, bottom: 2.7, slices: 8 } }, at: [0, 0, shaft / 2], color: '#f4f1ea' },
    { shape: { cyl: { length: 0.35, top: 3.0, bottom: 3.0, slices: 8 } }, at: [0, 0, shaft], color: '#3f444b' },
    { shape: { cyl: { length: 2, top: 1.5, bottom: 1.5, slices: 8 } }, at: [0, 0, shaft + 1.2], color: '#f1cf6a' },
    { shape: { ell: [1.6, 1.6, 1.0] }, at: [0, 0, shaft + 2.2], color: '#4a4f55' },
  ];
}

function memorial(): Part[] {
  return [
    { shape: { box: [5, 5, 1.2] }, at: [0, 0, 1.1], color: '#e9e3d6' },
    { shape: { box: [1.8, 1.8, 11] }, at: [0, 0, 7.2], color: '#f3efe6' },
    { shape: { box: [2.6, 2.6, 0.8] }, at: [0, 0, 13.1], color: '#e9e3d6' },
  ];
}

const deg = (rad: number) => (rad * 180) / Math.PI;

/** A straight member from a to b (metres, model frame): `w` wide across, `h` tall. */
function beam(a: [number, number, number], b: [number, number, number], w: number, h: number, color: string): Part {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const flat = Math.hypot(dx, dy);
  return {
    shape: { box: [w, Math.hypot(flat, dz), h] },
    at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    yaw: deg(Math.atan2(dy, dx)) - 90,
    pitch: deg(Math.atan2(dz, flat)),
    color,
  };
}

/**
 * A south Indian gateway tower (gopuram): a stone base with a door, then tiers narrowing upwards, a barrel
 * roof and pot finials. `alongX`: the long side runs east-west (a gate in a north or south wall).
 */
function gopuram(cx: number, cy: number, z0: number, o: { long: number; deep: number; base: number; tiers: number; alongX: boolean; out: number }): Part[] {
  const parts: Part[] = [];
  const dims = (l: number, d: number, h: number): [number, number, number] => (o.alongX ? [l, d, h] : [d, l, h]);
  const stone = '#a7adb0';
  const tower = ['#ecd38c', '#e6c97c'];
  parts.push({ shape: { box: dims(o.long, o.deep, o.base + 2) }, at: [cx, cy, z0 + o.base / 2 - 1], color: stone });
  // Door on the outer face.
  const doorAt: [number, number, number] = o.alongX ? [cx, cy + o.out * (o.deep / 2 + 0.05), z0 + 3.6] : [cx + o.out * (o.deep / 2 + 0.05), cy, z0 + 3.6];
  parts.push({ shape: { box: dims(3.6, 0.3, 7.2) }, at: doorAt, color: '#3b332d' });
  let z = z0 + o.base;
  let l = o.long - 1.4;
  let d = o.deep - 1.2;
  for (let i = 0; i < o.tiers; i++) {
    parts.push({ shape: { box: dims(l, d, 3.1) }, at: [cx, cy, z + 1.55], color: tower[i % 2] });
    parts.push({ shape: { box: dims(l + 0.7, d + 0.7, 0.35) }, at: [cx, cy, z + 3.1], color: '#f3e6bb' });
    z += 3.1;
    l -= o.long * 0.09;
    d -= o.deep * 0.08;
  }
  const r = Math.max(1.4, d * 0.45);
  parts.push({ shape: { cyl: { length: l, top: r, bottom: r, slices: 12 } }, at: [cx, cy, z + r * 0.55], pitch: 90, yaw: o.alongX ? 90 : 0, color: '#e9cd80' });
  for (let k = -2; k <= 2; k++) {
    const off = (k * l) / 5.2;
    parts.push({ shape: { cyl: { length: 1.6, top: 0.12, bottom: 0.55, slices: 8 } }, at: o.alongX ? [cx + off, cy, z + r * 1.4 + 0.6] : [cx, cy + off, z + r * 1.4 + 0.6], color: '#d9a441' });
  }
  return parts;
}

/** The temple's stepped-pyramid tower (pidha deula) on its cubical sanctum, with gold finials. */
function vimana(cx: number, cy: number, z0: number): Part[] {
  const parts: Part[] = [{ shape: { box: [12, 12, 9.5] }, at: [cx, cy, z0 + 4.75], color: '#d9c189' }];
  let z = z0 + 9.5;
  let s = 13;
  for (let tier = 0; tier < 3; tier++) {
    for (let k = 0; k < 3; k++) {
      s -= 0.85;
      parts.push({ shape: { box: [s, s, 1.25] }, at: [cx, cy, z + 0.62], color: k % 2 ? '#e7cb74' : '#efd98f' });
      z += 1.25;
    }
    parts.push({ shape: { box: [s - 1.4, s - 1.4, 0.8] }, at: [cx, cy, z + 0.4], color: '#b99a54' });
    z += 0.8;
    s -= 0.6;
  }
  parts.push({ shape: { ell: [s * 0.42, s * 0.42, 1.1] }, at: [cx, cy, z + 0.5], color: '#e6c766' });
  parts.push({ shape: { ell: [1.9, 1.9, 1.7] }, at: [cx, cy, z + 2.1], color: '#d9a441' });
  parts.push({ shape: { cyl: { length: 2.2, top: 0.12, bottom: 0.6, slices: 8 } }, at: [cx, cy, z + 4.6], color: '#d9a441' });
  return parts;
}

/**
 * Simhachalam: the walled temple compound on its hillside. From OpenStreetMap: the compound outline (way
 * 397989468) and the four ranges of halls along its walls (ways 921952420, -21, -23, -24, positions and sizes).
 * From Wikipedia: it faces west, looks like a fortress from outside, has gateways on the west and north, a
 * five-tier rajagopuram on the western gateway and a three-tier stepped-pyramid vimana with a gold dome.
 * Invented: every height, the gopuram and vimana proportions, the hall layout on the axis, the colours (taken
 * from Wikimedia Commons photos: grey stone, yellow towers, red-and-white striped walls).
 * `rel`: ground at the west gate and the north gate, relative to the compound centre.
 */
function temple(o: ObjectDoc, rel: number[]): Part[] {
  const ring = o.outline ?? [];
  const parts: Part[] = [];
  const edges = ring.map((p, i) => [p, ring[(i + 1) % ring.length]] as const);
  const mid = ([a, b]: (typeof edges)[number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number];
  const west = edges.reduce((m, e) => (mid(e)[0] < mid(m)[0] ? e : m), edges[0]);
  const north = edges.reduce((m, e) => (mid(e)[1] > mid(m)[1] ? e : m), edges[0]);
  const [wx, wy] = mid(west);
  const [nx, ny] = mid(north);
  const [gw = -8, gn = -4] = rel;
  const deck = 0.6;
  // Striped parapet along the walls (clear of the gateways).
  for (const e of edges) {
    const [a, b] = e;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / 1.8));
    const yaw = deg(Math.atan2(b[1] - a[1], b[0] - a[0]));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const x = a[0] + (b[0] - a[0]) * f;
      const y = a[1] + (b[1] - a[1]) * f;
      if ((e === west && Math.hypot(x - wx, y - wy) < 10) || (e === north && Math.hypot(x - nx, y - ny) < 7)) continue;
      parts.push({ shape: { box: [len / n, 0.9, 3.2] }, at: [x, y, deck + 1.6], yaw, color: i % 2 ? '#c4493b' : '#f2ede3' });
    }
  }
  // Halls along the walls (OSM footprints inside the compound, as metres east/north of the centre).
  for (const [x, y, w, d] of [
    [21.6, 36.9, 22, 12],
    [-25.1, 34.7, 32, 14],
    [21.6, -29.7, 28, 14],
    [-23.0, -31.9, 31, 14],
  ]) {
    parts.push({ shape: { box: [w, d, 4.4] }, at: [x, y, deck + 2.2], color: '#efe6d4' });
    parts.push({ shape: { box: [w + 0.6, d + 0.6, 0.5] }, at: [x, y, deck + 4.6], color: '#c9b79a' });
  }
  // The temple on its east-west axis, facing the west gate: wedding hall, porch hall, sanctum and tower.
  const ay = wy;
  parts.push({ shape: { box: [20, 16, 5.5] }, at: [-9, ay, deck + 2.75], color: '#efe7d6' });
  parts.push({ shape: { box: [20.8, 16.8, 0.5] }, at: [-9, ay, deck + 5.7], color: '#e2cf9c' });
  parts.push({ shape: { ell: [3.2, 3.2, 2.6] }, at: [-9, ay, deck + 5.9], color: '#f4f1ea' });
  parts.push({ shape: { box: [10, 11, 6.5] }, at: [6, ay, deck + 3.25], color: '#e5cd8e' });
  for (let k = 0; k < 3; k++) parts.push({ shape: { box: [9 - k * 2.2, 10 - k * 2.2, 1.3] }, at: [6, ay, deck + 7.15 + k * 1.3], color: k % 2 ? '#e7cb74' : '#efd98f' });
  parts.push({ shape: { ell: [1.2, 1.2, 1.0] }, at: [6, ay, deck + 11], color: '#d9a441' });
  parts.push(...vimana(19, ay, deck));
  // Gateways: the five-tier rajagopuram rises from the plaza on the west, a smaller one on the north.
  parts.push(...gopuram(wx - 1.5, wy, gw, { long: 17, deep: 11, base: 10, tiers: 5, alongX: false, out: -1 }));
  parts.push(...gopuram(nx, ny + 1, gn, { long: 12, deep: 8, base: 7, tiers: 3, alongX: true, out: 1 }));
  return parts;
}

/**
 * Kailasagiri's Shiva and Parvati, seated side by side on a white platform at the head of a flight of steps
 * (as in Wikimedia Commons photos), Shiva holding a trident. Height 40 ft (national tourism portal); the
 * figures, crowns, trident and steps are stylised and their sizes invented.
 */
function statue(o: ObjectDoc): Part[] {
  const white = '#f6f4ef';
  const base = 2.2;
  const k = (o.height ?? 12.2) / 11.5;
  const figure = (x: number, s: number, shiva: boolean): Part[] => [
    { shape: { ell: [3.0 * s, 2.2 * s, 1.1 * s] }, at: [x, 0.3 * s, base + 1.1 * s], color: white },
    { shape: { ell: [1.9 * s, 1.4 * s, 2.9 * s] }, at: [x, 0, base + 4.6 * s], color: white },
    { shape: { ell: [0.95 * s, 0.95 * s, 1.15 * s] }, at: [x, 0.1 * s, base + 8.3 * s], color: white },
    // Crown: Shiva's tall matted locks, Parvati's tapering crown.
    { shape: { cyl: { length: (shiva ? 2.4 : 1.8) * s, top: (shiva ? 0.35 : 0.2) * s, bottom: 0.75 * s, slices: 10 } }, at: [x, 0.05 * s, base + (shiva ? 10.4 : 10.0) * s], color: white },
  ];
  const sx = -3.2;
  const parts: Part[] = [
    { shape: { box: [16, 9, base] }, at: [0, 0, base / 2], color: '#ebe6dc' },
    { shape: { box: [16.6, 9.6, 0.35] }, at: [0, 0, base], color: '#c4493b' },
    ...figure(sx, k, true),
    ...figure(3.4, k * 0.85, false),
    // Trident, raised beside Shiva.
    { shape: { cyl: { length: 10 * k, top: 0.13, bottom: 0.13, slices: 6 } }, at: [sx - 2.9 * k, 0.4, base + 5.4 * k], color: '#e9e6df' },
    { shape: { box: [2.2 * k, 0.25, 0.3] }, at: [sx - 2.9 * k, 0.4, base + 9.9 * k], color: '#e9e6df' },
    ...[-1, 0, 1].map((f): Part => ({ shape: { box: [0.25, 0.25, f ? 1.4 * k : 1.9 * k] }, at: [sx - 2.9 * k + f * 1.0 * k, 0.4, base + (f ? 10.6 : 10.85) * k], color: '#e9e6df' })),
  ];
  // Steps down the slope in front, with red borders.
  for (let i = 0; i < 7; i++) {
    const y = 4.5 + 0.7 + i * 1.4;
    const top = base - 0.4 - i * 0.45;
    parts.push({ shape: { box: [6, 1.4, top + 1] }, at: [0, y, (top - 1) / 2], color: '#e6e1d7' });
    for (const s of [-1, 1]) parts.push({ shape: { box: [0.8, 1.4, top + 1.6] }, at: [s * 3.4, y, (top - 0.6) / 2], color: '#c4493b' });
  }
  return parts;
}

/**
 * A statue mapped beside a beach (OSM gives the position only): a generic standing figure on a plinth. Its
 * size, pose and material are not known, and neither is which way it faces (the data points it at the sea).
 */
function beachStatue(): Part[] {
  const stone = '#b9b1a1';
  const figure = '#d9d2c0';
  const plinth = 2.2;
  return [
    { shape: { box: [2.6, 2.6, plinth] }, at: [0, 0, plinth / 2], color: stone },
    { shape: { box: [3.0, 3.0, 0.3] }, at: [0, 0, 0.15], color: stone },
    { shape: { cyl: { length: 1.7, top: 0.38, bottom: 0.45, slices: 10 } }, at: [0, 0, plinth + 0.85], color: figure },
    { shape: { ell: [0.62, 0.38, 1.0] }, at: [0, 0, plinth + 2.5], color: figure },
    { shape: { ell: [0.34, 0.32, 0.4] }, at: [0, 0.03, plinth + 3.7], color: figure },
  ];
}

function tank(d: number, h: number): Part[] {
  const r = d / 2;
  return [
    { shape: { cyl: { length: h, top: r, bottom: r, slices: 20 } }, at: [0, 0, h / 2], color: '#eef0f2' },
    { shape: { ell: [r, r, Math.min(r * 0.15, 2)] }, at: [0, 0, h], color: '#e2e6ea' },
  ];
}

/** A harbour portal crane. Height and shape are estimated (OSM maps only the position). */
function crane(): Part[] {
  const paint = '#d8a93a';
  const jib = 32;
  const tilt = 20;
  const pivot: [number, number, number] = [0, 2, 14];
  const dy = (Math.cos(CMath.toRadians(tilt)) * jib) / 2;
  const dz = (Math.sin(CMath.toRadians(tilt)) * jib) / 2;
  return [
    ...[
      [4, 4],
      [4, -4],
      [-4, 4],
      [-4, -4],
    ].map(([x, y]): Part => ({ shape: { box: [0.8, 0.8, 10] }, at: [x, y, 5], color: paint })),
    { shape: { box: [9, 9, 1] }, at: [0, 0, 10], color: paint },
    { shape: { box: [6, 7, 5] }, at: [0, -1, 12.5], color: '#e7e2d6' },
    { shape: { box: [1.2, jib, 1.2] }, at: [pivot[0], pivot[1] + dy, pivot[2] + dz], pitch: tilt, color: paint },
  ];
}

/**
 * An industrial chimney: a tapering concrete stack with two red and white bands at the top. Height from OSM or Google's
 * 2.5D heights (else estimated, see build_landmarks.py); the taper and the bands are invented.
 */
function chimney(h: number, d: number): Part[] {
  const r = d / 2;
  const band = Math.min(4, h * 0.06);
  const top = r * 0.62;
  const at = (f: number) => r + (top - r) * f;
  const shaft = h - 3 * band;
  const parts: Part[] = [{ shape: { cyl: { length: shaft + 1, top: at(shaft / h), bottom: r, slices: 18 } }, at: [0, 0, (shaft - 1) / 2], color: '#bdb6aa' }];
  ['#c8453b', '#f1efe9', '#c8453b'].forEach((color, k) => {
    const z0 = shaft + k * band;
    parts.push({ shape: { cyl: { length: band, top: at((z0 + band) / h), bottom: at(z0 / h), slices: 18 } }, at: [0, 0, z0 + band / 2], color });
  });
  parts.push({ shape: { cyl: { length: 0.6, top: top + 0.2, bottom: top + 0.2, slices: 18 } }, at: [0, 0, h - 0.3], color: '#5c5852' });
  return parts;
}

/**
 * Steel plant structures read from Google's 2.5D building heights (2023): OSM maps neither the blast furnaces nor the
 * gas holders, so what each one is, is a guess from its shape. Positions, diameters and heights are measured from the
 * raster (half-maximum outline, 90th percentile height); everything else is invented. See NEXT_SESSION.md 2026-12-18.
 */
const STEEL_FURNACE = { lon: 83.19176, lat: 17.62047, height: 74, conveyorBearing: 27 };
/** Round flat-topped structures 35-58 m across, read as gas holders. */
const STEEL_GAS_HOLDERS = [
  { lon: 83.18878, lat: 17.61153, d: 37, h: 77 },
  { lon: 83.19225, lat: 17.61808, d: 57, h: 68 },
  { lon: 83.18963, lat: 17.61436, d: 35, h: 61 },
  { lon: 83.19295, lat: 17.62057, d: 58, h: 58 },
];

/** A dry gas holder: a tall panelled drum with pilasters, ring girders, a shallow roof and a stair tower. */
function gasHolder(d: number, h: number): Part[] {
  const r = d / 2;
  const roof = Math.min(0.08 * d, 4);
  const body = h - roof;
  const parts: Part[] = [{ shape: { cyl: { length: body + 1, top: r, bottom: r, slices: 28 } }, at: [0, 0, (body - 1) / 2], color: '#a9b0b3' }];
  const PIL = 14;
  for (let k = 0; k < PIL; k++) {
    const a = (k / PIL) * 2 * Math.PI;
    parts.push({ shape: { box: [0.9, 0.9, body] }, at: [Math.cos(a) * (r + 0.35), Math.sin(a) * (r + 0.35), body / 2], color: '#7c8589' });
  }
  for (let z = 12; z < body - 2; z += 12) parts.push({ shape: { cyl: { length: 0.7, top: r + 0.5, bottom: r + 0.5, slices: 28 } }, at: [0, 0, z], color: '#7c8589' });
  parts.push({ shape: { ell: [r, r, roof] }, at: [0, 0, body], color: '#8e979b' });
  // Stair tower on the south side with a walkway to the roof.
  parts.push({ shape: { box: [4, 4, h + 1] }, at: [0, -(r + 2.6), (h + 1) / 2 - 1], color: '#676f74' });
  parts.push({ shape: { box: [2, 3.2, 0.5] }, at: [0, -(r + 0.4), body + 0.5], color: '#676f74' });
  parts.push({ shape: { ell: [0.5, 0.5, 0.5] }, at: [0, 0, body + roof + 0.3], color: '#ff3b30', glow: true });
  return parts;
}

/**
 * A blast furnace, stylised: casthouse, refractory-lined shell inside a steel tower, top with bleeder pipes, a downcomer
 * to a dust catcher, a row of four hot blast stoves and an inclined charging conveyor along the gallery the height
 * raster shows (bearing `bearing`, degrees from north). Only the position, the height and the conveyor's line are from
 * data.
 */
function blastFurnace(h: number, bearing: number): Part[] {
  const parts: Part[] = [];
  const IRON = '#5a4a43';
  const STEEL = '#6c7378';
  const RUST = '#8a6b57';
  // Casthouse around the base.
  parts.push({ shape: { box: [48, 34, 18] }, at: [-4, 0, 9], color: RUST });
  parts.push({ shape: { box: [48.6, 34.6, 1] }, at: [-4, 0, 18.5], color: '#6f5646' });
  // Furnace shell: bosh and stack.
  parts.push({ shape: { cyl: { length: 26, top: 7.2, bottom: 8.6, slices: 20 } }, at: [0, 0, 18 + 13], color: IRON });
  parts.push({ shape: { cyl: { length: 14, top: 5.4, bottom: 7.2, slices: 20 } }, at: [0, 0, 44 + 7], color: IRON });
  // Tower frame: corner columns and ring girders.
  const top = h - 14;
  for (const [x, y] of [[-10, -10], [10, -10], [10, 10], [-10, 10]]) parts.push({ shape: { box: [1.3, 1.3, top] }, at: [x, y, top / 2], color: STEEL });
  for (let z = 24; z <= top; z += 10) {
    parts.push({ shape: { box: [21.3, 0.8, 0.9] }, at: [0, -10, z], color: STEEL }, { shape: { box: [21.3, 0.8, 0.9] }, at: [0, 10, z], color: STEEL });
    parts.push({ shape: { box: [0.8, 21.3, 0.9] }, at: [-10, 0, z], color: STEEL }, { shape: { box: [0.8, 21.3, 0.9] }, at: [10, 0, z], color: STEEL });
  }
  // Top platform, charging house and the four uptakes / bleeders.
  parts.push({ shape: { box: [22, 22, 1.2] }, at: [0, 0, top], color: STEEL });
  parts.push({ shape: { box: [9, 9, 8] }, at: [0, 0, top + 4.6], color: '#7d8489' });
  for (const [x, y] of [[-3.2, -3.2], [3.2, -3.2], [3.2, 3.2], [-3.2, 3.2]]) parts.push({ shape: { cyl: { length: h - top + 1, top: 0.8, bottom: 0.9, slices: 10 } }, at: [x, y, (top + h) / 2], color: '#4f5357' });
  // Downcomer to the dust catcher (west).
  const dc: [number, number] = [-34, -12];
  parts.push(beam([-3, -1, top - 2], [dc[0], dc[1], 38], 2.6, 2.6, '#4f5357'));
  parts.push({ shape: { cyl: { length: 16, top: 6, bottom: 6, slices: 18 } }, at: [dc[0], dc[1], 30], color: '#6b6e70' });
  parts.push({ shape: { cyl: { length: 9, top: 6, bottom: 1.4, slices: 18 } }, at: [dc[0], dc[1], 17.5], color: '#6b6e70' });
  for (const [x, y] of [[-4, -4], [4, -4], [4, 4], [-4, 4]]) parts.push({ shape: { box: [0.9, 0.9, 22] }, at: [dc[0] + x, dc[1] + y, 11], color: STEEL });
  // Hot blast stoves in a row to the east, with the hot blast main to the furnace.
  const SX = 30;
  for (const y of [-19, -7, 5, 17]) {
    parts.push({ shape: { cyl: { length: 44, top: 4.6, bottom: 4.6, slices: 18 } }, at: [SX, y, 22], color: '#8f8a83' });
    parts.push({ shape: { ell: [4.6, 4.6, 3.4] }, at: [SX, y, 44], color: '#8f8a83' });
    parts.push({ shape: { cyl: { length: 0.6, top: 4.9, bottom: 4.9, slices: 18 } }, at: [SX, y, 30], color: STEEL });
  }
  parts.push(beam([SX - 5, -19, 24], [SX - 5, 17, 24], 2.2, 2.2, '#4f5357'));
  parts.push(beam([SX - 5, -1, 24], [8.8, -1, 24], 2.2, 2.2, '#4f5357'));
  // Inclined charging conveyor up to the top, on trestles.
  const ux = Math.sin(CMath.toRadians(bearing));
  const uy = Math.cos(CMath.toRadians(bearing));
  const L = 185;
  const foot: [number, number, number] = [ux * L, uy * L, 6];
  const head: [number, number, number] = [ux * 9, uy * 9, top + 3];
  parts.push(beam(foot, head, 3.4, 2.8, '#9a9c97'));
  for (let s = 20; s < L - 20; s += 22) {
    const f = (L - s) / (L - 9);
    const z = 6 + (top + 3 - 6) * (1 - f);
    parts.push({ shape: { box: [1.1, 1.1, z - 1.4] }, at: [ux * s, uy * s, (z - 1.4) / 2], color: STEEL });
  }
  parts.push({ shape: { ell: [0.6, 0.6, 0.6] }, at: [0, 0, h + 0.4], color: '#ff3b30', glow: true });
  return parts;
}

/** Conveyor gallery height above the ground (m) and trestle spacing (m): invented, OSM maps only the line. */
const GALLERY = 9;
const TRESTLE = 24;

/** A covered goods conveyor on trestles along its OSM line; `rel`: the ground at each vertex. */
function conveyor(xy: [number, number][], rel: number[]): Part[] {
  const parts: Part[] = [];
  let carry = 0;
  for (let i = 0; i + 1 < xy.length; i++) {
    const a: [number, number, number] = [xy[i][0], xy[i][1], rel[i] + GALLERY];
    const b: [number, number, number] = [xy[i + 1][0], xy[i + 1][1], rel[i + 1] + GALLERY];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 0.5) continue;
    parts.push(beam(a, b, 3.2, 2.4, '#9a9c97'));
    parts.push(beam([a[0], a[1], a[2] + 1.35], [b[0], b[1], b[2] + 1.35], 3.6, 0.3, '#c9cbc6'));
    for (let s = TRESTLE - carry; s < l; s += TRESTLE) {
      const f = s / l;
      const x = a[0] + (b[0] - a[0]) * f;
      const y = a[1] + (b[1] - a[1]) * f;
      const g = rel[i] + (rel[i + 1] - rel[i]) * f;
      parts.push({ shape: { box: [0.7, 0.7, GALLERY - 1.2] }, at: [x, y, g + (GALLERY - 1.2) / 2 - 0.3], color: '#7b7d79' });
    }
    carry = (carry + l) % TRESTLE;
  }
  return parts;
}

/**
 * Thotlakonda's ruins (OSM maps only the site outline, way 1088318134): a restored brick Maha Stupa on a round
 * platform, three small stupas beside it (as in the Commons photo "Maha Stupa and Three Stupas"), the low walls of an
 * apsidal chaitya hall and of a monastery court with cells. Sizes and where each stands inside the outline are
 * invented; footings are sunk 1.5 m so they sit on the sloping 30 m terrain.
 */
function thotlakonda(): Part[] {
  const brick = '#a5603f';
  const ruin = '#b98c6c';
  const parts: Part[] = [
    { shape: { cyl: { length: 2.4, top: 11, bottom: 11.4, slices: 32 } }, at: [0, 0, -0.6], color: ruin },
    { shape: { cyl: { length: 2.0, top: 8.4, bottom: 8.4, slices: 32 } }, at: [0, 0, 1.6], color: brick },
    { shape: { ell: [8.2, 8.2, 6.2] }, at: [0, 0, 2.6], color: brick },
    { shape: { box: [2.2, 2.2, 1.4] }, at: [0, 0, 9.3], color: '#8a4d33' },
  ];
  for (const y of [-7, 0, 7]) {
    parts.push({ shape: { cyl: { length: 2.2, top: 2.4, bottom: 2.5, slices: 18 } }, at: [-17, y, -0.4], color: ruin });
    parts.push({ shape: { ell: [2.2, 2.2, 1.8] }, at: [-17, y, 0.7], color: brick });
  }
  // Low walls: footings 1.5 m into the ground, 0.9 m standing.
  const wall = (x0: number, y0: number, x1: number, y1: number): Part => {
    const l = Math.hypot(x1 - x0, y1 - y0);
    return { shape: { box: [l + 0.8, 0.8, 2.4] }, at: [(x0 + x1) / 2, (y0 + y1) / 2, -0.3], yaw: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI, color: ruin };
  };
  // Chaitya hall: two side walls and an apse to the east, opening west.
  parts.push(wall(18, 5, 30, 5), wall(18, 13, 30, 13));
  for (let k = 0; k < 6; k++) {
    const a0 = -Math.PI / 2 + (k * Math.PI) / 6;
    const a1 = a0 + Math.PI / 6;
    parts.push(wall(30 + 4 * Math.cos(a0), 9 + 4 * Math.sin(a0), 30 + 4 * Math.cos(a1), 9 + 4 * Math.sin(a1)));
  }
  // Monastery court: a square of cells (3.4 m) round an open yard.
  const [cx, cy, half, depth] = [10, -42, 16, 4];
  for (const [x0, y0, x1, y1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
    parts.push(wall(cx + x0 * half, cy + y0 * half, cx + x1 * half, cy + y1 * half));
    parts.push(wall(cx + x0 * (half - depth), cy + y0 * (half - depth), cx + x1 * (half - depth), cy + y1 * (half - depth)));
  }
  for (let t = -half + 3.4; t < half - 1; t += 3.4) {
    for (const [px, py, nx, ny] of [[t, -half, 0, 1], [t, half, 0, -1], [-half, t, 1, 0], [half, t, -1, 0]]) {
      parts.push(wall(cx + px, cy + py, cx + px + nx * depth, cy + py + ny * depth));
    }
  }
  return parts;
}

// ------------------------------------------------------------------ hill attractions (Kailasagiri)

interface AttractionsDoc {
  ropeways: { osm: string; line: [number, number][]; pylons: [number, number][]; stations: { lon: number; lat: number; kind: string }[] }[];
  railways: { osm: string; line: [number, number][] }[];
  glassBridges: { osm: string; line: [number, number][] }[];
  signs: { osm: string; facing: number; letters: { letter: string; lon: number; lat: number; width: number }[] }[];
}

const local = (lon0: number, lat0: number, lon: number, lat: number): [number, number] => [
  (lon - lon0) * 111_320 * Math.cos(CMath.toRadians(lat0)),
  (lat - lat0) * 110_574,
];

/**
 * The Kailasagiri ropeway: OSM gives the cable line, the two stations and the three pylons. Pylon height
 * (16 m), cable height at the stations, station buildings and the cabins (shown standing still, in invented
 * colours) are not mapped.
 */
function ropeway(xy: [number, number][], rel: number[], stations: number): Part[] {
  const parts: Part[] = [];
  const top = xy.map((_, i) => (i === 0 || i === stations - 1 ? 7 : 16));
  const cable = xy.map(([x, y], i): [number, number, number] => [x, y, rel[i] + top[i]]);
  for (let i = 0; i < xy.length; i++) {
    const j = Math.min(i + 1, xy.length - 1);
    const h = i === xy.length - 1 ? i - 1 : i;
    const dir = deg(Math.atan2(xy[j][1] - xy[h][1], xy[j][0] - xy[h][0]));
    if (i === 0 || i === xy.length - 1) {
      parts.push({ shape: { box: [12, 9, 7] }, at: [xy[i][0], xy[i][1], rel[i] + 3.5 - 1], yaw: dir, color: '#ece6da' });
      parts.push({ shape: { box: [13, 10, 0.6] }, at: [xy[i][0], xy[i][1], rel[i] + 6.3], yaw: dir, color: '#b4472b' });
    } else {
      parts.push({ shape: { cyl: { length: 17, top: 0.5, bottom: 1.5, slices: 4 } }, at: [xy[i][0], xy[i][1], rel[i] + 7.5], yaw: dir + 45, color: '#9aa3ab' });
      parts.push({ shape: { box: [1, 6.5, 0.7] }, at: [xy[i][0], xy[i][1], rel[i] + 16], yaw: dir, color: '#7d868e' });
    }
  }
  const colours = ['#d9483b', '#f0b93a'];
  let cabin = 0;
  for (let i = 0; i + 1 < cable.length; i++) {
    const [a, b] = [cable[i], cable[i + 1]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l;
    const ny = (b[0] - a[0]) / l;
    for (const s of [-2.5, 2.5]) {
      parts.push(beam([a[0] + nx * s, a[1] + ny * s, a[2]], [b[0] + nx * s, b[1] + ny * s, b[2]], 0.25, 0.25, '#3b3f44'));
    }
    for (const f of [0.35, 0.75]) {
      const s = cabin % 2 ? 2.5 : -2.5;
      const p: [number, number, number] = [a[0] + (b[0] - a[0]) * f + nx * s, a[1] + (b[1] - a[1]) * f + ny * s, a[2] + (b[2] - a[2]) * f];
      parts.push({ shape: { box: [0.15, 0.15, 1.6] }, at: [p[0], p[1], p[2] - 0.8], color: '#3b3f44' });
      parts.push({ shape: { box: [1.9, 2.1, 2.0] }, at: [p[0], p[1], p[2] - 2.6], yaw: deg(Math.atan2(ny, nx)), color: colours[cabin++ % 2] });
    }
  }
  return parts;
}

/** The toy-train track (OSM railway=miniature): a ballast bed and two rails following the ground. */
function track(xy: [number, number][], rel: number[]): Part[] {
  const parts: Part[] = [];
  for (let i = 0; i + 1 < xy.length; i++) {
    const a: [number, number, number] = [xy[i][0], xy[i][1], rel[i] + 0.2];
    const b: [number, number, number] = [xy[i + 1][0], xy[i + 1][1], rel[i + 1] + 0.2];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l;
    const ny = (b[0] - a[0]) / l;
    parts.push(beam(a, b, 1.7, 0.45, '#76685b'));
    for (const s of [-0.45, 0.45]) parts.push(beam([a[0] + nx * s, a[1] + ny * s, a[2] + 0.3], [b[0] + nx * s, b[1] + ny * s, b[2] + 0.3], 0.14, 0.18, '#c3c6c9'));
  }
  return parts;
}

/**
 * Kailasagiri's glass skywalk, a cantilever reported at about 55 m out over the hillside; OSM maps it as a 52 m line.
 * `xy`: the two mapped ends; `rel`: ground at the first end, then at a quarter, half, three quarters and the second
 * end. The deck sits level, 1.2 m above the higher end (the anchor, on the hill) and runs out over the falling slope.
 * Under it a steel truss is deep at the anchor and shallow at the tip, held by a concrete block on the hill. The
 * position and length come from OSM; the structure's form and sizes are invented (stylised).
 */
function glassBridge(xy: [number, number][], rel: number[]): Part[] {
  // The anchor is the end on higher ground.
  const flip = rel[rel.length - 1] > rel[0];
  const [p, q] = flip ? [xy[1], xy[0]] : xy;
  const ground = flip ? [...rel].reverse() : rel;
  const groundAt = (f: number) => {
    const i = Math.min(ground.length - 2, Math.floor(f * (ground.length - 1)));
    const t = f * (ground.length - 1) - i;
    return ground[i] + (ground[i + 1] - ground[i]) * t;
  };
  const deck = Math.max(...rel) + 1.2;
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const ux = (q[0] - p[0]) / l;
  const uy = (q[1] - p[1]) / l;
  const nx = -uy;
  const ny = ux;
  /** A point f of the way out, s metres to the side, at height z. */
  const at = (f: number, s: number, z: number): [number, number, number] => [p[0] + (q[0] - p[0]) * f + nx * s, p[1] + (q[1] - p[1]) * f + ny * s, z];
  const STEEL = '#59616a';
  const HALF = 1.6;
  // Truss depth below the deck: 3.2 m at the anchor down to 0.7 m at the tip, never into the slope.
  const bottom = (f: number) => Math.max(deck - 3.2 + 2.5 * f, groundAt(f) + 0.4);
  const parts: Part[] = [];
  // Concrete anchor block on the hill, sunk into it.
  const back = at(-0.07, 0, 0);
  parts.push({ shape: { box: [6.5, 7, deck + 3] }, at: [back[0], back[1], (deck - 3) / 2 + 0.3], yaw: deg(Math.atan2(uy, ux)) - 90, color: '#b9b4aa' });
  // Glass floor.
  parts.push(beam(at(0, 0, deck), at(1, 0, deck), HALF * 2, 0.18, 'rgba(150,210,226,0.6)'));
  const N = 12;
  for (const s of [-HALF + 0.15, HALF - 0.15]) {
    // Top and bottom chords of the side trusses, and their diagonal webs.
    parts.push(beam(at(0, s, deck - 0.2), at(1, s, deck - 0.2), 0.22, 0.4, STEEL));
    for (let i = 0; i < N; i++) {
      const f0 = i / N;
      const f1 = (i + 1) / N;
      parts.push(beam(at(f0, s, bottom(f0)), at(f1, s, bottom(f1)), 0.2, 0.3, STEEL));
      parts.push(beam(at(f0, s, deck - 0.3), at(f1, s, bottom(f1)), 0.12, 0.12, STEEL));
      parts.push(beam(at(f1, s, deck - 0.3), at(f1, s, bottom(f1)), 0.12, 0.12, STEEL));
    }
  }
  // Cross ribs under the glass, posts, glass balustrade and handrail.
  for (let i = 0; i <= N; i++) {
    const f = i / N;
    parts.push(beam(at(f, -HALF, deck - 0.25), at(f, HALF, deck - 0.25), 0.16, 0.22, STEEL));
    parts.push(beam(at(f, -HALF, bottom(f)), at(f, HALF, bottom(f)), 0.12, 0.16, STEEL));
    for (const s of [-HALF, HALF]) parts.push(beam(at(f, s, deck), at(f, s, deck + 1.15), 0.08, 0.08, STEEL));
  }
  for (const s of [-HALF, HALF]) {
    parts.push(beam(at(0, s, deck + 0.6), at(1, s, deck + 0.6), 0.04, 1.05, 'rgba(190,228,238,0.35)'));
    parts.push(beam(at(0, s, deck + 1.18), at(1, s, deck + 1.18), 0.09, 0.09, '#8b939a'));
    // A light strip along the deck edge, shown at night.
    parts.push({ ...beam(at(0, s * 0.94, deck + 0.12), at(1, s * 0.94, deck + 0.12), 0.06, 0.06, '#9fe8ff'), night: true });
  }
  // Tip rail across the end.
  parts.push(beam(at(1, -HALF, deck + 1.18), at(1, HALF, deck + 1.18), 0.09, 0.09, '#8b939a'));
  parts.push(beam(at(1, -HALF, deck + 0.6), at(1, HALF, deck + 0.6), 0.04, 1.05, 'rgba(190,228,238,0.35)'));
  return parts;
}

/** Stroke shapes of the sign's letters, in a unit box (u across, v up). */
const GLYPHS: Record<string, [number, number, number, number][]> = {
  I: [[0.5, 0, 0.5, 1]],
  L: [[0.05, 0, 0.05, 1], [0, 0.03, 1, 0.03]],
  A: [[0.03, 0, 0.5, 1], [0.5, 1, 0.97, 0], [0.24, 0.42, 0.76, 0.42]],
  K: [[0.05, 0, 0.05, 1], [0.05, 0.45, 0.97, 1], [0.32, 0.6, 0.97, 0]],
  S: [[1, 0.97, 0.05, 0.97], [0.05, 1, 0.05, 0.5], [0, 0.5, 1, 0.5], [0.95, 0.5, 0.95, 0], [1, 0.03, 0, 0.03]],
  G: [[1, 0.97, 0.05, 0.97], [0.05, 1, 0.05, 0], [0, 0.03, 1, 0.03], [0.95, 0, 0.95, 0.45], [1, 0.45, 0.5, 0.45]],
  R: [[0.05, 0, 0.05, 1], [0, 0.97, 1, 0.97], [0.95, 1, 0.95, 0.5], [1, 0.5, 0, 0.5], [0.3, 0.5, 0.97, 0]],
};

/** One white letter of the hillside sign, standing on its mapped base line. Height (7 m) and stroke invented. */
function letter(ch: string, width: number): Part[] {
  const H = 7;
  const w = Math.max(width, 2.4);
  return (GLYPHS[ch] ?? []).map(([u1, v1, u2, v2]) => {
    // Seen from the front the model's +x runs right to left, so the glyph is mirrored.
    const x1 = -(u1 - 0.5) * w;
    const x2 = -(u2 - 0.5) * w;
    const z1 = v1 * H;
    const z2 = v2 * H;
    return {
      shape: { box: [Math.hypot(x2 - x1, z2 - z1) + 1.1, 0.7, 1.1] },
      at: [(x1 + x2) / 2, 0, (z1 + z2) / 2 - 0.3],
      roll: -deg(Math.atan2(z2 - z1, x2 - x1)),
      color: '#f8f6f0',
    } as Part;
  });
}

// ------------------------------------------------------------------ assembly

interface Anchor {
  lon: number;
  lat: number;
  heading: number;
  parts: Part[];
  landmark: string;
  /** Optional ground slabs from an outline (metres east/north of the anchor), from `depth` below the ground. */
  slab?: { outline: [number, number][]; height: number; color: string; depth?: number; scale?: number; from?: number; night?: boolean }[];
  /** Extra points whose ground heights the parts need: `build` gets them relative to the anchor's ground. */
  probes?: { lon: number; lat: number }[];
  build?: (rel: number[]) => Part[];
  /** The level the terrain is padded to under the model (Copernicus terrain only; see pads.ts). */
  ground?: number;
}

/** Parts drawn as one piece: Cesium joins a piece's parts in one go, so a large piece is a long stop. */
const BATCH = 60;

export class LandmarkModels {
  /** Solid parts, and the few glass ones (drawn in the translucent pass, which writes no depth). */
  private primitives: Primitive[] = [];
  private anchors: Anchor[] = [];
  /** Lit windows: drawn unshaded, and only at Night. */
  private windows: Primitive[] = [];
  /** The latest `place`: an earlier one still building stops. */
  private run = 0;
  private night = false;

  constructor(private readonly widget: CesiumWidget) {}

  async load(): Promise<void> {
    const res = await fetchData(URL);
    if (!res.ok) throw new Error(`landmark models: HTTP ${res.status}`);
    const doc = (await res.json()) as Doc;
    for (const o of doc.objects) {
      const parts =
        o.kind === 'submarine' ? submarine(o)
        : o.kind === 'aircraft' ? aircraft(o)
        : o.kind === 'wreck' ? wreck(o)
        : o.kind === 'lighthouse' ? lighthouse(o)
        : o.kind === 'memorial' ? memorial()
        : o.kind === 'temple' ? []
        : statue(o);
      let slab: Anchor['slab'];
      let probes: Anchor['probes'];
      let build: Anchor['build'];
      if (o.kind === 'memorial' && o.outline) slab = [{ outline: o.outline, height: 0.5, color: '#e4dccb' }];
      if (o.kind === 'temple' && o.outline) {
        // The compound sits on a terrace cut into the hill: granite walls from below the plaza, paved on top.
        slab = [
          { outline: o.outline, height: 0.3, color: '#a8927a', depth: 14 },
          { outline: o.outline, height: 0.6, color: '#ddd2bd', scale: 0.975, from: 0.3 },
        ];
        const ring = o.outline;
        const west = ring.reduce((m, p) => (p[0] < m[0] ? p : m), ring[0]);
        const k = 111_320 * Math.cos(CMath.toRadians(o.lat));
        const at = (x: number, y: number) => ({ lon: o.lon + x / k, lat: o.lat + y / 110_574 });
        const ys = ring.map((p) => p[1]);
        probes = [at(west[0] - 6, (Math.min(...ys) + Math.max(...ys)) / 2), at(0, Math.max(...ys) + 3)];
        build = (rel) => temple(o, rel);
      }
      this.anchors.push({ lon: o.lon, lat: o.lat, heading: o.kind === 'memorial' || o.kind === 'temple' || o.kind === 'lighthouse' ? 0 : o.heading, parts: o.kind === 'temple' ? [] : parts, landmark: LANDMARK_OF[o.kind], slab, probes, build });
    }
    try {
      const res = await fetchData(STATUES_URL);
      if (res.ok) {
        const { statues } = (await res.json()) as { statues: { osm: string; lon: number; lat: number; heading: number }[] };
        for (const s of statues) this.anchors.push({ lon: s.lon, lat: s.lat, heading: s.heading, parts: beachStatue(), landmark: `statue:${s.osm}` });
      }
    } catch (e) {
      console.warn('[vizag] beach statues unavailable', e);
    }
    try {
      const res = await fetchData(ATTRACTIONS_URL);
      if (res.ok) this.addAttractions((await res.json()) as AttractionsDoc);
    } catch (e) {
      console.warn('[vizag] hill attractions unavailable', e);
    }
    try {
      const res = await fetchData(STADIUM_URL);
      if (res.ok) {
        const stadium = (await res.json()) as StadiumDoc;
        this.anchors.push({ lon: stadium.lon, lat: stadium.lat, heading: 0, parts: stadiumParts(stadium), landmark: 'stadium', ground: stadium.ground });
      }
    } catch (e) {
      console.warn('[vizag] stadium unavailable', e);
    }
    try {
      const res = await fetchData(STATION_URL);
      if (res.ok) {
        const station = (await res.json()) as StationDoc;
        const { parts, slab } = stationParts(station);
        this.anchors.push({ lon: station.lon, lat: station.lat, heading: 0, parts, slab, landmark: 'station', ground: station.ground });
      }
    } catch (e) {
      console.warn('[vizag] station unavailable', e);
    }
    try {
      const res = await fetchData(APARTMENTS_URL);
      if (res.ok) {
        const apartments = (await res.json()) as ApartmentsDoc;
        for (const c of apartments.complexes) {
          const { parts, slab } = apartmentParts(c);
          this.anchors.push({ lon: c.lon, lat: c.lat, heading: 0, parts, slab, landmark: `apartments:${c.id}` });
        }
      }
    } catch (e) {
      console.warn('[vizag] apartments unavailable', e);
    }
    this.anchors.push({ lon: 83.40927, lat: 17.82852, heading: 0, parts: thotlakonda(), landmark: 'thotlakonda' });
    this.anchors.push({ lon: STEEL_FURNACE.lon, lat: STEEL_FURNACE.lat, heading: 0, parts: blastFurnace(STEEL_FURNACE.height, STEEL_FURNACE.conveyorBearing), landmark: 'industry' });
    for (const g of STEEL_GAS_HOLDERS) this.anchors.push({ lon: g.lon, lat: g.lat, heading: 0, parts: gasHolder(g.d, g.h), landmark: 'industry' });
    for (const t of doc.tanks) this.anchors.push({ lon: t.lon, lat: t.lat, heading: 0, parts: tank(t.diameter, t.height), landmark: industryOf(t.lon, t.lat) });
    for (const c of doc.cranes) this.anchors.push({ lon: c.lon, lat: c.lat, heading: c.heading, parts: crane(), landmark: industryOf(c.lon, c.lat) });
    this.chimneys = doc.chimneys ?? [];
    for (const c of doc.chimneys ?? []) this.anchors.push({ lon: c.lon, lat: c.lat, heading: 0, parts: chimney(c.height, c.diameter), landmark: industryOf(c.lon, c.lat) });
    for (const c of doc.conveyors ?? []) {
      const [lon0, lat0] = c.line[0];
      const xy = c.line.map(([lon, lat]) => local(lon0, lat0, lon, lat));
      this.anchors.push({ lon: lon0, lat: lat0, heading: 0, parts: [], landmark: industryOf(lon0, lat0), probes: c.line.slice(1).map(([lon, lat]) => ({ lon, lat })), build: (rel) => conveyor(xy, [0, ...rel]) });
    }
  }

  /** Kailasagiri's ropeway, toy-train track, glass bridge and letter sign (positions from OSM). */
  private addAttractions(doc: AttractionsDoc) {
    const landmark = 'kailasagiri';
    for (const r of doc.ropeways) {
      const pts: [number, number][] = [[r.stations[0].lon, r.stations[0].lat], ...r.pylons, ...r.stations.slice(1).map((s): [number, number] => [s.lon, s.lat])];
      const [lon0, lat0] = pts[0];
      const xy = pts.map(([lon, lat]) => local(lon0, lat0, lon, lat));
      this.anchors.push({ lon: lon0, lat: lat0, heading: 0, parts: [], landmark, probes: pts.slice(1).map(([lon, lat]) => ({ lon, lat })), build: (rel) => ropeway(xy, [0, ...rel], pts.length) });
    }
    for (const r of doc.railways) {
      const [lon0, lat0] = r.line[0];
      const xy = r.line.map(([lon, lat]) => local(lon0, lat0, lon, lat));
      this.anchors.push({ lon: lon0, lat: lat0, heading: 0, parts: [], landmark, probes: r.line.slice(1).map(([lon, lat]) => ({ lon, lat })), build: (rel) => track(xy, [0, ...rel]) });
    }
    for (const b of doc.glassBridges) {
      const [lon0, lat0] = b.line[0];
      const xy = b.line.map(([lon, lat]) => local(lon0, lat0, lon, lat));
      const end = b.line[b.line.length - 1];
      const along = [0.25, 0.5, 0.75, 1].map((f) => ({ lon: lon0 + (end[0] - lon0) * f, lat: lat0 + (end[1] - lat0) * f }));
      this.anchors.push({ lon: lon0, lat: lat0, heading: 0, parts: [], landmark, probes: along, build: (rel) => glassBridge([xy[0], xy[xy.length - 1]], [0, ...rel]) });
    }
    for (const s of doc.signs) {
      for (const l of s.letters) this.anchors.push({ lon: l.lon, lat: l.lat, heading: s.facing, parts: letter(l.letter, l.width), landmark });
    }
  }

  /** Points whose ground height is needed (one per model, plus its probes). */
  points(): { lon: number; lat: number }[] {
    return this.anchors.flatMap(({ lon, lat, probes }) => [{ lon, lat }, ...(probes ?? [])]);
  }

  /**
   * (Re)builds the models on the given ground heights (ellipsoidal metres, same order as points()). In batches, one a
   * frame, each made in short slices: all at once held a phone for over two seconds.
   */
  async place(heights: number[], padded: boolean): Promise<void> {
    const run = ++this.run;
    const stale = () => run !== this.run || this.widget.isDestroyed();
    const { scene } = this.widget;
    const breathe = breather();
    const old = this.primitives;
    this.primitives = [];
    this.windows = [];
    const instances: GeometryInstance[] = [];
    const glass: GeometryInstance[] = [];
    const surfaces: GeometryInstance[] = [];
    const glow: GeometryInstance[] = [];
    const lit: GeometryInstance[] = [];
    const add = (list: GeometryInstance[], look: { closed: boolean; translucent: boolean; flat?: boolean }) => {
      if (!list.length) return undefined;
      const p = scene.primitives.add(new Primitive({ geometryInstances: list.splice(0), appearance: new PerInstanceColorAppearance(look), asynchronous: false, shadows: this.shadows && !look.flat && !look.translucent ? ShadowMode.ENABLED : ShadowMode.DISABLED })) as Primitive;
      if (!look.flat && !look.translucent) this.casters.add(p);
      this.primitives.push(p);
      return p;
    };
    const flush = async () => {
      add(instances, { closed: true, translucent: false });
      // Open surfaces (the stadium) are seen from both sides; lamps are not shaded at all.
      add(surfaces, { closed: false, translucent: false, flat: false });
      add(glow, { closed: false, translucent: false, flat: true });
      // Not closed: lit window panes are single faces.
      const panes = add(lit, { closed: false, translucent: false, flat: true });
      if (panes) {
        panes.show = this.night;
        this.windows.push(panes);
      }
      add(glass, { closed: true, translucent: true });
      scene.requestRender();
      await nextFrame();
    };
    let j = 0;
    for (const a of this.anchors) {
      const ground = (padded ? a.ground : undefined) ?? heights[j] ?? 0;
      const rel = (a.probes ?? []).map((_, k) => (heights[j + 1 + k] ?? ground) - ground);
      j += 1 + rel.length;
      const parts = a.build ? [...a.parts, ...a.build(rel)] : a.parts;
      const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(a.lon, a.lat, ground));
      const turn = Matrix4.multiplyByMatrix3(frame, Matrix3.fromRotationZ(CMath.toRadians(-a.heading)), new Matrix4());
      for (const p of parts) {
        const pause = breathe();
        if (pause) {
          await pause;
          if (stale()) return this.discard(old);
        }
        const geom = geometry(p.shape);
        if (!geom) continue;
        let m = Matrix4.multiplyByTranslation(turn, new Cartesian3(...p.at), new Matrix4());
        if (p.yaw) m = Matrix4.multiplyByMatrix3(m, Matrix3.fromRotationZ(CMath.toRadians(p.yaw)), m);
        if (p.pitch) m = Matrix4.multiplyByMatrix3(m, Matrix3.fromRotationX(CMath.toRadians(p.pitch)), m);
        if (p.roll) m = Matrix4.multiplyByMatrix3(m, Matrix3.fromRotationY(CMath.toRadians(p.roll)), m);
        const color = Color.fromCssColorString(p.color);
        const list = p.night ? lit : p.glow ? glow : 'tri' in p.shape ? surfaces : color.alpha < 1 ? glass : instances;
        list.push(
          new GeometryInstance({ geometry: geom, modelMatrix: m, id: a.landmark, attributes: { color: ColorGeometryInstanceAttribute.fromColor(color) } }),
        );
      }
      for (const s of a.slab ?? []) {
        const k = 111_320 * Math.cos(CMath.toRadians(a.lat));
        const f = s.scale ?? 1;
        const ring = s.outline.flatMap(([x, y]) => [a.lon + (x * f) / k, a.lat + (y * f) / 110_574]);
        const poly = PolygonGeometry.createGeometry(
          new PolygonGeometry({
            polygonHierarchy: new PolygonHierarchy(Cartesian3.fromDegreesArray(ring)),
            height: s.from !== undefined ? ground + s.from : ground - (s.depth ?? 2),
            extrudedHeight: ground + s.height,
            vertexFormat: VF,
          }),
        );
        if (poly) (s.night ? lit : instances).push(new GeometryInstance({ geometry: poly, id: a.landmark, attributes: { color: ColorGeometryInstanceAttribute.fromColor(Color.fromCssColorString(s.color)) } }));
      }
      if (instances.length + surfaces.length + glow.length + lit.length + glass.length >= BATCH) {
        await flush();
        if (stale()) return this.discard(old);
      }
    }
    await flush();
    this.discard(old);
  }

  private discard(primitives: Primitive[]) {
    if (this.widget.isDestroyed()) return;
    for (const p of primitives) this.widget.scene.primitives.remove(p);
    this.widget.scene.requestRender();
  }

  private shadows = false;
  /** Solid parts: these cast and catch shadows in the realistic look. */
  private readonly casters = new WeakSet<Primitive>();
  setShadows(on: boolean) {
    this.shadows = on;
    for (const p of this.primitives) if (this.casters.has(p)) p.shadows = on ? ShadowMode.ENABLED : ShadowMode.DISABLED;
  }

  /** The mapped chimneys, once loaded. */
  chimneys: { lon: number; lat: number; height: number }[] = [];

  /** Lit windows show at Night only. */
  setNight(night: boolean) {
    this.night = night;
    for (const w of this.windows) w.show = night;
    this.widget.scene.requestRender();
  }

  destroy() {
    if (!this.widget.isDestroyed()) for (const p of this.primitives) this.widget.scene.primitives.remove(p);
    this.primitives = [];
  }
}
