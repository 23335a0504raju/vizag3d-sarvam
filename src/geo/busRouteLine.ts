import { drawAfterPostProcess } from './overlayPass';
import {
  Cartesian2,
  Cartesian3,
  ClassificationType,
  Color,
  DistanceDisplayCondition,
  GeometryInstance,
  GroundPolylineGeometry,
  GroundPolylinePrimitive,
  HorizontalOrigin,
  LabelCollection,
  LabelStyle,
  Material,
  PointPrimitiveCollection,
  PolylineMaterialAppearance,
  VerticalOrigin,
  type CesiumWidget,
  type PointPrimitive,
} from 'cesium';
import type { StopId } from './busStopsLayer';

/**
 * The selected bus route on the map: a cased line that draws itself from its start, then carries chevrons
 * moving the way the buses go, with numbered stops and named ends.
 */
export interface RouteLineInput {
  color: string;
  /** Each path as [lon, lat] arrays, in the direction of travel. */
  paths: { lon: Float64Array; lat: Float64Array; along: Float64Array }[];
  /** Stops in order; only those inside the map. */
  /** `place` is the stop a click on it opens. */
  stops: { lon: number; lat: number; name: string; number: number; place?: number }[];
  /**
   * The two end names run towards each other (a short A -> B stretch, framed north up: names that run outwards
   * from its ends would leave the screen).
   */
  inward?: boolean;
}

const DRAW_MS = 1800;
/** Above this camera height (ellipsoidal metres) the line is drawn over buildings too. */
const OVER_BUILDINGS_ABOVE = 2500;
/** Stops closer than this to the camera are named (m); the two ends always are. */
const NAME_WITHIN = 4000;
const SHOW_THROUGH = 40_000;

/** The line is this wide on screen (px): the route colour in the middle, a cream bed and a dark edge round it. */
const WIDTH = 16;

/**
 * Casing and chevrons in one material, so there is one ground line per path: separate lines on the same ground
 * have no reliable order, and the casing showed through the route colour. `st.s` runs 0-1 along the whole path,
 * `st.t` across it.
 */
const FLOW = `
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material m = czm_getDefaultMaterial(materialInput);
  float s = materialInput.st.s;
  float across = abs(materialInput.st.t - 0.5) * 2.0;
  float phase = fract(s * repeats - time + across * 0.14);
  float chevron = smoothstep(0.0, 0.05, phase) * (1.0 - smoothstep(0.2, 0.25, phase)) * (1.0 - step(0.4, across));
  // The head of the line glows while it is being drawn.
  float head = (1.0 - smoothstep(0.0, 0.03, reveal - s)) * step(reveal, 0.999);
  vec3 cream = vec3(1.0, 0.98, 0.94);
  vec3 rgb = mix(color.rgb, cream, max(chevron * 0.92, head));
  rgb = mix(rgb, cream, step(0.58, across));
  rgb = mix(rgb, vec3(0.32, 0.27, 0.22), step(0.86, across));
  m.diffuse = vec3(0.0);
  m.emission = czm_gammaCorrect(vec4(rgb, 1.0)).rgb;
  m.alpha = step(s, reveal);
  return m;
}`;

export class BusRouteLine {
  private lines: { line: GroundPolylinePrimitive; far: boolean }[] = [];
  private readonly materials: { material: Material; length: number }[] = [];
  private readonly dots: { dot: PointPrimitive; at: number; size: number }[] = [];
  private points: PointPrimitiveCollection | undefined;
  private labels: LabelCollection | undefined;
  private raf = 0;
  private readonly started = performance.now();
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private last = 0;
  /** With motion reduced: the line height and chevron spacing last drawn, once the line is up. */
  private settled: { high: boolean; spacing: number } | undefined;

  constructor(
    private readonly widget: CesiumWidget,
    input: RouteLineInput,
    heightAt: (lon: number, lat: number) => number,
  ) {
    const { scene } = widget;
    const color = Color.fromCssColorString(input.color);
    const positions = input.paths.map((p) => Array.from(p.lon, (lon, i) => Cartesian3.fromDegrees(lon, p.lat[i])));

    positions.forEach((p, i) => {
      const material = new Material({ fabric: { type: 'VizagBusFlow', uniforms: { color, time: 0, reveal: this.still ? 1 : 0, repeats: 100 }, source: FLOW } });
      this.materials.push({ material, length: input.paths[i].along[input.paths[i].along.length - 1] });
      // Two copies, one shown at a time: on the ground up close (over buildings it would run across their roofs),
      // over everything from high up (roofs beside the road would otherwise speckle the line).
      for (const far of [false, true]) {
        const line = new GroundPolylinePrimitive({
          geometryInstances: new GeometryInstance({ geometry: new GroundPolylineGeometry({ positions: p, width: WIDTH }) }),
          appearance: new PolylineMaterialAppearance({ material }),
          classificationType: far ? ClassificationType.BOTH : ClassificationType.TERRAIN,
          show: far === this.isHigh(),
        });
        scene.groundPrimitives.add(line);
        this.lines.push({ line, far });
      }
    });

    this.points = scene.primitives.add(drawAfterPostProcess(new PointPrimitiveCollection())) as PointPrimitiveCollection;
    this.labels = scene.primitives.add(drawAfterPostProcess(new LabelCollection())) as LabelCollection;
    const [first, last] = [input.stops[0], input.stops[input.stops.length - 1]];
    /** Which way an end's name runs: from the western end eastwards, from the eastern one westwards. */
    const origin = (i: number) =>
      !input.inward || !first || (i !== 0 && i !== input.stops.length - 1) ? undefined : (i === 0) === first.lon <= last.lon ? HorizontalOrigin.LEFT : HorizontalOrigin.RIGHT;
    input.stops.forEach((stop, i) => {
      const end = i === 0 ? '#2f8a4c' : i === input.stops.length - 1 ? '#b4472b' : undefined;
      const position = Cartesian3.fromDegrees(stop.lon, stop.lat, heightAt(stop.lon, stop.lat) + 3);
      const size = end ? 15 : 9;
      const id = stop.place === undefined ? undefined : ({ stop: stop.place } satisfies StopId);
      const dot = this.points!.add({
        id,
        position,
        pixelSize: this.still ? size : 0,
        color: end ? Color.fromCssColorString(end) : Color.fromCssColorString('#ffffff'),
        outlineColor: end ? Color.fromCssColorString('#ffffff') : color,
        outlineWidth: end ? 3 : 2.5,
        disableDepthTestDistance: SHOW_THROUGH,
      });
      this.dots.push({ dot, at: input.stops.length > 1 ? i / (input.stops.length - 1) : 0, size });
      this.labels!.add({
        id,
        position,
        text: stop.number ? `${stop.number}  ${stop.name}` : stop.name,
        font: `${end ? 700 : 600} ${end ? 14 : 12}px Manrope, sans-serif`,
        fillColor: Color.fromCssColorString('#0b1f33'),
        style: LabelStyle.FILL,
        // A cream plate, like the stop names, so the name reads over dark ground at Night too.
        showBackground: true,
        backgroundColor: Color.fromCssColorString('#ffffff').withAlpha(0.94),
        backgroundPadding: new Cartesian2(6, 3),
        // A stretch's two end names go under their dots: the directions' A and B pins stand above them (a name
        // above covered the pin).
        verticalOrigin: origin(i) !== undefined ? VerticalOrigin.TOP : VerticalOrigin.BOTTOM,
        ...(origin(i) !== undefined && { horizontalOrigin: origin(i) }),
        pixelOffset: new Cartesian2(origin(i) === HorizontalOrigin.LEFT ? -10 : origin(i) === HorizontalOrigin.RIGHT ? 10 : 0, origin(i) !== undefined ? 13 : -13),
        distanceDisplayCondition: end ? undefined : new DistanceDisplayCondition(0, NAME_WITHIN),
        disableDepthTestDistance: SHOW_THROUGH,
      });
    });
    this.raf = requestAnimationFrame(this.frame);
  }

  private isHigh(): boolean {
    return this.widget.camera.positionCartographic.height > OVER_BUILDINGS_ABOVE;
  }

  /** Thirty frames a second: draw the line on, pop the stops in behind it, then keep the chevrons moving. */
  private readonly frame = (now: number) => {
    if (this.widget.isDestroyed()) return;
    this.raf = requestAnimationFrame(this.frame);
    if (now - this.last < 32 || document.hidden || !this.widget.useDefaultRenderLoop) return;
    this.last = now;
    // The line is built in the background: don't start drawing until there is something to draw.
    const high = this.isHigh();
    // Chevrons keep about the same spacing on screen at any height.
    const spacing = Math.min(1200, Math.max(9, this.widget.camera.positionCartographic.height / 14));
    // With motion reduced nothing moves once the line is up: redraw only when the camera crosses the
    // over-buildings height or changes the chevron spacing noticeably.
    const s = this.settled;
    if (s && s.high === high && Math.abs(spacing / s.spacing - 1) < 0.1) return;
    for (const { line, far } of this.lines) line.show = far === high;
    const ready = this.lines.every(({ line, far }) => far !== high || line.ready);
    const t = this.still ? 1 : Math.min(1, (now - this.started) / DRAW_MS);
    const reveal = ready ? 1 - (1 - t) ** 3 : 0;
    for (const { material, length } of this.materials) {
      material.uniforms.reveal = reveal;
      material.uniforms.repeats = length / spacing;
      material.uniforms.time = this.still ? 0 : (now / 900) % 1;
    }
    for (const { dot, at, size } of this.dots) {
      const k = Math.min(1, Math.max(0, (reveal - at * 0.9) * 12));
      dot.pixelSize = size * (k + 0.45 * Math.sin(k * Math.PI));
    }
    this.widget.scene.requestRender();
    if (this.still && ready) this.settled = { high, spacing };
  };

  destroy() {
    cancelAnimationFrame(this.raf);
    if (this.widget.isDestroyed()) return;
    const { scene } = this.widget;
    for (const { line } of this.lines) scene.groundPrimitives.remove(line);
    this.lines = [];
    if (this.points) scene.primitives.remove(this.points);
    if (this.labels) scene.primitives.remove(this.labels);
    this.points = this.labels = undefined;
    scene.requestRender();
  }
}
