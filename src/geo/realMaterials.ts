import { CustomShader, CustomShaderMode, CustomShaderTranslucencyMode, TextureMagnificationFilter, TextureMinificationFilter, TextureUniform, UniformType } from 'cesium';

/**
 * The textures and shaders of the "Realistic look" (realistic.ts). The textures are drawn here in code, once, when the
 * look is first switched on: nothing to download, and no licence to carry.
 */
const SIZE = 256;

/** Smooth noise that repeats at the texture's edges: `cells` bumps across. */
function noise(cells: number, seed: number): (x: number, y: number) => number {
  const hash = (i: number, j: number) => {
    const s = Math.sin(((i + cells) % cells) * 127.1 + ((j + cells) % cells) * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  return (x, y) => {
    const u = (x / SIZE) * cells;
    const v = (y / SIZE) * cells;
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const f = (t: number) => t * t * (3 - 2 * t);
    const [a, b] = [f(u - i), f(v - j)];
    return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b;
  };
}

const uniform = (pixels: Uint8Array) =>
  new TextureUniform({
    typedArray: pixels,
    width: SIZE,
    height: SIZE,
    repeat: true,
    minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,
    magnificationFilter: TextureMagnificationFilter.LINEAR,
    maximumAnisotropy: 4,
  } as ConstructorParameters<typeof TextureUniform>[0]);

/** A tangent-space normal map of rough plaster (RGB), with how worn each spot is in the alpha. */
export function plasterNormals(): TextureUniform {
  const layers = [noise(8, 1), noise(24, 2), noise(64, 3), noise(128, 4)];
  const h = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) h[y * SIZE + x] = layers[0](x, y) * 1.6 + layers[1](x, y) * 0.9 + layers[2](x, y) * 0.6 + layers[3](x, y) * 0.4;
  const at = (x: number, y: number) => h[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
  const px = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * 0.9;
      const ny = (at(x, y - 1) - at(x, y + 1)) * 0.9;
      const l = Math.hypot(nx, ny, 1);
      px.set([(nx / l) * 127 + 128, (ny / l) * 127 + 128, 127 / l + 128, layers[0](x, y) * 255], (y * SIZE + x) * 4);
    }
  return uniform(px);
}

/** An alpha map of leaves: many small ellipses, opaque on nothing. */
export function leafMask(): TextureUniform {
  const px = new Uint8Array(SIZE * SIZE * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let n = 0; n < 520; n++) {
    const [cx, cy, a, len] = [rnd() * SIZE, rnd() * SIZE, rnd() * Math.PI, 7 + rnd() * 7];
    const [c, s] = [Math.cos(a), Math.sin(a)];
    for (let y = -14; y <= 14; y++)
      for (let x = -14; x <= 14; x++) {
        const [u, v] = [(x * c + y * s) / len, (y * c - x * s) / (len * 0.42)];
        const d = u * u + v * v;
        if (d >= 1) continue;
        const i = ((Math.floor(cy + y + SIZE) % SIZE) * SIZE + (Math.floor(cx + x + SIZE) % SIZE)) * 4;
        px.set([255, 255, 255, Math.max(px[i + 3], 255 * Math.min(1, (1 - d) * 2.2))], i);
      }
  }
  return uniform(px);
}

/** GLSL: turns the surface's normal by a tangent-space one, with the tangent found from how `uv` runs across the screen. */
export const TURN_NORMAL = /* glsl */ `
    vec3 turnNormal(vec3 n, vec3 p, vec2 uv, vec3 ts) {
      vec3 px = dFdx(p), py = dFdy(p);
      vec2 ux = dFdx(uv), uy = dFdy(uv);
      vec3 t = px * uy.y - py * ux.y;
      vec3 b = py * ux.x - px * uy.x;
      float det = ux.x * uy.y - uy.x * ux.y;
      float s = det < 0.0 ? -1.0 : 1.0;
      float l = max(dot(t, t), dot(b, b));
      if (l < 1e-20) return n;
      return normalize(n * ts.z + (t * ts.x + b * ts.y) * s * inversesqrt(l));
    }
`;

/**
 * Trees seen from close by: the outline of each crown is cut by the leaf mask, so it ends in leaves and not in the flat
 * edge of a low-poly shape, and the leaves let some light through. Trunks (not green) are left alone.
 */
export function treeShader(): CustomShader {
  return new CustomShader({
    mode: CustomShaderMode.MODIFY_MATERIAL,
    // Cut out, not blended: the trees stay in the opaque pass.
    translucencyMode: CustomShaderTranslucencyMode.OPAQUE,
    uniforms: { u_leaves: { type: UniformType.SAMPLER_2D, value: leafMask() } },
    fragmentShaderText: /* glsl */ `
    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
      float away = length(fsInput.attributes.positionEC);
      float near = 1.0 - smoothstep(250.0, 500.0, away);
      if (near <= 0.0 || material.diffuse.g <= material.diffuse.r) return;
      vec3 q = fsInput.attributes.positionMC;
      float leaf = texture(u_leaves, vec2(q.x + q.y * 0.7, q.z + q.y * 0.4) * 0.45).a;
      vec3 n = normalize(fsInput.attributes.normalEC);
      float facing = abs(dot(n, normalize(fsInput.attributes.positionEC)));
      if (leaf < 0.5 * near * (1.0 - smoothstep(0.12, 0.5, facing))) discard;
      material.diffuse *= mix(1.0, mix(0.72, 1.12, leaf), near);
      material.roughness = 0.75;
      material.emissive += material.diffuse * vec3(0.05, 0.07, 0.01) * near;
    }
  `,
  });
}
