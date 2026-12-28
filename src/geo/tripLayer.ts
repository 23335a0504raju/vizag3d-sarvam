import {
  BillboardCollection,
  Cartesian2,
  Cartesian3,
  Color,
  GeometryInstance,
  GroundPolylineGeometry,
  GroundPolylinePrimitive,
  HorizontalOrigin,
  LabelCollection,
  LabelStyle,
  Material,
  PolylineMaterialAppearance,
  SceneTransforms,
  VerticalOrigin,
  type Billboard,
  type CesiumWidget,
} from 'cesium';
import { CATEGORIES } from '../data/categories';
import { getLandmark } from '../data/landmarks';
import { metresBetween } from '../services/buses';
import type { TripRoute } from '../services/tripRoute';
import type { LonLat } from '../types';
import { BusRouteLine } from './busRouteLine';
import { drawPin, PIN_H, PIN_W } from './landmarkLayer';
import { drawAfterPostProcess } from './overlayPass';

const START_COLOR = '#1e8e3e';
const LINE_COLOR = '#0e6ba8';
/** Pins nearer to each other than this on screen (the Beach Road museums from high up) are moved apart sideways. */
const APART_PX = 28;
const SAME_ROW_PX = 32;

const images = new Map<string, HTMLCanvasElement>();

/** A pin with the stop's number in it. */
function numberPin(text: string, color: string): HTMLCanvasElement {
  const key = `${text}:${color}`;
  let c = images.get(key);
  if (c) return c;
  c = drawPin(color, false);
  const g = c.getContext('2d')!;
  const ratio = c.width / PIN_W;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.beginPath();
  g.arc(PIN_W / 2, 16, 9.5, 0, Math.PI * 2);
  g.fillStyle = '#ffffff';
  g.fill();
  g.fillStyle = '#0b1f33';
  g.font = '800 14px Manrope, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, PIN_W / 2, 16.8);
  images.set(key, c);
  return c;
}

/** The day of a trip plan on the map: the buses' roads, dashed walks, the start and the numbered stops. */
export class TripLayer {
  private readonly pins: BillboardCollection;
  private readonly labels: LabelCollection;
  private readonly byId = new Map<string, Billboard>();
  private readonly removeSpread: () => void;
  private dashes: GroundPolylinePrimitive[] = [];
  private line: BusRouteLine | undefined;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
  ) {
    this.pins = widget.scene.primitives.add(drawAfterPostProcess(new BillboardCollection()));
    this.labels = widget.scene.primitives.add(drawAfterPostProcess(new LabelCollection()));
    this.removeSpread = widget.scene.preRender.addEventListener(() => this.spread());
  }

  show(route: TripRoute | null, selectedId: string | null) {
    this.clear();
    if (route) {
      if (route.buses.length) this.line = new BusRouteLine(this.widget, { color: LINE_COLOR, paths: route.buses, stops: [] }, this.heightAt);
      this.dash(route.walks, '#1a73e8', 5);
      this.dash(route.gaps, '#b4472b', 5);
      this.addPins(route);
      this.select(selectedId);
    }
    this.widget.scene.requestRender();
  }

  /** The stop being looked at stands larger, as a landmark's own pin does. */
  select(id: string | null) {
    for (const [key, pin] of this.byId) pin.scale = key === id ? 1.2 : 1.05;
    this.widget.scene.requestRender();
  }

  /** Pins that would cover each other stand side by side, each as near its place as that allows. */
  private spread() {
    const n = this.pins.length;
    if (n < 2) return;
    const all = Array.from({ length: n }, (_, i) => this.pins.get(i));
    const on = all.map((pin) => SceneTransforms.worldToWindowCoordinates(this.widget.scene, pin.position));
    const x = on.map((p) => p?.x ?? 0);
    // West to east on screen, and kept so while they are pushed.
    const order = x.map((_, i) => i).sort((i, j) => x[i] - x[j]);
    for (let round = 0; round < 12; round++) {
      for (let k = 0; k < n; k++) {
        for (let m = k + 1; m < n; m++) {
          const [i, j] = [order[k], order[m]];
          const [a, b] = [on[i], on[j]];
          if (!a || !b || Math.abs(a.y - b.y) > SAME_ROW_PX) continue;
          const gap = x[j] - x[i];
          if (gap >= APART_PX) continue;
          const push = (APART_PX - gap) / 2;
          x[i] -= push;
          x[j] += push;
        }
      }
    }
    all.forEach((pin, i) => {
      const dx = on[i] ? Math.round(x[i] - on[i]!.x) : 0;
      if (dx !== pin.pixelOffset.x) pin.pixelOffset = new Cartesian2(dx, 0);
    });
  }

  private at({ lon, lat }: LonLat) {
    return Cartesian3.fromDegrees(lon, lat, this.heightAt(lon, lat));
  }

  private addPins(route: TripRoute) {
    const start = this.at(route.start.location);
    const pin = this.pins.add({ position: start, width: PIN_W, height: PIN_H, verticalOrigin: VerticalOrigin.BOTTOM, disableDepthTestDistance: Number.POSITIVE_INFINITY });
    pin.setImage('vizag-trip-start', () => numberPin('S', START_COLOR));
    this.labels.add({
      position: start,
      text: 'Start',
      font: '700 13px Manrope, system-ui, sans-serif',
      fillColor: Color.WHITE,
      style: LabelStyle.FILL,
      showBackground: true,
      backgroundColor: Color.fromCssColorString(START_COLOR).withAlpha(0.95),
      backgroundPadding: new Cartesian2(7, 4),
      // Beside the pin: the names of stops nearby stand above theirs.
      horizontalOrigin: HorizontalOrigin.RIGHT,
      verticalOrigin: VerticalOrigin.CENTER,
      pixelOffset: new Cartesian2(-24, -30),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    });
    route.stops.forEach((s, i) => {
      const color = CATEGORIES[getLandmark(s.id)!.category].color;
      const stop = this.pins.add({
        position: this.at(s.location),
        width: PIN_W,
        height: PIN_H,
        verticalOrigin: VerticalOrigin.BOTTOM,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      stop.setImage(`vizag-trip-${i + 1}-${color}`, () => numberPin(String(i + 1), color));
      this.byId.set(s.id, stop);
    });
  }

  private dash(hops: [LonLat, LonLat][], color: string, width: number) {
    const long = hops.filter(([a, b]) => metresBetween(a, b) >= 40);
    if (!long.length) return;
    const line = new GroundPolylinePrimitive({
      geometryInstances: long.map(([a, b]) => new GeometryInstance({ geometry: new GroundPolylineGeometry({ positions: Cartesian3.fromDegreesArray([a.lon, a.lat, b.lon, b.lat]), width }) })),
      appearance: new PolylineMaterialAppearance({
        material: Material.fromType('PolylineDash', { color: Color.fromCssColorString(color), gapColor: Color.WHITE.withAlpha(0.85), dashLength: 14 }),
      }),
      asynchronous: true,
    });
    this.widget.scene.groundPrimitives.add(line);
    this.dashes.push(line);
  }

  private clear() {
    this.line?.destroy();
    this.line = undefined;
    for (const d of this.dashes) this.widget.scene.groundPrimitives.remove(d);
    this.dashes = [];
    this.pins.removeAll();
    this.labels.removeAll();
    this.byId.clear();
  }

  destroy() {
    if (this.widget.isDestroyed()) return;
    this.removeSpread();
    this.clear();
    this.widget.scene.primitives.remove(this.pins);
    this.widget.scene.primitives.remove(this.labels);
  }
}
