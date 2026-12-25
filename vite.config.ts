import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * CesiumJS needs its Workers, Assets, ThirdParty and Widgets folders served
 * as static files at runtime, under CESIUM_BASE_URL. This small plugin serves
 * them from node_modules in dev and copies them into dist/ on build, which is
 * what the official cesium-vite-example does with vite-plugin-static-copy.
 */
const ROOT = dirname(fileURLToPath(import.meta.url));
const CESIUM_SOURCE = resolve(ROOT, 'node_modules/cesium/Build/Cesium');
/** Served at `${base}cesium/`; the app sets window.CESIUM_BASE_URL to match (src/geo/cesiumSetup.ts). */
const CESIUM_BASE = 'cesium';
const CESIUM_DIRS = ['Workers', 'Assets', 'ThirdParty', 'Widgets'];

const MIME: Record<string, string> = {
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
};

function cesiumStatic(): Plugin {
  let outDir = 'dist';
  return {
    name: 'cesium-static',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(`/${CESIUM_BASE}/`, (req, res, next) => {
        const rel = normalize(decodeURIComponent((req.url ?? '').split('?')[0])).replace(/^[\\/]+/, '');
        const file = join(CESIUM_SOURCE, rel);
        if (!file.startsWith(CESIUM_SOURCE) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      for (const dir of CESIUM_DIRS) {
        cpSync(join(CESIUM_SOURCE, dir), join(outDir, CESIUM_BASE, dir), { recursive: true });
      }
    },
  };
}

/**
 * Serves /api/sarvam/* in development with the same code Vercel runs (api/sarvam.js), turning Node's request into a
 * Fetch API Request and back. SARVAM_API_KEY comes from .env.local (no VITE_ prefix), so it never reaches the browser.
 */
function sarvamDevApi(key: string): Plugin {
  return {
    name: 'sarvam-dev-api',
    configureServer(server) {
      if (key) process.env.SARVAM_API_KEY = key;
      server.middlewares.use('/api/sarvam', async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const headers = new Headers();
        for (const [name, value] of Object.entries(req.headers)) {
          if (typeof value === 'string') headers.set(name, value);
        }
        const url = `http://${req.headers.host ?? 'localhost'}${req.originalUrl ?? req.url ?? ''}`;
        const request = new Request(url, {
          method: req.method,
          headers,
          body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
        });
        const mod = (await server.ssrLoadModule('/api/sarvam.js')) as Record<'GET' | 'POST', (r: Request) => Promise<Response>>;
        const answer = await (req.method === 'GET' ? mod.GET : mod.POST)(request);
        res.statusCode = answer.status;
        answer.headers.forEach((value, name) => res.setHeader(name, value));
        // Passed on as it arrives, so the streamed reply (?path=say) starts playing in development as on Vercel.
        if (answer.body) for await (const chunk of answer.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
        res.end();
        server.config.logger.info(`[sarvam] ${req.method} ${req.url} ${answer.status}`, { timestamp: true });
      });
    },
  };
}

/** Serves /api/live in development with the same code Vercel runs (api/live.js). */
function liveDevApi(): Plugin {
  return {
    name: 'live-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/live', async (_req, res) => {
        const { GET } = (await server.ssrLoadModule('/api/live.js')) as { GET: () => Promise<Response> };
        const answer = await GET();
        res.statusCode = answer.status;
        res.setHeader('Content-Type', 'application/json');
        res.end(await answer.text());
      });
    },
  };
}

/**
 * Development proxy for openrouteservice (api.heigit.org). The key comes from
 * ORS_API_KEY in .env.local; it has no VITE_ prefix, so it never reaches the
 * browser bundle. The proxy only forwards the two calls the app makes, only for
 * the Vizag area, and enforces a global daily cap below the free quota, so a
 * bug or a busy demo cannot use the whole allowance. GET /api/ors/_usage
 * reports today's counts.
 */
const ORS_PREFIX = '/api/ors';
const ORS_UPSTREAM = 'https://api.heigit.org';
const VIZAG_AREA = { minLon: 82.9, minLat: 17.3, maxLon: 83.9, maxLat: 18.2 };

function orsDevProxy(key: string, env: Record<string, string>): Plugin {
  const limits = {
    directions: Number(env.ORS_DAILY_LIMIT_DIRECTIONS) || 1500,
    geocode: Number(env.ORS_DAILY_LIMIT_GEOCODE) || 500,
  };
  const used = { day: '', directions: 0, geocode: 0 };
  const recent: number[] = [];
  const PER_MINUTE = 30;

  return {
    name: 'ors-dev-proxy',
    configureServer(server) {
      server.middlewares.use(ORS_PREFIX, async (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        const today = new Date().toISOString().slice(0, 10);
        if (used.day !== today) Object.assign(used, { day: today, directions: 0, geocode: 0 });
        const url = req.url ?? '';
        if (url.startsWith('/_usage')) {
          return send(200, {
            directions: { used: used.directions, limit: limits.directions },
            geocode: { used: used.geocode, limit: limits.geocode },
          });
        }

        const isRoute = req.method === 'POST' && /^\/openrouteservice\/v2\/directions\/(foot-walking|cycling-regular|driving-car)\/geojson$/.test(url);
        const isSearch = req.method === 'GET' && /^\/pelias\/v1\/search\?/.test(url);
        if (!isRoute && !isSearch) return send(404, { error: 'Not an allowed openrouteservice call.' });

        const kind = isRoute ? 'directions' : 'geocode';
        if (used[kind] >= limits[kind]) return send(429, { error: `Daily ${kind} cap of this server (${limits[kind]}) reached.` });
        const now = Date.now();
        while (recent.length && now - recent[0] > 60_000) recent.shift();
        if (recent.length >= PER_MINUTE) return send(429, { error: 'Too many routing requests this minute.' });

        let body: string | undefined;
        if (isRoute) {
          body = await new Promise<string>((ok) => {
            let data = '';
            req.on('data', (c) => (data += c));
            req.on('end', () => ok(data));
          });
          try {
            const coords = (JSON.parse(body) as { coordinates?: number[][] }).coordinates ?? [];
            const inArea = coords.length === 2 && coords.every(([lon, lat]) => lon >= VIZAG_AREA.minLon && lon <= VIZAG_AREA.maxLon && lat >= VIZAG_AREA.minLat && lat <= VIZAG_AREA.maxLat);
            if (!inArea) return send(400, { error: 'Routes are limited to the Visakhapatnam area.' });
          } catch {
            return send(400, { error: 'Invalid route request.' });
          }
        }

        recent.push(now);
        used[kind] += 1;
        try {
          const upstream = await fetch(`${ORS_UPSTREAM}${url}`, {
            method: req.method,
            headers: {
              Authorization: key,
              Accept: req.headers.accept ?? 'application/json',
              ...(body ? { 'Content-Type': 'application/json' } : {}),
            },
            body,
          });
          const text = await upstream.text();
          server.config.logger.info(`[ors] ${kind} ${upstream.status} (${used[kind]}/${limits[kind]} today)`, { timestamp: true });
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/json');
          res.end(text);
        } catch (e) {
          send(502, { error: `openrouteservice unreachable: ${e instanceof Error ? e.message : String(e)}` });
        }
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  // All variables, including ones without the VITE_ prefix. Only VITE_ ones are exposed to the app.
  const env = loadEnv(mode, ROOT, '');
  const orsKey = (env.ORS_API_KEY ?? '').trim();
  const useDevProxy = command === 'serve' && Boolean(orsKey) && !env.VITE_ORS_BASE_URL;
  return {
    plugins: [react(), tailwindcss(), cesiumStatic(), liveDevApi(), sarvamDevApi((env.SARVAM_API_KEY ?? '').trim()), ...(useDevProxy ? [orsDevProxy(orsKey, env)] : [])],
    define: {
      __ORS_DEV_PROXY__: JSON.stringify(useDevProxy ? ORS_PREFIX : ''),
    },
    build: {
      // CesiumJS is a single large module (~4 MB minified); it is lazy-loaded.
      chunkSizeWarningLimit: 5000,
    },
  };
});
