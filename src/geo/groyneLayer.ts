import {
  Axis,
  BoundingSphere,
  Cartesian3,
  Credit,
  DistanceDisplayCondition,
  Model,
  Transforms,
  type CesiumWidget,
} from 'cesium';
import type { LocalDem } from '../services/elevation/localDem';
import type { GroyneInput } from './groyneGeometry';
import { fetchData } from '../utils/fetchWithTimeout';

/** The groyne is built when the camera comes this close (m), and drawn within this distance. */
const RANGE = 3000;
const DATA_URL = `${import.meta.env.BASE_URL}data/beach/vizag-groynes.json`;
const CREDIT = new Credit('Groyne at Rushikonda: outline © OpenStreetMap contributors; height and rock are stylised');

interface GroyneFile {
  groynes: (GroyneInput & { tags: Record<string, string> })[];
}

/**
 * Rock groynes at beaches, from OSM outlines. The outline file is tiny and loaded once; the model is built only
 * when the camera comes within RANGE of a groyne. Like the surf, it belongs on the drawn map over the Copernicus terrain, where the sea is flat at sea level.
 */
export class GroyneLayer {
  private groynes: { input: GroyneInput; sphere: BoundingSphere }[] | undefined;
  private loading = false;
  private built = new Set<number>();
  private models: Model[] = [];
  private enabled = false;
  private destroyed = false;
  private readonly off: () => void;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly dem: () => LocalDem | undefined,
  ) {
    this.off = widget.scene.preRender.addEventListener(() => this.update());
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    for (const m of this.models) m.show = enabled;
    this.widget.scene.requestRender();
  }

  private update() {
    if (!this.enabled || this.destroyed || this.loading) return;
    const camera = this.widget.camera;
    if (!this.groynes) {
      void this.load();
      return;
    }
    for (const g of this.groynes) {
      if (this.built.has(g.input.id)) continue;
      if (Cartesian3.distance(camera.positionWC, g.sphere.center) - g.sphere.radius <= RANGE) void this.build(g.input);
    }
  }

  private async load() {
    this.loading = true;
    try {
      const res = await fetchData(DATA_URL);
      if (!res.ok) throw new Error(String(res.status));
      const file = (await res.json()) as GroyneFile;
      this.groynes = file.groynes.map((input) => {
        const pts = input.ring.flatMap(([lon, lat]) => [lon, lat, 0]);
        return { input, sphere: BoundingSphere.fromPoints(Cartesian3.fromDegreesArrayHeights(pts)) };
      });
    } catch (e) {
      console.warn('[vizag] groynes unavailable', e);
      this.groynes = [];
    }
    this.loading = false;
  }

  private async build(input: GroyneInput) {
    const dem = this.dem();
    if (!dem) return;
    this.built.add(input.id);
    try {
      const { buildGroyne } = await import('./groyneGeometry');
      const m = await buildGroyne(input);
      if (this.destroyed) return;
      const url = URL.createObjectURL(new Blob([m.glb], { type: 'model/gltf-binary' }));
      const model = await Model.fromGltfAsync({
        url,
        modelMatrix: Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(m.lon, m.lat, dem.undulation(83.3, 17.72))),
        upAxis: Axis.Z,
        forwardAxis: Axis.X,
        allowPicking: false,
        distanceDisplayCondition: new DistanceDisplayCondition(0, RANGE + 1500),
        show: this.enabled,
      });
      model.readyEvent.addEventListener(() => URL.revokeObjectURL(url));
      if (this.destroyed) return;
      this.widget.scene.primitives.add(model);
      this.models.push(model);
      this.widget.creditDisplay.addStaticCredit(CREDIT);
      this.widget.scene.requestRender();
    } catch (e) {
      console.warn('[vizag] groyne unavailable', e);
    }
  }

  destroy() {
    this.destroyed = true;
    this.off();
    if (this.widget.isDestroyed()) return;
    for (const m of this.models) this.widget.scene.primitives.remove(m);
    this.widget.creditDisplay.removeStaticCredit(CREDIT);
  }
}
