import { useEffect, useRef, useState } from 'react';
import { CATEGORIES, categoryText } from '../../data/categories';
import { getLandmark } from '../../data/landmarks';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { formatClock, loadBuses, type BusSchedule } from '../../services/buses';
import type { TripPlan, TripStop } from '../../services/tripPlan';
import { tripRoute } from '../../services/tripRoute';
import { selectSheetOpen, useCityStore } from '../../store/useCityStore';
import { usePanelFocus } from '../../hooks/usePanelFocus';
import { JourneySteps } from './GuideJourney';
import { BusIcon, CloseIcon, WalkIcon } from './icons';
import { SheetGrip3, useIsPhone, type Sheet3 } from './PhoneSheet';

const hours = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);

/**
 * A multi-day plan from the guide (services/tripPlan.ts): day tabs, and for each day the places in order with how to
 * get to each one. Places, order and suggested times are Sarvam 105B's; bus numbers and times are the published
 * timetable's. On a wide screen it sits on the left, beside the guide; on a phone it is a bottom sheet with three
 * heights (a peek with the day's first bus, half with the day's places, nearly full).
 */
/** On a phone a card that opens (a landmark's story) would open under the plan's sheet: the sheet steps aside first,
 * and comes back when that card closes (`asideFor`); the card under the guide's answer opens it again too. */
let asideFor: number | null = null;
function stepAside(plan: TripPlan | null) {
  if (window.matchMedia('(min-width: 768px)').matches) return;
  asideFor = plan?.id ?? null;
  useCityStore.getState().setTrip(plan, false);
}

export function TripPanel() {
  const plan = useCityStore((s) => s.tripPlan);
  const open = useCityStore((s) => s.tripOpen && s.isExploring);
  const [schedule, setSchedule] = useState<BusSchedule>();
  const [noBuses, setNoBuses] = useState(false);
  const [day, setDay] = useState(0);
  const panelRef = useRef<HTMLElement>(null);
  usePanelFocus(panelRef, open);

  useEffect(() => {
    if (open) loadBuses().then(setSchedule, () => setNoBuses(true));
  }, [open]);
  // A card opened from search or the map while the plan is up: on a phone it would open under the plan's sheet.
  const sheetOpen = useCityStore(selectSheetOpen);
  useEffect(() => {
    if (open && sheetOpen) stepAside(plan);
    // The card it stepped aside for has closed: the plan comes back, unless something else has the screen now.
    else if (!sheetOpen && !open && plan && asideFor === plan.id) {
      asideFor = null;
      const s = useCityStore.getState();
      if (!s.guideOpen && !s.directions.open && !s.dataPanelOpen && !s.tour && !s.street) s.setTrip(plan, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetOpen]);
  // Closed or replaced by the person: nothing to come back to.
  useEffect(() => {
    if (open) asideFor = null;
  }, [open]);
  // A new plan starts on day 1.
  useEffect(() => setDay(0), [plan?.id]);
  // On a phone it opens at a peek, so the map and the right-hand buttons stay in view.
  const phone = useIsPhone();
  const [size, setSize] = useState<Sheet3>('peek');
  useEffect(() => {
    if (!open) setSize('peek');
  }, [open]);
  const peek = phone && size === 'peek';
  // Each day shown is drawn on the map and framed: where it starts, its numbered places and the buses between them.
  // Asked for again with a button ("Show day 1 on the map", the guide's card), it is drawn afresh.
  const asked = useCityStore((s) => s.tripAsked);
  const answered = useRef(asked);
  useEffect(() => {
    if (!open || !plan || (!schedule && !noBuses)) return;
    const route = tripRoute(plan, day, schedule);
    if (!route) return;
    useCityStore.getState().showTripRoute(route, asked !== answered.current);
    answered.current = asked;
  }, [open, plan, day, schedule, noBuses, asked]);

  const close = () => useCityStore.getState().setTrip(plan, false);
  const d = plan?.days[day];
  /** "Show on the map" on a phone: the sheet goes down to its peek rather than away. */
  const toMap = () => setSize('peek');
  const firstBus = d?.stops.find((s) => s.hop.kind === 'bus')?.hop;

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      data-panel
      aria-label="Trip plan"
      aria-hidden={!open}
      inert={!open}
      data-sheet={size}
      className={`glass-dark absolute inset-x-2 bottom-2 z-[30] flex ${phone ? (size === 'full' ? 'h-[80svh]' : size === 'half' ? 'h-[52svh]' : '') : ''} flex-col overflow-hidden rounded-[28px] outline-none transition-all duration-500 ease-[var(--ease-out-soft)] md:top-[90px] md:right-auto md:bottom-5 md:left-5 md:w-[min(440px,calc(100vw-40px))] ${
        open ? 'translate-x-0 translate-y-0 opacity-100' : 'pointer-events-none invisible translate-y-6 opacity-0 md:-translate-x-12 md:translate-y-0'
      }`}
    >
      {plan && (
        <>
          <header className="flex flex-none items-start gap-2 px-5 pt-4 pb-2 max-md:px-4 max-md:pt-5">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold tracking-wider text-primary uppercase">Trip plan · {plan.days.length} {plan.days.length === 1 ? 'day' : 'days'}</p>
              <h2 lang={plan.lang.slice(0, 2)} className="mt-0.5 text-[19px] leading-tight font-bold tracking-tight max-md:text-[17px]">
                {plan.title}
              </h2>
              {peek && d && (
                <button type="button" onClick={() => setSize('half')} className="mt-1 block w-full text-left">
                  <span className="block text-[12.5px] text-ink/75 tabular-nums">
                    <b className="font-semibold text-ink">Day {day + 1}</b>
                    {firstBus?.kind === 'bus' && schedule ? (
                      <>
                        {' · '}
                        <b className="font-semibold text-ink">{firstBus.journey.legs.map((l) => schedule.routes[l.route].osmRef || schedule.routes[l.route].code).join(' › ')}</b> · board {firstBus.journey.legs[0].from.name}{' '}
                        <b className="font-semibold text-ink">{formatClock(firstBus.journey.depart)}</b> · {hours(Math.round(firstBus.journey.arrive - firstBus.journey.depart))}
                      </>
                    ) : (
                      <> · {d.stops.map((x) => getLandmark(x.landmark)?.shortName).join(' · ')}</>
                    )}
                  </span>
                  <span className="mt-0.5 block text-[12px] font-semibold text-primary">
                    {d.stops.length} {d.stops.length === 1 ? 'place' : 'places'}{plan.days.length > 1 ? ` · ${plan.days.length} days` : ''} · show ↑
                  </span>
                </button>
              )}
              <p className={`${peek ? 'hidden' : ''} mt-1 text-[11.5px] text-ink/60`}>
                Each day starts from {plan.start.label}. {plan.madeBy === 'sarvam' ? 'Planned with Sarvam 105B' : 'Grouped by distance (the planner’s answer could not be used)'}; buses from the published APSRTC timetable.
              </p>
            </div>
            <button type="button" onClick={close} aria-label="Close the trip plan" className="tap relative grid h-9 w-9 flex-none place-items-center rounded-full text-ink/60 hover:bg-ink/[0.06] hover:text-ink">
              <CloseIcon className="h-[18px] w-[18px]" />
            </button>
          </header>

          <div role="tablist" aria-label="Days" className={`${peek ? 'hidden' : ''} thin-scrollbar flex flex-none gap-1.5 overflow-x-auto px-5 pb-3`}>
            {plan.days.map((x, i) => (
              <button
                key={i}
                type="button"
                role="tab"
                aria-selected={i === day}
                onClick={() => setDay(i)}
                className={`flex-none rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${i === day ? 'bg-ink text-white' : 'bg-ink/[0.06] text-ink/75 hover:bg-ink/[0.1]'}`}
              >
                Day {i + 1}
                <span className={`ml-1.5 font-normal ${i === day ? 'text-white/70' : 'text-ink/50'}`}>· {x.stops.length} {x.stops.length === 1 ? 'stop' : 'stops'}</span>
              </button>
            ))}
          </div>

          <div className={`${peek ? 'hidden' : ''} thin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-4`}>
            {d && (
              <>
                {d.theme && (
                  <p lang={plan.lang.slice(0, 2)} className="mb-3 text-[14.5px] leading-snug font-semibold text-ink/85">
                    {d.theme}
                  </p>
                )}
                <ol className="space-y-3">
                  {d.stops.map((s, i) => (
                    <StopRow key={s.landmark} stop={s} index={i} plan={plan} schedule={schedule} onMap={toMap} />
                  ))}
                </ol>
              </>
            )}
          </div>

          <footer className={`${peek ? 'hidden' : ''} flex flex-none items-center gap-2 border-t border-ink/[0.07] px-5 py-3`}>
            <button
              type="button"
              onClick={() => {
                if (!d) return;
                toMap();
                const st = useCityStore.getState();
                // Between the plan and the guide a small laptop has hardly any map left: the guide folds away.
                if (window.innerWidth < 1280) st.setGuideOpen(false);
                st.askTripOnMap();
              }}
              className="inline-flex h-10 flex-1 items-center justify-center rounded-full bg-primary px-4 text-[13px] font-semibold text-white hover:bg-primary-deep"
            >
              Show day {day + 1} on the map
            </button>
          </footer>
        </>
      )}
      {phone && <SheetGrip3 size={size} onSize={setSize} />}
    </aside>
  );
}

function StopRow({ stop: s, index, plan, schedule, onMap }: { stop: TripStop; index: number; plan: TripPlan; schedule?: BusSchedule; onMap: () => void }) {
  const l = getLandmark(s.landmark);
  const [steps, setSteps] = useState(false);
  if (!l) return null;
  const cat = CATEGORIES[l.category];
  const h = s.hop;
  return (
    <li>
      {/* Getting there */}
      <div className="mb-1.5 flex items-start gap-2 pl-1 text-[11.5px] text-ink/70">
        <span className="mt-0.5 grid h-5 w-5 flex-none place-items-center rounded-full bg-ink/[0.07] text-ink/70">
          {h.kind === 'walk' ? <WalkIcon className="h-3 w-3" /> : <BusIcon className="h-3 w-3" />}
        </span>
        <span className="min-w-0 flex-1">
          {h.kind === 'walk' && `Walk about ${h.metres} m (${h.minutes} min) from ${s.from}.`}
          {h.kind === 'none' && `No city bus in the timetable for this hop at that time (${(h.metres / 1000).toFixed(1)} km in a straight line from ${s.from}): an auto or taxi.`}
          {h.kind === 'bus' && schedule && (
            <>
              <span className="inline-flex flex-wrap items-center gap-1">
                {h.journey.legs.map((leg, k) => {
                  const r = schedule.routes[leg.route];
                  return (
                    <span key={k} className="inline-flex items-center gap-1">
                      {k > 0 && <span aria-hidden>›</span>}
                      <span className="rounded-md px-1.5 py-px font-mono text-[10.5px] font-bold text-white" style={{ background: BUS_TYPE_COLORS[r.type] }}>
                        {r.osmRef || r.code}
                      </span>
                    </span>
                  );
                })}
                <span>
                  {formatClock(h.journey.depart)} from {h.journey.legs[0].from.name}, arrive {formatClock(h.journey.arrive)}
                </span>
              </span>
              <button type="button" onClick={() => setSteps((v) => !v)} aria-expanded={steps} className="ml-1 font-semibold text-primary hover:underline">
                {steps ? 'Hide steps' : 'Step by step'}
              </button>
            </>
          )}
        </span>
      </div>
      {h.kind === 'bus' && schedule && steps && (
        <div className="mb-2 rounded-[14px] bg-card pt-2 shadow-[0_0_0_1px_rgba(11,31,51,0.08)]">
          <JourneySteps journey={h.journey} schedule={schedule} from={s.from} to={l.name} />
        </div>
      )}

      {/* The place */}
      <div className="overflow-hidden rounded-[18px] bg-card shadow-[0_0_0_1px_rgba(11,31,51,0.09),0_6px_16px_-8px_rgba(16,42,72,0.22)]">
        <div className="flex gap-3 p-3">
          {l.image && <img src={l.image.src} alt={l.image.caption} loading="lazy" className="h-[72px] w-[72px] flex-none rounded-[12px] object-cover" />}
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: categoryText(cat.color) }}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: cat.color }} />
              {index + 1} · {cat.one}
            </p>
            <h3 className="text-[15px] leading-tight font-bold">{s.local ?? l.name}</h3>
            {s.local && <p className="text-[11.5px] leading-tight text-ink/55">{l.name}</p>}
            <p className="mt-0.5 font-mono text-[11.5px] text-ink/70 tabular-nums">
              About {formatClock(s.arrive)} · spend {hours(s.stay)}
            </p>
          </div>
        </div>
        <p lang={plan.lang.slice(0, 2)} className="px-3 pb-2 text-[13px] leading-snug text-ink/80">
          {s.why}
        </p>
        <div className="flex gap-1 border-t border-ink/[0.06] px-2 py-1.5">
          <button type="button" onClick={() => {
              onMap();
              useCityStore.getState().selectLandmark(l.id, { card: false });
            }} className="h-8 rounded-full px-3 text-[12px] font-semibold text-primary hover:bg-primary/[0.08]">
            Show on map
          </button>
          <button type="button" onClick={() => {
              stepAside(plan);
              useCityStore.getState().selectLandmark(l.id);
            }} className="h-8 rounded-full px-3 text-[12px] font-semibold text-ink/70 hover:bg-ink/[0.06]">
            Its story
          </button>
        </div>
      </div>
    </li>
  );
}
