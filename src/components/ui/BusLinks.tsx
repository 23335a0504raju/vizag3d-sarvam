import { useEffect, useState } from 'react';
import { loadBuses } from '../../services/buses';
import { routeFromKey, routeKey, stopFromKey, stopKey } from '../../services/busLinks';
import { useCityStore } from '../../store/useCityStore';

/**
 * Keeps the address in step with the bus panel (`?buses&route=CODE&stop=NAME`), and opens what a shared link names.
 * Renders nothing.
 */
export function BusLinks() {
  // A shared link opens at once; otherwise the timetable waits for the map, which needs the connection first. Fixed at
  // the start, so a link opens only once.
  const [linked] = useState(() => /[?&](route|stop)=/.test(window.location.search));
  const start = useCityStore((s) => linked || s.isSceneReady);
  const retry = useCityStore((s) => s.retry);

  useEffect(() => {
    if (!start) return;
    let live = true;
    let opened = false;
    const params = new URLSearchParams(window.location.search);
    const wantRoute = params.get('route');
    const wantStop = params.get('stop');

    const write = (schedule: Awaited<ReturnType<typeof loadBuses>>) => {
      const s = useCityStore.getState();
      const url = new URL(window.location.href);
      const set = (key: string, value: string | null) => (value === null ? url.searchParams.delete(key) : url.searchParams.set(key, value));
      set('buses', s.busesOn ? '' : null);
      set('route', s.busesOn && s.busRoute !== null ? routeKey(schedule, s.busRoute) : null);
      set('stop', s.busesOn && s.busStop !== null ? stopKey(schedule, s.busStop) : null);
      const next = url.pathname + url.search.replace(/([?&][^=&]+)=(?=&|$)/g, '$1') + url.hash;
      if (next !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState(null, '', next);
    };

    let off = () => {};
    void loadBuses().then((schedule) => {
      if (!live) return;
      const state = useCityStore.getState();
      const route = wantRoute === null ? undefined : routeFromKey(schedule, wantRoute);
      const stop = wantStop === null ? undefined : stopFromKey(schedule, wantStop);
      if (route !== undefined) state.selectBusRoute(route);
      if (stop !== undefined) {
        const p = schedule.places()[stop];
        state.selectBusStop(stop, route === undefined ? { lon: p.lon, lat: p.lat } : undefined);
      }
      opened = true;
      write(schedule);
      off = useCityStore.subscribe(() => opened && write(schedule));
    }, () => undefined); // The bus panel says so and offers another try, which runs this again.
    return () => {
      live = false;
      off();
    };
  }, [start, retry]);

  return null;
}
