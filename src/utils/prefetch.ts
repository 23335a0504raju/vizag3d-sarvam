import { loadCover } from '../geo/sources/cover';
import { loadLanduse } from '../geo/sources/landuse';
import { loadPads } from '../geo/sources/pads';
import { loadRoads } from '../geo/sources/roadsData';
import { loadLocalDem } from '../services/elevation/localDem';

/**
 * Starts the map's big open-data downloads (terrain 1.8 MB, building pads 1.5 MB, roads, land cover, land use) the
 * moment the page runs, while the 1.1 MB CesiumJS chunk is still downloading and compiling. Before this they started
 * one after another, each only once the engine reached its step. The loaders keep their promise, so the engine picks
 * up the same download; a failure here is forgotten and the engine's own call tries again.
 */
export function prefetchMapData() {
  const quiet = () => undefined;
  loadLocalDem().catch(quiet);
  loadPads().catch(quiet);
  loadRoads().catch(quiet);
  loadLanduse().catch(quiet);
  loadCover().catch(quiet);
}

/** fetch() that gives up after `ms` (headers and body together), so a stalled request can be retried, not wait forever. */
export function fetchWithTimeout(url: string, ms = 45_000): Promise<Response> {
  return fetch(url, { signal: AbortSignal.timeout(ms) });
}
