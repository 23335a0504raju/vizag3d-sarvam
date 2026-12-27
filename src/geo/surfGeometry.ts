import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { LocalDem } from '../services/elevation/localDem';
import { breather } from '../utils/breathe';
import type { LanduseIndex, Poly } from './sources/landuse';
import { SHORE_RAMP, SHORE_RAMP_HEIGHT } from './sources/terrain';

/**
 * Builds the surf strips with three.js and exports each as a binary glTF for Cesium to draw. A strip follows
 * the OpenStreetMap coastline wherever it borders a mapped beach, and reaches from a few metres up the sand to
 * a few tens of metres out. It lies on the same shore slope as the terrain (./sources/terrain.ts).
 */

/** Coast within this distance (m) of a beach polygon gets surf. */
const NEAR_BEACH = 60;
/** Spacing of samples along the shore (m), and samples per strip (each strip becomes one model). */
const STEP = 6;
const CHUNK = 80;
/** Rows across the strip, in metres out from the coastline (negative: up the sand). */
const ROWS = [-9, -6, -3, 0, 3, 7, 12, 18, 25, 33, 42, 52, 62, 70];
/** Height above the ground or water (m). */
const LIFT = 0.4;
/** The strip fades out over this distance (m) at each end of a stretch. */
const END_FADE = 30;

const MX = 111_320 * Math.cos((17.73 * Math.PI) / 180);
const MY = 110_650;

export interface SurfStrip {
  glb: ArrayBuffer;
  /** Origin of the strip's east-north-up frame, and its height (ellipsoidal metres). */
  lon: number;
  lat: number;
  height: number;
}

interface Sample {
  /** Metres east and north of (0°, 0°), on a flat projection. */
  x: number;
  y: number;
  along: number;
}

/** Distance (m) from a point to a polygon, 0 inside it. */
function distanceTo(p: Poly, x: number, y: number): number {
  let inside = false;
  let best = Infinity;
  for (const r of p.rings) {
    for (let k = 0, j = r.length - 2; k < r.length; j = k, k += 2) {
      const x1 = r[j] * MX, y1 = r[j + 1] * MY, x2 = r[k] * MX, y2 = r[k + 1] * MY;
      if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
      const ex = x2 - x1, ey = y2 - y1;
      const t = Math.min(1, Math.max(0, ((x - x1) * ex + (y - y1) * ey) / (ex * ex + ey * ey || 1)));
      best = Math.min(best, Math.hypot(x - x1 - ex * t, y - y1 - ey * t));
    }
  }
  return inside ? 0 : best;
}

/** Unbroken runs of coastline that border one of the beaches, sampled every STEP metres. */
async function beachCoast(lu: LanduseIndex, beaches: Poly[]): Promise<Sample[][]> {
  const breathe = breather();
  const runs: Sample[][] = [];
  const near = (x: number, y: number) =>
    beaches.some(
      (b) =>
        x > b.west * MX - NEAR_BEACH && x < b.east * MX + NEAR_BEACH && y > b.south * MY - NEAR_BEACH && y < b.north * MY + NEAR_BEACH &&
        distanceTo(b, x, y) <= NEAR_BEACH,
    );
  // Edges where the study area cuts the sea are not coast.
  const onCut = (x: number, y: number) =>
    Math.abs(x - lu.seaWest) < 1e-6 || Math.abs(x - lu.seaEast) < 1e-6 || Math.abs(y - lu.seaSouth) < 1e-6 || Math.abs(y - lu.seaNorth) < 1e-6;
  for (const sea of lu.polys.filter((p) => p.cls === 'sea')) {
    for (const r of sea.rings) {
      let run: Sample[] = [];
      let along = 0;
      let carry = 0;
      const close = () => {
        if (run.length > 4) runs.push(run);
        run = [];
      };
      for (let k = 2; k < r.length; k += 2) {
        if (onCut(r[k - 2], r[k - 1]) && onCut(r[k], r[k + 1])) {
          close();
          continue;
        }
        const pause = breathe();
        if (pause) await pause;
        const x1 = r[k - 2] * MX, y1 = r[k - 1] * MY;
        const len = Math.hypot(r[k] * MX - x1, r[k + 1] * MY - y1);
        if (!len) continue;
        let s = carry;
        for (; s < len; s += STEP) {
          const x = x1 + ((r[k] * MX - x1) * s) / len;
          const y = y1 + ((r[k + 1] * MY - y1) * s) / len;
          if (near(x, y)) run.push({ x, y, along: along + s });
          else close();
        }
        carry = s - len;
        along += len;
      }
      close();
    }
  }
  return runs;
}

/** Unit vector pointing out to sea at sample `i`, from the shore's direction over a few samples each way. */
function seaward(lu: LanduseIndex, run: Sample[], normals: ([number, number] | undefined)[], i: number): [number, number] {
  const a = run[Math.max(0, i - 4)];
  const b = run[Math.min(run.length - 1, i + 4)];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let nx = -(b.y - a.y) / len;
  let ny = (b.x - a.x) / len;
  const p = run[i];
  const wet = (s: number) => lu.classAt((p.x + nx * s) / MX, (p.y + ny * s) / MY) === 'sea';
  const prev = normals[i - 1];
  // The side that is sea; where a pier or groyne hides the answer, keep to the side of the previous sample.
  const flip = wet(-8) && !wet(8) ? true : wet(8) ? false : prev ? nx * prev[0] + ny * prev[1] < 0 : false;
  if (flip) {
    nx = -nx;
    ny = -ny;
  }
  return [nx, ny];
}

export async function buildSurfStrips(lu: LanduseIndex, dem: LocalDem, beaches: Poly[]): Promise<SurfStrip[]> {
  const seaLevel = dem.undulation(83.3, 17.72);
  const exporter = new GLTFExporter();
  const material = new MeshBasicMaterial();
  const strips: SurfStrip[] = [];
  // No foam on top of piers, breakwaters and groynes.
  const piers = lu.polys.filter((p) => p.cls === 'pier' || p.cls === 'groyne');
  const onPier = (x: number, y: number) =>
    piers.some((p) => x >= p.west * MX && x <= p.east * MX && y >= p.south * MY && y <= p.north * MY && distanceTo(p, x, y) === 0);
  for (const run of await beachCoast(lu, beaches)) {
    const breathe = breather();
    const normals: ([number, number] | undefined)[] = [];
    for (let i = 0; i < run.length; i++) normals[i] = seaward(lu, run, normals, i);
    const total = run[run.length - 1].along - run[0].along;
    // Chunks share their end sample, so the surf is unbroken across them.
    for (let start = 0; start < run.length - 1; start += CHUNK) {
      const end = Math.min(run.length - 1, start + CHUNK);
      const mid = run[(start + end) >> 1];
      const lon = mid.x / MX;
      const lat = mid.y / MY;
      // Local metres per degree at the strip, so positions are exact in its east-north-up frame.
      const kx = (111_320 * Math.cos((lat * Math.PI) / 180)) / MX;
      const position: number[] = [];
      const uv: number[] = [];
      const fade: number[] = [];
      const index: number[] = [];
      for (let i = start; i <= end; i++) {
        const pause = breathe();
        if (pause) await pause;
        const s = run[i];
        const [nx, ny] = normals[i]!;
        const along = s.along - run[0].along;
        const f = Math.min(1, Math.min(along, total - along) / END_FADE);
        for (const off of ROWS) {
          const x = s.x + nx * off;
          const y = s.y + ny * off;
          const ground = Math.max((dem.ellipsoidal(x / MX, y / MY) ?? seaLevel) - seaLevel, 0);
          const h = off <= 0 ? ground : Math.min(ground, SHORE_RAMP_HEIGHT) * Math.max(0, 1 - off / SHORE_RAMP);
          position.push((x - mid.x) * kx, y - mid.y, h + LIFT);
          uv.push(s.along - run[0].along, off);
          fade.push(onPier(x, y) ? 0 : f, 0);
        }
        if (i > start) {
          const b = (i - start) * ROWS.length;
          const a = b - ROWS.length;
          for (let q = 0; q < ROWS.length - 1; q++) index.push(a + q, b + q, a + q + 1, a + q + 1, b + q, b + q + 1);
        }
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
      geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
      geometry.setAttribute('uv1', new Float32BufferAttribute(fade, 2));
      geometry.setIndex(index);
      const glb = (await exporter.parseAsync(new Mesh(geometry, material), { binary: true })) as ArrayBuffer;
      geometry.dispose();
      strips.push({ glb, lon, lat, height: seaLevel });
      // Let a frame through between strips (about 200 ms of work in all).
      await new Promise((r) => setTimeout(r));
    }
  }
  material.dispose();
  return strips;
}
