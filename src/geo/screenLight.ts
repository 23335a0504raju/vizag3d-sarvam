import { Cartesian2, Cartesian3, Cartographic, Matrix4, PostProcessStage, SceneTransforms, Transforms, type Scene } from 'cesium';

/**
 * One screen pass with three effects of the "Realistic look", together so that they cost one pass and not three:
 *
 * - Reflections in the sea and harbour. The water is flat at sea level, so the mirrored ray of each water pixel is
 *   followed through the depth buffer. Only what is on screen can be reflected; the rest reflects the sky's colour.
 * - Sun shafts: light spilling from the sky round the sun past hills and buildings, when the sun is in front of the camera.
 * - Motion blur along the camera's own movement (from the last frame's camera), none at rest.
 */
const SHADER = /* glsl */ `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform mat4 u_before;
uniform float u_blur;
uniform vec3 u_seaPoint;
uniform vec3 u_seaUp;
uniform float u_water;
uniform vec3 u_sky;
uniform vec3 u_sunTint;
uniform vec3 u_sun;
uniform float u_time;
in vec2 v_textureCoordinates;

// As stored: czm_windowToEyeCoordinates undoes the logarithm itself (czm_readDepth would undo it twice).
float rawDepth(vec2 uv) { return texture(depthTexture, uv).r; }
vec3 eyeAt(vec2 uv, float d) {
  vec4 e = czm_windowToEyeCoordinates(uv * czm_viewport.zw + czm_viewport.xy, d);
  return e.xyz / e.w;
}
vec2 toScreen(vec3 p) {
  vec4 c = czm_projection * vec4(p, 1.0);
  return c.xy / c.w * 0.5 + 0.5;
}
float ripple(vec2 p) {
  return sin(p.x * 0.31 + p.y * 0.17 + u_time * 0.9) + sin(p.x * -0.13 + p.y * 0.37 + u_time * 1.2) + 0.6 * sin(p.x * 0.71 - p.y * 0.53 + u_time * 1.9);
}

void main() {
  vec2 uv = v_textureCoordinates;
  vec4 colour = texture(colorTexture, uv);
  float d = rawDepth(uv);
  bool sky = d <= 0.0 || d >= 1.0;
  vec3 p = sky ? vec3(0.0) : eyeAt(uv, d);

  if (u_blur > 0.0) {
    // Where this point stood on the screen in the last frame.
    vec4 was = u_before * vec4(sky ? eyeAt(uv, 0.9999) : p, 1.0);
    vec2 move = (uv - (was.xy / was.w * 0.5 + 0.5)) * u_blur;
    float len = length(move);
    if (was.w > 0.0 && len > 0.0008) {
      move *= min(1.0, 0.018 / len);
      vec3 sum = colour.rgb;
      for (int i = 1; i < 8; i++) sum += texture(colorTexture, clamp(uv - move * (float(i) / 7.0 - 0.5), 0.001, 0.999)).rgb;
      colour.rgb = sum / 8.0;
    }
  }

  if (!sky && u_water > 0.0) {
    vec3 rel = p - u_seaPoint;
    float up = dot(rel, u_seaUp);
    vec3 flatRel = rel - u_seaUp * up;
    // The Earth falls away from the flat plane by d squared over its diameter.
    float height = up + dot(flatRel, flatRel) / 12756000.0;
    float away = length(p);
    float level = 1.0 - smoothstep(0.7, 2.6, abs(height) - away * 0.0002);
    // The bed of the shore rises to the sand over a few metres; the colour below keeps the sand itself out.
    // Water is painted blue to green; sand, foam and roads at the same height are not.
    float blue = smoothstep(1.02, 1.14, max(colour.g, colour.b) / max(colour.r, 0.004));
    float water = level * blue * u_water * (1.0 - smoothstep(6000.0, 14000.0, away));
    if (water > 0.01) {
      vec3 east = normalize(cross(u_seaUp, vec3(0.0, 0.0, 1.0)) + vec3(1e-5));
      vec3 north = cross(u_seaUp, east);
      // The waves stay put on the water: measured from the sea point, which only moves in whole steps.
      vec2 w = vec2(dot(flatRel, east), dot(flatRel, north));
      float calm = 1.0 - smoothstep(300.0, 2500.0, away);
      vec2 slope = vec2(ripple(w + vec2(1.0, 0.0)) - ripple(w - vec2(1.0, 0.0)), ripple(w + vec2(0.0, 1.0)) - ripple(w - vec2(0.0, 1.0))) * 0.012 * calm;
      vec3 n = normalize(u_seaUp - east * slope.x - north * slope.y);
      vec3 v = normalize(p);
      vec3 r = reflect(v, n);
      float fresnel = 0.05 + 0.95 * pow(1.0 - max(0.0, dot(-v, n)), 4.0);
      vec3 seen = u_sky;
      float reach = max(2.0, away * 0.012);
      float last = 0.0;
      for (int i = 0; i < 28; i++) {
        float t = last + reach;
        reach *= 1.17;
        vec3 q = p + r * t;
        if (q.z > -1.0) break;
        vec2 s = toScreen(q);
        if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) break;
        float sd = rawDepth(s);
        if (sd > 0.0 && sd < 1.0) {
          float behind = eyeAt(s, sd).z - q.z;
          if (behind > 0.0 && behind < (t - last) * 2.5) {
            float a = last, b = t;
            for (int k = 0; k < 5; k++) {
              float m = 0.5 * (a + b);
              vec3 qm = p + r * m;
              if (eyeAt(toScreen(qm), rawDepth(toScreen(qm))).z > qm.z) b = m; else a = m;
            }
            vec2 hit = toScreen(p + r * b);
            vec2 edge = smoothstep(vec2(0.0), vec2(0.08), hit) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - hit);
            seen = mix(seen, texture(colorTexture, hit).rgb, edge.x * edge.y);
            break;
          }
        }
        last = t;
      }
      colour.rgb = mix(colour.rgb, seen, clamp(fresnel, 0.0, 0.75) * water);
      // The sun's glitter.
      vec3 h = normalize(czm_lightDirectionEC - v);
      colour.rgb += u_sunTint * pow(max(0.0, dot(n, h)), 380.0) * 0.55 * water;
    }
  }

  if (u_sun.z > 0.0) {
    vec2 stepv = (u_sun.xy - uv) / 28.0;
    vec2 s = uv + stepv * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    float open = 0.0, weight = 1.0, total = 0.0;
    for (int i = 0; i < 28; i++) {
      if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0) {
        float sd = rawDepth(s);
        open += (sd <= 0.0 || sd >= 1.0) ? weight : 0.0;
      }
      total += weight;
      weight *= 0.965;
      s += stepv;
    }
    vec2 across = (uv - u_sun.xy) * vec2(czm_viewport.z / czm_viewport.w, 1.0);
    // Laid over like light on film: what is bright already gains little, so the sky keeps its colour.
    vec3 shaft = u_sunTint * open / total * exp(-dot(across, across) * 2.2) * (sky ? 0.12 : 0.34) * u_sun.z;
    colour.rgb += shaft * (1.0 - clamp(colour.rgb, 0.0, 1.0));
  }
  out_FragColor = colour;
}
`;

export interface ScreenTone {
  sky: [number, number, number];
  sun: [number, number, number];
  shafts: number;
}

export class ScreenLight {
  private readonly stage: PostProcessStage;
  private readonly before = Matrix4.clone(Matrix4.IDENTITY);
  private readonly lastView = new Matrix4();
  private readonly lastProjection = new Matrix4();
  private readonly seaPoint = new Cartesian3();
  private readonly seaUp = new Cartesian3();
  private readonly sun = new Cartesian3();
  private anchor: { lon: number; lat: number; world: Cartesian3; up: Cartesian3 } | undefined;
  private blur = 0;
  private drawn = false;
  private tone: ScreenTone = { sky: [0.7, 0.8, 0.9], sun: [1, 0.95, 0.85], shafts: 1 };
  private readonly started = performance.now();
  private readonly off: (() => void)[];

  /** `seaLevel`: the sea's ellipsoidal height at a point (undefined before the terrain has loaded, or on other terrain). */
  constructor(
    private readonly scene: Scene,
    private readonly seaLevel: (lon: number, lat: number) => number | undefined,
    private readonly still: boolean,
  ) {
    this.stage = new PostProcessStage({
      name: 'vizag_screen_light',
      fragmentShader: SHADER,
      uniforms: {
        u_before: () => this.before,
        u_blur: () => this.blur,
        u_seaPoint: () => this.seaPoint,
        u_seaUp: () => this.seaUp,
        u_water: () => (this.anchor ? 1 : 0),
        u_sky: () => new Cartesian3(...this.tone.sky),
        u_sunTint: () => new Cartesian3(...this.tone.sun),
        u_sun: () => this.sun,
        u_time: () => (this.still ? 0 : ((performance.now() - this.started) / 1000) % 600),
      },
    });
    scene.postProcessStages.add(this.stage);
    this.off = [scene.preRender.addEventListener(() => this.update()), scene.postRender.addEventListener(() => this.remember())];
  }

  setTone(tone: ScreenTone) {
    this.tone = tone;
  }

  private update() {
    const { camera } = this.scene;
    const { viewMatrix, inverseViewMatrix } = camera;
    const at = camera.positionCartographic;
    const [lon, lat] = [(at.longitude * 180) / Math.PI, (at.latitude * 180) / Math.PI];
    if (!this.anchor || Math.abs(this.anchor.lon - lon) > 0.02 || Math.abs(this.anchor.lat - lat) > 0.02) {
      const h = this.seaLevel(lon, lat);
      const world = h === undefined ? undefined : Cartesian3.fromDegrees(lon, lat, h);
      // The sea's surface follows the geoid, which leans a little: its slope is taken over 2 km.
      const [e, n] = [this.seaLevel(lon + 0.02, lat), this.seaLevel(lon, lat + 0.02)];
      if (world && e !== undefined && n !== undefined) {
        const frame = Transforms.eastNorthUpToFixedFrame(world);
        const up = Matrix4.multiplyByPointAsVector(frame, new Cartesian3(-(e - h!) / 2120, -(n - h!) / 2213, 1), new Cartesian3());
        this.anchor = { lon, lat, world, up: Cartesian3.normalize(up, up) };
      } else this.anchor = undefined;
    }
    if (this.anchor) {
      Matrix4.multiplyByPoint(viewMatrix, this.anchor.world, this.seaPoint);
      Matrix4.multiplyByPointAsVector(viewMatrix, this.anchor.up, this.seaUp);
    }

    // The sun: where it is on the screen, fading out as it leaves it.
    this.sun.z = 0;
    const toSun = (this.scene as unknown as { context: { uniformState: { sunDirectionWC: Cartesian3 } } }).context.uniformState.sunDirectionWC;
    const ahead = Cartesian3.dot(toSun, camera.directionWC);
    if (this.tone.shafts > 0 && ahead > 0.15) {
      const far = Cartesian3.add(camera.positionWC, Cartesian3.multiplyByScalar(toSun, 1e6, new Cartesian3()), new Cartesian3());
      const w = SceneTransforms.worldToWindowCoordinates(this.scene, far, new Cartesian2());
      if (w) {
        const { clientWidth, clientHeight } = this.scene.canvas;
        this.sun.x = w.x / clientWidth;
        this.sun.y = 1 - w.y / clientHeight;
        const out = Math.max(0, Math.abs(this.sun.x - 0.5) - 0.5, Math.abs(this.sun.y - 0.5) - 0.5);
        this.sun.z = Math.max(0, 1 - out / 0.6) * this.tone.shafts;
      }
    }

    // How the camera moved since the last frame. A jump (another place altogether) is not a movement.
    const wasBlurred = this.blur > 0;
    this.blur = 0;
    if (this.drawn && !this.still && !Matrix4.equalsEpsilon(viewMatrix, this.lastView, 1e-9)) {
      const seen = Matrix4.multiplyTransformation(this.lastView, inverseViewMatrix, new Matrix4());
      const moved = Math.hypot(seen[12], seen[13], seen[14]);
      if (moved < Math.max(30, Cartographic.clone(at).height + 72) * 0.25) {
        Matrix4.multiply(this.lastProjection, seen, this.before);
        this.blur = 0.5;
      }
    }
    // The map draws only when something changes: one more frame clears the blur once the camera has stopped.
    if (this.blur > 0 || wasBlurred) this.scene.requestRender();
  }

  private remember() {
    Matrix4.clone(this.scene.camera.viewMatrix, this.lastView);
    Matrix4.clone(this.scene.camera.frustum.projectionMatrix, this.lastProjection);
    this.drawn = true;
  }

  destroy() {
    for (const f of this.off) f();
    if (!this.scene.isDestroyed()) this.scene.postProcessStages.remove(this.stage);
  }
}
