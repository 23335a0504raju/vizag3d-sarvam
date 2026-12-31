import { Axis, Cartesian3, CustomShader, CustomShaderMode, CustomShaderTranslucencyMode, DistanceDisplayCondition, Intersect, BoundingSphere, LightingModel, Model, ShadowMode, TextureUniform, Transforms, UniformType, type CesiumWidget } from 'cesium';

/**
 * Steam over the mapped chimneys: GPU particles. Each particle is one point with a fixed random seed; where it is, how
 * big and how clear is worked out in the vertex shader from the clock, so the CPU does nothing per particle.
 * The chimneys are real (OpenStreetMap); that they steam, and how much, is decoration, not data.
 */
const COUNT = 260;
const RANGE = 6000;
const RISE = 95;

/** A soft round puff, as an alpha map. */
function puff(): TextureUniform {
  const n = 64;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const [u, v] = [(x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5];
      const lump = 0.42 + 0.05 * Math.sin(Math.atan2(v, u) * 5 + 1) + 0.03 * Math.sin(Math.atan2(v, u) * 9);
      const a = Math.max(0, 1 - Math.hypot(u, v) / lump);
      px.set([255, 255, 255, 255 * a * a * (3 - 2 * a)], (y * n + x) * 4);
    }
  return new TextureUniform({ typedArray: px, width: n, height: n });
}

/** A GLB of COUNT points whose positions are only seeds (0..1); its stated size is that of the whole plume. */
function seeds(): Uint8Array {
  const pos = new Float32Array(COUNT * 3);
  let s = 11;
  for (let i = 0; i < pos.length; i++) pos[i] = ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 0, material: 0 }] }],
    materials: [{ alphaMode: 'BLEND', pbrMetallicRoughness: { metallicFactor: 0 } }],
    buffers: [{ byteLength: pos.byteLength }],
    bufferViews: [{ buffer: 0, byteLength: pos.byteLength, target: 34962 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: COUNT, type: 'VEC3', min: [-70, -70, 0], max: [70, 70, RISE + 10] }],
  });
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const out = new Uint8Array(12 + 8 + text.length + 8 + pos.byteLength);
  const v = new DataView(out.buffer);
  [0x46546c67, 2, out.length, text.length, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true));
  out.set(text, 20);
  v.setUint32(20 + text.length, pos.byteLength, true);
  v.setUint32(24 + text.length, 0x004e4942, true);
  out.set(new Uint8Array(pos.buffer), 28 + text.length);
  return out;
}

export class SteamLayer {
  private readonly models: { model: Model; sphere: BoundingSphere }[] = [];
  private readonly shader: CustomShader;
  private readonly off: () => void;
  private readonly started = performance.now();
  private timer = 0;
  private destroyed = false;

  constructor(
    private readonly widget: CesiumWidget,
    chimneys: { lon: number; lat: number; top: number }[],
    private readonly still: boolean,
  ) {
    this.shader = new CustomShader({
      mode: CustomShaderMode.REPLACE_MATERIAL,
      lightingModel: LightingModel.UNLIT,
      translucencyMode: CustomShaderTranslucencyMode.TRANSLUCENT,
      uniforms: {
        u_time: { type: UniformType.FLOAT, value: 0 },
        u_tint: { type: UniformType.VEC3, value: new Cartesian3(0.93, 0.94, 0.95) },
        u_puff: { type: UniformType.SAMPLER_2D, value: puff() },
      },
      varyings: { v_fade: 'float' as never },
      vertexShaderText: /* glsl */ `
        void vertexMain(VertexInput vsInput, inout czm_modelVertexOutput vsOutput) {
          vec3 s = vsInput.attributes.positionMC;
          float age = fract(s.x + u_time / 14.0);
          float turn = 6.2832 * s.y;
          float wide = mix(1.2, 13.0, age) * sqrt(s.z);
          // Up fast at first, then carried off by a steady sea breeze (towards the north-west).
          vec3 at = vec3(cos(turn), sin(turn), 0.0) * wide;
          at += vec3(-0.62, 0.55, 0.0) * 62.0 * age * age + vec3(sin(age * 9.0 + turn), cos(age * 7.0 + turn * 2.0), 0.0) * 2.5 * age;
          at.z = ${RISE.toFixed(1)} * (1.0 - pow(1.0 - age, 1.7)) * mix(0.8, 1.0, s.z);
          vsOutput.positionMC = at;
          float away = max(1.0, -(czm_modelView * vec4(at, 1.0)).z);
          vsOutput.pointSize = min(220.0, mix(5.0, 27.0, sqrt(age)) * czm_viewport.w * 0.5 * czm_projection[1][1] / away);
          v_fade = smoothstep(0.0, 0.06, age) * pow(1.0 - age, 1.5) * 0.30;
        }`,
      fragmentShaderText: /* glsl */ `
        void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
          material.diffuse = u_tint;
          material.alpha = texture(u_puff, gl_PointCoord).a * v_fade;
        }`,
    } as unknown as ConstructorParameters<typeof CustomShader>[0]);
    void this.build(chimneys);
    this.off = widget.scene.preRender.addEventListener(() => this.update());
  }

  private async build(chimneys: { lon: number; lat: number; top: number }[]) {
    const url = URL.createObjectURL(new Blob([seeds() as BlobPart], { type: 'model/gltf-binary' }));
    try {
      for (const c of chimneys) {
        const base = Cartesian3.fromDegrees(c.lon, c.lat, c.top);
        const model = await Model.fromGltfAsync({
          url,
          modelMatrix: Transforms.eastNorthUpToFixedFrame(base),
          upAxis: Axis.Z,
          forwardAxis: Axis.X,
          customShader: this.shader,
          allowPicking: false,
          shadows: ShadowMode.DISABLED,
          distanceDisplayCondition: new DistanceDisplayCondition(0, RANGE),
        });
        if (this.destroyed) return;
        this.widget.scene.primitives.add(model);
        this.models.push({ model, sphere: new BoundingSphere(base, 130) });
      }
      this.widget.scene.requestRender();
    } catch (e) {
      console.warn('[vizag] steam unavailable', e); // decoration only
    }
  }

  setTint(tint: [number, number, number]) {
    this.shader.setUniform('u_tint', new Cartesian3(...tint));
  }

  /** Frames are asked for (30 a second) only while a plume is in view. */
  private update() {
    const { camera } = this.widget.scene;
    const volume = camera.frustum.computeCullingVolume(camera.positionWC, camera.directionWC, camera.upWC);
    const near = !this.still && this.models.some(({ sphere }) => Cartesian3.distance(camera.positionWC, sphere.center) < RANGE && volume.computeVisibility(sphere) !== Intersect.OUTSIDE);
    this.shader.setUniform('u_time', this.still ? 5 : ((performance.now() - this.started) / 1000) % 1400);
    if (near && !this.timer) {
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        if (!document.hidden) this.widget.scene.requestRender();
      }, 33);
    }
  }

  destroy() {
    this.destroyed = true;
    window.clearTimeout(this.timer);
    this.off();
    if (!this.widget.isDestroyed()) for (const { model } of this.models) this.widget.scene.primitives.remove(model);
  }
}
