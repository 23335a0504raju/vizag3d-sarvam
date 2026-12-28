import { drawAfterPostProcess } from './overlayPass';
import { setPointer } from './cursor';
import {
  BillboardCollection,
  Cartesian2,
  Cartesian3,
  Color,
  DistanceDisplayCondition,
  HorizontalOrigin,
  LabelCollection,
  LabelStyle,
  NearFarScalar,
  SceneTransforms,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  VerticalOrigin,
  type Billboard,
  type CesiumWidget,
  type Label,
} from 'cesium';
import { CATEGORIES } from '../data/categories';
import { LANDMARKS } from '../data/landmarks';
import { labelAnchor } from '../store/labelAnchor';
import type { CategoryFilter } from '../store/useCityStore';
import type { CategoryId, Landmark } from '../types';

/** Pins drawn as canvases once per category and state. */
export const PIN_W = 34;
export const PIN_H = 46;

export function drawPin(color: string, active: boolean): HTMLCanvasElement {
  const ratio = 2;
  const c = document.createElement('canvas');
  c.width = PIN_W * ratio;
  c.height = PIN_H * ratio;
  const g = c.getContext('2d')!;
  g.scale(ratio, ratio);
  const cx = PIN_W / 2;
  const r = 13;
  const cy = r + 3;
  g.shadowColor = 'rgba(11,31,51,0.35)';
  g.shadowBlur = 4;
  g.shadowOffsetY = 1.5;
  g.beginPath();
  g.moveTo(cx, PIN_H - 2);
  g.bezierCurveTo(cx - 4, PIN_H - 13, cx - r, cy + 8, cx - r, cy);
  g.arc(cx, cy, r, Math.PI, 0);
  g.bezierCurveTo(cx + r, cy + 8, cx + 4, PIN_H - 13, cx, PIN_H - 2);
  g.closePath();
  g.fillStyle = active ? '#ffffff' : color;
  g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = active ? 3 : 2;
  g.strokeStyle = active ? color : '#ffffff';
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, 4.6, 0, Math.PI * 2);
  g.fillStyle = active ? color : '#0b1f33';
  g.fill();
  return c;
}

/**
 * The distance (m) up to which a pin's text label is drawn. Landmarks that sit
 * close together (the Beach Road museums) only get labels when zoomed in, so
 * labels never pile up in the city-wide view.
 */
const LABEL_FAR: Record<string, number> = {
  'ins-kursura': 5000,
  'tu-142': 5000,
  'victory-at-sea': 5000,
  'tenneti-park': 9000,
  'it-sez': 30000,
};

interface Entry {
  landmark: Landmark;
  pin: Billboard;
  label: Label;
  imageKey: string;
}

export interface PinState {
  isExploring: boolean;
  filter: CategoryFilter;
  selectedId: string | null;
  hoveredId: string | null;
  /** The stops of the trip day on the map, if any: their numbered pins (tripLayer.ts) stand in for these. */
  trip: ReadonlySet<string> | null;
}

export class LandmarkLayer {
  private readonly pins: BillboardCollection;
  private readonly labels: LabelCollection;
  private readonly entries = new Map<string, Entry>();
  private readonly images = new Map<string, HTMLCanvasElement>();
  private readonly handler: ScreenSpaceEventHandler;
  private readonly removePostRender: () => void;
  private heights = new Map<string, number>();
  private state: PinState = { isExploring: false, filter: 'all', selectedId: null, hoveredId: null, trip: null };
  private pendingMove: Cartesian2 | null = null;
  private moveRaf = 0;
  private readonly scratch = new Cartesian2();

  constructor(
    private readonly widget: CesiumWidget,
    private readonly callbacks: { hover: (id: string | null) => void; select: (id: string) => void },
  ) {
    const { scene } = widget;
    // Drawn after the tilt-shift blur, so pins and names stay sharp. That needs absolute heights:
    // clamping to the ground reads the globe depth, which the overlay pass does not have.
    this.pins = scene.primitives.add(drawAfterPostProcess(new BillboardCollection()));
    this.labels = scene.primitives.add(drawAfterPostProcess(new LabelCollection()));

    for (const landmark of LANDMARKS) {
      const position = Cartesian3.fromDegrees(landmark.location.lon, landmark.location.lat, 0);
      const pin = this.pins.add({
        id: landmark.id,
        position,
        width: PIN_W,
        height: PIN_H,
        verticalOrigin: VerticalOrigin.BOTTOM,
        // Pins stay visible through hills and buildings, like map markers.
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        scaleByDistance: new NearFarScalar(800, 1.15, 60000, 0.75),
        show: false,
      });
      const label = this.labels.add({
        id: landmark.id,
        position,
        text: landmark.shortName,
        font: '600 13px Manrope, system-ui, sans-serif',
        fillColor: Color.fromCssColorString('#0b1f33'),
        outlineColor: Color.fromCssColorString('#ffffff'),
        outlineWidth: 3,
        style: LabelStyle.FILL_AND_OUTLINE,
        showBackground: true,
        backgroundColor: Color.fromCssColorString('#ffffff').withAlpha(0.86),
        backgroundPadding: new Cartesian2(7, 4),
        horizontalOrigin: HorizontalOrigin.CENTER,
        verticalOrigin: VerticalOrigin.BOTTOM,
        pixelOffset: new Cartesian2(0, -PIN_H - 6),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new DistanceDisplayCondition(0, LABEL_FAR[landmark.id] ?? 60000),
        scaleByDistance: new NearFarScalar(800, 1, 60000, 0.8),
        show: false,
      });
      const imageKey = this.setPinImage(pin, landmark.category, false);
      this.entries.set(landmark.id, { landmark, pin, label, imageKey });
    }

    this.handler = new ScreenSpaceEventHandler(widget.canvas);
    this.handler.setInputAction((e: { endPosition: Cartesian2 }) => {
      this.pendingMove = Cartesian2.clone(e.endPosition);
      if (!this.moveRaf) this.moveRaf = requestAnimationFrame(() => this.flushHover());
    }, ScreenSpaceEventType.MOUSE_MOVE);
    this.handler.setInputAction((e: { position: Cartesian2 }) => {
      const id = this.pickId(e.position);
      if (id) this.callbacks.select(id);
    }, ScreenSpaceEventType.LEFT_CLICK);

    this.removePostRender = scene.postRender.addEventListener(() => this.positionTooltip());
  }

  /** Terrain heights sampled for each landmark (metres above the ellipsoid). */
  setHeights(heights: Map<string, number>) {
    this.heights = heights;
    for (const { landmark, pin, label } of this.entries.values()) {
      const position = Cartesian3.fromDegrees(landmark.location.lon, landmark.location.lat, this.heightOf(landmark.id));
      pin.position = position;
      label.position = position;
    }
    this.widget.scene.requestRender();
  }

  heightOf(id: string): number {
    return this.heights.get(id) ?? 0;
  }

  update(state: PinState) {
    this.state = state;
    for (const entry of this.entries.values()) {
      const { landmark, pin, label } = entry;
      const onTrip = state.trip?.has(landmark.id) ?? false;
      const filteredOut = state.trip ? !onTrip : state.filter !== 'all' && state.filter !== landmark.category;
      const active = landmark.id === state.selectedId || landmark.id === state.hoveredId;
      pin.show = state.isExploring && !onTrip;
      // On a phone a stop's name would cover the numbers beside it: its panel has the names.
      label.show = state.isExploring && (state.trip ? active || (onTrip && window.innerWidth >= 768) : !filteredOut);
      if (entry.imageKey !== `${landmark.category}:${active}`) entry.imageKey = this.setPinImage(pin, landmark.category, active);
      pin.color = filteredOut ? Color.WHITE.withAlpha(0.28) : Color.WHITE;
      pin.scale = active ? 1.25 : 1;
      label.font = active ? '700 14px Manrope, system-ui, sans-serif' : '600 13px Manrope, system-ui, sans-serif';
      label.distanceDisplayCondition = new DistanceDisplayCondition(0, active ? Number.MAX_VALUE : (LABEL_FAR[landmark.id] ?? 60000));
    }
    this.widget.scene.requestRender();
  }

  /** Pin textures are shared through stable ids, so state changes never grow the texture atlas. */
  private setPinImage(pin: Billboard, category: CategoryId, active: boolean): string {
    const key = `${category}:${active}`;
    pin.setImage(`vizag-pin-${key}`, () => {
      let img = this.images.get(key);
      if (!img) {
        img = drawPin(CATEGORIES[category].color, active);
        this.images.set(key, img);
      }
      return img;
    });
    return key;
  }

  /**
   * The landmark pin or label under a screen position. Hit-tested in screen space against the 13 pins:
   * `scene.pick` re-renders the whole scene (buildings, trees) into a pick buffer and reads it back from
   * the GPU, which stalled every mouse move.
   */
  private pickId(position: Cartesian2): string | null {
    if (!this.state.isExploring) return null;
    const { scene } = this.widget;
    const camera = scene.camera;
    let best: string | null = null;
    let bestDist = Infinity;
    for (const [id, entry] of this.entries) {
      const { landmark, pin } = entry;
      if (!this.state.trip && this.state.filter !== 'all' && this.state.filter !== landmark.category) continue;
      const world = Cartesian3.fromDegrees(landmark.location.lon, landmark.location.lat, this.heightOf(id), undefined, this.scratchWorld);
      const toPoint = Cartesian3.subtract(world, camera.positionWC, this.scratchDir);
      const range = Cartesian3.magnitude(toPoint);
      if (Cartesian3.dot(toPoint, camera.directionWC) <= 0) continue; // behind the camera
      const screen = SceneTransforms.worldToWindowCoordinates(scene, world, this.scratch);
      if (!screen) continue;
      // Same size as drawn: scaleByDistance (800 m → 1.15, 60 km → 0.75) times the active scale.
      const t = Math.min(1, Math.max(0, (range - 800) / (60000 - 800)));
      const s = (1.15 + (0.75 - 1.15) * t) * pin.scale;
      const halfW = (PIN_W / 2) * s + 4;
      const top = screen.y - PIN_H * s - 4;
      const dx = position.x - screen.x;
      // The pin (anchored at its bottom centre), or the label just above it.
      const onPin = Math.abs(dx) <= halfW && position.y >= top && position.y <= screen.y + 4;
      const labelHalfW = landmark.shortName.length * 4 + 10;
      const onLabel = Math.abs(dx) <= labelHalfW && position.y >= top - 30 && position.y < top;
      if (!onPin && !onLabel) continue;
      const d = Math.hypot(dx, position.y - (screen.y - (PIN_H * s) / 2));
      if (d < bestDist) {
        bestDist = d;
        best = id;
      }
    }
    return best;
  }

  private readonly scratchWorld = new Cartesian3();
  private readonly scratchDir = new Cartesian3();

  private flushHover() {
    this.moveRaf = 0;
    if (!this.pendingMove) return;
    const id = this.pickId(this.pendingMove);
    this.pendingMove = null;
    setPointer(this.widget.canvas, 'landmark', id !== null);
    if (id !== this.state.hoveredId) this.callbacks.hover(id);
  }

  /** Places the DOM tooltip (see PinLabel) just above the hovered pin. */
  private positionTooltip() {
    const el = labelAnchor.el;
    if (!el) return;
    const id = this.state.hoveredId;
    const entry = id ? this.entries.get(id) : undefined;
    if (!entry || !this.state.isExploring) {
      el.style.opacity = '0';
      return;
    }
    const { lon, lat } = entry.landmark.location;
    const world = Cartesian3.fromDegrees(lon, lat, this.heightOf(entry.landmark.id));
    const screen = SceneTransforms.worldToWindowCoordinates(this.widget.scene, world, this.scratch);
    if (!screen) {
      el.style.opacity = '0';
      return;
    }
    el.style.transform = `translate3d(${screen.x}px, ${screen.y - PIN_H * 1.3 - 8}px, 0)`;
    el.style.opacity = '1';
  }

  destroy() {
    cancelAnimationFrame(this.moveRaf);
    this.removePostRender();
    if (!this.handler.isDestroyed()) this.handler.destroy();
    const { primitives } = this.widget.scene;
    primitives.remove(this.pins);
    primitives.remove(this.labels);
  }
}
