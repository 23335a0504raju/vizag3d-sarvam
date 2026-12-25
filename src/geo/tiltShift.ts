import { PostProcessStage, PostProcessStageComposite, type Scene } from 'cesium';

/**
 * Tilt-shift "miniature" lens: a screen-space blur that grows towards the top and bottom of the
 * frame, leaving a sharp horizontal band through the centre (where the camera looks). It is
 * two separable Gaussian passes, so its cost does not depend on the scene.
 */

const BLUR = (dir: 'x' | 'y') => /* glsl */ `
uniform sampler2D colorTexture;
uniform float strength;
uniform float focusCentre;
uniform float focusHalf;
uniform float ramp;
uniform float maxRadius;
in vec2 v_textureCoordinates;

void main() {
  vec2 uv = v_textureCoordinates;
  float d = abs(uv.y - focusCentre);
  float amount = strength * smoothstep(focusHalf, focusHalf + ramp, d);
  if (amount < 0.01) { out_FragColor = texture(colorTexture, uv); return; }
  vec2 texel = 1.0 / czm_viewport.zw;
  vec2 stepv = ${dir === 'x' ? 'vec2(texel.x, 0.0)' : 'vec2(0.0, texel.y)'} * amount * maxRadius * czm_pixelRatio / 4.0;
  // 9 taps, Gaussian weights (sigma about 2 taps).
  vec4 c = texture(colorTexture, uv) * 0.2270270;
  c += texture(colorTexture, uv + stepv * 1.0) * 0.1945946;
  c += texture(colorTexture, uv - stepv * 1.0) * 0.1945946;
  c += texture(colorTexture, uv + stepv * 2.0) * 0.1216216;
  c += texture(colorTexture, uv - stepv * 2.0) * 0.1216216;
  c += texture(colorTexture, uv + stepv * 3.0) * 0.0540540;
  c += texture(colorTexture, uv - stepv * 3.0) * 0.0540540;
  c += texture(colorTexture, uv + stepv * 4.0) * 0.0162162;
  c += texture(colorTexture, uv - stepv * 4.0) * 0.0162162;
  out_FragColor = c;
}
`;

/** Camera height above sea level (m) below which the lens is at full strength, and above which it is off. */
const FULL_BELOW = 1200;
const OFF_ABOVE = 3500;
/** WGS84 ellipsoid height of mean sea level around Vizag (the geoid is about −72 m there). */
const SEA_LEVEL = -72;

export class TiltShift {
  readonly stage: PostProcessStageComposite;
  private readonly uniforms = {
    strength: 0,
    focusCentre: 0.47,
    focusHalf: 0.13,
    ramp: 0.36,
    maxRadius: 6,
  };

  constructor(private readonly scene: Scene) {
    const u = this.uniforms;
    // Uniform values are read through functions so a strength change needs no stage rebuild.
    const uniforms = {
      strength: () => u.strength,
      focusCentre: () => u.focusCentre,
      focusHalf: () => u.focusHalf,
      ramp: () => u.ramp,
      maxRadius: () => u.maxRadius,
    };
    this.stage = new PostProcessStageComposite({
      name: 'vizag_tilt_shift',
      stages: [
        new PostProcessStage({ name: 'vizag_tilt_shift_x', fragmentShader: BLUR('x'), uniforms }),
        new PostProcessStage({ name: 'vizag_tilt_shift_y', fragmentShader: BLUR('y'), uniforms }),
      ],
    });
    this.stage.enabled = false;
    scene.postProcessStages.add(this.stage);
  }

  /**
   * Whether the lens is switched on. Kept here, not read from the stage: a Cesium composite has no state of its own
   * (its `enabled` is its first pass's), and update() turns the passes off when the lens has faded out. Reading it back
   * from the stage left the lens off after a start from high up, and drew it when switched off at close range.
   */
  private on = false;

  set enabled(on: boolean) {
    this.on = on;
    this.update();
  }

  get enabled() {
    return this.on;
  }

  /** Fades the lens with the camera's height: a miniature look up close, a clear map from afar. */
  update() {
    const h = this.scene.camera.positionCartographic.height - SEA_LEVEL;
    const t = Math.min(1, Math.max(0, (OFF_ABOVE - h) / (OFF_ABOVE - FULL_BELOW)));
    const strength = t * t * (3 - 2 * t);
    // Skip both passes entirely when the lens has faded out.
    const stages = this.stage;
    for (let i = 0; i < stages.length; i++) stages.get(i).enabled = this.on && strength > 0.01;
    this.uniforms.strength = strength;
  }

  destroy() {
    this.scene.postProcessStages.remove(this.stage);
  }
}
