import { useEffect, useMemo, useRef, useState } from 'react';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { busClock, formatClock, loadBuses, type BusSchedule, type StopPlace } from '../../services/buses';
import { loadTimetable, type Call, type Timetable } from '../../services/timetable';
import { useCityStore } from '../../store/useCityStore';
import { usePanelFocus } from '../../hooks/usePanelFocus';
import { LoadError } from './LoadError';
import { CopyLink } from './CopyLink';
import { CloseIcon } from './icons';
import { SheetGrip3, useIsPhone, type Sheet3 } from './PhoneSheet';

/** Departures listed under "Next buses". */
const NEXT = 20;

/**
 * One bus stop: the next buses to leave it and every route that calls there, from the published timetable.
 * Picking a bus opens its route (RouteSheet.tsx) at that departure.
 */
export function StopSheet() {
  const stop = useCityStore((s) => s.busStop);
  const busesOn = useCityStore((s) => s.busesOn);
  const isExploring = useCityStore((s) => s.isExploring);
  const guideOpen = useCityStore((s) => s.guideOpen);
  const open = stop !== null && busesOn && isExploring && !guideOpen;

  const [data, setData] = useState<{ schedule: BusSchedule; timetable: Timetable }>();
  const [failed, setFailed] = useState(false);
  const retry = useCityStore((s) => s.retry);
  useEffect(() => {
    if (!open || data) return;
    setFailed(false);
    Promise.all([loadBuses(), loadTimetable()]).then(
      ([schedule, timetable]) => setData({ schedule, timetable }),
      () => setFailed(true),
    );
  }, [open, data, retry]);

  // Keep the last stop rendered while the panel slides away.
  const last = useRef<number>(null);
  if (stop !== null) last.current = stop;
  const shown = stop ?? last.current;
  const phone = useIsPhone();
  const [size, setSize] = useState<Sheet3>('peek');
  useEffect(() => {
    if (!open) setSize('peek');
  }, [open]);
  const panelRef = useRef<HTMLElement>(null);
  usePanelFocus(panelRef, open);
  const place = shown === null ? undefined : data?.schedule.places()[shown];

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      data-panel
      aria-label="Bus stop details"
      aria-hidden={!open}
      inert={!open}
      data-sheet={size}
      className={`group/sheet glass-dark outline-none absolute inset-x-2 bottom-2 z-20 flex ${phone ? (size === 'full' ? 'h-[80svh]' : size === 'half' ? 'h-[52svh]' : '') : ''} flex-col overflow-hidden rounded-[28px] transition-all duration-700 ease-[var(--ease-out-soft)] md:inset-x-auto md:top-[90px] md:right-5 md:bottom-5 md:h-auto md:w-(--sheet-w) md:rounded-[32px] ${
        open ? 'translate-x-0 translate-y-0 opacity-100' : 'pointer-events-none invisible translate-y-20 opacity-0 md:translate-x-16 md:translate-y-0'
      }`}
    >
      {place && data && <Details key={place.id} place={place} open={open} peek={phone && size === 'peek'} onMore={() => setSize('half')} {...data} />}
      {shown !== null && !data && (failed ? <LoadError className="p-6">The bus timetable could not be loaded.</LoadError> : <p className="p-6 text-[13px] text-ink/65">Loading the timetable…</p>)}
      {phone && <SheetGrip3 size={size} onSize={setSize} />}
    </aside>
  );
}

function Details({ place, open, peek, onMore, schedule, timetable }: { place: StopPlace; open: boolean; peek: boolean; onMore: () => void; schedule: BusSchedule; timetable: Timetable }) {
  const offset = useCityStore((s) => s.busOffset);
  const speed = useCityStore((s) => s.busSpeed);
  const route = useCityStore((s) => s.busRoute);
  const actions = useCityStore.getState();

  // Whole minutes only: a re-render every minute of bus time is enough.
  const [minute, setMinute] = useState(() => Math.floor(busClock(offset)));
  useEffect(() => {
    if (!open) return;
    const tick = () => setMinute(Math.floor(busClock(offset)));
    tick();
    const timer = window.setInterval(tick, speed === 1 ? 2000 : 250);
    return () => window.clearInterval(timer);
  }, [open, offset, speed]);

  const calls = timetable.callsAt(place);
  /** Minutes from now to a time of day, wrapping into tomorrow. */
  const wait = (time: number) => (((time - minute) % 1440) + 1440) % 1440;
  const from = calls.findIndex((c) => c.time >= minute);
  const code = (c: Call) => schedule.routes[c.route].osmRef || schedule.routes[c.route].code;
  /** Buses of one route code leaving for one place at the same minute share a row. */
  const next: (Call & { buses: number })[] = [];
  const rows = new Map<string, Call & { buses: number }>();
  for (const c of [...calls.slice(Math.max(0, from)), ...(from < 0 ? [] : calls.slice(0, from))]) {
    const key = `${c.time}|${code(c)}|${schedule.routes[c.route].type}|${c.destination}`;
    const row = rows.get(key);
    if (row) row.buses++;
    else if (next.length === NEXT) break;
    else {
      const added = { ...c, buses: 1 };
      rows.set(key, added);
      next.push(added);
    }
  }

  /** One row per route code and destination, in route-code order. */
  const lines = useMemo(() => {
    const out = new Map<string, Call[]>();
    for (const c of calls) {
      const key = `${code(c)}|${schedule.routes[c.route].type}|${c.destination}`;
      const list = out.get(key);
      if (list) list.push(c);
      else out.set(key, [c]);
    }
    return [...out.values()].sort((a, b) => code(a[0]).localeCompare(code(b[0]), 'en', { numeric: true }) || a[0].destination.localeCompare(b[0].destination));
  }, [calls, schedule]);
  const routeCount = new Set(calls.map(code)).size;

  const badge = (id: number) => {
    const r = schedule.routes[id];
    return (
      <span className="min-w-[46px] flex-none rounded-md px-1 py-0.5 text-center font-mono text-[11px] font-bold text-white" style={{ background: BUS_TYPE_COLORS[r.type] }} title={schedule.types[r.type]}>
        {r.osmRef || r.code}
      </span>
    );
  };
  const soon = (minutes: number) => (minutes === 0 ? 'now' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} m`);

  return (
    <>
      <header className="flex-none px-5 pt-4 pb-3 max-md:pt-5 max-md:pb-2.5">
        <div className="flex items-center justify-between gap-2">
          {route !== null ? (
            <button type="button" onClick={() => actions.selectBusStop(null)} className="max-md:tap max-md:relative rounded-full bg-ink/[0.06] px-3 py-1 text-[12px] font-semibold hover:bg-ink/[0.12]">
              ← Route {schedule.routes[route].osmRef || schedule.routes[route].code}
            </button>
          ) : (
            <span className="rounded-full bg-turmeric/20 px-2.5 py-0.5 text-[10.5px] font-bold tracking-[0.05em] uppercase">Bus stop</span>
          )}
          <span className="ml-auto">
            <CopyLink />
          </span>
          <button type="button" onClick={() => actions.selectBusStop(null)} aria-label="Close stop details" className="max-md:tap max-md:relative glass-edge grid h-8 w-8 flex-none place-items-center rounded-full bg-card transition-transform hover:scale-110">
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>
        <h2 className="mt-2 font-display text-[23px] max-md:mt-1 max-md:text-[19px] leading-[1.15] font-medium tracking-[-0.02em] text-balance">{place.name}</h2>
        {peek ? (
          <>
            {next[0] && (
              <button type="button" onClick={() => actions.openBusDeparture(next[0].route, next[0].trip)} className="mt-1.5 flex w-full items-center gap-2.5 rounded-xl py-1 text-left">
                <span className="w-[42px] flex-none font-mono text-[13px] font-semibold tabular-nums">{formatClock(next[0].time)}</span>
                {badge(next[0].route)}
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">to {next[0].destination}</span>
                <span className={`flex-none font-mono text-[11.5px] tabular-nums ${wait(next[0].time) <= 5 ? 'font-bold text-primary' : 'text-ink/65'}`}>{soon(wait(next[0].time))}</span>
              </button>
            )}
            {!calls.length && <p className="mt-1 text-[12.5px] text-ink/65">No bus in the timetable leaves from here.</p>}
            <button type="button" onClick={onMore} className="mt-1 flex w-full items-center justify-between text-[12px] text-ink/70 tabular-nums">
              <span>
                {routeCount} {routeCount === 1 ? 'route' : 'routes'} · {calls.length} a day
              </span>
              <span className="font-semibold text-primary">Next buses · show ↑</span>
            </button>
          </>
        ) : (
          <p className="mt-1 text-[12px] text-ink/75 tabular-nums">
            {routeCount} {routeCount === 1 ? 'route' : 'routes'} · {calls.length} departures a day
          </p>
        )}
      </header>

      <div className={`thin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-5 ${peek ? 'hidden' : ''}`}>
        <section>
          <h3 className="text-[13.5px] font-bold">
            Next buses <span className="font-mono text-[11.5px] font-medium text-ink/65">from {formatClock(minute)} IST</span>
          </h3>
          {!calls.length && <p className="mt-1 text-[12.5px] text-ink/65">No bus in the timetable leaves from here; runs end at this stop.</p>}
          <ul className="mt-1.5">
            {next.map((c) => (
              <li key={`${c.route}:${c.trip}`}>
                <button
                  type="button"
                  onClick={() => actions.openBusDeparture(c.route, c.trip)}
                  title={`Service ${c.service}: open this route`}
                  className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left max-md:min-h-10 hover:bg-ink/[0.06]"
                >
                  <span className="w-[42px] flex-none font-mono text-[13px] font-semibold tabular-nums">{formatClock(c.time)}</span>
                  {badge(c.route)}
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                    to {c.destination}
                    {c.buses > 1 && <small className="ml-1.5 text-[11px] font-medium text-ink/65">{c.buses} buses</small>}
                  </span>
                  <span className={`flex-none font-mono text-[11.5px] tabular-nums ${wait(c.time) <= 5 ? 'font-bold text-primary' : 'text-ink/65'}`}>{soon(wait(c.time))}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {lines.length > 0 && (
          <section className="mt-4">
            <h3 className="text-[13.5px] font-bold">All routes from here</h3>
            <ul className="mt-1.5">
              {lines.map((list) => {
                const following = list.find((c) => c.time >= minute) ?? list[0];
                return (
                  <li key={`${code(list[0])}|${schedule.routes[list[0].route].type}|${list[0].destination}`}>
                    <button type="button" onClick={() => actions.openBusDeparture(following.route, following.trip)} className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left max-md:min-h-10 hover:bg-ink/[0.06]">
                      {badge(list[0].route)}
                      <span className="min-w-0 flex-1 truncate text-[13px]">to {list[0].destination}</span>
                      <span className="flex-none font-mono text-[11px] text-ink/65 tabular-nums">
                        {list.length} a day · next {formatClock(following.time)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <p className="mt-4 text-[10.5px] leading-snug text-ink/65">
          Scheduled times, not live arrivals. As published in the{' '}
          <a className="text-primary hover:underline" href="https://github.com/reclaimchennai/apsrtc" target="_blank" rel="noopener noreferrer">
            reclaim.city feed
          </a>{' '}
          (ODbL), from APSRTC’s Live Track app. Some services don’t run every day. Stop names and positions are the feed’s; the two sides of a road are shown as one stop.
        </p>
      </div>
    </>
  );
}
