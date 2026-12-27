import { loadCover } from '../geo/sources/cover';
import { loadLanduse } from '../geo/sources/landuse';
import { loadLargePads } from '../geo/sources/pads';
import { loadRoads } from '../geo/sources/roadsData';
import { loadLocalDem } from '../services/elevation/localDem';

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
  const text = await (await fetchWithTimeout(`${import.meta.env.BASE_URL}cesium/Workers/${file}`, 5000)).text();
  await Promise.all([...text.matchAll(/["']\.\/(chunk-[A-Z0-9]+\.js)["']/g)].map((m) => warmWorker(m[1])));
}

/**
 * fetch() that notices a stalled download: if no bytes arrive for `stallMs` (before the headers or mid-body), it aborts
 * and tries again, `attempts` times in all. A slow but moving download is never cut off. Seen on the live site: right
 * after a deploy the CDN's first answers for the big data files can stall, which left the loading screen up for good.
 * The body is read here, so callers get a complete Response (json(), blob(), arrayBuffer() as usual).
 */
export async function fetchWithTimeout(url: string, stallMs = 12_000, attempts = 3): Promise<Response> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const ctl = new AbortController();
    let timer = 0;
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => ctl.abort(new Error(`download stalled: ${url}`)), stallMs);
    };
    try {
      arm();
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok || !res.body) return res;
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        arm();
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      return new Response(new Blob(chunks as BlobPart[]), { status: res.status, statusText: res.statusText, headers: res.headers });
    } catch (e) {
      last = e;
    } finally {
      window.clearTimeout(timer);
    }
  }
  throw last;
}
