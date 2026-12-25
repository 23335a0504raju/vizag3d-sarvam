/**
 * Live APSRTC bus positions inside the map, as a Vercel Function (the Vite dev server runs this same file).
 * Source: reclaim.city's GTFS-Realtime feed (ODbL), collected from APSRTC's public Live Track app. It is
 * unofficial and may stop or change. The feed covers the whole state, so this keeps only buses that are on a
 * trip inside the study area, and drops number plates.
 *
 * It also says how the feed is doing, so the page never shows "0 live" as if it were a count: `feed.state` is
 * "live" (buses inside the map are reporting), "quiet" (buses report elsewhere in the state, none inside the map),
 * or "offline" (no bus anywhere in the state; on 2026-12-25 the feed was up but its source had stopped updating, so
 * every bus was dropped as stale). `feed.since` is when the source last delivered positions (status.json).
 */
const FEED = 'https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json';
/** The feed's own health report: input_time is when its source last delivered positions. */
const STATUS = 'https://maps.reclaim.city/apsrtc/rt/status.json';
/** The study area (scripts/data/build_buses.py). */
const AREA = { minLon: 83.15, maxLon: 83.45, minLat: 17.6, maxLat: 17.93 };
/** The feed is asked at most this often by one instance. */
const FRESH_MS = 15_000;
/** Positions older than this are left out (s). */
const MAX_AGE_S = 600;

let cache = { at: 0, body: '' };
let pending;

/** When the feed's source last delivered positions (Unix s), or undefined if the status can't be read. */
async function sourceTime() {
  try {
    const res = await fetch(STATUS, { signal: AbortSignal.timeout(10_000) });
    const t = res.ok ? Number((await res.json()).input_time) : NaN;
    return Number.isFinite(t) && t > 0 ? t : undefined;
  } catch {
    return undefined;
  }
}

async function read() {
  const status = sourceTime();
  const res = await fetch(FEED, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`live feed: HTTP ${res.status}`);
  const doc = await res.json();
  const statewide = (doc.entity ?? []).length;
  const time = Number(doc.header?.timestamp) || Math.floor(Date.now() / 1000);
  const buses = [];
  for (const { vehicle: v } of doc.entity ?? []) {
    const p = v?.position;
    const id = v?.trip?.tripId;
    if (!p || !id) continue;
    if (!(p.longitude >= AREA.minLon && p.longitude <= AREA.maxLon && p.latitude >= AREA.minLat && p.latitude <= AREA.maxLat)) continue;
    const seen = Number(v.timestamp);
    if (!(time - seen <= MAX_AGE_S)) continue;
    // A trip id reads <route code>_<service number>_<depot>.
    const [code, number] = String(id).split('_');
    buses.push({ id: String(id), code, service: `${code}/${number}`, routeId: String(v.trip.routeId ?? ''), lon: p.longitude, lat: p.latitude, bearing: p.bearing, speed: p.speed, seen });
  }
  const state = buses.length ? 'live' : statewide ? 'quiet' : 'offline';
  return JSON.stringify({ time, buses, feed: { state, statewide, since: await status } });
}

export async function GET() {
  if (Date.now() - cache.at > FRESH_MS) {
    pending ??= read()
      .then((body) => (cache = { at: Date.now(), body }))
      .finally(() => (pending = undefined));
    try {
      await pending;
    } catch (e) {
      // An older answer still carries each position's own time, so the page can judge it.
      if (!cache.body) {
        return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), { status: 502, headers: { 'Content-Type': 'application/json' } });
      }
    }
  }
  return new Response(cache.body, {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=0, s-maxage=15, stale-while-revalidate=30' },
  });
}
