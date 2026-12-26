import { useEffect, useRef, useState } from 'react';
import { loadLocalPlaces, type LocalPlaces } from '../../services/localPlaces';
import type { Place } from '../../services/types';
import { selectSlotTaken, useCityStore } from '../../store/useCityStore';
import { usePanelFocus } from '../../hooks/usePanelFocus';
import { CloseIcon } from './icons';
import { LoadError } from './LoadError';
import { SheetGrip3, useIsPhone, type Sheet3 } from './PhoneSheet';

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
  // On a phone Discover is a bottom sheet (peek: the chips and the nearest place; half and full: the list). A place
  // picked from it takes the bottom while its card is up; closing that card brings Discover back.
  const phone = useIsPhone();
  const [size, setSize] = useState<Sheet3>('peek');
  useEffect(() => {
    if (open) setSize('peek');
  }, [open]);
  const placeUp = useCityStore((s) => s.place !== null || s.pickedBuilding !== null);
  const peek = phone && size === 'peek';
  // The picked chip stays in view in the sideways row. The row alone scrolls: scrollIntoView moved the whole app.
  const chipsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = chipsRef.current;
    const chip = row?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (row && chip && row.scrollWidth > row.clientWidth) row.scrollTo({ left: Math.max(0, chip.offsetLeft - row.clientWidth / 2 + chip.offsetWidth / 2), behavior: 'smooth' });
  }, [group]);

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
      data-size={size}
      className={`glass thin-scrollbar pointer-events-auto absolute right-[64px] bottom-9 left-2.5 z-[9] overflow-y-auto rounded-[20px] p-4 outline-none max-md:px-3.5 max-md:pt-5 max-md:pb-2.5 md:top-1/2 md:bottom-auto md:left-auto md:max-h-[70svh] md:w-[320px] md:-translate-y-1/2 ${
        phone ? (size === 'full' ? 'h-[80svh]' : size === 'half' ? 'h-[52svh]' : 'overflow-hidden') : ''
      } ${slotTaken || placeUp ? 'max-md:hidden' : ''} ${slotTaken ? 'md:right-[calc(var(--slot-clear)+64px)]' : 'md:right-[88px]'}`}
    >
      {phone && <SheetGrip3 size={size} onSize={setSize} />}
      <div className="flex items-center justify-between gap-2">
        <h2 className="mr-auto font-display text-xl max-md:text-[19px]">Discover</h2>
        <button type="button" onClick={surprise} disabled={!index} className="rounded-full bg-ink max-md:min-h-10 px-3.5 py-1.5 text-[12.5px] font-semibold text-paper disabled:opacity-40">
          Surprise me
        </button>
        <button type="button" onClick={() => useCityStore.getState().toggleDiscover()} aria-label="Close Discover" className="max-md:tap relative grid h-7 w-7 flex-none place-items-center rounded-full text-ink/65 hover:bg-ink/[0.06] hover:text-ink">
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      {/* One row that scrolls sideways on a phone (wrapped, the chips took six rows); wrapped on a wider screen. */}
      <div ref={chipsRef} className="relative mt-3 flex gap-1.5 max-md:-mx-3.5 max-md:mt-2 max-md:overflow-x-auto max-md:px-3.5 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden md:flex-wrap">
        {[{ id: 'all', label: 'Anything' }, ...GROUPS].map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => setGroup(g.id)}
            aria-pressed={group === g.id}
            className={`flex-none rounded-full whitespace-nowrap max-md:min-h-9 px-2.5 py-1 text-[12px] transition-colors ${group === g.id ? 'bg-primary/15 font-semibold text-primary-deep' : 'bg-ink/[0.05] text-ink/70 hover:bg-ink/[0.09]'}`}
          >
            {g.label}
          </button>
        ))}
      </div>
      <p className={`mt-3 text-[11px] tracking-wider text-ink/65 uppercase max-md:mt-2 ${peek ? 'hidden' : ''}`}>Nearest to where you are looking</p>
      <ul className="mt-1">
        {(peek ? list.slice(0, 1) : list).map((p) => (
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
        {peek && list.length > 1 && (
          <li>
            <button type="button" onClick={() => setSize('half')} className="w-full px-2 pt-0.5 pb-1 text-left text-[12.5px] font-semibold text-primary">
              {list.length - 1} more nearby · show ↑
            </button>
          </li>
        )}
        {index && !list.length && <li className="px-2 py-3 text-[13px] text-ink/65">Nothing of that kind is mapped in the 3D area.</li>}
        {!index && <li className="px-2 py-3 text-[13px] text-ink/65">{failed ? <LoadError>The place list could not be loaded.</LoadError> : 'Loading places…'}</li>}
      </ul>
      <p className={`mt-2 text-[10.5px] leading-snug text-ink/65 ${peek ? 'hidden' : ''}`}>Places and distances from OpenStreetMap; the list is only as complete as the map.</p>
    </aside>
  );
}
