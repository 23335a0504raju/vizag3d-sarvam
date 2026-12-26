import { useEffect, useState } from 'react';
import { loadLiveRoutes, type LiveRoutes } from '../../services/liveBuses';

/**
 * The numbers on the buses (findmybus / OSM wiki table, 56 of the 221 timetable routes), once loaded. The timetable's
 * own osmRef is a path guess with 15 numbers, 9 of them wrong (A016 is 12V, not 12D), so panels use this instead.
 */
export function useRouteNumbers(): LiveRoutes | undefined {
  const [routes, setRoutes] = useState<LiveRoutes>();
  useEffect(() => {
    loadLiveRoutes().then(setRoutes, () => undefined);
  }, []);
  return routes;
}

/** What to call a timetable route: the number on the bus where known, else APSRTC's code (never a guessed number). */
export const routeLabel = (numbers: LiveRoutes | undefined, r: { code: string; name: string }) => numbers?.numberFor(r.code, r.name) || r.code;

/** Whether a typed query is one of a route's public numbers ("28K" matches "68K/28K"). */
export const numberMatches = (number: string, query: string) => {
  const q = query.trim().toLowerCase().replace(/\s+/g, '');
  return !!q && number.toLowerCase().split('/').includes(q);
};
