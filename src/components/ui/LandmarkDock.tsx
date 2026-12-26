import { useEffect, useRef } from 'react';
import { CATEGORIES } from '../../data/categories';
import { LANDMARKS } from '../../data/landmarks';
import { CloseIcon } from './icons';
import { selectSlotTaken, useCityStore } from '../../store/useCityStore';
import { scrollBehavior } from '../../utils/scroll';

/** Bottom dock: one slim quick-jump row of the landmarks (narrowed by the category picked in the About section). */
export function LandmarkDock() {
  const isExploring = useCityStore((s) => s.isExploring);
  const slotTaken = useCityStore(selectSlotTaken);
  // On phones a card takes the strip's place, so the two don't stack up over the map.
  const hasCard = useCityStore((s) => (s.busesOn && s.busSheet) || s.discoverOpen || s.place !== null || s.pickedBuilding !== null);
  const night = useCityStore((s) => s.timeOfDay === 'night');
  // Street level has its own caption and, on touch screens, the walking stick where the strip would be.
  const street = useCityStore((s) => s.street);
  // On desktop the trip plan takes the left side: the strip starts after it.
  const trip = useCityStore((s) => s.tripOpen);
  const selectedId = useCityStore((s) => s.selectedLandmarkId);
  const hoveredId = useCityStore((s) => s.hoveredLandmarkId);
  const filter = useCityStore((s) => s.categoryFilter);
  const setFilter = useCityStore((s) => s.setCategoryFilter);
  const select = useCityStore((s) => s.selectLandmark);
  const setHovered = useCityStore((s) => s.setHoveredLandmark);
  const rowRef = useRef<HTMLDivElement>(null);

  const visible = LANDMARKS.filter((l) => filter === 'all' || l.category === filter);


  useEffect(() => {
    const centre = () => {
      const row = rowRef.current;
      const item = selectedId ? row?.querySelector<HTMLElement>(`[data-id="${selectedId}"]`) : null;
      if (!row || !item) return;
      // Only the strip scrolls: scrollIntoView also scrolled the page's own boxes sideways (the whole app moved 45 px).
      const left = row.scrollLeft + item.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - item.offsetWidth) / 2;
      row.scrollTo({ left: Math.max(0, left), behavior: scrollBehavior() });
    };
    centre();
    // The strip narrows beside a card or the trip plan over 700 ms: centre again once it has.
    const t = window.setTimeout(centre, 750);
    return () => window.clearTimeout(t);
  }, [selectedId, slotTaken, trip]);

  return (
    <nav
      aria-label="Landmarks"
      inert={!isExploring}
      className={`pointer-events-none absolute inset-x-0 bottom-6 z-[6] flex justify-center px-3 transition-all duration-700 ease-[var(--ease-out-soft)] sm:bottom-7 sm:px-4 ${
        // Beside a card the guide's round button sits at the slot's edge: the strip ends before it.
        slotTaken ? 'max-md:translate-y-6 max-md:opacity-0 md:pr-[calc(var(--slot-clear)+72px)]' : 'md:pr-[96px]'
      } ${trip ? 'md:pl-[480px]' : ''} ${isExploring ? 'opacity-100' : 'translate-y-5 opacity-0'} ${hasCard ? 'max-md:invisible' : ''} ${street ? 'invisible opacity-0' : ''}`}
    >
      <div className={`glass-nav ${night ? 'glass-nav-night' : ''} max-w-full rounded-[16px] p-1 ${isExploring ? 'pointer-events-auto' : ''}`}>
        <div ref={rowRef} className="no-scrollbar flex snap-x gap-0.5 overflow-x-auto">
          {filter !== 'all' && (
            <button
              type="button"
              onClick={() => setFilter('all')}
              aria-label={`Showing ${CATEGORIES[filter].label}. Show all landmarks`}
              className="flex h-11 flex-none items-center gap-1.5 rounded-[12px] bg-(--glass-thumb) px-3 text-[13px] font-semibold whitespace-nowrap text-(--glass-thumb-ink)"
            >
              {CATEGORIES[filter].label}
              <CloseIcon className="h-3 w-3" />
            </button>
          )}
          {visible.map((l) => {
            const active = l.id === selectedId;
            const hovered = l.id === hoveredId && !active;
            return (
              <button
                key={l.id}
                type="button"
                data-id={l.id}
                onClick={() => select(l.id)}
                onMouseEnter={() => setHovered(l.id)}
                onMouseLeave={() => setHovered(null)}
                aria-current={active ? 'true' : undefined}
                className={`flex h-11 flex-none snap-start items-center gap-2 rounded-[12px] px-3 text-[13px] font-semibold whitespace-nowrap transition-colors duration-200 ${
                  active ? 'bg-(--glass-thumb) text-(--glass-thumb-ink) shadow-[0_1px_3px_rgba(11,31,51,0.18)]' : hovered ? 'bg-(--glass-hover) text-ink' : 'text-ink/80 hover:bg-(--glass-hover) hover:text-ink'
                }`}
              >
                <i className="h-2 w-2 rounded-full" style={{ background: CATEGORIES[l.category].color }} />
                {l.shortName}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
