import { Cartesian3, Color, DirectionalLight, ImageBasedLighting, JulianDate, SunLight, type Cesium3DTileset, type CesiumWidget, type ImageryLayer, type Model } from 'cesium';
import type { TimeOfDay } from '../types';
import { FACADE_SHADER } from './sources/buildings';
import { BUS_SHADER } from './busShader';

/**
 * Visual lighting presets. Each one sets the scene clock to a fixed local time
 * on a fixed date, so CesiumJS computes the sun's true position over
 * Visakhapatnam for that moment (and with it the atmosphere and sky colour).
 * They are presets, not live conditions: no weather or real-time data is used.
 *
 * Times are IST (UTC+05:30) on 15 January 2026, a dry-season day.
 */
interface Preset {
  /** UTC ISO time. */
  utc: string;
  label: string;
  lightColor: Color;
  lightIntensity: number;
  /** Ground imagery tweaks: day imagery is left close to its original colours. */
  brightness: number;
  saturation: number;
  /**
   * Overrides for drawn base maps (open relief map, Natural Earth, Bing road map). They are already light,
   * so the lift that keeps backlit aerial photos readable would wash them out.
   */
  map?: { brightness: number; saturation: number };
  /**
   * Light on the 3D buildings (RGB, > 1 brightens). Brighter than the scene light so the pale model
   * colours don't read as grey, and tinted to match the preset.
   */
  buildingLight: [number, number, number];
  /**
   * Ambient light on buildings and trees (RGB irradiance), replacing the sky's ambient. At Sunset it is warm:
   * a low sun leaves most walls in shade, lit only by a blue sky, so they read cool grey against a golden
   * ground. At Night it is dim: the sky's own ambient kept buildings near daytime brightness.
   */
  ambient?: [number, number, number];
  /** Warm bounce light on the building walls (RGB share of their colour), mostly for walls in shade. */
  fill: [number, number, number];
  /** Use a soft "moonlight" directional light so buildings stay readable. */
  moonlight?: boolean;
}

export const PRESETS: Record<TimeOfDay, Preset> = {
  // 09:00 IST
  morning: { utc: '2026-01-15T03:30:00Z', label: 'Morning', lightColor: Color.WHITE, lightIntensity: 1.0, brightness: 1.02, saturation: 0.95, buildingLight: [2.1, 2.02, 1.9], fill: [0.27, 0.23, 0.17] },
  // 16:45 IST, about an hour before sunset (later, the camera-facing slopes are fully backlit)
  sunset: {
    utc: '2026-01-15T11:15:00Z',
    label: 'Sunset',
    lightColor: Color.fromCssColorString('#ffc08a'),
    lightIntensity: 1.1,
    // The low sun leaves the camera-facing slopes backlit; lift the imagery so the city stays readable.
    brightness: 1.35,
    saturation: 1.1,
    // Over the relief map the full lift turned the land and sea the same yellow and hid the coastline.
    map: { brightness: 1.15, saturation: 0.85 },
    buildingLight: [2.25, 1.75, 1.3],
    ambient: [0.11, 0.07, 0.045],
    fill: [0.24, 0.17, 0.11],
  },
  // 21:00 IST
  night: {
    utc: '2026-01-15T15:30:00Z',
    label: 'Night',
    lightColor: Color.fromCssColorString('#9fb4d8'),
    lightIntensity: 0.35,
    brightness: 0.9,
    saturation: 0.7,
    buildingLight: [0.6, 0.68, 0.88],
    // Without this, buildings keep the sky's own ambient and stay near daytime brightness over dark ground.
    ambient: [0.03, 0.036, 0.055],
    fill: [0.03, 0.035, 0.05],
    moonlight: true,
  },
};

/** How long a change of time of day takes; the light's colour switches at its end. */
export const TRANSITION_MS = 1600;
/** Cesium's defaults for Globe.nightFadeOutDistance / nightFadeInDistance (m). */
const DEFAULT_NIGHT_FADE_OUT = 1e7;
const DEFAULT_NIGHT_FADE_IN = 5e7;
/** Trees' share of the building light. */
const TREE_LIGHT = 0.8;
/** Night: the drawn map is painted darkened (drawnMap.ts NIGHT_DARKEN), so its layer is brightened back by this. */
export const NIGHT_MAP_BOOST = 2.5;
/** Bus models' share: their paint is darker than the building colours. */
const MODEL_LIGHT = 1.3;

export class LightingController {
  private readonly sun = new SunLight();
  private raf = 0;
  private current: TimeOfDay | null = null;
  private nightLights: ImageryLayer | undefined;
  private photoImagery = true;
  /** The drawn map layer, which carries the night street lighting. */
  private drawn: ImageryLayer | undefined;
  private buildings: Cesium3DTileset | undefined;
  private trees: Cesium3DTileset | undefined;
  private readonly models = new Set<Model>();

  constructor(private readonly widget: CesiumWidget) {
    const { scene, clock } = widget;
    clock.shouldAnimate = false;
    scene.light = this.sun;
    scene.globe.enableLighting = true;
    scene.globe.dynamicAtmosphereLighting = true;
    scene.globe.dynamicAtmosphereLightingFromSun = true;
    scene.fog.enabled = true;
  }

  apply(time: TimeOfDay, animate: boolean) {
    if (time === this.current) return;
    this.current = time;
    cancelAnimationFrame(this.raf);
    const preset = PRESETS[time];
    const { clock, scene } = this.widget;
    const from = JulianDate.clone(clock.currentTime);
    const to = JulianDate.fromIso8601(preset.utc);
    const span = JulianDate.secondsDifference(to, from);
    const start = performance.now();

    const step = (now: number) => {
      const t = animate ? Math.min(1, (now - start) / TRANSITION_MS) : 1;
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      JulianDate.addSeconds(from, span * e, clock.currentTime);
      if (t >= 1) this.finish(preset);
      scene.requestRender();
      if (t < 1) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  private finish(preset: Preset) {
    const { scene, camera } = this.widget;
    if (preset.moonlight) {
      // A dim, cool light from the camera's side keeps terrain and buildings legible after dark.
      const dir = Cartesian3.normalize(
        Cartesian3.add(camera.directionWC, Cartesian3.multiplyByScalar(camera.upWC, -0.6, new Cartesian3()), new Cartesian3()),
        new Cartesian3(),
      );
      scene.light = new DirectionalLight({ direction: dir, color: preset.lightColor, intensity: preset.lightIntensity });
    } else {
      this.sun.color = preset.lightColor;
      this.sun.intensity = preset.lightIntensity;
      scene.light = this.sun;
    }
    this.refreshImagery();
    this.refreshBuildings();
  }

  /** The 3D buildings to light with the preset's building light (undefined when hidden). */
  setBuildings(tileset: Cesium3DTileset | undefined) {
    this.buildings = tileset;
    this.refreshBuildings();
  }

  /** The 3D trees: lit like the buildings, a little less (their vertex colours are already mid-tones). */
  setTrees(tileset: Cesium3DTileset | undefined) {
    this.trees = tileset;
    this.refreshBuildings();
  }

  /** A model (the buses) to light like the buildings, for as long as it lives. */
  addModel(model: Model) {
    this.models.add(model);
    this.refreshBuildings();
  }

  /** Control Room: the buildings glow as a cyan hologram. */
  setHolo(on: boolean) {
    FACADE_SHADER.setUniform('u_holo', on ? 1 : 0);
    this.widget.scene.requestRender();
  }

  private refreshBuildings() {
    if (!this.current) return;
    const preset = PRESETS[this.current];
    const [r, g, b] = preset.buildingLight;
    if (this.buildings) {
      this.buildings.lightColor = new Cartesian3(r, g, b);
      setAmbient(this.buildings, preset.ambient, 1);
    }
    for (const model of this.models) {
      if (model.isDestroyed()) {
        this.models.delete(model);
        continue;
      }
      model.lightColor = new Cartesian3(r * MODEL_LIGHT, g * MODEL_LIGHT, b * MODEL_LIGHT);
      setAmbient(model, preset.ambient, MODEL_LIGHT);
    }
    FACADE_SHADER.setUniform('u_night', this.current === 'night' ? 1.4 : 0);
    BUS_SHADER.setUniform('u_night', this.current === 'night' ? 1 : 0);
    FACADE_SHADER.setUniform('u_fill', new Cartesian3(...preset.fill));
    if (this.trees) {
      this.trees.lightColor = new Cartesian3(r * TREE_LIGHT, g * TREE_LIGHT, b * TREE_LIGHT);
      setAmbient(this.trees, preset.ambient, TREE_LIGHT);
    }
    this.widget.scene.requestRender();
  }

  /** The Earth at Night layer: real satellite-observed lights, shown only with the Night preset. */
  setNightLights(layer: ImageryLayer) {
    this.nightLights = layer;
    // The satellite lights are a coarse picture: from city height they would cover the drawn map with one flat
    // dark colour (no roads, parks or coast). Fade them out between 40 km and 12 km up.
    this.widget.scene.preRender.addEventListener(() => {
      const h = this.widget.camera.positionCartographic.height;
      layer.alpha = Math.min(1, Math.max(0, (h - 12_000) / 28_000));
    });
    this.refreshImagery();
  }

  setDrawnMap(layer: ImageryLayer | undefined) {
    this.drawn = layer;
  }

  /** Re-applies the preset's imagery adjustments (also after the base layer is swapped). */
  refreshImagery(photo = this.photoImagery) {
    this.photoImagery = photo;
    if (!this.current) return;
    const preset = PRESETS[this.current];
    const tone = (!photo && preset.map) || preset;
    const { imageryLayers } = this.widget;
    for (let i = 0; i < imageryLayers.length; i++) {
      const layer = imageryLayers.get(i);
      if (layer === this.nightLights) continue;
      layer.brightness = tone.brightness;
      layer.saturation = tone.saturation;
      layer.nightAlpha = 0.35;
      if (layer === this.drawn && this.current === 'night') layer.brightness = tone.brightness * NIGHT_MAP_BOOST;
    }
    if (this.nightLights) this.nightLights.show = this.current === 'night';
    // Night imagery (city lights) is normally only shown from orbit; at Night, show it at city scale too.
    // Only at Night: these distances also give every fragment beyond 2 m the night-side shading, which
    // turned distant hills black in daylight views.
    const { globe } = this.widget.scene;
    const night = this.current === 'night';
    globe.nightFadeOutDistance = night ? 1 : DEFAULT_NIGHT_FADE_OUT;
    globe.nightFadeInDistance = night ? 2 : DEFAULT_NIGHT_FADE_IN;
    // Lit by the real sun, which is below the horizon at 21:00, sky and haze go black at Night, and the far
    // hills (beyond the painted map, so the haze is all one sees of them) vanish into a black sky. Lit by the
    // moonlight instead and darkened, the sky is a deep slate a little lighter at the horizon: the ridge shows
    // as a skyline. Decoration, not a model of the night sky.
    const { scene } = this.widget;
    globe.dynamicAtmosphereLightingFromSun = !night;
    if (scene.skyAtmosphere) {
      // In HDR (realistic.ts) the shift is taken off before the picture is toned, which left pure black: that look dims
      // the sky's own light instead.
      scene.skyAtmosphere.brightnessShift = night && !scene.highDynamicRange ? -0.82 : 0;
      scene.skyAtmosphere.saturationShift = night ? -0.3 : 0;
    }
    // The haze over the ground, the same way (Cesium's own light is 10): shifted in HDR, streets and hills went black.
    scene.atmosphere.brightnessShift = night && !scene.highDynamicRange ? -0.7 : 0;
    scene.atmosphere.lightIntensity = night && scene.highDynamicRange ? 0.5 : 10;
    this.widget.scene.requestRender();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
  }
}

/** Spherical-harmonic band-0 factor: a constant irradiance E needs L00 = E / 0.282095. */
const SH_L00 = 1 / 0.282095;
/** How much brighter the ambient is from above than from the side (roofs vs walls), as an L1 term. */
const SKY_BIAS = 0.25;

/** Replaces a tileset's sky ambient with a uniform warm one, or restores the default (undefined). */
function setAmbient(tileset: Cesium3DTileset | Model, ambient: [number, number, number] | undefined, scale: number) {
  if (!ambient) {
    if (tileset.imageBasedLighting.sphericalHarmonicCoefficients) tileset.imageBasedLighting = new ImageBasedLighting();
    return;
  }
  const [r, g, b] = ambient.map((v) => v * scale);
  const zero = () => new Cartesian3(0, 0, 0);
  // Order: L00, L1-1, L10, L11, L2-2, L2-1, L20, L21, L22. In Cesium's convention L10 follows the model's z (up).
  tileset.imageBasedLighting = new ImageBasedLighting({
    sphericalHarmonicCoefficients: [
      new Cartesian3(r * SH_L00, g * SH_L00, b * SH_L00),
      zero(),
      new Cartesian3(r * SH_L00 * SKY_BIAS, g * SH_L00 * SKY_BIAS, b * SH_L00 * SKY_BIAS),
      zero(), zero(), zero(), zero(), zero(), zero(),
    ],
  });
}
