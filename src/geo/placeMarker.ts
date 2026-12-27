import { drawAfterPostProcess } from './overlayPass';
import {
  BillboardCollection,
  Cartesian2,
  Cartesian3,
  Color,
  GeometryInstance,
  GroundPolylineGeometry,
  GroundPolylinePrimitive,
  HorizontalOrigin,
  Material,
  PolylineMaterialAppearance,
  LabelCollection,
  LabelStyle,
  VerticalOrigin,
  type CesiumWidget,
} from 'cesium';
import type { Place } from '../services/types';
import { drawPin, PIN_H, PIN_W } from './landmarkLayer';

/** Directions' end pins: green A where you start, red B where you go, as on a street map. */
const END_COLOR = { A: '#1e8e3e', B: '#d93025' } as const;

const END_IMAGE: Partial<Record<'A' | 'B', HTMLCanvasElement>> = {};

function drawEndPin(letter: 'A' | 'B'): HTMLCanvasElement {
  const c = drawPin(END_COLOR[letter], false);
  const g = c.getContext('2d')!;
  const ratio = c.width / PIN_W;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  // Over the pin's dark centre dot: a disc of the pin's colour with the letter.
  g.beginPath();
  g.arc(PIN_W / 2, 16, 9, 0, Math.PI * 2);
  g.fillStyle = END_COLOR[letter];
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = '800 13px Manrope, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, PIN_W / 2, 16.5);
  return c;
}

/** Ink-coloured pins for places found by search or named by the guide (not the landmarks). */
export class PlaceMarker {
  private readonly pins: BillboardCollection;
  private readonly labels: LabelCollection;
  private readonly endPins: BillboardCollection;
  private readonly endLabels: LabelCollection;
  /** Directions by bus: the walks from A to where the bus is boarded and from where it is left to B, dashed. */
  private walks: GroundPolylinePrimitive[] = [];

  /** `heightAt` gives the ground height (m above the ellipsoid) the pin stands on. */
  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
  ) {
    const { scene } = widget;
    // Drawn after the tilt-shift blur, so the pin and its name stay sharp.
    this.pins = scene.primitives.add(drawAfterPostProcess(new BillboardCollection()));
    this.labels = scene.primitives.add(drawAfterPostProcess(new LabelCollection()));
    this.endPins = scene.primitives.add(drawAfterPostProcess(new BillboardCollection()));
    this.endLabels = scene.primitives.add(drawAfterPostProcess(new LabelCollection()));
  }

  /**
   * Directions' two ends (none: clear). `named`: whether each end gets its name above the pin; not where the bus
   * stretch's own "Board at" / "Get off at" label already names that spot (the two covered each other).
   */
  showEnds(ends: { a: Place; b: Place } | null, named: { a: boolean; b: boolean } = { a: true, b: true }) {
    this.endPins.removeAll();
    this.endLabels.removeAll();
    if (ends) {
      for (const [letter, place, withName] of [['A', ends.a, named.a], ['B', ends.b, named.b]] as const) {
        const position = Cartesian3.fromDegrees(place.location.lon, place.location.lat, this.heightAt(place.location.lon, place.location.lat));
        const pin = this.endPins.add({
          id: `end:${letter}`,
          position,
          width: PIN_W,
          height: PIN_H,
          verticalOrigin: VerticalOrigin.BOTTOM,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
        // One texture per letter under a stable id, as the landmark pins: a fresh canvas per pin once left A undrawn.
        pin.setImage(`vizag-end-${letter}`, () => (END_IMAGE[letter] ??= drawEndPin(letter)));
        if (!withName) continue;
        this.endLabels.add({
          position,
          text: place.name,
          font: '700 13px Manrope, system-ui, sans-serif',
          fillColor: Color.fromCssColorString('#ffffff'),
          style: LabelStyle.FILL,
          showBackground: true,
          backgroundColor: Color.fromCssColorString(END_COLOR[letter]).withAlpha(0.95),
          backgroundPadding: new Cartesian2(7, 4),
          horizontalOrigin: HorizontalOrigin.CENTER,
          verticalOrigin: VerticalOrigin.BOTTOM,
          pixelOffset: new Cartesian2(0, -PIN_H - 6),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
      }
    }
    this.widget.scene.requestRender();
  }

  /** Dashed walking legs on the ground (none: clear), each [from, to]; legs under 40 m are left out. */
  showWalks(legs: [{ lon: number; lat: number }, { lon: number; lat: number }][]) {
    const { scene } = this.widget;
    for (const p of this.walks) scene.groundPrimitives.remove(p);
    this.walks = [];
    const long = legs.filter(([a, b]) => Math.hypot((a.lon - b.lon) * 106_000, (a.lat - b.lat) * 110_600) >= 40);
    if (long.length) {
      const instances = long.map(
        ([a, b]) => new GeometryInstance({ geometry: new GroundPolylineGeometry({ positions: Cartesian3.fromDegreesArray([a.lon, a.lat, b.lon, b.lat]), width: 5 }) }),
      );
      const walk = new GroundPolylinePrimitive({
        geometryInstances: instances,
        appearance: new PolylineMaterialAppearance({
          material: Material.fromType('PolylineDash', { color: Color.fromCssColorString('#1a73e8'), gapColor: Color.WHITE.withAlpha(0.85), dashLength: 14 }),
        }),
        asynchronous: true,
      });
      scene.groundPrimitives.add(walk);
      this.walks.push(walk);
    }
    scene.requestRender();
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
    this.widget.scene.primitives.remove(this.endPins);
    this.widget.scene.primitives.remove(this.endLabels);
    for (const p of this.walks) this.widget.scene.groundPrimitives.remove(p);
  }
}
