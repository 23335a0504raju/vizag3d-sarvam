import { useEffect, useState } from 'react';
import { elevation } from '../../services/registry';
import { useCityStore, type DirEnd } from '../../store/useCityStore';
import type { LonLat } from '../../types';
import { DirectionsIcon } from './icons';

/**
 * A landmark's or a searched place's way into the directions panel (DirectionsPanel.tsx): to it, or from it. The card
 * closes so the panel and the two pins have the room, as a street map swaps a place's card for its directions.
 */
export function DirectionsButtons({ end, onOpen }: { end: DirEnd; onOpen?: () => void }) {
  const go = (which: 'from' | 'to') => {
    onOpen?.();
    const d = useCityStore.getState().directions;
    // The other end stays only if it is another place (asking "to here" twice keeps the start typed before).
    const other = which === 'to' ? d.from : d.to;
    const keep = other && other.name !== end.name ? other : null;
    useCityStore.getState().openDirections(which === 'to' ? { to: end, from: keep } : { from: end, to: keep });
  };
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={() => go('to')} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-[12.5px] font-bold text-white hover:bg-primary/90 max-md:h-10">
        <DirectionsIcon className="h-4 w-4" /> Directions
      </button>
      <button type="button" onClick={() => go('from')} className="inline-flex h-9 items-center rounded-full bg-ink/[0.06] px-3.5 text-[12.5px] font-semibold hover:bg-ink/[0.1] max-md:h-10">
        Start here
      </button>
    </div>
  );
}

/** "≈ 172 m above sea level", from the open Copernicus terrain grid. */
export function useElevation(p: LonLat | undefined): number | undefined {
  const [value, setValue] = useState<number | undefined>();
  useEffect(() => {
    let alive = true;
    setValue(undefined);
    if (p) void elevation.elevation([p]).then(([h]) => alive && setValue(h)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [p?.lon, p?.lat]);
  return value;
}
