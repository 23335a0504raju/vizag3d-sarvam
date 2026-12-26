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

export function stopLocating() {
  if (watch !== undefined) navigator.geolocation.clearWatch(watch);
  watch = undefined;
  useCityStore.getState().setMe(null, 'off');
}
