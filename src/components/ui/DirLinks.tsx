import { useEffect, useState } from 'react';
import { resolveEnd } from '../../services/dirEnds';
import { useCityStore, type DirEnd, type DirMode } from '../../store/useCityStore';

const MODES: DirMode[] = ['bus', 'walk', 'cycle', 'drive'];

/** "Kancharapalem~83.26110,17.73530": the name a person reads, and where it is, so the link opens the same place. */
const endKey = (e: DirEnd) => `${e.name}~${e.location.lon.toFixed(5)},${e.location.lat.toFixed(5)}`;

/** The end a link names: found again by its name (a stop or landmark, for the bus list), else the place at its point. */
async function endFromKey(key: string): Promise<DirEnd | null> {
  const m = key.match(/^(.*)~(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
  const name = (m ? m[1] : key).trim();
  if (!name) return null;
  const at = m ? { lon: Number(m[2]), lat: Number(m[3]) } : undefined;
  const found = await resolveEnd(name).catch(() => null);
  if (found && (!at || Math.hypot((found.location.lon - at.lon) * 106, (found.location.lat - at.lat) * 111) < 0.3)) return found;
  return at ? { name, location: at, kind: 'place' } : (found ?? null);
}

/**
 * Keeps the address in step with the directions panel (`?from=A~lon,lat&to=B~lon,lat&by=walk`), and opens what a
 * shared link names. "My location" is never written: a link must not carry where you are.
 * Renders nothing.
 */
export function DirLinks() {
  // A shared link opens at once, before the map; otherwise wait for it. Fixed at the start, so a link opens only once:
  // opened again when the map was ready, it wiped the bus just drawn.
  const [linked] = useState(() => /[?&](from|to)=/.test(window.location.search));
  const start = useCityStore((s) => linked || s.isSceneReady);
  useEffect(() => {
    if (!start) return;
    let live = true;
    let opened = false;
    const params = new URLSearchParams(window.location.search);
    const wantFrom = params.get('from');
    const wantTo = params.get('to');
    const by = params.get('by') as DirMode | null;

    const write = () => {
      const d = useCityStore.getState().directions;
      const url = new URL(window.location.href);
      const set = (key: string, value: string | null) => (value === null ? url.searchParams.delete(key) : url.searchParams.set(key, value));
      const shareable = (e: DirEnd | null) => (d.open && e && e.kind !== 'your location' ? endKey(e) : null);
      set('from', shareable(d.from));
      set('to', shareable(d.to));
      set('by', d.open && (d.from || d.to) && d.mode !== 'bus' ? d.mode : null);
      const next = url.pathname + url.search.replace(/([?&][^=&]+)=(?=&|$)/g, '$1') + url.hash;
      if (next !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState(null, '', next);
    };

    void (async () => {
      if (wantFrom !== null || wantTo !== null) {
        const [from, to] = await Promise.all([wantFrom ? endFromKey(wantFrom) : null, wantTo ? endFromKey(wantTo) : null]);
        if (!live) return;
        useCityStore.getState().openDirections({ from, to, mode: by && MODES.includes(by) ? by : 'bus' });
      }
      opened = true;
      write();
    })();
    const off = useCityStore.subscribe((s, prev) => opened && s.directions !== prev.directions && write());
    return () => {
      live = false;
      off();
    };
  }, [start]);
  return null;
}
