import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CATEGORIES } from '../../data/categories';
import { getLandmark, LANDMARKS } from '../../data/landmarks';
import { distanceMetres, formatDistance, formatLonLat } from '../../geo/distance';
import { useCityStore } from '../../store/useCityStore';
import { usePanelFocus } from '../../hooks/usePanelFocus';
import type { Landmark } from '../../types';
import { DirectionsButtons, useElevation } from './Directions';
import { ArrowIcon, CloseIcon, PinIcon } from './icons';
import { Narrator } from './Narrator';
import { Photo } from './Photo';
import { SheetGrip3, useIsPhone, type Sheet3 } from './PhoneSheet';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'story', label: 'Story' },
  { id: 'directions', label: 'Directions' },
  { id: 'sources', label: 'Sources' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/**
 * Landmark card: photo, name and one line, then tabs so only one thing is shown at a time:
 * Overview (key numbers and nearby), Story (history, culture, facts), Directions, Sources (with coordinates).
 */
export function LandmarkDrawer() {
  const selectedId = useCityStore((s) => s.selectedLandmarkId);
  // Hidden, not closed, while the guide has the slot.
  const open = useCityStore((s) => s.isDrawerOpen && !s.guideOpen);
  const closeDrawer = useCityStore((s) => s.closeDrawer);
  const select = useCityStore((s) => s.selectLandmark);
  const stepLandmark = useCityStore((s) => s.stepLandmark);

  // Keep the last landmark rendered while the panel animates closed.
  const lastLandmark = useRef<Landmark | undefined>(undefined);
  const current = getLandmark(selectedId);
  if (current) lastLandmark.current = current;
  const landmark = current ?? lastLandmark.current;

  const scrollRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>('overview');
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    setTab('overview');
  }, [selectedId]);
  const phone = useIsPhone();
  const [size, setSize] = useState<Sheet3>('peek');
  useEffect(() => {
    if (!open) setSize('peek');
  }, [open]);
  const peek = phone && size === 'peek';
  const panelRef = useRef<HTMLElement>(null);
  usePanelFocus(panelRef, open);
  const pick = (t: Tab) => {
    if (size === 'peek') setSize('half');
    setTab(t);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!useCityStore.getState().isDrawerOpen) return;
      // Arrow keys inside a field, a list or the tabs move there, not to the next landmark.
      if ((e.target as HTMLElement | null)?.closest?.('input, select, [role=tablist], [role=radiogroup]')) return;
      if (e.key === 'ArrowRight') stepLandmark(1);
      if (e.key === 'ArrowLeft') stepLandmark(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepLandmark]);

  const category = landmark ? CATEGORIES[landmark.category] : undefined;
  const index = landmark ? LANDMARKS.indexOf(landmark) : -1;
  const photo = landmark?.image;
  const elevationM = useElevation(landmark?.location);

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      data-panel
      aria-label="Landmark details"
      aria-hidden={!open}
      inert={!open}
      data-sheet={size}
      className={`group/sheet glass-dark outline-none absolute inset-x-2 bottom-2 z-20 flex ${phone ? (size === 'full' ? 'h-[80svh]' : size === 'half' ? 'h-[52svh]' : '') : ''} flex-col overflow-hidden rounded-[28px] transition-all duration-700 ease-[var(--ease-out-soft)] md:inset-x-auto md:top-[90px] md:right-5 md:bottom-5 md:h-auto md:w-(--sheet-w) md:rounded-[32px] ${
        open ? 'translate-x-0 translate-y-0 opacity-100' : 'pointer-events-none translate-y-20 opacity-0 md:translate-x-16 md:translate-y-0'
      }`}
    >
      {landmark && category && (
        <>
          <div className="relative mx-2 mt-2 h-[120px] max-md:mt-[18px] max-md:group-data-[sheet=half]/sheet:h-[88px] flex-none overflow-hidden rounded-[24px] bg-paper-2 shadow-[inset_0_0_0_1px_rgba(11,31,51,0.09)] max-md:group-data-[sheet=peek]/sheet:hidden md:h-[200px]">
            {photo ? (
              <Photo
                fallback={<p className="grid h-full place-items-center px-8 text-center text-[13px] font-medium text-ink/65">The photo could not be loaded.</p>}
                key={photo.src}
                src={photo.src}
                alt={photo.caption}
                referrerPolicy="no-referrer"
                className="h-full w-full scale-105 animate-[photo-in_6s_ease-out_forwards] object-cover"
              />
            ) : (
              <div
                className="grid h-full w-full place-items-center px-8 text-center text-[13px] font-medium text-ink/65"
                style={{ background: `radial-gradient(80% 80% at 30% 20%, ${category.color}33, transparent), var(--color-paper-2)` }}
              >
                No freely licensed photograph of this place was found.
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent from-55% to-black/35" />
            <span className="glass-edge absolute top-3 left-3 inline-flex h-7 items-center gap-2 rounded-full bg-card/90 text-ink px-3 text-[11.5px] font-bold backdrop-blur-xl">
              <i className="h-[7px] w-[7px] rounded-full" style={{ background: category.color }} />
              {category.one}
            </span>
            {photo && (
              <a
                href={photo.page}
                target="_blank"
                rel="noopener noreferrer"
                className="absolute right-3 bottom-2.5 left-3.5 truncate text-[10.5px] font-medium text-white/90 [text-shadow:0_1px_3px_rgba(0,0,0,0.6)] hover:underline"
              >
                Photo: {photo.author} · {photo.license} · Wikimedia Commons
              </a>
            )}
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close and return to the city"
              className="max-md:tap glass-edge absolute top-3 right-3 grid h-8 w-8 place-items-center rounded-full bg-card/90 text-ink backdrop-blur-xl transition-all duration-300 hover:scale-110 hover:bg-card"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-none px-6 pt-4 max-md:group-data-[sheet=peek]/sheet:px-5 max-md:group-data-[sheet=peek]/sheet:pt-5 max-md:group-data-[sheet=peek]/sheet:pb-3">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-[26px] max-md:text-[22px] max-md:group-data-[sheet=peek]/sheet:text-[19px] leading-[1.1] font-medium tracking-[-0.02em] text-balance">{landmark.name}</h2>
              <span className="flex-none font-mono text-[11px] text-ink/65 tabular-nums max-md:group-data-[sheet=peek]/sheet:hidden">
                {String(index + 1).padStart(2, '0')}/{LANDMARKS.length}
              </span>
              {/* On a phone the compact sheet has no photo, so its close button sits here. */}
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close and return to the city"
                className="tap relative grid h-8 w-8 flex-none place-items-center self-start rounded-full bg-ink/[0.06] text-ink md:hidden group-data-[sheet=half]/sheet:hidden group-data-[sheet=full]/sheet:hidden"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[13px] text-ink/65">
              <PinIcon className="h-3.5 w-3.5 flex-none text-primary" />
              <span className="truncate">{landmark.area}</span>
            </div>
            {peek && (
              <button type="button" onClick={() => setSize('half')} className="mt-1.5 block w-full text-left">
                <span className="line-clamp-1 text-[13.5px] font-semibold text-ink/80">{landmark.tagline}</span>
                <span className="mt-0.5 block text-right text-[12px] font-semibold text-primary">Photo, story, directions · show ↑</span>
              </button>
            )}
            <div className="max-md:group-data-[sheet=peek]/sheet:hidden">
              <Narrator landmark={landmark} active={open} />
            </div>
            <div role="tablist" aria-label="Landmark details" className="max-md:group-data-[sheet=peek]/sheet:hidden mt-3.5 mb-1 grid grid-cols-4 gap-0.5 rounded-[12px] bg-ink/[0.05] p-[3px]">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  data-tab={t.id}
                  aria-selected={tab === t.id}
                  tabIndex={tab === t.id ? 0 : -1}
                  onClick={() => pick(t.id)}
                  onKeyDown={(e) => {
                    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                    if (!step) return;
                    const next = TABS[(TABS.indexOf(t) + step + TABS.length) % TABS.length].id;
                    pick(next);
                    e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-tab=${next}]`)?.focus();
                  }}
                  className={`h-[30px] max-md:h-10 rounded-[9px] text-[12.5px] font-semibold transition-all duration-200 ${
                    tab === t.id ? 'bg-card text-ink shadow-[0_1px_3px_rgba(11,31,51,0.16)]' : 'text-ink/65 hover:text-ink'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div ref={scrollRef} className={`thin-scrollbar min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-5 ${peek ? 'hidden' : ''}`}>
            <div key={`${landmark.id}-${tab}`} className="stagger">
              {tab === 'overview' && (
                <>
                  <p className="text-[16px] leading-snug font-semibold text-ink/80">{landmark.tagline}</p>
                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3" style={{ animationDelay: '40ms' }}>
                    {[
                      { label: 'Experience', value: landmark.experience },
                      ...landmark.glance,
                    ]
                      .filter((m): m is { label: string; value: string } => m.value !== null)
                      .slice(0, 4)
                      .map((m) => (
                        <div key={m.label} className="border-t border-ink/10 pt-2">
                          <dt className="text-[11px] font-semibold tracking-[0.02em] text-ink/65 uppercase">{m.label}</dt>
                          <dd className="mt-0.5 text-[14px] leading-snug font-semibold">{m.value}</dd>
                        </div>
                      ))}
                  </dl>
                  {landmark.near.length > 0 && (
                    <Section title="Nearby" delay={80}>
                      <div className="flex flex-wrap gap-1.5">
                        {landmark.near.slice(0, 4).map((id) => {
                          const n = getLandmark(id);
                          if (!n) return null;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => select(id)}
                              className="tile inline-flex h-[30px] max-md:h-10 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold transition-colors hover:bg-ink/[0.08]"
                            >
                              <i className="h-[6px] w-[6px] rounded-full" style={{ background: CATEGORIES[n.category].color }} />
                              {n.shortName}
                              <span className="font-mono text-[10.5px] font-medium text-ink/65 tabular-nums">
                                {formatDistance(distanceMetres(landmark.location, n.location))}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </Section>
                  )}
                  <button
                    type="button"
                    onClick={() => pick('story')}
                    className="mt-5 inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline"
                    style={{ animationDelay: '120ms' }}
                  >
                    Read its story <ArrowIcon className="h-3.5 w-3.5" />
                  </button>
                </>
              )}

              {tab === 'story' && (
                <>
                  <p className="text-[14.5px] leading-relaxed text-ink/80">{landmark.history}</p>
                  <p className="mt-3 text-[14.5px] leading-relaxed text-ink/80" style={{ animationDelay: '40ms' }}>
                    {landmark.culture}
                  </p>
                  <Section title="Did you know" delay={80}>
                    <ul className="space-y-2">
                      {landmark.facts.map((f) => (
                        <li key={f} className="relative pl-4 text-[13.5px] leading-normal text-ink/75 before:absolute before:top-[8px] before:left-0 before:h-1.5 before:w-1.5 before:rounded-full before:bg-primary">
                          {f}
                        </li>
                      ))}
                    </ul>
                  </Section>
                </>
              )}

              {tab === 'directions' && (
                <div className="space-y-2.5">
                  <p className="text-[13px] leading-snug text-ink/75">By city bus door to door, on foot, by cycle or by road, with {landmark.shortName} and your start pinned on the map.</p>
                  <DirectionsButtons end={{ name: landmark.name, location: landmark.location, kind: 'landmark', landmark: landmark.id }} onOpen={() => useCityStore.getState().closeDrawer()} />
                </div>
              )}

              {tab === 'sources' && (
                <>
                  <a
                    href={landmark.locationSource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Coordinates from ${landmark.locationSource.label}`}
                    className="font-mono text-[12px] text-ink/65 tabular-nums hover:text-primary hover:underline"
                  >
                    {formatLonLat(landmark.location)}
                  </a>
                  {elevationM !== undefined && (
                    <p className="mt-0.5 text-[12px] text-ink/65">Height ≈{Math.round(elevationM)} m: Copernicus GLO-30 surface model.</p>
                  )}
                  {landmark.locationNote && <p className="mt-1 text-[12px] leading-snug text-ink/65">{landmark.locationNote}</p>}
                  {landmark.best === null && (
                    <p className="mt-1 text-[12px] leading-snug text-ink/65">Best time to visit: no authoritative source found, so none is given.</p>
                  )}
                  <ul className="mt-4 space-y-1.5 text-[12.5px] leading-snug" style={{ animationDelay: '40ms' }}>
                    {[landmark.locationSource, ...landmark.sources].map((source) => (
                      <li key={source.url}>
                        <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                          {source.label}
                        </a>
                        <span className="text-ink/65"> · checked {source.accessed}</span>
                      </li>
                    ))}
                    {photo && (
                      <li>
                        <a href={photo.page} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                          Photo: “{photo.caption}”
                        </a>
                        <span className="text-ink/65">
                          {' '}
                          by {photo.author},{' '}
                          <a href={photo.licenseUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                            {photo.license}
                          </a>
                        </span>
                      </li>
                    )}
                  </ul>
                </>
              )}
            </div>
          </div>

          <div className="mx-2 mb-2 flex flex-none items-center justify-between gap-2 border-t border-ink/[0.07] px-2 pt-2 max-md:group-data-[sheet=peek]/sheet:hidden max-md:group-data-[sheet=half]/sheet:hidden">
            <button
              type="button"
              onClick={() => stepLandmark(-1)}
              className="flex h-[34px] max-md:h-10 items-center gap-1.5 rounded-[11px] px-3 text-[13px] font-semibold text-ink/70 transition-colors hover:bg-ink/[0.06] hover:text-ink"
            >
              <ArrowIcon direction="left" className="h-4 w-4" /> Previous
            </button>
            <span className="font-mono text-xs text-ink/65 tabular-nums">
              {index + 1} of {LANDMARKS.length}
            </span>
            <button
              type="button"
              onClick={() => stepLandmark(1)}
              className="flex h-[34px] max-md:h-10 items-center gap-1.5 rounded-[11px] px-3 text-[13px] font-semibold text-ink/70 transition-colors hover:bg-ink/[0.06] hover:text-ink"
            >
              Next <ArrowIcon className="h-4 w-4" />
            </button>
          </div>
        </>
      )}
      {phone && <SheetGrip3 size={size} onSize={setSize} />}
    </aside>
  );
}

function Section({ title, delay, children }: { title: string; delay: number; children: ReactNode }) {
  return (
    <section style={{ animationDelay: `${delay}ms` }}>
      <h4 className="mt-5 mb-2 text-xs font-bold tracking-[0.04em] text-ink/65 uppercase">{title}</h4>
      {children}
    </section>
  );
}
