import { useEffect, useMemo, useState } from 'react';
import { BUS_TYPE_COLORS, MAPPED_ROUTE_COLOR } from '../../geo/busColors';
import { loadMappedBuses, type MappedBuses } from '../../services/osmBuses';
import { busClock, formatClock, loadBuses, metresBetween, type BusSchedule } from '../../services/buses';
import { useCityStore } from '../../store/useCityStore';
import { LoadError } from './LoadError';
import { CloseIcon } from './icons';
import { scrollWithin, SheetGrip3, useIsPhone, type Sheet3 } from './PhoneSheet';
import { LiveList } from './LiveList';
import { whereAmI } from '../../services/busLinks';
import { liveStatusText } from '../../services/liveBuses';

/**
 * City buses: the time shown and a searchable route list. Picking a route opens RouteSheet.tsx. The list comes
 * from the timetable; the map also shows live GPS buses (geo/liveBusLayer.ts), and the panel says which is which.
 */
const FIRST_ROWS = 40;

export function BusPanel() {
  const on = useCityStore((s) => s.busesOn);
  const isExploring = useCityStore((s) => s.isExploring);
  const isDrawerOpen = useCityStore((s) => s.isDrawerOpen);
  // Phone: the guide's sheet and Map data cover the bottom of the screen, where this sheet sits (its buttons were under them).
  const phoneCovered = useCityStore((s) => s.guideOpen || s.dataPanelOpen);
  // Closed with its × (or folded by the Control Room) the panel is hidden and the buses stay on the map; the rail's
  // bus button brings it back, and pressed again turns the buses off.
  const folded = useCityStore((s) => !s.busSheet);
  const offset = useCityStore((s) => s.busOffset);
  const speed = useCityStore((s) => s.busSpeed);
  const route = useCityStore((s) => s.busRoute);
  const stop = useCityStore((s) => s.busStop);
  // One bus's stretch from A to B picked in "Plan a trip" (AbList.tsx): a phone's peek says which.
  const stretch = useCityStore((s) => (s.busPath?.span ? s.busPath : null));
  const live = useCityStore((s) => s.liveBuses.length);
  const liveStatus = useCityStore((s) => s.liveStatus);
  // With no live bus the panel says so plainly: every bus drawn is then a timetable position (never "0 live").
  const withTimetable = useCityStore((s) => s.timetableBuses);
  const present = offset === 0 && speed === 1;
  // While live GPS is up the map draws only live buses, until the timetable's are asked for (geo/busLayer.ts).
  const liveOnly = present && live > 0 && !withTimetable;
  const liveWords = liveStatusText(liveStatus, live, !liveOnly);
  const { closeBusSheet, setBusOffset, setBusSpeed, busNow, selectBusRoute } = useCityStore.getState();

  const [schedule, setSchedule] = useState<BusSchedule>();
  const [mapped, setMapped] = useState<MappedBuses>();
  const [failed, setFailed] = useState(false);
  const retry = useCityStore((s) => s.retry);
  const [query, setQuery] = useState('');
  // The first rows only, until asked: all 243 at once held a slow phone for over a second when the panel opened.
  const [allRows, setAllRows] = useState(false);
  const [near, setNear] = useState<{ busy?: boolean; error?: string; stops?: { id: number; name: string; metres: number }[] }>();
  const [tab, setTab] = useState<'live' | 'routes'>('routes');
  // On a wider screen the panel opens small (the clock and a way in); its lists drop down on demand.
  const [mini, setMini] = useState(true);
  // On a phone the panel opens compact (time and search); the grip, the search box or a tab opens it fully.
  // Three heights on a phone: the peek (title, clock, search), half (a tab's list) and nearly full (typing a search).
  const phone = useIsPhone();
  const [size, setSize] = useState<Sheet3>('peek');
  useEffect(() => {
    if (!on) setSize('peek');
  }, [on]);

  // Directions (DirectionsPanel.tsx) take this place on the left while they are open; the buses stay on the map.
  const directions = useCityStore((s) => s.directions.open);

  // Whole minutes only: the panel shows no seconds, so it re-renders once a minute of bus time, not on a timer.
  const [minute, setMinute] = useState(() => Math.floor(busClock(useCityStore.getState().busOffset)));

  useEffect(() => {
    if (!on) return;
    setFailed(false);
    loadBuses().then(setSchedule, () => setFailed(true));
    loadMappedBuses().then(setMapped, () => undefined);
    const tick = () => setMinute(Math.floor(busClock(offset)));
    tick();
    const timer = window.setInterval(tick, speed === 1 ? 2000 : 250);
    return () => window.clearInterval(timer);
  }, [on, speed, offset, retry]);
  /** Buses on the road per route at the shown time. */
  const counts = useMemo(() => {
    const out = new Map<number, number>();
    if (schedule) {
      for (const i of schedule.running(minute)) {
        const r = schedule.patterns[schedule.trips[i].pattern].route;
        out.set(r, (out.get(r) ?? 0) + 1);
      }
    }
    return out;
  }, [schedule, minute]);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);

  const list = useMemo(() => {
    if (!schedule) return [];
    // A search keeps its ranking; otherwise the busiest routes come first.
    const ids = query.trim()
      ? schedule.search(query)
      : schedule.routes.map((_, id) => id).sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || schedule.routes[a].name.localeCompare(schedule.routes[b].name));
    return ids.map((id) => ({ ...schedule.routes[id], id }));
  }, [schedule, query, counts]);

  /** Routes OSM maps by a number the timetable doesn't carry, for a typed search. */
  const mappedList = useMemo(() => (mapped && query.trim() ? mapped.search(query).slice(0, 8) : []), [mapped, query]);

  /** The three nearest stops to where the person is (straight-line), if they are anywhere near the map. */
  const findNear = async () => {
    if (!schedule) return;
    setNear({ busy: true });
    try {
      const here = await whereAmI();
      const stops = schedule
        .places()
        .map((p) => ({ id: p.id, name: p.name, metres: metresBetween(p, here) }))
        .sort((a, b) => a.metres - b.metres)
        .slice(0, 3);
      setNear(stops[0].metres > 5000 ? { error: 'You’re more than 5 km from any stop on this map.' } : { stops });
    } catch (e) {
      setNear({ error: e instanceof Error ? e.message : 'Your location could not be found.' });
    }
  };

  if (!on || !isExploring) return null;

  return (
    <div
      role="region"
      aria-label="City buses (scheduled)"
      data-sheet={size}
      data-mini={mini}
      className={`group/sheet glass absolute right-[64px] bottom-9 left-2.5 z-[8] flex ${phone ? (size === 'full' ? 'h-[80svh]' : size === 'half' ? 'h-[52svh]' : '') : ''} flex-col max-md:overflow-y-auto thin-scrollbar rounded-[22px] p-3.5 max-md:pt-5 md:top-[96px] md:right-auto md:bottom-auto md:left-6 md:max-h-[calc(100%-184px)] md:w-[316px] md:data-[mini=true]:p-3 ${
        folded || directions ? 'hidden' : isDrawerOpen || phoneCovered ? 'max-md:hidden' : route !== null || stop !== null ? 'max-lg:hidden' : ''
      }`}
    >
      {phone && <SheetGrip3 size={size} onSize={setSize} />}
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-[18px] font-medium max-md:text-[17px]">
          City buses <span className="ml-1 rounded-full bg-turmeric/20 px-2 py-0.5 align-middle font-sans text-[10.5px] font-bold tracking-[0.05em] uppercase">{liveOnly ? 'Live GPS' : live ? 'Live + timetable' : 'Timetable'}</span>
        </h3>
        <button type="button" onClick={closeBusSheet} aria-label="Close the bus panel (buses stay on the map)" title="Close (buses stay on)" className="max-md:tap max-md:relative grid h-7 w-7 flex-none place-items-center rounded-full text-ink/65 hover:bg-ink/[0.06] hover:text-ink">
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="mt-0.5 text-[11.5px] leading-snug text-ink/65 max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[mini=true]/sheet:hidden">{liveWords.note}</p>

      <div className="mt-2 flex items-baseline justify-between gap-2">
        <span className="font-mono text-[20px] font-semibold max-md:text-[17px] tabular-nums">
          {formatClock(minute)} <span className="text-[11px] font-normal text-ink/65">IST{offset === 0 && speed === 1 ? ', now' : speed === 0 ? ', paused' : speed > 1 ? `, ${speed}×` : ''}</span>
        </span>
        <span className="text-right text-[12px] leading-tight text-ink/65 tabular-nums">
          {offset === 0 && speed === 1 && <b className={`block font-semibold ${live ? 'text-[#166534]' : 'text-ink/75'}`}>{liveWords.short}</b>}
          {!schedule ? (
            failed ? '' : 'Loading…'
          ) : present && live > 0 ? (
            <button
              type="button"
              aria-pressed={withTimetable}
              onClick={() => useCityStore.setState({ timetableBuses: !withTimetable })}
              title="Timetable buses are estimates: where the timetable puts them, not GPS"
              className="max-md:tap max-md:relative font-semibold text-primary hover:underline"
            >
              {withTimetable ? 'Hide timetable buses' : '+ Show timetable buses'}
            </button>
          ) : (
            `${total} timetabled`
          )}
        </span>
      </div>
      <div className="mt-1 flex items-center gap-1 max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[mini=true]/sheet:hidden" role="group" aria-label="Playback speed">
        {[
          [0, 'Pause'],
          [1, '1×'],
          [10, '10×'],
          [60, '60×'],
        ].map(([v, name]) => (
          <button
            key={v}
            type="button"
            onClick={() => setBusSpeed(Number(v))}
            aria-pressed={speed === v}
            title={v === 0 ? 'Stop the clock' : `Run time ${v} times as fast`}
            className={`rounded-full max-md:min-h-10 px-2.5 py-0.5 text-[11.5px] font-semibold tabular-nums ${speed === v ? 'bg-ink text-card' : 'bg-ink/[0.06] text-ink/70 hover:bg-ink/[0.12]'}`}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[mini=true]/sheet:hidden">
        <input
          type="range"
          min={0}
          max={1435}
          step={5}
          value={Math.min(1435, Math.floor(minute / 5) * 5)}
          onChange={(e) => {
            setBusOffset(Number(e.target.value) - busClock(0));
          }}
          aria-label="Time of day for the buses"
          className="min-w-0 flex-1 accent-[#0e6ba8] max-md:h-8"
        />
        <button type="button" onClick={busNow} disabled={offset === 0 && speed === 1} className="rounded-full max-md:min-h-10 px-2.5 py-1 text-[11.5px] font-semibold text-primary hover:bg-primary/10 disabled:cursor-default disabled:opacity-40">
          Now
        </button>
      </div>

      {failed && <LoadError className="mt-2">The bus timetable could not be loaded.</LoadError>}
      {stretch && schedule && (
        <button
          type="button"
          onClick={(e) => {
            // Open to the list of buses, the picked one in view.
            const panel = e.currentTarget.closest('[role=region]');
            setSize('full');
            window.setTimeout(() => scrollWithin(panel?.querySelector('section[aria-label^="Buses from"] [aria-pressed=true]')?.parentElement), 120);
          }}
          className="mt-2 hidden w-full items-center gap-2 text-left max-md:group-data-[sheet=peek]/sheet:flex"
        >
          <span className="min-w-[46px] flex-none rounded-md px-1 py-0.5 text-center font-mono text-[11.5px] font-bold text-white" style={{ background: BUS_TYPE_COLORS[schedule.routes[stretch.route].type] }}>
            {schedule.routes[stretch.route].osmRef || schedule.routes[stretch.route].code}
          </span>
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">
            {stretch.stops[0].name.replace(/^Board at /, '')} → {stretch.stops[stretch.stops.length - 1].name.replace(/^Get off at /, '')}
          </span>
          <span className="flex-none text-[12px] font-semibold text-primary">All buses · show ↑</span>
        </button>
      )}

      <button
        type="button"
        onClick={() => setMini((m) => !m)}
        aria-expanded={!mini}
        className="mt-2 hidden w-full items-center justify-between rounded-xl bg-ink/[0.05] px-3 py-2 text-left text-[12.5px] font-semibold text-ink/80 hover:bg-ink/[0.09] md:flex"
      >
        {mini ? 'Routes, live buses, plan a trip' : 'Fold the lists'}
        <span aria-hidden className={`transition-transform ${mini ? '' : 'rotate-180'}`}>▾</span>
      </button>

      <div className="mt-2 flex gap-1.5 max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[mini=true]/sheet:hidden" role="tablist" aria-label="Buses">
        {(['routes', 'live', 'plan'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              // Plan a trip is the directions panel, by bus.
              if (t === 'plan') return useCityStore.getState().openDirections({ mode: 'bus' });
              setTab(t);
              setSize((v) => (v === 'peek' ? 'half' : v));
            }}
            className={`rounded-full max-md:min-h-10 px-3 py-1 text-[12px] font-semibold ${tab === t ? 'bg-ink text-card' : 'bg-ink/[0.06] text-ink/70 hover:bg-ink/[0.12]'}`}
          >
            {t === 'routes' ? 'Routes' : t === 'live' ? (live ? `Live ${live}` : liveStatus.state === 'offline' || liveStatus.state === 'error' ? 'Live (off)' : 'Live') : 'Plan a trip'}
          </button>
        ))}
      </div>
      {tab === 'live' && (
        <div className="flex min-h-0 flex-1 flex-col max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[mini=true]/sheet:hidden">
          <LiveList />
        </div>
      )}
      {tab === 'routes' && (<>
      <div className="mt-2 max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[mini=true]/sheet:hidden">
        <button type="button" onClick={findNear} disabled={!schedule || near?.busy} className="rounded-full bg-ink/[0.06] max-md:min-h-10 px-3 py-1 text-[12px] font-semibold hover:bg-ink/[0.12] disabled:opacity-50">
          {near?.busy ? 'Finding you…' : 'Stops near me'}
        </button>
        {near?.error && <p className="mt-1 text-[12px] text-danger">{near.error}</p>}
        {near?.stops && (
          <ul className="mt-1">
            {near.stops.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => useCityStore.getState().selectBusStop(p.id, { lon: schedule!.places()[p.id].lon, lat: schedule!.places()[p.id].lat })} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[12.5px] max-md:min-h-10 hover:bg-ink/[0.06]">
                  <span className="truncate font-semibold">{p.name}</span>
                  <span className="flex-none font-mono text-[11px] text-ink/65 tabular-nums">{Math.round(p.metres)} m</span>
                </button>
              </li>
            ))}
            <li className="px-2 text-[10.5px] text-ink/65">Straight-line distance from where your browser says you are. Not sent anywhere.</li>
          </ul>
        )}
      </div>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => setSize('full')}
        onKeyDown={(e) => e.key === 'Enter' && list[0] && selectBusRoute(list[0].id)}
        placeholder="Route number or stop name"
        aria-label="Find a bus route"
        className="mt-2 w-full rounded-xl border border-ink/15 bg-card px-3 py-1.5 text-[13px] max-md:min-h-10 md:group-data-[mini=true]/sheet:hidden"
      />
      <ul className="thin-scrollbar mt-1.5 min-h-[72px] max-md:min-h-[120px] flex-1 overflow-y-auto max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[mini=true]/sheet:hidden">
        {(allRows ? list : list.slice(0, FIRST_ROWS)).map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => {
                selectBusRoute(r.id);
                // Back from the route, the list comes back at half, not over the whole map.
                setSize((v) => (v === 'full' ? 'half' : v));
              }}
              aria-current={r.id === route}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] max-md:min-h-10 ${r.id === route ? 'bg-ink/[0.1]' : 'hover:bg-ink/[0.06]'}`}
            >
              <Dot type={r.type} />
              <b className="w-[44px] flex-none truncate font-mono text-[11px] font-semibold" title={`APSRTC code ${r.code}`}>{r.osmRef || r.code}</b>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{r.name}</span>
                {schedule?.confusable(r.id) && (
                  <small className="block truncate text-[10.5px] text-ink/65">
                    {schedule.types[r.type]} · {schedule.tripsPerDay(r.id)} trips a day
                  </small>
                )}
              </span>
              <span className="font-mono text-[11px] text-ink/65 tabular-nums" title="On the map now">{counts.get(r.id) ?? 0}</span>
            </button>
          </li>
        ))}
        {!allRows && list.length > FIRST_ROWS && (
          <li>
            <button type="button" onClick={() => setAllRows(true)} className="w-full rounded-lg px-2 py-2 text-left text-[12.5px] font-semibold text-primary hover:bg-primary/10 max-md:min-h-10">
              Show all {list.length} routes
            </button>
          </li>
        )}
        {schedule && !list.length && !mappedList.length && <li className="px-2 py-1.5 text-[12.5px] text-ink/65">No route matches.</li>}
        {mappedList.length > 0 && <li className="px-2 pt-2 pb-0.5 text-[10.5px] font-bold tracking-[0.05em] text-ink/65 uppercase">Mapped in OpenStreetMap · no timetable</li>}
        {mappedList.map((id) => (
          <li key={`m${id}`}>
            <button type="button" onClick={() => useCityStore.getState().selectMappedRoute(id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] max-md:min-h-10 hover:bg-ink/[0.06]">
              <span className="mt-[3px] inline-block h-2.5 w-2.5 flex-none self-start rounded-full" style={{ background: MAPPED_ROUTE_COLOR }} />
              <b className="w-[38px] flex-none font-mono text-[11px] font-semibold">{mapped!.routes[id].ref || '—'}</b>
              <span className="min-w-0 flex-1 truncate">{mapped!.label(id)}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ink/65 max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[mini=true]/sheet:hidden">
        {schedule?.types.map((t, i) => (
          <span key={t} className="flex items-center gap-1">
            <Dot type={i} /> {t}
          </span>
        ))}
      </div>
      <p className="mt-1.5 text-[10.5px] leading-snug text-ink/65 max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[mini=true]/sheet:hidden">
        Unofficial. Timetable:{' '}
        <a className="text-primary hover:underline" href="https://github.com/reclaimchennai/apsrtc" target="_blank" rel="noopener noreferrer">
          reclaim.city
        </a>{' '}
        (ODbL), from APSRTC’s Live Track app. Some services don’t run every day.
      </p>
      </>)}
    </div>
  );
}

function Dot({ type }: { type: number }) {
  return <span className="mt-[3px] inline-block h-2.5 w-2.5 flex-none self-start rounded-full" style={{ background: BUS_TYPE_COLORS[type] }} />;
}
