import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Shape } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Builds one city bus with three.js and exports it as a binary glTF for Cesium to draw. The look is stylised,
 * not a particular APSRTC vehicle; only its size (about 11 x 2.6 x 3.2 m) is meant to be true.
 *
 * Axes: x forward, y left, z up, origin on the road under the middle of the bus. Doors are on the left, the
 * kerb side in India.
 */
const HALF_W = 1.27;
const GLASS = '#3d5566';
const DARK = '#262422';
const CREAM = '#f6efe2';

export async function buildBus(paint: string): Promise<Blob> {
  const solid: BufferGeometry[] = [];
  const lights: BufferGeometry[] = [];

  const add = (geometry: BufferGeometry, css: string, list = solid) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    const { r, g: green, b } = new Color(css);
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([r, green, b], 3 * i);
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    g.clearGroups();
    list.push(g);
  };
  const box = (size: [number, number, number], at: [number, number, number], css: string, list = solid) =>
    add(new BoxGeometry(...size).translate(...at), css, list);
  /** The same part on both sides of the bus. */
  const sides = (size: [number, number, number], x: number, y: number, z: number, css: string) => {
    box(size, [x, y, z], css);
    box(size, [x, -y, z], css);
  };
  /** A side profile (x, z) swept across the width of the bus, with softened edges. */
  const slab = (profile: [number, number][], width: number, bevel: number, css: string) => {
    const shape = new Shape();
    profile.forEach(([x, z], i) => (i ? shape.lineTo(x, z) : shape.moveTo(x, z)));
    const g = new ExtrudeGeometry(shape, { depth: width - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 });
    // The profile is drawn in x-y and swept along z: turn it upright, then centre it.
    add(g.rotateX(Math.PI / 2).translate(0, (width - 2 * bevel) / 2, 0), css);
  };

  // Body: paint below the windows, then the window band, then a cream roof. The front leans back a little.
  slab([[-5.6, 0.45], [5.55, 0.45], [5.62, 0.7], [5.6, 1.55], [-5.6, 1.55]], 2 * HALF_W, 0.12, paint);
  slab([[-5.55, 1.5], [5.55, 1.5], [5.35, 2.65], [-5.5, 2.65]], 2 * HALF_W - 0.06, 0.08, CREAM);
  slab([[-5.5, 2.62], [5.35, 2.62], [5.2, 2.95], [4.9, 3.08], [-5.25, 3.08], [-5.45, 2.95]], 2 * HALF_W, 0.2, paint);
  slab([[-5.1, 3.05], [4.75, 3.05], [4.6, 3.17], [-4.95, 3.17]], 2.1, 0.06, CREAM);
  // Roof hatches and the ventilator box.
  for (const x of [-2.9, 2.4]) box([0.9, 0.8, 0.09], [x, 0, 3.2], '#cfc6b6');
  box([2.2, 1.5, 0.16], [-0.4, 0, 3.23], '#d9d1c2');

  // Side windows: separate panes, so the pillars between them show.
  for (let i = 0; i < 8; i++) sides([1.08, 0.04, 0.88], -4.82 + i * 1.22, HALF_W - 0.02, 2.08, GLASS);
  // A light line along the waist and a dark skirt.
  sides([11.05, 0.03, 0.13], 0, HALF_W, 1.36, CREAM);
  sides([11.0, 0.03, 0.14], 0, HALF_W - 0.01, 0.53, DARK);

  // Doors on the left (+y): front and back, each two glazed leaves.
  for (const x of [3.72, -2.38]) {
    box([1.12, 0.05, 2.1], [x, HALF_W + 0.005, 1.55], DARK);
    for (const dx of [-0.27, 0.27]) box([0.44, 0.04, 1.5], [x + dx, HALF_W + 0.03, 1.76], GLASS);
  }
  // Driver's window on the right.
  box([0.9, 0.04, 1.05], [4.82, -HALF_W + 0.01, 2.02], GLASS);

  // Windscreen (leaning with the front), its centre pillar, and the rear window.
  add(new BoxGeometry(0.06, 2.3, 1.02).rotateY(-0.17).translate(5.47, 0, 2.06), GLASS);
  add(new BoxGeometry(0.08, 0.07, 1.03).rotateY(-0.17).translate(5.49, 0, 2.06), DARK);
  box([0.05, 2.0, 0.75], [-5.54, 0, 2.15], GLASS);

  // Destination boards, grille, bumpers and lights.
  box([0.08, 1.7, 0.27], [5.34, 0, 2.8], DARK);
  box([0.03, 1.4, 0.1], [5.39, 0, 2.8], '#ffb23e', lights);
  box([0.05, 0.9, 0.22], [-5.5, 0, 2.82], DARK);
  box([0.06, 1.2, 0.3], [5.61, 0, 1.0], DARK);
  box([0.28, 2.5, 0.24], [5.54, 0, 0.55], DARK);
  box([0.24, 2.5, 0.24], [-5.54, 0, 0.55], DARK);
  for (const y of [-0.92, 0.92]) {
    box([0.06, 0.34, 0.2], [5.63, y, 0.95], '#fff3c4', lights);
    box([0.06, 0.2, 0.42], [-5.61, y, 1.05], '#d6301f', lights);
  }
  // Mirrors on arms ahead of the windscreen.
  sides([0.34, 0.06, 0.06], 5.55, HALF_W + 0.05, 2.45, DARK);
  sides([0.1, 0.22, 0.45], 5.72, HALF_W + 0.14, 2.22, DARK);

  // Wheels: dark arches, tyres and hubs.
  for (const x of [3.05, -3.35]) {
    for (const side of [-1, 1]) {
      const wheel = (radius: number, width: number, y: number, css: string) =>
        add(new CylinderGeometry(radius, radius, width, 18).translate(x, side * y, 0.52), css);
      wheel(0.66, 0.04, HALF_W - 0.005, DARK);
      wheel(0.52, 0.36, HALF_W - 0.1, '#191817');
      wheel(0.27, 0.04, HALF_W + 0.09, '#b9b5ad');
      wheel(0.09, 0.05, HALF_W + 0.11, '#6f6b64');
    }
  }

  const group = new Group();
  // Painted bodywork under a clear coat (KHR_materials_clearcoat), which mirrors the sky.
  group.add(new Mesh(mergeGeometries(solid), new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, clearcoat: 0.85, clearcoatRoughness: 0.12 })));
  // Lamps and the route board keep some glow in shade and at night.
  group.add(new Mesh(mergeGeometries(lights), new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, emissive: '#5a4020' })));
  // Light beams on the road: a headlight wedge ahead (about 17 m long, 10 m wide at the far end) and a short red glow
  // behind. Alpha fades to nothing at the far end; busShader.ts shows them only at Night.
  const wedge = (x0: number, x1: number, w0: number, w1: number, rgb: [number, number, number], a0: number) => {
    const z = 0.12;
    const v = [[x0, -w0], [x0, w0], [x1, w1], [x0, -w0], [x1, w1], [x1, -w1]];
    const pos: number[] = [];
    const col: number[] = [];
    for (const [x, y] of v) {
      pos.push(x, y, z);
      col.push(...rgb, x === x0 ? a0 : 0);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(col, 4));
    return g;
  };
  const beams = mergeGeometries([wedge(5.7, 23, 0.95, 5.2, [1, 0.93, 0.68], 0.5), wedge(-5.7, -10, 1.0, 1.7, [1, 0.15, 0.1], 0.32)]);
  group.add(new Mesh(beams, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide })));
  const glb = (await new GLTFExporter().parseAsync(group, { binary: true })) as ArrayBuffer;
  return new Blob([glb], { type: 'model/gltf-binary' });
}
