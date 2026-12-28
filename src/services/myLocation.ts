import { useCityStore } from '../store/useCityStore';

/**
 * The person's own position, from the browser's location (GPS on a phone), kept up to date while it is shown.
 * Nothing is sent anywhere: it stays in this page.
 */
let watch: number | undefined;

/** Roughly the area the 3D map covers (Visakhapatnam and around). */
const AREA = { west: 83.05, east: 83.6, south: 17.55, north: 18.0 };
export const inVizag = (lon: number, lat: number) => lon > AREA.west && lon < AREA.east && lat > AREA.south && lat < AREA.north;

const notice = (text: string, level: 'info' | 'warning' = 'warning') => useCityStore.getState().addNotice({ id: 'me', level, text });

/** Starts showing where the person is and flies there at the first fix; again while shown, just flies there. */
export function locateMe() {
  const s = useCityStore.getState();
  if (s.me) return s.flyToMe();
  if (watch !== undefined) return;
  if (!navigator.geolocation) return notice('This browser can’t tell where you are.');
  s.dismissNotice('me');
  s.setMe(null, 'finding');
  let first = true;
  watch = navigator.geolocation.watchPosition(
    (p) => {
      const me = { lon: p.coords.longitude, lat: p.coords.latitude, accuracy: p.coords.accuracy };
      useCityStore.getState().setMe(me, 'on');
      if (!first) return;
      first = false;
      if (inVizag(me.lon, me.lat)) useCityStore.getState().flyToMe();
      else notice('You are outside Visakhapatnam, which is all this map shows. Your blue dot is on the map where you are.', 'info');
    },
    (e) => {
      // A later failure while a position is already shown (a tunnel, a lost signal) keeps the last one.
      if (useCityStore.getState().me && e.code !== e.PERMISSION_DENIED) return;
      stopLocating();
      notice(
        e.code === e.PERMISSION_DENIED
          ? 'Location is blocked for this site. Allow it in the browser’s site settings to see where you are.'
          : 'Your location could not be found. Try again outdoors or with location turned on.',
      );
    },
    { enableHighAccuracy: true, timeout: 20_000, maximumAge: 10_000 },
  );
}

/** A first fix worse than this (m) is given a few seconds to get better: a phone starts from the mobile mast. */
const GOOD_M = 60;
const BETTER_MS = 4000;
/** The browser's own question may stand unanswered: the guide does not wait for it for good. */
const ASK_MS = 30_000;

/**
 * Where the person is, for the guide: asks the browser (which asks them, the first time) and waits for the answer.
 * Rejects with what to tell them when there is none.
 */
export async function askLocation(signal?: AbortSignal): Promise<{ lon: number; lat: number; accuracy: number }> {
  const get = useCityStore.getState;
  const until = (ok: () => boolean, ms: number) =>
    new Promise<void>((resolve) => {
      if (ok() || signal?.aborted) return resolve();
      const end = () => {
        window.clearTimeout(timer);
        off();
        signal?.removeEventListener('abort', end);
        resolve();
      };
      const timer = window.setTimeout(end, ms);
      const off = useCityStore.subscribe(() => ok() && end());
      signal?.addEventListener('abort', end);
    });
  if (!get().me) {
    locateMe();
    await until(() => get().me !== null || get().meStatus === 'off', ASK_MS);
    if (get().me) await until(() => !get().me || get().me!.accuracy <= GOOD_M, BETTER_MS);
  }
  const me = get().me;
  if (me) return me;
  const state = await navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state, () => undefined);
  throw new Error(
    state === 'denied'
      ? 'Location is blocked for this site in the browser. Ask the user to allow location in the browser settings for this site, then ask again.'
      : state === 'prompt'
        ? 'The browser is asking the user to allow location and they have not allowed it yet. Ask them to tap Allow, then ask again.'
        : 'The device could not find its location. Ask the user to turn location on, or try outdoors, then ask again.',
  );
}

export function stopLocating() {
  if (watch !== undefined) navigator.geolocation.clearWatch(watch);
  watch = undefined;
  useCityStore.getState().setMe(null, 'off');
}
