import { ShadowMode, type Cesium3DTileset, type CesiumWidget, type CustomShader, type PostProcessStageComposite, type Scene } from 'cesium';
import type { TimeOfDay } from '../types';
import { treeShader } from './realMaterials';
import { ScreenLight, type ScreenTone } from './screenLight';
import { SteamLayer } from './steamLayer';
import { facadeShader, FACADE_SHADER } from './sources/buildings';

/**
 * The "Realistic look" (View menu): sun shadows, high dynamic range with bloom, PBR building materials with a normal map
 * and sky reflections in the glass, leaf-edged trees, reflections in the water, sun shafts, motion blur and steam.
 * All of it is made when the look is switched on and undone when it is switched off; the plain look is untouched.
 */
interface Tone extends ScreenTone {
  shadows: boolean;
  darkness: number;
  /** Bloom: how bright (linear, 1 = white) a surface is before it glows, and how strongly. */
  bloom: { brightness: number; contrast: number; sigma: number };
  /** Light in the sky itself (Cesium: 50): in HDR its horizon was white, and the evening's colour lost. */
  skyLight: number;
  steam: [number, number, number];
}

const TONES: Record<TimeOfDay, Tone> = {
  morning: { sky: [0.66, 0.8, 0.93], sun: [1, 0.95, 0.84], shafts: 0.8, shadows: true, darkness: 0.5, bloom: { brightness: 1.1, contrast: 0.5, sigma: 2.6 }, skyLight: 28, steam: [0.93, 0.94, 0.95] },
  sunset: { sky: [0.66, 0.74, 0.78], sun: [1, 0.68, 0.36], shafts: 1.2, shadows: true, darkness: 0.5, bloom: { brightness: 1.0, contrast: 0.6, sigma: 3 }, skyLight: 20, steam: [0.95, 0.8, 0.68] },
  // By night the only light is a soft one from the camera's side: shadows from it would swing round with the view.
  night: { sky: [0.1, 0.13, 0.2], sun: [0, 0, 0], shafts: 0, shadows: false, darkness: 0.5, bloom: { brightness: 0.35, contrast: 1.1, sigma: 3.4 }, skyLight: 2.6, steam: [0.22, 0.25, 0.32] },
};

export interface RealisticParts {
  buildings(): Cesium3DTileset | undefined;
  trees(): Cesium3DTileset | undefined;
  /** The landmark models, to cast and catch shadows. */
  setModelShadows(on: boolean): void;
  chimneys(): { lon: number; lat: number; top: number }[];
  /** The sky's own settings differ in HDR. */
  relight(): void;
  seaLevel(lon: number, lat: number): number | undefined;
}

/**
 * Cesium's bright pass was made for colours from 0 to 1: in HDR the sky, many times brighter than white, washed the whole
 * picture out. This one takes what is over a threshold and leaves the sky out. Its two uniforms keep Cesium's names.
 */
const BRIGHT_PASS = /* glsl */ `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform float contrast;
uniform float brightness;
in vec2 v_textureCoordinates;
void main() {
  vec3 c = texture(colorTexture, v_textureCoordinates).rgb;
  float d = texture(depthTexture, v_textureCoordinates).r;
  float top = max(c.r, max(c.g, c.b));
  float over = d >= 1.0 ? 0.0 : clamp(top - brightness, 0.0, 3.0);
  out_FragColor = vec4(c / max(top, 1e-4) * over * contrast, 1.0);
}`;

/** Private Cesium state (checked against 1.148); without it the look still works, only less well. */
function tuneCesium(scene: Scene) {
  const bias = (scene.shadowMap as unknown as { _primitiveBias?: { normalOffsetScale: number; depthBias: number } })._primitiveBias;
  // The defaults striped every roof with its own shadow at a city's scale.
  if (bias) Object.assign(bias, { normalOffsetScale: 1.2, depthBias: 0.00012 });
  const blur = scene.postProcessStages.bloom.get(0) as unknown as PostProcessStageComposite;
  const bright = blur?.get?.(0) as unknown as { name?: string; _fragmentShader?: string };
  if (bright?._fragmentShader) bright._fragmentShader = BRIGHT_PASS;
}

export class RealisticLook {
  private on = false;
  private time: TimeOfDay = 'morning';
  private light: ScreenLight | undefined;
  private steam: SteamLayer | undefined;
  private leaves: CustomShader | undefined;
  /** How edges were smoothed before the look was switched on. */
  private smoothing = { msaa: 1, fxaa: false };

  constructor(
    private readonly widget: CesiumWidget,
    private readonly parts: RealisticParts,
    private readonly still: boolean,
  ) {
    tuneCesium(widget.scene);
  }

  setEnabled(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    const { scene } = this.widget;
    if (on) {
      // Four samples a pixel in HDR took a third of the frame; the screen-space smoothing is nearly free.
      this.smoothing = { msaa: scene.msaaSamples, fxaa: scene.postProcessStages.fxaa.enabled };
      scene.msaaSamples = 1;
      scene.postProcessStages.fxaa.enabled = true;
      this.light = new ScreenLight(scene, (lon, lat) => this.parts.seaLevel(lon, lat), this.still);
    } else {
      scene.msaaSamples = this.smoothing.msaa;
      scene.postProcessStages.fxaa.enabled = this.smoothing.fxaa;
      this.light?.destroy();
      this.steam?.destroy();
      this.light = this.steam = undefined;
    }
    this.refresh();
  }

  setTime(time: TimeOfDay) {
    this.time = time;
    this.refresh();
  }

  /** Again after buildings, trees or landmark models were loaded or swapped. */
  refresh() {
    const { scene } = this.widget;
    const { on } = this;
    const tone = TONES[this.time];
    const buildings = this.parts.buildings();
    // Only our own tiles carry the facade grid the shader reads.
    if (buildings?.customShader) {
      const want = on ? facadeShader(true) : FACADE_SHADER;
      if (buildings.customShader !== want) buildings.customShader = want;
    }
    const trees = this.parts.trees();
    if (trees) {
      if (on) trees.customShader = this.leaves ??= treeShader();
      else if (trees.customShader) trees.customShader = undefined;
    }
    this.parts.setModelShadows(on);

    const { shadowMap, postProcessStages } = scene;
    const shadows = on && tone.shadows;
    if (shadowMap.enabled !== shadows) shadowMap.enabled = shadows;
    if (shadows) {
      shadowMap.maximumDistance = 1600;
      shadowMap.size = 2048;
      shadowMap.softShadows = true;
      shadowMap.darkness = tone.darkness;
      shadowMap.fadingEnabled = false;
      scene.globe.shadows = ShadowMode.RECEIVE_ONLY;
    }

    scene.highDynamicRange = on && scene.highDynamicRangeSupported;
    if (scene.skyAtmosphere) scene.skyAtmosphere.atmosphereLightIntensity = on ? tone.skyLight : 50;
    this.parts.relight();
    const { bloom } = postProcessStages;
    bloom.enabled = on;
    if (on) {
      Object.assign(bloom.uniforms as Record<string, unknown>, { glowOnly: false, delta: 1, stepSize: 2, ...tone.bloom });
      this.light?.setTone(tone);
      if (!this.steam) {
        const chimneys = this.parts.chimneys();
        if (chimneys.length) this.steam = new SteamLayer(this.widget, chimneys, this.still);
      }
      this.steam?.setTint(tone.steam);
    }
    scene.requestRender();
  }

  destroy() {
    if (this.widget.isDestroyed()) return;
    this.light?.destroy();
    this.steam?.destroy();
  }
}
