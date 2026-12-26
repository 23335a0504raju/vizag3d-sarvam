import { useEffect, useRef, useState } from 'react';
import { loadLocalPlaces, type LocalPlaces } from '../../services/localPlaces';
import type { Place } from '../../services/types';
import { selectSlotTaken, useCityStore } from '../../store/useCityStore';
import { usePanelFocus } from '../../hooks/usePanelFocus';
import { CloseIcon } from './icons';
import { LoadError } from './LoadError';

/** The 3D study area (west, south, east, north); Discover lists places inside it only. */
const BOX = [83.15, 17.6, 83.46, 17.94] as const;
const CITY = { lon: 83.3, lat: 17.72 };

/** What to look for: each chip is a set of the place kinds in the OpenStreetMap place index. */
const GROUPS: { id: string; label: string; kinds: string[] }[] = [
  { id: 'sea', label: 'Beaches & sea', kinds: ['Beach', 'Bay', 'Marina', 'Lighthouse', 'Ferry terminal'] },
  { id: 'green', label: 'Parks & hills', kinds: ['Park', 'Garden', 'Hill', 'Viewpoint', 'Nature reserve', 'Zoo', 'Golf course'] },
  { id: 'faith', label: 'Temples & worship', kinds: ['Place of worship'] },
  { id: 'culture', label: 'Museums & history', kinds: ['Museum', 'Monument', 'Memorial', 'Historic site', 'Attraction', 'Aquarium', 'Water park', 'Library', 'Theatre'] },
  { id: 'shop', label: 'Markets & malls', kinds: ['Market', 'Mall', 'Cinema', 'Supermarket', 'Department store'] },
  { id: 'food', label: 'Food & cafés', kinds: ['Restaurant', 'Cafe', 'Food court', 'Fast food', 'Bakery', 'Sweet shop', 'Ice cream'] },
  { id: 'money', label: 'Banks, ATMs & fuel', kinds: ['Bank', 'ATM', 'Petrol pump', 'Money exchange', 'Post office'] },
  { id: 'learn', label: 'Colleges', kinds: ['College', 'University'] },
  { id: 'move', label: 'Stations & airport', kinds: ['Railway station', 'Bus station', 'Airport', 'Terminal'] },
  { id: 'care', label: 'Hospitals & pharmacies', kinds: ['Hospital', 'Clinic', 'Pharmacy', 'Dentist'] },
  { id: 'sport', label: 'Sport', kinds: ['Stadium', 'Sports centre'] },
];
const EVERYDAY = new Set(['food', 'money', 'care']);
/** "Surprise me" draws from places worth a visit, not from every school and clinic. */
const SURPRISE = GROUPS.filter((g) => ['sea', 'green', 'faith', 'culture', 'shop', 'sport'].includes(g.id)).flatMap((g) => g.kinds).filter((k) => k !== 'Supermarket' && k !== 'Department store');

const km = (m: number) => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 9950 ? 1 : 0)} km`);

/**
 * Discover: what is around where the camera is looking, filtered by kind, or a random worthwhile place. Everything
 * comes from the bundled OpenStreetMap place index (services/localPlaces.ts), so the places and distances are real;
 * the list is only as complete as OpenStreetMap is.
 */
export function DiscoverPanel() {
  const open = useCityStore((s) => s.discoverOpen);
  const isExploring = useCityStore((s) => s.isExploring);
  const centre = useCityStore((s) => s.viewCentre) ?? CITY;
  const [index, setIndex] = useState<LocalPlaces>();
  const [group, setGroup] = useState<string>('all');
  const [failed, setFailed] = useState(false);
  const retry = useCityStore((s) => s.retry);

  useEffect(() => {
    if (!open || index) return;
    setFailed(false);
    loadLocalPlaces().then(setIndex, () => setFailed(true));
  }, [open, index, retry]);
  const panelRef = useRef<HTMLElement>(null);
  usePanelFocus(panelRef, open && isExploring);
  // The card or bus sheet on the right: beside this panel on a wide screen, instead of it on a phone.
  const slotTaken = useCityStore(selectSlotTaken);

  if (!open || !isExploring) return null;
  // "All" is places worth going to: the everyday ones (food, banks, fuel, health) have chips of their own.
  const kinds = group === 'all' ? GROUPS.filter((g) => !EVERYDAY.has(g.id)).flatMap((g) => g.kinds).filter((k) => !['Place of worship', 'Supermarket', 'Department store'].includes(k)) : GROUPS.find((g) => g.id === group)!.kinds;
  const list = index ? index.nearby(kinds, centre, BOX, 8) : [];
  const go = (p: Place) => useCityStore.getState().showPlace(p);
  const surprise = () => {
    if (!index) return;
    const pool = index.nearby(SURPRISE, CITY, BOX, 10_000);
    if (pool.length) go(pool[Math.floor(Math.random() * pool.length)]);
  };

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      data-panel
      aria-label="Discover places"
      className={`glass thin-scrollbar pointer-events-auto absolute right-[72px] bottom-[104px] left-2.5 z-[9] max-h-[56svh] overflow-y-auto rounded-[20px] p-4 outline-none md:top-1/2 md:bottom-auto md:left-auto md:max-h-[70svh] md:w-[320px] md:-translate-y-1/2 ${
        slotTaken ? 'max-md:hidden md:right-[calc(var(--slot-clear)+64px)]' : 'md:right-[88px]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="mr-auto font-display text-xl">Discover</h2>
        <button type="button" onClick={surprise} disabled={!index} className="rounded-full bg-ink max-md:min-h-10 px-3.5 py-1.5 text-[12.5px] font-semibold text-paper disabled:opacity-40">
          Surprise me
        </button>
        <button type="button" onClick={() => useCityStore.getState().toggleDiscover()} aria-label="Close Discover" className="max-md:tap relative grid h-7 w-7 flex-none place-items-center rounded-full text-ink/65 hover:bg-ink/[0.06] hover:text-ink">
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {[{ id: 'all', label: 'Anything' }, ...GROUPS].map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => setGroup(g.id)}
            aria-pressed={group === g.id}
            className={`rounded-full max-md:min-h-10 px-2.5 py-1 text-[12px] transition-colors ${group === g.id ? 'bg-primary/15 font-semibold text-primary-deep' : 'bg-ink/[0.05] text-ink/70 hover:bg-ink/[0.09]'}`}
          >
            {g.label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-[11px] tracking-wider text-ink/65 uppercase">Nearest to where you are looking</p>
      <ul className="mt-1">
        {list.map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => go(p)} className="flex w-full items-baseline justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-ink/[0.05]">
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-medium">{p.name}</span>
                <span className="block truncate text-[12px] text-ink/65">{p.label}</span>
              </span>
              <span className="shrink-0 font-mono text-[12px] text-ink/65 tabular-nums">{km(p.distance ?? 0)}</span>
            </button>
          </li>
        ))}
        {index && !list.length && <li className="px-2 py-3 text-[13px] text-ink/65">Nothing of that kind is mapped in the 3D area.</li>}
        {!index && <li className="px-2 py-3 text-[13px] text-ink/65">{failed ? <LoadError>The place list could not be loaded.</LoadError> : 'Loading places…'}</li>}
      </ul>
      <p className="mt-2 text-[10.5px] leading-snug text-ink/65">Places and distances from OpenStreetMap; the list is only as complete as the map.</p>
    </aside>
  );
}
