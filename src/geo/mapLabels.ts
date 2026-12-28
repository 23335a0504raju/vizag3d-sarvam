import { coverBoxes } from './labelRoom';
import {
  Cartesian2,
  Cartesian3,
  Color,
  HorizontalOrigin,
  LabelCollection,
  LabelStyle,
  PointPrimitiveCollection,
  PrimitiveCollection,
  VerticalOrigin,
  type CesiumWidget,
  type Label,
  type PointPrimitive,
} from 'cesium';
import { slowFrames } from './frameCost';
import { drawAfterPostProcess } from './overlayPass';
import { loadRoads } from './sources/roadsData';
import { fetchData } from '../utils/fetchWithTimeout';

/**
 * Names on the map, as a street map shows them: areas (suburbs, neighbourhoods, villages) from the city view, road
 * names and places (hospitals, colleges, cinemas, temples, stations...) as the camera comes closer. From the bundled
 * OpenStreetMap place index (public/data/places) and road network (public/data/roads), so nothing is fetched beyond
 * what the app already has. Labels never overlap: whenever the view changes, they are placed in order of importance
 * (areas, then roads, then places by rank) and any that would cover one already placed, or a landmark's pin, is hidden.
 */

type Tier = 'area' | 'road' | 'poi';

interface Entry {
  tier: Tier;
  /** Lower is placed first. */
  priority: number;
  /** Shown only with the camera nearer than this (m). */
  far: number;
  position: Cartesian3;
  text: string;
  font: string;
  group?: keyof typeof GROUP;
  /** Made the first time the name is shown: most of the 5,000 never are, and their letters cost a phone seconds. */
  label?: Label;
  dot?: PointPrimitive;
  /** The map square whose collections hold this name. */
  cell: Cell;
  /** Text box at scale 1 (px); the width is 0 until measured, when the name first comes on screen. */
  w: number;
  h: number;
}

/**
 * The names of one map square, in collections of their own. One collection of all 5,021 names was rewritten whole
 * (every glyph, about 50,000) whenever a few names came or went while the map moved: 17 ms of every frame on a slow
 * phone, the most of any one thing. Now only a square whose names change is rewritten, and a square with none on
 * screen is switched off and costs nothing.
 */
interface Cell {
  labels: LabelCollection;
  dots: PointPrimitiveCollection;
  shown: number;
}

/** A map square's side, in degrees (about 1.6 km). */
const CELL_DEG = 0.015;

interface PlacesFile {
  kinds: string[];
  places: [string, number, number, number, number, string, string, string[]][];
}

/** Kind of place → group (colour of its dot and name) and how far away it still shows (m). Kinds not listed are not drawn. */
const POI: Record<string, { group: keyof typeof GROUP; far: number }> = {
  Hospital: { group: 'health', far: 1900 },
  University: { group: 'education', far: 4200 },
  College: { group: 'education', far: 2200 },
  School: { group: 'education', far: 1000 },
  'Bus station': { group: 'transport', far: 3200 },
  'Railway station': { group: 'transport', far: 6000 },
  Airport: { group: 'transport', far: 12000 },
  Terminal: { group: 'transport', far: 2000 },
  'Ferry terminal': { group: 'transport', far: 2600 },
  Mall: { group: 'shopping', far: 3200 },
  Market: { group: 'shopping', far: 2200 },
  Cinema: { group: 'fun', far: 2600 },
  Theatre: { group: 'fun', far: 2000 },
  Museum: { group: 'fun', far: 3200 },
  Attraction: { group: 'fun', far: 3200 },
  Zoo: { group: 'nature', far: 5000 },
  Aquarium: { group: 'fun', far: 2600 },
  'Water park': { group: 'fun', far: 2600 },
  Stadium: { group: 'fun', far: 3200 },
  'Sports centre': { group: 'fun', far: 1600 },
  Viewpoint: { group: 'nature', far: 2600 },
  Park: { group: 'nature', far: 2200 },
  Garden: { group: 'nature', far: 1600 },
  'Golf course': { group: 'nature', far: 2600 },
  'Nature reserve': { group: 'nature', far: 6000 },
  Beach: { group: 'nature', far: 6000 },
  Hill: { group: 'nature', far: 5000 },
  Lighthouse: { group: 'fun', far: 2600 },
  Monument: { group: 'fun', far: 2000 },
  Memorial: { group: 'fun', far: 1600 },
  'Historic site': { group: 'fun', far: 2600 },
  'Place of worship': { group: 'worship', far: 1100 },
  Hotel: { group: 'stay', far: 1100 },
  'Police station': { group: 'civic', far: 1300 },
  'Fire station': { group: 'civic', far: 1300 },
  Court: { group: 'civic', far: 1600 },
  'Town hall': { group: 'civic', far: 1600 },
  Library: { group: 'civic', far: 1300 },
  'Post office': { group: 'civic', far: 900 },
  // Everyday places: only close in, so the street view does not fill with shop names.
  Restaurant: { group: 'food', far: 900 },
  Cafe: { group: 'food', far: 800 },
  'Food court': { group: 'food', far: 1000 },
  'Fast food': { group: 'food', far: 600 },
  'Ice cream': { group: 'food', far: 500 },
  Bakery: { group: 'food', far: 600 },
  'Sweet shop': { group: 'food', far: 600 },
  Bank: { group: 'money', far: 800 },
  ATM: { group: 'money', far: 450 },
  'Money exchange': { group: 'money', far: 500 },
  'Petrol pump': { group: 'transport', far: 1300 },
  Pharmacy: { group: 'health', far: 700 },
  Clinic: { group: 'health', far: 800 },
  Dentist: { group: 'health', far: 550 },
  Supermarket: { group: 'shopping', far: 1000 },
  'Department store': { group: 'shopping', far: 1200 },
  Shop: { group: 'shopping', far: 450 },
  'Clothes shop': { group: 'shopping', far: 500 },
  'Shoe shop': { group: 'shopping', far: 450 },
  Jewellery: { group: 'shopping', far: 550 },
  Electronics: { group: 'shopping', far: 500 },
  'Mobile shop': { group: 'shopping', far: 450 },
  'Book shop': { group: 'shopping', far: 550 },
  Optician: { group: 'shopping', far: 450 },
  Furniture: { group: 'shopping', far: 500 },
  'Beauty salon': { group: 'shopping', far: 450 },
  'Car showroom': { group: 'shopping', far: 600 },
  'Bike showroom': { group: 'shopping', far: 550 },
  'Guest house': { group: 'stay', far: 600 },
  Hostel: { group: 'stay', far: 600 },
};

/** Day colours, after the usual street-map ones: red for health, blue for transport, green for nature... */
const GROUP = {
  health: '#c5221f',
  education: '#5c6bc0',
  transport: '#1967d2',
  shopping: '#1a73e8',
  fun: '#0f8a8a',
  nature: '#2e7d32',
  worship: '#6d5d4b',
  stay: '#c2185b',
  civic: '#5f6b7a',
  food: '#c25e00',
  money: '#7a5a1e',
} as const;

/** Areas: how far each still shows (m), its font and its place in the order. */
const AREA: Record<string, { far: number; font: string; priority: number }> = {
  City: { far: 60000, font: '700 14px Manrope, system-ui, sans-serif', priority: 0 },
  Town: { far: 30000, font: '700 13px Manrope, system-ui, sans-serif', priority: 1 },
  Suburb: { far: 16000, font: '700 12.5px Manrope, system-ui, sans-serif', priority: 2 },
  Neighbourhood: { far: 7000, font: '700 12px Manrope, system-ui, sans-serif', priority: 3 },
  Village: { far: 9000, font: '700 11.5px Manrope, system-ui, sans-serif', priority: 4 },
  Locality: { far: 3500, font: '600 11px Manrope, system-ui, sans-serif', priority: 5 },
  Hamlet: { far: 3500, font: '600 11px Manrope, system-ui, sans-serif', priority: 6 },
};

/** Road names: how far each class still shows (m); one label per name every this many metres along it. */
const ROAD_FAR = [4200, 2600, 1300];
const ROAD_SPACING_M = 1400;
const ROAD_FONT = 'italic 600 11.5px Manrope, system-ui, sans-serif';
const POI_FONT = '700 12px Manrope, system-ui, sans-serif';
/** Extra room either side of a road name, so two roads' names do not read as one. */
const ROAD_PAD = 22;
/**
 * What covers the map (the navbar, the landmark strip, the control rail, the guide and its button, cards and
 * panels): no name is placed under them. On a phone names slid under the rail and the guide's button.
 */

/** Gap kept between labels (px). */
const GAP = 4;
/** At most this often while the camera moves (ms). */
const EVERY_MS = 120;
/** New names made in one go: drawing their letters held up a phone's frames when a drag brought in dozens at once. */
const NEW_PER_PASS = 6;
/** The same on a slow phone, where six took a tenth of a second in the middle of a flight. */
const NEW_PER_PASS_SLOW = 2;

const M_LAT = 110_574;
const M_LON = 111_320 * Math.cos((17.72 * Math.PI) / 180);

export class MapLabels {
  /** Every square's collections; switched off as a whole when the names are. */
  private readonly root: PrimitiveCollection;
  private readonly cells = new Map<string, Cell>();
  private entries: Entry[] = [];
  private visible = false;
  private night = false;
  private loaded: Promise<void> | undefined;
  private lastRun = 0;
  private timer = 0;
  private readonly lastView = new Cartesian3();
  private lastHeading = NaN;
  private readonly removeListener: () => void;
  private readonly measure = document.createElement('canvas').getContext('2d');

  /**
   * heightAt: the ground height (m above the ellipsoid). occupied: screen points (pins' tips) whose pin and label
   * no name may cover: the landmarks'.
   */
  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
    private readonly occupied: () => Cartesian3[],
  ) {
    const { scene } = widget;
    this.root = scene.primitives.add(new PrimitiveCollection());
    this.root.show = false;
    this.removeListener = scene.postRender.addEventListener(() => this.onFrame());
  }

  /** Shows or hides every name (off while the intro is up, and when switched off in Map data). */
  setVisible(on: boolean) {
    this.visible = on;
    if (on) void (this.loaded ??= this.load().catch((e) => console.warn('[vizag] map labels', e)));
    this.root.show = on;
    this.lastHeading = NaN; // place again at once
    this.widget.scene.requestRender();
  }

  /** Light names with a dark edge at night, dark ones with a light edge by day. */
  setNight(night: boolean) {
    if (night === this.night) return;
    this.night = night;
    for (const e of this.entries) this.paint(e);
    this.widget.scene.requestRender();
  }

  /** The ground has changed (terrain switched): every name is put back on it. */
  reground() {
    for (const e of this.entries) {
      const c = this.widget.scene.globe.ellipsoid.cartesianToCartographic(e.position);
      const lon = (c.longitude * 180) / Math.PI;
      const lat = (c.latitude * 180) / Math.PI;
      e.position = Cartesian3.fromDegrees(lon, lat, this.heightAt(lon, lat) + 12);
      if (e.label) e.label.position = e.position;
      if (e.dot) e.dot.position = e.position;
    }
    this.lastHeading = NaN;
    this.widget.scene.requestRender();
  }

  private async load() {
    const [places, roads] = await Promise.all([
      fetchData(`${import.meta.env.BASE_URL}data/places/vizag-places.json`).then((r) => (r.ok ? (r.json() as Promise<PlacesFile>) : Promise.reject(new Error(`places: HTTP ${r.status}`)))),
      loadRoads(),
    ]);
    if (this.widget.isDestroyed()) return;
    const at = (lon: number, lat: number) => Cartesian3.fromDegrees(lon, lat, this.heightAt(lon, lat) + 12);

    for (const [name, lon, lat, k, rank] of places.places) {
      const kind = places.kinds[k];
      const area = AREA[kind];
      if (area) {
        this.add({ tier: 'area', priority: area.priority * 10 + rank, far: area.far, position: at(lon, lat), text: name, font: area.font });
        continue;
      }
      const poi = POI[kind];
      if (poi) this.add({ tier: 'poi', priority: 200 + rank * 10, far: poi.far, position: at(lon, lat), text: name, font: POI_FONT, group: poi.group });
    }

    // Road names: along each named road, a label every ROAD_SPACING_M, the same name not twice within that distance.
    const seen = new Map<string, { lon: number; lat: number }[]>();
    for (const road of roads.roads) {
      if (!road.name || road.cls > 2) continue;
      // Some OSM names list several roads ("Siripuram Road , Jagapathi Palaza Road, ..."): the first is shown.
      const name = road.name.split(/\s*[,;]\s*/)[0].trim();
      if (name.length < 3) continue;
      const c = road.coords;
      let walked = ROAD_SPACING_M / 2;
      for (let i = 2; i < c.length; i += 2) {
        const seg = Math.hypot((c[i] - c[i - 2]) * M_LON, (c[i + 1] - c[i - 1]) * M_LAT);
        walked += seg;
        if (walked < ROAD_SPACING_M) continue;
        walked = 0;
        const lon = (c[i] + c[i - 2]) / 2;
        const lat = (c[i + 1] + c[i - 1]) / 2;
        const near = seen.get(name) ?? [];
        if (near.some((p) => Math.hypot((p.lon - lon) * M_LON, (p.lat - lat) * M_LAT) < ROAD_SPACING_M * 0.8)) continue;
        near.push({ lon, lat });
        seen.set(name, near);
        this.add({ tier: 'road', priority: 100 + road.cls * 10, far: ROAD_FAR[road.cls], position: at(lon, lat), text: name, font: ROAD_FONT });
      }
    }
    this.entries.sort((a, b) => a.priority - b.priority || a.text.length - b.text.length);
    this.lastHeading = NaN;
    this.widget.scene.requestRender();
  }

  /** The square a point lies in, made on first use. */
  private cellAt(position: Cartesian3): Cell {
    const c = this.widget.scene.globe.ellipsoid.cartesianToCartographic(position);
    const key = `${Math.floor((c.longitude * 180) / Math.PI / CELL_DEG)}:${Math.floor((c.latitude * 180) / Math.PI / CELL_DEG)}`;
    let cell = this.cells.get(key);
    if (!cell) {
      // Drawn after the tilt-shift blur, as the landmark labels, so names stay sharp; dots under their names.
      const dots = this.root.add(drawAfterPostProcess(new PointPrimitiveCollection())) as PointPrimitiveCollection;
      const labels = this.root.add(drawAfterPostProcess(new LabelCollection())) as LabelCollection;
      dots.show = false;
      labels.show = false;
      cell = { labels, dots, shown: 0 };
      this.cells.set(key, cell);
    }
    return cell;
  }

  private add(o: { tier: Tier; priority: number; far: number; position: Cartesian3; text: string; font: string; group?: keyof typeof GROUP }) {
    this.entries.push({ ...o, cell: this.cellAt(o.position), w: 0, h: 16 });
  }

  /** The width of a name with its dot or side room, measured once. */
  private widthOf(e: Entry): number {
    if (e.w) return e.w;
    if (this.measure) this.measure.font = e.font;
    const textW = this.measure ? this.measure.measureText(e.text).width : e.text.length * 6.5;
    return (e.w = textW + (e.tier === 'poi' ? 12 : 0) + 6 + (e.tier === 'road' ? ROAD_PAD * 2 : 0));
  }

  /** Makes a name's label (and dot), hidden: place() shows it. */
  private build(e: Entry) {
    const dotted = e.tier === 'poi';
    e.label = e.cell.labels.add({
      position: e.position,
      text: e.text,
      font: e.font,
      style: LabelStyle.FILL_AND_OUTLINE,
      outlineWidth: 3,
      horizontalOrigin: dotted ? HorizontalOrigin.LEFT : HorizontalOrigin.CENTER,
      verticalOrigin: VerticalOrigin.CENTER,
      pixelOffset: dotted ? new Cartesian2(8, 0) : Cartesian2.ZERO,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
      show: false,
    });
    if (dotted) e.dot = e.cell.dots.add({ position: e.position, pixelSize: 7, outlineWidth: 1.5, disableDepthTestDistance: Number.POSITIVE_INFINITY, show: false });
    this.paint(e);
  }

  private paint(e: Entry) {
    if (!e.label) return;
    const { group } = e;
    const ink = group ? GROUP[group] : e.tier === 'road' ? '#4f5d6e' : '#34445a';
    if (this.night) {
      e.label.fillColor = group ? Color.fromCssColorString(ink).brighten(0.55, new Color()) : Color.fromCssColorString('#dde6f0');
      e.label.outlineColor = Color.fromCssColorString('#0b1f33').withAlpha(0.85);
    } else {
      e.label.fillColor = Color.fromCssColorString(ink);
      e.label.outlineColor = Color.WHITE.withAlpha(0.92);
    }
    if (e.dot) {
      e.dot.color = Color.fromCssColorString(ink);
      e.dot.outlineColor = this.night ? Color.fromCssColorString('#0b1f33') : Color.WHITE;
    }
  }

  /** After a frame: if the view moved, place the names again (at most every EVERY_MS, and once it settles). */
  private onFrame() {
    if (!this.visible || !this.entries.length) return;
    const cam = this.widget.camera;
    const moved = !Cartesian3.equalsEpsilon(cam.positionWC, this.lastView, 0, 0.5) || Math.abs(cam.heading - this.lastHeading) > 1e-4 || Number.isNaN(this.lastHeading);
    if (!moved) return;
    const now = performance.now();
    window.clearTimeout(this.timer);
    if (now - this.lastRun < EVERY_MS) {
      this.timer = window.setTimeout(() => this.widget.isDestroyed() || this.widget.scene.requestRender(), EVERY_MS);
      return;
    }
    this.lastRun = now;
    Cartesian3.clone(cam.positionWC, this.lastView);
    this.lastHeading = cam.heading;
    this.place();
  }

  /** Something over the map opened or closed (a panel, the guide): names are placed again once it has moved in. */
  refresh() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      if (this.widget.isDestroyed() || !this.visible) return;
      this.place();
    }, 450);
  }

  private place() {
    const { scene } = this.widget;
    const cam = scene.camera;
    const width = scene.canvas.clientWidth;
    const height = scene.canvas.clientHeight;
    const boxes: number[] = []; // x0, y0, x1, y1 ...
    const scratch = new Cartesian2();
    const toCam = new Cartesian3();
    const free = (x0: number, y0: number, x1: number, y1: number) => {
      for (let i = 0; i < boxes.length; i += 4) if (x0 < boxes[i + 2] && x1 > boxes[i] && y0 < boxes[i + 3] && y1 > boxes[i + 1]) return false;
      return true;
    };
    boxes.push(...coverBoxes(scene.canvas));
    // The landmarks' pins and names come first.
    for (const p of this.occupied()) {
      const s = scene.cartesianToCanvasCoordinates(p, scratch);
      if (s) boxes.push(s.x - 60, s.y - 72, s.x + 60, s.y + 4);
    }
    let changed = false;
    for (const cell of this.cells.values()) cell.shown = 0;
    let fresh = 0;
    const most = slowFrames() ? NEW_PER_PASS_SLOW : NEW_PER_PASS;
    for (const e of this.entries) {
      let show = false;
      const d = Cartesian3.distance(cam.positionWC, e.position);
      if (d < e.far) {
        Cartesian3.subtract(e.position, cam.positionWC, toCam);
        if (Cartesian3.dot(toCam, cam.directionWC) > 0) {
          const s = scene.cartesianToCanvasCoordinates(e.position, scratch);
          if (s && s.x > -40 && s.x < width + 40 && s.y > 0 && s.y < height) {
            const w = this.widthOf(e);
            const left = e.tier === 'poi' ? s.x - 6 : s.x - w / 2;
            const box = [left - GAP, s.y - e.h / 2 - GAP, left + w + GAP, s.y + e.h / 2 + GAP] as const;
            if (free(...box)) {
              boxes.push(...box);
              show = true;
            }
          }
        }
      }
      if (show && !e.label) {
        // Its room is kept; the name itself comes with the next pass, a moment later.
        if (++fresh > most) show = false;
        else this.build(e);
      }
      if (show) e.cell.shown++;
      if (e.label && e.label.show !== show) {
        e.label.show = show;
        if (e.dot) e.dot.show = show;
        changed = true;
      }
    }
    for (const cell of this.cells.values()) {
      const on = cell.shown > 0;
      if (cell.labels.show !== on) {
        cell.labels.show = on;
        cell.dots.show = on;
        changed = true;
      }
    }
    if (changed) scene.requestRender();
    if (fresh > most) {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => !this.widget.isDestroyed() && this.visible && this.place(), 60);
    }
  }

  destroy() {
    window.clearTimeout(this.timer);
    this.removeListener();
    if (this.widget.isDestroyed()) return;
    this.widget.scene.primitives.remove(this.root);
  }
}

