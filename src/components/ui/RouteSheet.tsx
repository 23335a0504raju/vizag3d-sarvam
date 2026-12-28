import { useEffect, useMemo, useRef, useState } from 'react';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { busClock, formatClock, inMap, loadBuses, metresBetween, type BusSchedule, type BusStop } from '../../services/buses';
import { currentTrip, loadTimetable, progress, type Direction, type Progress, type Timetable, type TimetableTrip } from '../../services/timetable';
import { useCityStore } from '../../store/useCityStore';
import { usePanelFocus } from '../../hooks/usePanelFocus';
import { LoadError } from './LoadError';
import { CopyLink } from './CopyLink';
import { CloseIcon } from './icons';
import { SheetGrip3, useIsPhone, type Sheet3 } from './PhoneSheet';

/** Height of one stop in the timeline (px); the bus marker slides by it. */
const ROW = 46;

/**
 * Everything the timetable says about the selected route: its directions, the chosen departure stop by stop
 * with the bus moving down it, and every departure of the day. The same direction is drawn on the map.
 */
export function RouteSheet() {
  const route = useCityStore((s) => s.busRoute);
  const busesOn = useCityStore((s) => s.busesOn);
  const isExploring = useCityStore((s) => s.isExploring);
  const busStop = useCityStore((s) => s.busStop);
  // A stop's panel lies over this one; the route stays selected and drawn.
  const guideOpen = useCityStore((s) => s.guideOpen);
  // The route is drawn while the guide is open too (it shows routes itself), only the panel waits for it to close.
  const drawn = route !== null && busStop === null && busesOn && isExploring;
  const open = drawn && !guideOpen;

  const [data, setData] = useState<{ schedule: BusSchedule; timetable: Timetable }>();
  const [failed, setFailed] = useState(false);
  const retry = useCityStore((s) => s.retry);
  useEffect(() => {
    if (!busesOn) return;
    setFailed(false);
    Promise.all([loadBuses(), loadTimetable()]).then(
      ([schedule, timetable]) => setData({ schedule, timetable }),
      () => setFailed(true),
    );
  }, [busesOn, retry]);

  // Keep the last route rendered while the panel slides away.
  const last = useRef<number>(null);
  if (route !== null) last.current = route;
  const shown = route ?? last.current;
  // On a phone: a peek (number, where it goes, the next bus), half (stats and the timeline), nearly full.
  const phone = useIsPhone();
  const [size, setSize] = useState<Sheet3>('peek');
  useEffect(() => {
    if (!open) setSize('peek');
  }, [open]);
  const panelRef = useRef<HTMLElement>(null);
  usePanelFocus(panelRef, open);

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      data-panel
      aria-label="Bus route details"
      aria-hidden={!open}
      inert={!open}
      data-sheet={size}
      className={`group/sheet glass-dark outline-none absolute inset-x-2 bottom-2 z-20 flex ${phone ? (size === 'full' ? 'h-[80svh]' : size === 'half' ? 'h-[52svh]' : '') : ''} flex-col overflow-hidden rounded-[28px] transition-all duration-700 ease-[var(--ease-out-soft)] md:inset-x-auto md:top-[90px] md:right-5 md:bottom-5 md:h-auto md:w-(--sheet-w) md:rounded-[32px] ${
        open ? 'translate-x-0 translate-y-0 opacity-100' : 'pointer-events-none invisible translate-y-20 opacity-0 md:translate-x-16 md:translate-y-0'
      }`}
    >
      {shown !== null && data && <Details key={shown} route={shown} open={open} drawn={drawn} peek={phone && size === 'peek'} onMore={() => setSize('half')} {...data} />}
      {shown !== null && !data && (failed ? <LoadError className="p-6">The bus timetable could not be loaded.</LoadError> : <p className="p-6 text-[13px] text-ink/65">Loading the timetable…</p>)}
      {phone && <SheetGrip3 size={size} onSize={setSize} />}
    </aside>
  );
}

function Details({ route, open, drawn, peek, onMore, schedule, timetable }: { route: number; open: boolean; drawn: boolean; peek: boolean; onMore: () => void; schedule: BusSchedule; timetable: Timetable }) {
  const offset = useCityStore((s) => s.busOffset);
  const speed = useCityStore((s) => s.busSpeed);
  const busTrip = useCityStore((s) => s.busTrip);
  const departure = useCityStore((s) => s.busDeparture);
  const chosenDirection = useCityStore((s) => s.busDirection);
  const following = useCityStore((s) => s.busFollow);
  const actions = useCityStore.getState();

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), speed === 1 ? 1000 : 250);
    return () => window.clearInterval(timer);
  }, [open, offset, speed]);
  const minute = busClock(offset, now);

  const info = schedule.routes[route];
  const number = info.osmRef;
  const color = BUS_TYPE_COLORS[info.type];
  const directions = timetable.directions(route);

  // A bus picked on the map, else a departure picked from the list, decides the direction shown.
  const picked = (busTrip !== null ? schedule.trips[busTrip]?.timetable : undefined) ?? departure ?? undefined;
  const pickedIn = picked === undefined ? -1 : directions.findIndex((d) => d.trips.some((t) => t.id === picked));
  // With nothing picked, show the direction with most buses out now; it then stays until changed.
  const [opening] = useState(() => {
    const out = directions.map((d) => d.trips.filter((t) => progress(t, minute).state === 'running').length);
    return out.indexOf(Math.max(...out));
  });
  const index = pickedIn >= 0 ? pickedIn : Math.min(directions.length - 1, chosenDirection ?? opening);
  const direction = directions[index];
  const trip = direction.trips.find((t) => t.id === picked) ?? currentTrip(direction, minute);

  const path = useMemo(() => {
    // Stops in the order most of this direction's buses take them.
    const counts = new Map<string, { trip: TimetableTrip; count: number }>();
    for (const t of direction.trips) {
      const key = t.stops.map((s) => s.name).join('|');
      const entry = counts.get(key) ?? { trip: t, count: 0 };
      entry.count++;
      counts.set(key, entry);
    }
    const usual = [...counts.values()].sort((a, b) => b.count - a.count)[0].trip;
    return {
      key: `${route}:${index}`,
      route,
      shapes: schedule.pathsOf(route, new Set(direction.trips.map((t) => t.id))),
      stops: usual.stops.map((s, i) => ({ ...s, number: i + 1 })).filter(inMap),
    };
  }, [schedule, direction, route, index]);
  useEffect(() => {
    if (drawn) useCityStore.getState().setBusPath(path);
  }, [drawn, path]);

  const state = progress(trip, minute);
  const running = direction.trips.filter((t) => progress(t, minute).state === 'running').length;
  const next = direction.trips.find((t) => t.run[0] > minute);
  const minutes = trip.run[trip.run.length - 1] - trip.run[0];
  const legs = schedule.legs(route, trip.id);
  const onMap = legs.find((i) => schedule.position(i, minute) !== undefined);
  const mapTimes = useMemo(() => schedule.mapStopTimes(route, trip.id), [schedule, route, trip.id]);

  const follow = () => {
    if (following) return actions.setBusFollow(false);
    let leg = onMap;
    if (leg === undefined) {
      // Not on the map now: turn the clock to just after it comes into view.
      leg = legs.reduce((a, b) => (schedule.trips[b].start < schedule.trips[a].start ? b : a), legs[0]);
      actions.setBusOffset(Math.ceil(schedule.trips[leg].start) + 0.2 - busClock(0));
    }
    actions.selectBusTrip(leg);
    actions.setBusFollow(true);
  };

  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [index]);

  return (
    <>
      <header className="stagger flex-none px-5 pt-4 pb-3 max-md:px-4 max-md:pt-5 max-md:pb-2.5" style={{ background: `linear-gradient(180deg, ${color}18, transparent)` }}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="rounded-lg px-2.5 py-1 font-mono text-[13px] font-bold text-white" style={{ background: color }} title={number ? 'The number on the bus (findmybus / OpenStreetMap wiki)' : 'APSRTC route code'}>
              {number || info.code}
            </span>
            <span className="truncate text-[11.5px] font-semibold text-ink/75">
              {schedule.types[info.type]}
              {number && ` · APSRTC code ${info.code}`}
            </span>
          </div>
          <span className="ml-auto flex-none">
            <CopyLink />
          </span>
          <button type="button" onClick={() => actions.selectBusRoute(null)} aria-label="Close route details" className="max-md:tap max-md:relative glass-edge grid h-8 w-8 flex-none place-items-center rounded-full bg-card transition-transform hover:scale-110">
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>
        {/^(City Ordinary|Metro Express)$/.test(schedule.types[info.type]) && (
          <p className="mt-1.5 text-[11.5px] text-ink/75 max-md:group-data-[sheet=peek]/sheet:hidden">
            Free for women, girls and transgender persons of Andhra Pradesh, with photo ID (
            <a href="https://en.vikaspedia.in/viewcontent/schemesall/state-specific-schemes/welfare-schemes-of-andhra-pradesh/stree-shakti-scheme?lgn=en" target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">
              Stree Shakti scheme
            </a>
            ).
          </p>
        )}
        {schedule.siblings(route).length > 0 && (
          <p className="mt-1.5 text-[11.5px] text-ink/75 max-md:group-data-[sheet=peek]/sheet:hidden">
            {schedule.tripsPerDay(route)} trips a day. Same code on{' '}
            {schedule.siblings(route).map((s, i) => (
              <span key={s}>
                {i > 0 && ', '}
                <button type="button" onClick={() => actions.selectBusRoute(s)} className="font-semibold text-primary hover:underline">
                  {schedule.routes[s].name}
                </button>{' '}
                ({schedule.tripsPerDay(s)})
              </span>
            ))}
          </p>
        )}
        <h2 className="mt-2 font-display text-[23px] leading-[1.15] font-medium tracking-[-0.02em] text-balance max-md:mt-1.5 max-md:text-[18px]">
          {direction.from} <span style={{ color }}>→</span> {direction.to}
        </h2>
        {peek && (
          <button type="button" onClick={onMore} className="mt-1 block w-full text-left">
            <span className="block text-[12.5px] text-ink/75 tabular-nums">
              <b className="font-semibold text-ink">{running}</b> on the road · {next ? 'next' : 'tomorrow'} <b className="font-semibold text-ink">{formatClock((next ?? direction.trips[0]).run[0])}</b> · {minutes} min · {direction.trips.length} a day
            </span>
            <span className="mt-0.5 block text-[12px] font-semibold text-primary">Stops and times · show ↑</span>
          </button>
        )}
        {directions.length > 1 && (
          <div className="no-scrollbar mt-2.5 flex gap-1.5 overflow-x-auto max-md:group-data-[sheet=peek]/sheet:hidden" role="tablist" aria-label="Direction">
            {directions.map((d, i) => (
              <button
                key={`${d.from}|${d.to}`}
                type="button"
                role="tab"
                aria-selected={i === index}
                onClick={() => actions.setBusDirection(i)}
                className={`flex-none rounded-full px-3 py-1 text-[12px] max-md:min-h-10 font-semibold transition-colors ${i === index ? 'bg-ink text-card' : 'bg-ink/[0.06] text-ink/70 hover:bg-ink/[0.12]'}`}
              >
                {tabName(d, directions)} <span className="opacity-80">{d.trips.length}</span>
              </button>
            ))}
          </div>
        )}
      </header>

      <div ref={scroll} className={`${peek ? 'hidden' : ''} thin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-5`}>
        <dl className="grid grid-cols-4 gap-1.5 text-center">
          <Stat label="On the road" value={String(running)} />
          <Stat label={next ? 'Next leaves' : 'Tomorrow'} value={formatClock((next ?? direction.trips[0]).run[0])} />
          <Stat label="Journey" value={`${minutes} min`} />
          <Stat label="A day" value={String(direction.trips.length)} />
        </dl>
        <p className="mt-1.5 text-center text-[11.5px] text-ink/65 tabular-nums">
          First {formatClock(direction.trips[0].run[0])} · last {formatClock(direction.trips[direction.trips.length - 1].run[0])}
        </p>

        <section className="mt-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <h3 className="text-[13.5px] font-bold">
                {formatClock(trip.run[0])} departure <span className="font-mono text-[11.5px] font-medium text-ink/65">service {trip.service}</span>
              </h3>
              <p className="text-[12px] text-ink/65" role="status">
                {statusText(trip, state, minute)}
                {trip.type !== schedule.types[info.type] && ` · ${trip.type}`}
              </p>
            </div>
            <button
              type="button"
              onClick={follow}
              disabled={!legs.length}
              className={`flex-none rounded-full px-3.5 py-1.5 text-[12px] max-md:min-h-10 font-bold transition-all hover:scale-105 disabled:cursor-default disabled:opacity-40 ${following ? 'bg-ink text-card' : 'text-white'}`}
              style={following ? undefined : { background: color }}
            >
              {!legs.length ? 'Not drawn' : following ? 'Stop following' : onMap !== undefined ? 'Follow bus' : 'Play on map'}
            </button>
          </div>
          <Timeline
            trip={trip}
            mapTimes={mapTimes}
            state={state}
            color={color}
            onStop={(stop) => {
              const place = schedule.placeOf(stop);
              if (place) actions.selectBusStop(place.id, { lon: place.lon, lat: place.lat });
            }}
          />
        </section>

        <section className="mt-4">
          <h3 className="text-[13.5px] font-bold">All departures from {direction.from}</h3>
          <div className="mt-2 grid grid-cols-5 gap-1.5">
            {direction.trips.map((t) => {
              const s = progress(t, minute).state;
              const selected = t.id === trip.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => actions.setBusDeparture(t.id)}
                  aria-pressed={selected}
                  title={`Service ${t.service}, ${t.type}`}
                  className={`relative rounded-lg py-1.5 font-mono text-[12px] max-md:min-h-10 tabular-nums transition-colors ${
                    selected ? 'bg-ink text-card' : s === 'running' ? 'bg-ink/[0.1] font-bold' : 'bg-ink/[0.04] hover:bg-ink/[0.1]'
                  } ${!selected && s !== 'running' && t.run[0] < minute ? 'text-ink/65' : ''}`}
                >
                  {formatClock(t.run[0])}
                  {s === 'running' && <span className="absolute top-1 right-1 h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: color }} />}
                </button>
              );
            })}
          </div>
        </section>

        <p className="mt-4 text-[10.5px] leading-snug text-ink/65">
          Scheduled times, not live positions. Stops and times as published in the{' '}
          <a className="text-primary hover:underline" href="https://github.com/reclaimchennai/apsrtc" target="_blank" rel="noopener noreferrer">
            reclaim.city feed
          </a>{' '}
          (ODbL), from APSRTC’s Live Track app; buses may also stop in between. Where the map’s bus passes a stop at another time (2 minutes or more), it says so: the feed’s times there would need a bus faster than 55 km/h, so the map evens them out. Some services don’t run every day. The line on the map follows OpenStreetMap roads and is the usual path for this direction.
        </p>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="tile rounded-xl px-1 py-1.5">
      <dt className="text-[10px] font-semibold tracking-[0.02em] text-ink/65">{label}</dt>
      <dd className="font-mono text-[14px] font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/** The departure's stops in order, with their published times and the bus moving down them. */
function Timeline({ trip, state, color, onStop, mapTimes }: { trip: TimetableTrip; state: Progress; color: string; onStop: (stop: BusStop) => void; mapTimes: { stop: BusStop; minute: number }[] }) {
  const at = state.stop + state.fraction;
  const bus = useRef<HTMLSpanElement>(null);
  // Bring the bus into view when another departure is shown, not on every tick.
  useEffect(() => {
    const list = bus.current?.closest<HTMLElement>('.overflow-y-auto');
    if (state.state !== 'running' || !bus.current || !list) return;
    // Only the sheet's own list moves: scrollIntoView also scrolled the page on phones.
    const item = bus.current.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    if (item.top < box.top) list.scrollTop += item.top - box.top;
    else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom;
  }, [trip.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <ol key={trip.id} className="stagger relative mt-2">
      <span aria-hidden className="absolute left-[9px] w-[3px] rounded-full bg-ink/10" style={{ top: ROW / 2, height: ROW * (trip.stops.length - 1) }} />
      <span aria-hidden className="absolute left-[9px] w-[3px] rounded-full transition-[height] duration-1000 ease-linear" style={{ top: ROW / 2, height: ROW * at, background: color }} />
      {state.state === 'running' && (
        <span
          ref={bus}
          aria-hidden
          className="absolute left-0 z-10 grid h-[21px] w-[21px] place-items-center rounded-full text-[11px] text-white shadow-md transition-[top] duration-1000 ease-linear"
          style={{ top: ROW * at + ROW / 2 - 10.5, background: color }}
        >
          <span className="absolute inset-0 animate-ping rounded-full opacity-40" style={{ background: color }} />▼
        </span>
      )}
      {trip.stops.map((stop, i) => {
        const passed = state.state === 'arrived' || (state.state === 'running' && i <= state.stop);
        const upNext = state.state === 'running' && i === state.stop + 1;
        const here = inMap(stop);
        // Where the map's bus passes this stop at a different time from the published one (2 min or more).
        const onMap = mapTimes.find((m) => m.stop.name === stop.name && metresBetween(m.stop, stop) < 30);
        const gap = onMap ? ((((onMap.minute - trip.run[i]) % 1440) + 2160) % 1440) - 720 : 0;
        return (
          <li key={`${stop.name}${i}`} style={{ height: ROW, animationDelay: `${Math.min(i, 14) * 35}ms` }}>
            <button
              type="button"
              disabled={!here}
              onClick={() => onStop(stop)}
              title={here ? `Buses at ${stop.name}` : `${stop.name} is outside the map`}
              className="flex h-full w-full items-center gap-3 rounded-xl pr-2 text-left enabled:hover:bg-ink/[0.05] disabled:cursor-default"
            >
              <span className="relative grid w-[21px] flex-none place-items-center">
                <i className="h-[11px] w-[11px] rounded-full border-[2.5px] bg-card" style={{ borderColor: passed || upNext ? color : 'rgb(11 31 51 / 0.25)' }} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-[13px] ${upNext ? 'font-bold' : 'font-semibold'} ${passed ? 'text-ink/65' : ''}`}>{stop.name}</span>
                {(upNext || !here) && <small className="block text-[10.5px] font-medium text-ink/65">{upNext ? 'Next stop' : 'Outside the map'}</small>}
                {Math.abs(gap) >= 2 && <small className="block text-[10.5px] font-medium text-danger" title="The feed's times would need a bus faster than 55 km/h here, so the map evens them out">On the map at {formatClock(onMap!.minute)}</small>}
              </span>
              <span className={`font-mono text-[12.5px] tabular-nums ${passed ? 'text-ink/65' : 'font-semibold'}`}>{formatClock(trip.times[i])}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function statusText(trip: TimetableTrip, state: Progress, minute: number): string {
  if (state.state === 'running') {
    const due = trip.run[state.stop + 1];
    const wait = Math.max(0, Math.ceil((((due - minute) % 1440) + 1440) % 1440));
    return `On the road: ${trip.stops[state.stop + 1].name} in about ${wait > 720 ? 0 : wait} min`;
  }
  if (state.state === 'waiting') return `Leaves in ${duration(trip.run[0] - minute)}`;
  return `Finished at ${formatClock(trip.run[trip.run.length - 1])}`;
}

function duration(minutes: number): string {
  const m = Math.max(1, Math.ceil(minutes));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** A direction by where it goes; by both ends when two go to the same place. */
function tabName(d: Direction, all: Direction[]): string {
  return all.filter((o) => o.to === d.to).length > 1 ? `${d.from} → ${d.to}` : `To ${d.to}`;
}
