import { drawAfterPostProcess } from './overlayPass';
import {
  Cartesian2,
  Cartesian3,
  Color,
  DistanceDisplayCondition,
  LabelCollection,
  LabelStyle,
  PointPrimitiveCollection,
  VerticalOrigin,
  type CesiumWidget,
  type Label,
  type PointPrimitive,
} from 'cesium';
import type { StopPlace } from '../services/buses';

/**
 * Every bus stop inside the map, at the feed's position: a cream dot, with its name close up. Dot and name both
 * open the stop's panel (the name stands clear of the buses that wait over the dot).
 */
export interface StopId {
  stop: number;
}

/** Stops are drawn within this distance of the camera, and named within this one (m). */
const DOTS_WITHIN = 9000;
const NAMES_WITHIN = 1500;
const SHOW_THROUGH = 40_000;
const INK = Color.fromCssColorString('#0b1f33');
const CREAM = Color.fromCssColorString('#ffffff');

export class BusStopsLayer {
  private readonly points: PointPrimitiveCollection;
  private readonly labels: LabelCollection;
  private readonly marks: { dot: PointPrimitive; label: Label; position: Cartesian3 }[];
  /** A larger marker and name for the open stop, shown even while a route is drawn. */
  private readonly chosen: { dot: PointPrimitive; label: Label };

  constructor(
    private readonly widget: CesiumWidget,
    private readonly places: StopPlace[],
    heightAt: (lon: number, lat: number) => number,
  ) {
    const { scene } = widget;
    this.points = scene.primitives.add(drawAfterPostProcess(new PointPrimitiveCollection())) as PointPrimitiveCollection;
    this.labels = scene.primitives.add(drawAfterPostProcess(new LabelCollection())) as LabelCollection;
    const name = (position: Cartesian3, text: string, id: StopId, lift: number, within: number) =>
      this.labels.add({
        id,
        position,
        text,
        font: '700 12px Manrope, sans-serif',
        fillColor: INK,
        style: LabelStyle.FILL,
        showBackground: true,
        backgroundColor: CREAM.withAlpha(0.94),
        backgroundPadding: new Cartesian2(7, 4),
        verticalOrigin: VerticalOrigin.BOTTOM,
        pixelOffset: new Cartesian2(0, -lift),
        distanceDisplayCondition: within ? new DistanceDisplayCondition(0, within) : undefined,
        disableDepthTestDistance: SHOW_THROUGH,
      });
    this.marks = places.map((p) => {
      const position = Cartesian3.fromDegrees(p.lon, p.lat, heightAt(p.lon, p.lat) + 3);
      const id: StopId = { stop: p.id };
      const dot = this.points.add({
        id,
        position,
        pixelSize: 8,
        color: CREAM,
        outlineColor: INK,
        outlineWidth: 2.5,
        distanceDisplayCondition: new DistanceDisplayCondition(0, DOTS_WITHIN),
        disableDepthTestDistance: SHOW_THROUGH,
      });
      return { dot, label: name(position, p.name, id, 14, NAMES_WITHIN), position };
    });
    const at = this.marks[0]?.position ?? Cartesian3.ZERO;
    this.chosen = {
      dot: this.points.add({ position: at, pixelSize: 17, color: INK, outlineColor: CREAM, outlineWidth: 4, show: false, disableDepthTestDistance: SHOW_THROUGH }),
      // Higher than a route's own stop names, so it doesn't sit across them.
      label: name(at, '', { stop: 0 }, 32, 0),
    };
    this.chosen.label.show = false;
  }

  /** `all` draws every stop; `selected` is marked either way. */
  show(all: boolean, selected: number | null) {
    this.marks.forEach(({ dot, label }, i) => (dot.show = label.show = all && i !== selected));
    const mark = selected === null ? undefined : this.marks[selected];
    const { dot, label } = this.chosen;
    dot.show = label.show = Boolean(mark);
    if (mark) {
      const id: StopId = { stop: selected! };
      dot.position = label.position = mark.position;
      dot.id = label.id = id;
      label.text = this.places[selected!].name;
    }
    this.widget.scene.requestRender();
  }

  destroy() {
    if (this.widget.isDestroyed()) return;
    const { scene } = this.widget;
    scene.primitives.remove(this.points);
    scene.primitives.remove(this.labels);
  }
}
