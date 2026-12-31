import {
  Axis,
  BoundingSphere,
  Cartesian3,
  Credit,
  DistanceDisplayCondition,
  Intersect,
  Model,
  ShadowMode,
  Transforms,
  type CesiumWidget,
  type CustomShader,
} from 'cesium';
import type { LocalDem } from '../services/elevation/localDem';
import { nextFrame } from '../utils/breathe';
import { pace } from './frameCost';
import type { TimeOfDay } from '../types';
import { loadLanduse, type LanduseIndex, type Poly } from './sources/landuse';
import { createSurfShader, SURF_TINT } from './surfShader';

/** Surf is drawn, and animated, only within this distance (m) of the camera. */
const RANGE = 2500;
/** Beach polygons smaller than this (deg², about 1,500 m²) get no surf. */
const MIN_BEACH = 1.3e-7;
const CREDIT = new Credit('Surf: stylised animation along the OpenStreetMap coastline at mapped beaches');

/**
 * Waves and foam at the beaches. Nothing is loaded until a beach comes into range: then three.js (a separate
 * chunk) builds the strips once. The map normally renders only when something changes; while surf is in view
 * this asks for frames at a capped rate, and stops as soon as it isn't.
 */
export class SurfLayer {
  private lu: LanduseIndex | undefined;
  private beaches: { poly: Poly; sphere: BoundingSphere }[] = [];
  private models: Model[] = [];
  private shader: CustomShader | undefined;
  private building = false;
  private enabled = false;
  private destroyed = false;
  private timer = 0;
  private readonly started = performance.now();
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly off: () => void;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly frameMs: number,
    private readonly dem: () => LocalDem | undefined,
    private time: TimeOfDay,
  ) {
    this.off = widget.scene.preRender.addEventListener(() => this.update());
  }

  /** Surf belongs on the drawn map over the Copernicus terrain it was fitted to. */
  async setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (enabled && !this.lu) {
      const lu = await loadLanduse();
      if (!lu || this.destroyed || this.lu) return;
      this.lu = lu;
      // Coastal beaches only: some "beach" polygons are sand patches well inland.
      this.beaches = lu.polys
        .filter((p) => p.cls === 'beach' && (p.east - p.west) * (p.north - p.south) > MIN_BEACH)
        .filter((p) => {
          const pad = 0.0006;
          const d = lu.coastDistance(p.west - pad, p.south - pad, p.east + pad, p.north + pad, 9, 9, 100);
          return d.some((v) => v < 100);
        })
        .map((poly) => ({
          poly,
          sphere: BoundingSphere.fromPoints(
            Cartesian3.fromDegreesArrayHeights([poly.west, poly.south, -70, poly.east, poly.north, -70]),
          ),
        }));
    }
    for (const m of this.models) m.show = enabled;
    this.widget.scene.requestRender();
  }

  setTime(time: TimeOfDay) {
    this.time = time;
    this.shader?.setUniform('u_tint', SURF_TINT[time]);
    this.widget.scene.requestRender();
  }

  private beachInView(): boolean {
    const { camera } = this.widget;
    const volume = camera.frustum.computeCullingVolume(camera.positionWC, camera.directionWC, camera.upWC);
    return this.beaches.some(
      ({ sphere }) =>
        Cartesian3.distance(camera.positionWC, sphere.center) - sphere.radius <= RANGE &&
        volume.computeVisibility(sphere) !== Intersect.OUTSIDE,
    );
  }

  /** Before each frame: advance the waves, and keep frames coming only while surf is on screen. */
  private update() {
    const near = this.enabled && this.beachInView();
    if (near && !this.models.length) void this.build();
    this.shader?.setUniform('u_time', this.still ? 0 : (performance.now() - this.started) / 1000);
    const animate = near && !this.still && this.models.length > 0;
    if (animate && !this.timer) {
      // At most about a third of the time goes on waves: on a slow phone the beach otherwise kept it busy, and taps lagged.
      const next = () => {
        if (!document.hidden) this.widget.scene.requestRender();
        this.timer = window.setTimeout(next, pace(this.frameMs));
      };
      this.timer = window.setTimeout(next, this.frameMs);
    } else if (!animate && this.timer) {
      window.clearTimeout(this.timer);
      this.timer = 0;
    }
  }

  private async build() {
    const dem = this.dem();
    if (this.building || !dem || !this.lu) return;
    this.building = true;
    try {
      const { buildSurfStrips } = await import('./surfGeometry');
      const strips = await buildSurfStrips(this.lu, dem, this.beaches.map((b) => b.poly));
      this.shader = createSurfShader(this.time);
      for (const s of strips) {
        const url = URL.createObjectURL(new Blob([s.glb], { type: 'model/gltf-binary' }));
        const model = await Model.fromGltfAsync({
          url,
          modelMatrix: Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(s.lon, s.lat, s.height)),
          // The geometry is already east-north-up.
          upAxis: Axis.Z,
          forwardAxis: Axis.X,
          customShader: this.shader,
          allowPicking: false,
          shadows: ShadowMode.DISABLED,
          backFaceCulling: false,
          distanceDisplayCondition: new DistanceDisplayCondition(0, RANGE),
          show: this.enabled,
        });
        model.readyEvent.addEventListener(() => URL.revokeObjectURL(url));
        if (this.destroyed) return;
        this.widget.scene.primitives.add(model);
        this.models.push(model);
        this.widget.scene.requestRender();
        // One strip a frame: Cesium sets each one up in the frame it first meets it.
        await nextFrame();
        if (this.destroyed) return;
      }
      this.widget.creditDisplay.addStaticCredit(CREDIT);
      this.widget.scene.requestRender();
    } catch (e) {
      // Decoration only: the map is complete without it. `building` stays set, so it isn't retried every frame.
      console.warn('[vizag] surf unavailable', e);
    }
  }

  destroy() {
    this.destroyed = true;
    window.clearTimeout(this.timer);
    this.off();
    if (this.widget.isDestroyed()) return;
    for (const m of this.models) this.widget.scene.primitives.remove(m);
    this.widget.creditDisplay.removeStaticCredit(CREDIT);
  }
}
