import { loadCover } from '../geo/sources/cover';
import { loadLanduse } from '../geo/sources/landuse';
import { loadLargePads } from '../geo/sources/pads';
import { loadRoads } from '../geo/sources/roadsData';
import { loadLocalDem } from '../services/elevation/localDem';
import { fetchWithTimeout } from './fetchWithTimeout';

/**
 * Starts the map's big open-data downloads (terrain 1.8 MB, roads, land cover, land use) the
 * moment the page runs, while the 1.1 MB CesiumJS chunk is still downloading and compiling. Before this they started
 * one after another, each only once the engine reached its step. The loaders keep their promise, so the engine picks
 * up the same download; a failure here is forgotten and the engine's own call tries again.
 */
export function prefetchMapData() {
  const quiet = () => undefined;
  loadLocalDem().catch(quiet);
  loadLargePads().catch(quiet);
  loadRoads().catch(quiet);
  loadLanduse().catch(quiet);
  loadCover().catch(quiet);
  for (const w of GROUND_WORKERS) warmWorker(w).catch(quiet);
}

/** CesiumJS builds the ground in these workers. */
const GROUND_WORKERS = ['createVerticesFromHeightmap.js', 'transferTypedArrayTest.js', 'incrementallyBuildTerrainPicker.js'];
const warmed = new Set<string>();

/**
 * Puts a worker's script, and the scripts it imports, in the browser's cache, trying again if a download stalls. Cesium
 * waits for a worker without end: with one small file lost on the way, the land stayed black.
 */
async function warmWorker(file: string): Promise<void> {
  if (warmed.has(file)) return;
  warmed.add(file);
  const text = await (await fetchWithTimeout(`${import.meta.env.BASE_URL}cesium/Workers/${file}`)).text();
  await Promise.all([...text.matchAll(/["']\.\/(chunk-[A-Z0-9]+\.js)["']/g)].map((m) => warmWorker(m[1])));
}
