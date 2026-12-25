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
import type { Route } from '../services/types';

/**
 * Draws a route returned by any RoutingProvider, draped on the terrain: a
 * primary line on a paper-coloured casing. The layer knows nothing about the
 * provider; it only needs the coordinates.
 */
export class RouteLayer {
  private primitives: GroundPolylinePrimitive[] = [];

  constructor(private readonly widget: CesiumWidget) {}

  show(route: Route | undefined) {
    this.clear();
    if (!route || route.coordinates.length < 2 || this.widget.isDestroyed()) return;
    const positions = Cartesian3.fromDegreesArray(route.coordinates.flatMap(([lon, lat]) => [lon, lat]));
    const line = (width: number, color: Color) =>
      new GeometryInstance({
        geometry: new GroundPolylineGeometry({ positions, width }),
        attributes: { color: ColorGeometryInstanceAttribute.fromColor(color) },
      });
    // Casing first, then the line: ground primitives draw in the order they are added.
    for (const instance of [line(9, Color.fromCssColorString('#ffffff').withAlpha(0.95)), line(5, Color.fromCssColorString('#b4472b'))]) {
      const p = new GroundPolylinePrimitive({ geometryInstances: instance, appearance: new PolylineColorAppearance(), asynchronous: true });
      this.widget.scene.groundPrimitives.add(p);
      this.primitives.push(p);
    }
    this.widget.scene.requestRender();
  }

  clear() {
    if (!this.widget.isDestroyed()) for (const p of this.primitives) this.widget.scene.groundPrimitives.remove(p);
    this.primitives = [];
  }

  destroy() {
    this.clear();
  }
}
