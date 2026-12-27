import {
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  GroundPolylineGeometry,
  GroundPolylinePrimitive,
  Material,
  PolylineColorAppearance,
  PolylineMaterialAppearance,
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
    // Blue as on a street map, so it never reads as a bus route (those are red, orange and teal); on foot it is
    // dotted, as the walks to and from a bus are. Casing first, then the line: ground primitives draw in that order.
    const blue = Color.fromCssColorString('#1a73e8');
    const casing = new GroundPolylinePrimitive({ geometryInstances: line(route.mode === 'walk' ? 8 : 10, Color.WHITE.withAlpha(0.95)), appearance: new PolylineColorAppearance(), asynchronous: true });
    const main =
      route.mode === 'walk'
        ? new GroundPolylinePrimitive({
            geometryInstances: new GeometryInstance({ geometry: new GroundPolylineGeometry({ positions, width: 6 }) }),
            appearance: new PolylineMaterialAppearance({ material: Material.fromType('PolylineDash', { color: blue, gapColor: Color.WHITE.withAlpha(0.95), dashLength: 12 }) }),
            asynchronous: true,
          })
        : new GroundPolylinePrimitive({ geometryInstances: line(6, blue), appearance: new PolylineColorAppearance(), asynchronous: true });
    for (const p of [casing, main]) {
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
