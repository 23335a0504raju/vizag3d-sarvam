import {
  createWorldTerrainAsync,
  Credit,
  CustomHeightmapTerrainProvider,
  EllipsoidTerrainProvider,
  GeographicTilingScheme,
  Rectangle,
  type TerrainProvider,
} from 'cesium';
import type { TerrainSourceId } from '../config';
import { loadLocalDem, type LocalDem } from '../../services/elevation/localDem';
import { loadLanduse } from './landuse';
import { loadLargePads, loadPads, needsAllPads } from './pads';

/**
 * Terrain sources. The rendering engine only sees a Cesium TerrainProvider, so
 * sources can be swapped without touching the engine.
 *
 * - copernicus:   Copernicus GLO-30 (30 m) served with the site. No key, no quota.
 *                 The open 3D buildings and trees were placed on this surface, so it
 *                 is the best match for them. Water is flattened to sea level where
 *                 OpenStreetMap maps the sea (and low-lying water such as harbour
 *                 basins): GLO-30 is a surface model and reads ships, cranes and
 *                 noise there as ground.
 * - cesium-world: Cesium World Terrain via Cesium ion (needs a token). Has vertex
 *                 normals (relief shading) and an ocean mask.
 * - ellipsoid:    flat globe, last resort.
 */

const SAMPLES = 33;
/**
 * The water drops from the shore's height to sea level over this distance (metres). A sheer step at the
 * coastline followed the mesh grid, so the surf line painted on it zig-zagged. Land heights are left alone:
 * trees, buildings and models stand on them.
 */
export const SHORE_RAMP = 25;
/** Highest the ramp starts, in metres above sea level (harbour noise in the surface model reads higher). */
export const SHORE_RAMP_HEIGHT = 8;
const WATER_CLASSES = ['sea', 'water'] as const;

export async function createCopernicusTerrain(): Promise<{ provider: TerrainProvider; dem: LocalDem }> {
  const [dem, landuse, largePads] = await Promise.all([loadLocalDem(), loadLanduse(), loadLargePads()]);
  /** Water below this height above sea level (m) counts as connected to the sea and is flattened. */
  const LOW_WATER = 4;
  const tilingScheme = new GeographicTilingScheme();
  const seaLevel = dem.undulation(83.3, 17.72);
  const scratch = new Rectangle();
  const provider = new CustomHeightmapTerrainProvider({
    width: SAMPLES,
    height: SAMPLES,
    tilingScheme,
    credit: new Credit('Terrain: Copernicus DEM GLO-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA'),
    callback: (x, y, level) => {
      const r = tilingScheme.tileXYToRectangle(x, y, level, scratch);
      const west = (r.west * 180) / Math.PI;
      const east = (r.east * 180) / Math.PI;
      const south = (r.south * 180) / Math.PI;
      const north = (r.north * 180) / Math.PI;
      const out = new Float32Array(SAMPLES * SAMPLES);
      let low = false;
      for (let j = 0; j < SAMPLES; j++) {
        const lat = north - ((north - south) * j) / (SAMPLES - 1);
        for (let i = 0; i < SAMPLES; i++) {
          const lon = west + ((east - west) * i) / (SAMPLES - 1);
          // Outside the grids the surface is taken as mean sea level (the camera stays over Vizag).
          const h = dem.ellipsoidal(lon, lat) ?? seaLevel;
          out[j * SAMPLES + i] = h;
          if (h - seaLevel < 40) low = true;
        }
      }
      // Flatten water: classify the whole tile at once (one pass per row), and only if any of it is low.
      if (landuse && low) {
        const { grid, classes } = landuse.classGrid(west, south, east, north, SAMPLES, SAMPLES, WATER_CLASSES);
        const sea = classes.indexOf('sea');
        const water = classes.indexOf('water');
        if (sea >= 0 || water >= 0) {
          // Only where the mesh is fine enough for the ramp to show (samples under 100 m apart).
          const spacing = ((north - south) * 110_650) / (SAMPLES - 1);
          const offshore = sea >= 0 && spacing < 4 * SHORE_RAMP ? landuse.coastDistance(west, south, east, north, SAMPLES, SAMPLES, SHORE_RAMP) : undefined;
          for (let k = 0; k < out.length; k++) {
            const c = grid[k];
            const h = out[k];
            if (h - seaLevel >= 40 || c < 0) continue;
            if (c === sea) {
              const near = offshore ? 1 - offshore[k] / SHORE_RAMP : 0;
              out[k] = Math.min(h, seaLevel + Math.min(Math.max(h - seaLevel, 0), SHORE_RAMP_HEIGHT) * near);
            } else if (c === water && h - seaLevel < LOW_WATER) out[k] = Math.min(h, seaLevel);
          }
        }
      }
      // Level the ground under buildings on uneven sites (fine tiles only; see pads.ts).
      const levelled = (pads: typeof largePads) => {
        pads?.apply(out, west, south, east, north, SAMPLES);
        return out;
      };
      if (!needsAllPads(((north - south) * 110_650) / (SAMPLES - 1))) return levelled(largePads);
      // Up close: the file with every pad, fetched after the opening view; until then the coarser ground stays.
      return loadPads().then((pads) => levelled(pads ?? largePads));
    },
  });
  return { provider, dem };
}

export async function createCesiumWorldTerrain(): Promise<TerrainProvider> {
  return createWorldTerrainAsync({ requestWaterMask: true, requestVertexNormals: true });
}

export const createFlatTerrain = (): TerrainProvider => new EllipsoidTerrainProvider();

export async function createTerrain(id: TerrainSourceId): Promise<{ provider: TerrainProvider; dem?: LocalDem }> {
  if (id === 'copernicus') return createCopernicusTerrain();
  if (id === 'cesium-world') return { provider: await createCesiumWorldTerrain() };
  return { provider: createFlatTerrain() };
}
