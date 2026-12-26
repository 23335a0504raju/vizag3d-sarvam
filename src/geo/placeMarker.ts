import { drawAfterPostProcess } from './overlayPass';
import {
  BillboardCollection,
  Cartesian2,
  Cartesian3,
  Color,
  HorizontalOrigin,
  LabelCollection,
  LabelStyle,
  VerticalOrigin,
  type CesiumWidget,
} from 'cesium';
import type { Place } from '../services/types';
import { drawPin, PIN_H, PIN_W } from './landmarkLayer';

/** Ink-coloured pins for places found by search or named by the guide (not the landmarks). */
export class PlaceMarker {
  private readonly pins: BillboardCollection;
  private readonly labels: LabelCollection;

  /** `heightAt` gives the ground height (m above the ellipsoid) the pin stands on. */
  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
  ) {
    const { scene } = widget;
    // Drawn after the tilt-shift blur, so the pin and its name stay sharp.
    this.pins = scene.primitives.add(drawAfterPostProcess(new BillboardCollection()));
    this.labels = scene.primitives.add(drawAfterPostProcess(new LabelCollection()));
  }

  /** Pins for these places (none: clear), replacing any shown before. */
  show(places: Place[]) {
    this.pins.removeAll();
    this.labels.removeAll();
    for (const place of places) {
      const position = Cartesian3.fromDegrees(place.location.lon, place.location.lat, this.heightAt(place.location.lon, place.location.lat));
      this.pins.add({
        id: `place:${place.id}`,
        position,
        image: drawPin('#0b1f33', false),
        width: PIN_W,
        height: PIN_H,
        verticalOrigin: VerticalOrigin.BOTTOM,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      this.labels.add({
        position,
        text: place.name,
        font: '600 13px Manrope, system-ui, sans-serif',
        fillColor: Color.fromCssColorString('#ffffff'),
        style: LabelStyle.FILL,
        showBackground: true,
        backgroundColor: Color.fromCssColorString('#0b1f33').withAlpha(0.9),
        backgroundPadding: new Cartesian2(7, 4),
        horizontalOrigin: HorizontalOrigin.CENTER,
        verticalOrigin: VerticalOrigin.BOTTOM,
        pixelOffset: new Cartesian2(0, -PIN_H - 6),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    }
    this.widget.scene.requestRender();
  }

  destroy() {
    if (this.widget.isDestroyed()) return;
    this.widget.scene.primitives.remove(this.pins);
    this.widget.scene.primitives.remove(this.labels);
  }
}
