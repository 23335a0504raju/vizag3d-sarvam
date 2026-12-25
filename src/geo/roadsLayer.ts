import {
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  GroundPolylineGeometry,
  GroundPolylinePrimitive,
  PolylineColorAppearance,
  type CesiumWidget,
} from 'cesium';
import { loadRoads } from './sources/roadsData';

/**
 * The OpenStreetMap road network (scripts/data/build_roads.py), draped on the terrain as ground polylines.
 * Used only over aerial or other non-drawn imagery: on the drawn map the roads are painted into its tiles
 * (sources/drawnMap.ts), because draping 26,000 roads costs a lot of frame rate. Major roads are always
 * drawn; local streets, service roads and paths appear as the camera comes closer.
 */

/**
 * Model-map road style: warm gold arterials, white streets (like painted roads on a model), thin lines so
 * the network gives the city structure without covering it. Minor classes appear only as the camera comes closer.
 */
const STYLE: { color: Color; width: number; maxHeight: number }[] = [
  { color: Color.fromCssColorString('#e8b24f').withAlpha(0.9), width: 2.6, maxHeight: Infinity }, // major
  { color: Color.fromCssColorString('#ffffff').withAlpha(0.95), width: 2.0, maxHeight: Infinity }, // secondary
  { color: Color.fromCssColorString('#ffffff').withAlpha(0.8), width: 1.3, maxHeight: 6000 }, // local
  { color: Color.fromCssColorString('#ffffff').withAlpha(0.6), width: 1.0, maxHeight: 3000 }, // service
  { color: Color.fromCssColorString('#7a9a6a').withAlpha(0.7), width: 1.0, maxHeight: 2500 }, // path
];

export class RoadsLayer {
  private primitives: (GroundPolylinePrimitive | undefined)[] = [];
  private visible = false;
  private loaded: Promise<void> | undefined;
  private removeListener: (() => void) | undefined;

  constructor(private readonly widget: CesiumWidget) {}

  private async load() {
    const index = await loadRoads();
    const byClass: GeometryInstance[][] = STYLE.map(() => []);
    for (const road of index.roads) {
      byClass[road.cls].push(
        new GeometryInstance({
          geometry: new GroundPolylineGeometry({ positions: Cartesian3.fromDegreesArray(Array.from(road.coords)), width: STYLE[road.cls].width }),
          attributes: { color: ColorGeometryInstanceAttribute.fromColor(STYLE[road.cls].color) },
        }),
      );
    }
    if (this.widget.isDestroyed()) return;
    // Draw minor classes first so major roads sit on top.
    this.primitives = byClass.map((instances) =>
      instances.length
        ? new GroundPolylinePrimitive({ geometryInstances: instances, appearance: new PolylineColorAppearance(), asynchronous: true })
        : undefined,
    );
    for (let c = STYLE.length - 1; c >= 0; c--) {
      const p = this.primitives[c];
      if (p) this.widget.scene.groundPrimitives.add(p);
    }
    this.removeListener = this.widget.scene.preRender.addEventListener(() => this.updateDetail());
    this.updateDetail();
  }

  private updateDetail() {
    const h = this.widget.camera.positionCartographic.height;
    this.primitives.forEach((p, c) => {
      if (p) p.show = this.visible && h < STYLE[c].maxHeight;
    });
  }

  async setVisible(visible: boolean) {
    this.visible = visible;
    if (visible && !this.loaded) this.loaded = this.load();
    if (this.loaded) await this.loaded;
    this.updateDetail();
    if (!this.widget.isDestroyed()) this.widget.scene.requestRender();
  }

  destroy() {
    this.removeListener?.();
    if (this.widget.isDestroyed()) return;
    for (const p of this.primitives) if (p) this.widget.scene.groundPrimitives.remove(p);
    this.primitives = [];
  }
}

