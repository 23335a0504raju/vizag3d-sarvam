import { drawAfterPostProcess } from './overlayPass';
import { Cartesian3, Color, PointPrimitiveCollection, type CesiumWidget, type PointPrimitive } from 'cesium';
import type { MyLocation } from '../store/useCityStore';

const BLUE = Color.fromCssColorString('#1a73e8');

/** The person's position: a blue dot ringed in white, in a soft halo, over everything else on the map. */
export class MyLocationLayer {
  private readonly points: PointPrimitiveCollection;
  private readonly halo: PointPrimitive;
  private readonly dot: PointPrimitive;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
  ) {
    this.points = widget.scene.primitives.add(drawAfterPostProcess(new PointPrimitiveCollection()));
    const common = { show: false, disableDepthTestDistance: Number.POSITIVE_INFINITY };
    this.halo = this.points.add({ ...common, pixelSize: 34, color: BLUE.withAlpha(0.18), outlineColor: BLUE.withAlpha(0.35), outlineWidth: 1 });
    this.dot = this.points.add({ ...common, pixelSize: 14, color: BLUE, outlineColor: Color.WHITE, outlineWidth: 3 });
  }

  show(me: MyLocation | null) {
    if (me) {
      const position = Cartesian3.fromDegrees(me.lon, me.lat, this.heightAt(me.lon, me.lat) + 2);
      this.halo.position = this.dot.position = position;
      // A rough fix (over 100 m, often Wi-Fi or a laptop) gets a wider, fainter halo.
      this.halo.pixelSize = me.accuracy > 100 ? 52 : 34;
    }
    this.halo.show = this.dot.show = !!me;
    this.widget.scene.requestRender();
  }

  destroy() {
    if (!this.widget.isDestroyed()) this.widget.scene.primitives.remove(this.points);
  }
}
