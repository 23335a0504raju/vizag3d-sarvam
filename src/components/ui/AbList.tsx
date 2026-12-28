import { useEffect, useMemo, useRef, useState } from 'react';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { liveArrival, abPath, busesAtoB, type AbEnd, type AbOption } from '../../services/abBuses';
import { formatClock, type BusPath, type BusSchedule } from '../../services/buses';
import { walkMinutes } from '../../services/planner';
import { arrivalClock, loadLiveRoutes, type LiveRoutes } from '../../services/liveBuses';
import { loadMappedBuses, type MappedBuses } from '../../services/osmBuses';
import { useCityStore } from '../../store/useCityStore';
import { scrollWithin, useIsPhone } from './PhoneSheet';

/** Rows shown before "Show all". */
const FIRST = 6;

/**
 * "Buses from A to B" (services/abBuses.ts): every timetabled route whose road path passes A and then B, the number
 * on the bus first, with where to get on and off and the next times at A. A tap draws only that bus's stretch from A
 * to B on the map; the picked row then offers the whole route (RouteSheet.tsx). Times at A are worked out between
 * the timetable's timing points, so they are "about".
 */
/**
 * Door to door for one option, leaving at `minute`: walk to where the bus passes, the first bus there after that, the
 * ride, the walk on. Walks are straight lines at 75 m a minute (planner.ts), so all of it is "about".
 */
export function doorToDoor(o: AbOption, minute: number) {
  const walkIn = o.walkIn > 60 ? walkMinutes(o.walkIn) : 0;
  const walkOut = o.walkOut > 60 ? walkMinutes(o.walkOut) : 0;
  const board = o.next.find((m) => m >= minute + walkIn) ?? o.next[0];
  if (board === undefined) return undefined;
  const arrive = board + o.rideMin + walkOut;
  return { walkIn, walkOut, board, arrive, total: Math.round(arrive - minute) };
}

/**
 * `bare`: inside a guide card (no scrolling the list into view, no leaving the stretch to the list's lifetime).
 * In the directions panel: `onPath` draws a pick (the A and B pins stay where they are), `onBest` hears the first
 * option's door-to-door time, and `autoPick` draws the first bus as soon as the list is there.
 */
export function AbList({ schedule, from, to, minute, onPicked, bare, onPath, onBest, autoPick, byArrival, onShown, pickKey = '' }: { schedule: BusSchedule; from: AbEnd; to: AbEnd; minute: number; onPicked?: () => void; bare?: boolean; onPath?: (p: BusPath | null) => void; onBest?: (best: { minutes: number; label: string } | null) => void; autoPick?: boolean; byArrival?: boolean; onShown?: (o: AbOption | null) => void; pickKey?: string }) {
  const [extra, setExtra] = useState<{ routes?: LiveRoutes; mapped?: MappedBuses; done: boolean }>({ done: false });
  useEffect(() => {
    let alive = true;
    Promise.allSettled([loadLiveRoutes(), loadMappedBuses()]).then(([r, m]) => {
      if (alive) setExtra({ routes: r.status === 'fulfilled' ? r.value : undefined, mapped: m.status === 'fulfilled' ? m.value : undefined, done: true });
    });
    return () => {
      alive = false;
    };
  }, []);
  const live = useCityStore((s) => s.liveBuses);
  const slot = Math.floor(minute / 5);
  const options = useMemo(
    () => {
      if (!extra.done) return undefined;
      const list = busesAtoB(schedule, from, to, minute, { routes: extra.routes, live, stops: extra.mapped?.stops });
      if (!byArrival) return list;
      // Directions: soonest there first, door to door, as a street map ranks its ways (a short walk at the end
      // included); the order busesAtoB gives breaks ties.
      const at = (o: AbOption) => doorToDoor(o, minute)?.arrive ?? Infinity;
      return list.map((o, i) => ({ o, i, t: at(o) })).sort((x, y) => x.t - y.t || x.i - y.i).map((x) => x.o);
    },
    // Every five minutes of bus time is often enough for "next" times.
    [extra, schedule, from, to, slot, live.length], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Expected arrivals move with every GPS reading; the list itself keeps its order.
  const due = useMemo(() => {
    const now = new Map(live.map((b) => [b.id, b]));
    return new Map(options?.map((o) => [o, liveArrival(o.live.flatMap((b) => now.get(b.id) ?? []), from, extra.routes)]));
  }, [options, live, from, extra.routes]);

  const path = useCityStore((s) => s.busPath);
  const picked = path?.span ? path.key : null;
  const [all, setAll] = useState(false);
  // The stretch belongs to this list: it goes when the list does (another A or B, another tab). Not in the directions
  // panel (onPath), whose store clears it with new ends, a road mode or closing: there, a list mounting (twice in
  // development) wiped the bus the guide had just drawn and named.
  useEffect(() => (bare || onPath ? undefined : () => useCityStore.getState().showBusStretch(null)), [from, to, bare, Boolean(onPath)]); // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone the pickers and the clock fill the sheet: bring the list up once it is there.
  const phone = useIsPhone();
  const section = useRef<HTMLElement>(null);
  const ready = options !== undefined;
  useEffect(() => {
    if (ready && phone && !bare) scrollWithin(section.current);
  }, [ready, phone, from, to, bare]);

  const best = options?.[0];
  const bestTime = best ? doorToDoor(best, minute) : undefined;
  useEffect(() => {
    if (!onBest || !options) return;
    onBest(best && bestTime ? { minutes: bestTime.total, label: best.number || best.code } : null);
  }, [options, bestTime?.total]); // eslint-disable-line react-hooks/exhaustive-deps
  // The bus on the map (picked, or drawn by the guide), for "Listen"; none while the map shows another bus.
  const shownKey = (o: AbOption) => `ab:${o.route}:${o.shape}:${Math.round(o.fromM)}:${Math.round(o.toM)}`;
  const onMap = options && picked ? (options.find((o) => shownKey(o) === picked) ?? null) : null;
  useEffect(() => onShown?.(onMap), [onMap, onShown]);
  // The best bus drawn at once, as a map app draws its first suggestion; once per A and B, so unpicking it holds. A new
  // `pickKey` (another leave time) draws the new first bus, even over a pick: the old one is of another hour.
  const autoDone = useRef('');
  useEffect(() => {
    if (!autoPick || !best || !onPath) return;
    const ends = `${from.label}|${to.label}`;
    const k = `${ends}|${pickKey}`;
    if (autoDone.current === k) return;
    const sameEnds = autoDone.current.startsWith(`${ends}|`);
    autoDone.current = k;
    if (!picked || sameEnds) onPath(abPath(schedule, best));
  }, [autoPick, best, from, to, pickKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!options) return <p className="mt-3 text-[12.5px] text-ink/65">Finding every bus from {from.label} to {to.label}…</p>;
  const direct = options.filter((o) => !o.near);
  const near = options.filter((o) => o.near);
  const shown = all ? options : options.slice(0, FIRST);

  const pick = (o: AbOption) => {
    const p = abPath(schedule, o);
    if (onPath) onPath(picked === p.key ? null : p);
    else if (picked === p.key) useCityStore.getState().showBusStretch(null);
    else {
      // Directions: A and B pins with the stretch, the camera on all of it.
      const end = (e: AbEnd, id: string) => ({ id: `end:${id}:${e.label}`, name: e.label, label: 'bus stop', location: e.points[0] });
      useCityStore.getState().showDirections(end(from, 'a'), end(to, 'b'), p);
    }
    if (picked !== p.key) onPicked?.();
  };

  return (
    <section ref={section} className={bare ? '' : 'mt-3'} aria-label={`Buses from ${from.label} to ${to.label}`}>
      <h4 className="text-[12.5px] font-bold">
        Buses from {from.label} to {to.label}{' '}
        <span className="font-medium text-ink/65">
          ({direct.length} direct{near.length ? `, ${near.length} with a walk at the end` : ''})
        </span>
      </h4>
      {!options.length && <p className="mt-1 text-[12.5px] text-ink/65">No timetabled bus passes {from.label} and then {to.label}. The timed journeys below may still find one with a change.</p>}
      <ul className="mt-1 space-y-1">
        {shown.map((o, i) => {
          const key = abPath(schedule, o).key;
          const on = picked === key;
          const first = !byArrival && i === direct.length && o.near && (all || i < FIRST);
          return (
            <li key={key}>
              {first && direct.length > 0 && <p className="mt-2 mb-1 text-[11px] font-semibold text-ink/65">Get off nearby, then walk</p>}
              <Row o={o} due={due.get(o)} schedule={schedule} minute={minute} on={on} onPick={() => pick(o)} onWhole={onPath ? () => useCityStore.getState().selectBusRoute(o.route) : undefined} />
            </li>
          );
        })}
      </ul>
      {options.length > FIRST && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 rounded-full px-2.5 py-1 text-[12px] font-semibold text-primary max-md:min-h-10 hover:bg-primary/10">
          {all ? 'Show fewer' : `Show all ${options.length}`}
        </button>
      )}
      {options.length > 0 && (
        <p className="mt-1.5 text-[10.5px] leading-snug text-ink/65">
          Every route whose path passes {from.label} and then {to.label}, from the published APSRTC timetable. Times at {from.label} are worked out between its timing points, so they are about; walks are straight lines.
        </p>
      )}
    </section>
  );
}

function Row({ o, due, schedule, minute, on, onPick, onWhole }: { o: AbOption; due?: number; schedule: BusSchedule; minute: number; on: boolean; onPick: () => void; onWhole?: () => void }) {
  const r = schedule.routes[o.route];
  const color = BUS_TYPE_COLORS[r.type];
  const trip = doorToDoor(o, minute);
  const boardAt = trip?.board ?? o.next[0];
  const wait = boardAt === undefined ? undefined : Math.round(boardAt - minute);
  return (
    <div className={`rounded-xl transition-colors ${on ? 'bg-card shadow-[0_0_0_2px_var(--color-primary)]' : 'bg-ink/[0.04]'}`}>
      <button type="button" onClick={onPick} aria-pressed={on} className="flex w-full items-start gap-2 rounded-xl p-2 text-left max-md:min-h-10 hover:bg-ink/[0.04]">
        <span className="min-w-[46px] flex-none rounded-md px-1 py-0.5 text-center font-mono text-[11.5px] font-bold text-white" style={{ background: color }} title={o.number ? `APSRTC code ${o.code}` : 'APSRTC route code (no public number known)'}>
          {o.number || o.code}
        </span>
        <span className="min-w-0 flex-1 text-[12px] leading-tight">
          <span className="block truncate font-semibold">to {o.destination}</span>
          <span className="block text-[11px] text-ink/65 tabular-nums">
            {o.walkIn > 60 ? `walk ${o.walkIn} m, ` : ''}board {o.board} · {o.rideMin} min{o.near ? ` · off at ${o.alight}, walk ${(o.walkOut / 1000).toFixed(1)} km` : ''}
          </span>
          {trip && trip.board - minute <= 120 && (
            <span className="block text-[11px] font-semibold text-ink/80 tabular-nums">
              ≈ {trip.total} min door to door · arrive {formatClock(trip.arrive)}
            </span>
          )}
          {due !== undefined && <span className="block text-[11px] font-semibold text-[#166534] tabular-nums">● Live bus at {o.board} about {arrivalClock(due)}</span>}
        </span>
        <span className="flex-none text-right font-mono text-[12px] leading-tight tabular-nums">
          {boardAt !== undefined ? (
            <>
              <b className="block font-semibold">{formatClock(boardAt)}</b>
              <small className={`block text-[10.5px] ${wait !== undefined && wait <= 10 ? 'font-bold text-primary' : 'text-ink/65'}`}>{wait !== undefined && wait < 60 ? `in ${Math.max(0, wait)} min` : boardAt >= 1440 ? 'tomorrow' : 'about'}</small>
            </>
          ) : null}
        </span>
      </button>
      {on && (
        <div className="px-2 pb-2 text-[11.5px] text-ink/75">
          <p className="tabular-nums">
            About {o.next.map((m) => formatClock(m)).join(', ')} at {o.board}
            {o.every ? ` · every ~${o.every} min` : ''} · {o.perDay} a day · {(o.rideM / 1000).toFixed(1)} km on the bus
            {o.live.length > 0 && <b className="text-[#166534]"> · {o.live.length} on the way now (GPS)</b>}
          </p>
          <p className="mt-0.5">
            {r.name}. Only the stretch from {o.board} to {o.alight} is drawn.
          </p>
          <button
            type="button"
            onClick={onWhole ?? (() => useCityStore.getState().selectBusRoute(o.route))}
            className="mt-1.5 inline-flex h-8 items-center rounded-full px-3.5 text-[12px] font-bold text-white max-md:h-10"
            style={{ background: color }}
          >
            Show the whole route {o.number || o.code}
          </button>
        </div>
      )}
    </div>
  );
}
