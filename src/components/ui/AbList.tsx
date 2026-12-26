import { useEffect, useMemo, useRef, useState } from 'react';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { abPath, busesAtoB, type AbEnd, type AbOption } from '../../services/abBuses';
import { formatClock, type BusSchedule } from '../../services/buses';
import { loadLiveRoutes, type LiveRoutes } from '../../services/liveBuses';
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
/** `bare`: inside a guide card (no scrolling the list into view, no leaving the stretch to the list's lifetime). */
export function AbList({ schedule, from, to, minute, onPicked, bare }: { schedule: BusSchedule; from: AbEnd; to: AbEnd; minute: number; onPicked?: () => void; bare?: boolean }) {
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
    () => (extra.done ? busesAtoB(schedule, from, to, minute, { routes: extra.routes, live, stops: extra.mapped?.stops }) : undefined),
    // Every five minutes of bus time is often enough for "next" times.
    [extra, schedule, from, to, slot, live.length], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const path = useCityStore((s) => s.busPath);
  const picked = path?.span ? path.key : null;
  const [all, setAll] = useState(false);
  // The stretch belongs to this list: it goes when the list does (another A or B, another tab).
  useEffect(() => (bare ? undefined : () => useCityStore.getState().showBusStretch(null)), [from, to, bare]);
  // On a phone the pickers and the clock fill the sheet: bring the list up once it is there.
  const phone = useIsPhone();
  const section = useRef<HTMLElement>(null);
  const ready = options !== undefined;
  useEffect(() => {
    if (ready && phone && !bare) scrollWithin(section.current);
  }, [ready, phone, from, to, bare]);

  if (!options) return <p className="mt-3 text-[12.5px] text-ink/65">Finding every bus from {from.label} to {to.label}…</p>;
  const direct = options.filter((o) => !o.near);
  const near = options.filter((o) => o.near);
  const shown = all ? options : options.slice(0, FIRST);

  const pick = (o: AbOption) => {
    const p = abPath(schedule, o);
    if (picked === p.key) useCityStore.getState().showBusStretch(null);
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
          const first = i === direct.length && o.near && (all || i < FIRST);
          return (
            <li key={key}>
              {first && direct.length > 0 && <p className="mt-2 mb-1 text-[11px] font-semibold text-ink/65">Get off nearby, then walk</p>}
              <Row o={o} schedule={schedule} minute={minute} on={on} onPick={() => pick(o)} />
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

function Row({ o, schedule, minute, on, onPick }: { o: AbOption; schedule: BusSchedule; minute: number; on: boolean; onPick: () => void }) {
  const r = schedule.routes[o.route];
  const color = BUS_TYPE_COLORS[r.type];
  const wait = o.next[0] === undefined ? undefined : Math.round(o.next[0] - minute);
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
        </span>
        <span className="flex-none text-right font-mono text-[12px] leading-tight tabular-nums">
          {o.next[0] !== undefined ? (
            <>
              <b className="block font-semibold">{formatClock(o.next[0])}</b>
              <small className={`block text-[10.5px] ${wait !== undefined && wait <= 10 ? 'font-bold text-primary' : 'text-ink/65'}`}>{wait !== undefined && wait < 60 ? `in ${Math.max(0, wait)} min` : o.next[0] >= 1440 ? 'tomorrow' : 'about'}</small>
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
            onClick={() => useCityStore.getState().selectBusRoute(o.route)}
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
