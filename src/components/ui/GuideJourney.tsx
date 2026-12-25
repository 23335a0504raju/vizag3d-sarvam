import { useState, type ReactNode } from 'react';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { formatClock, type BusSchedule } from '../../services/buses';
import type { LiveSeen } from '../../services/guideLive';
import { ageText } from '../../services/liveBuses';
import { walkMinutes, type Journey } from '../../services/planner';
import { useCityStore, withGuideKept } from '../../store/useCityStore';
import { BusIcon, PinIcon, WalkIcon } from './icons';

/** Draws one leg's route on the map, keeping the guide open (the route panel waits until it closes). */
function showLeg(route: number, trip: number) {
  const s = useCityStore.getState();
  if (!s.busesOn) s.toggleBuses();
  withGuideKept(() => useCityStore.getState().openBusDeparture(route, trip));
}

/**
 * A bus trip from the guide, step by step: walk to the stop, board (with a bus of that route on live GPS coming to the
 * stop, when the feed has one), ride, change, get off, walk on. Times are the published timetable.
 */
export function JourneyGuide({ from, to, journeys, live, schedule, minute }: { from: string; to: string; journeys: Journey[]; live: (LiveSeen | undefined)[]; schedule: BusSchedule; minute: number }) {
  const [open, setOpen] = useState(0);
  return (
    <div className="mt-2 space-y-1.5">
      {journeys.map((j, i) => {
        const expanded = open === i;
        const leaves = Math.round(j.depart - minute);
        return (
          <section key={j.legs.map((l) => `${l.route}:${l.trip}`).join('>')} className="rounded-[16px] bg-card shadow-[0_0_0_1px_rgba(11,31,51,0.09),0_4px_12px_-6px_rgba(16,42,72,0.18)]">
            <button type="button" onClick={() => setOpen(expanded ? -1 : i)} aria-expanded={expanded} className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-[14px] font-semibold tabular-nums">
                  {formatClock(j.depart)} → {formatClock(j.arrive)}
                  <span className="ml-2 font-sans text-[12px] font-medium text-ink/65">{j.arrive - j.depart} min</span>
                </span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-ink/65">
                  {j.legs.map((l, k) => {
                    const r = schedule.routes[l.route];
                    return (
                      <span key={k} className="inline-flex items-center gap-1">
                        {k > 0 && <span aria-hidden>›</span>}
                        <span className="rounded-md px-1.5 py-px font-mono text-[10.5px] font-bold text-white" style={{ background: BUS_TYPE_COLORS[r.type] }}>
                          {r.osmRef || r.code}
                        </span>
                      </span>
                    );
                  })}
                  <span className="ml-1">{leaves >= 1 ? `leaves in ${leaves} min` : 'leaving now'}</span>
                  {live[i] && <span className="ml-1 font-semibold text-[#166534]">● live bus coming</span>}
                </span>
              </span>
              <svg viewBox="0 0 24 24" className={`h-4 w-4 flex-none text-ink/40 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {expanded && <JourneySteps journey={j} live={live[i]} schedule={schedule} from={from} to={to} />}
          </section>
        );
      })}
      <p className="px-1 text-[10.5px] leading-snug text-ink/50">Published APSRTC timetable; walks are straight-line estimates. A live bus is one of that route on GPS now, maybe not this trip.</p>
    </div>
  );
}

export function JourneySteps({ journey: j, live, schedule, from, to }: { journey: Journey; live?: LiveSeen; schedule: BusSchedule; from: string; to: string }) {
  const steps: ReactNode[] = [];
  const first = j.legs[0];
  steps.push(
    <Step key="start" icon={<PinIcon className="h-3.5 w-3.5" />} title={`Start at ${from}`}>
      {j.walkIn > 0 ? `Walk about ${Math.round(j.walkIn)} m (${walkMinutes(j.walkIn)} min) to the ${first.from.name} stop.` : `Wait at the ${first.from.name} stop.`}
    </Step>,
  );
  j.legs.forEach((l, k) => {
    const r = schedule.routes[l.route];
    const number = r.osmRef || r.code;
    if (k > 0) {
      const wait = l.board - j.legs[k - 1].alight;
      steps.push(
        <Step key={`change${k}`} icon={<WalkIcon className="h-3.5 w-3.5" />} title={`Change at ${l.from.name}`}>
          Wait about {wait} min for the next bus.
        </Step>,
      );
    }
    steps.push(
      <Step key={`board${k}`} icon={<BusIcon className="h-3.5 w-3.5" />} accent={BUS_TYPE_COLORS[r.type]} title={`Board ${number} at ${formatClock(l.board)}`}>
        <span className="block">
          {r.name} · from {l.from.name}
        </span>
        {k === 0 && live && (
          <span className="mt-1 block rounded-lg bg-[#16a34a]/[0.09] px-2 py-1 text-[11px] text-[#166534]">
            ● Live: a {live.number} is {live.toPlace && live.toPlace.stops > 0 ? `${live.toPlace.stops} ${live.toPlace.stops === 1 ? 'stop' : 'stops'} away` : 'about to reach the stop'}
            {live.area ? `, ${live.area}` : ''} ({ageText(live.ageS)}).{' '}
            <button type="button" onClick={() => useCityStore.getState().focusLive(live.id)} className="font-semibold underline">
              See it
            </button>
          </span>
        )}
        <button type="button" onClick={() => showLeg(l.route, l.trip)} className="mt-1 text-[11.5px] font-semibold text-primary hover:underline">
          Show this bus's route on the map
        </button>
      </Step>,
    );
    steps.push(
      <Step key={`ride${k}`} icon={<span className="block h-1.5 w-1.5 rounded-full bg-current" />} title={`Ride ${l.between + 1} ${l.between ? 'stops' : 'stop'}, ${Math.round(l.alight - l.board)} min`}>
        Get off at {l.to.name} at {formatClock(l.alight)}.
      </Step>,
    );
  });
  steps.push(
    <Step key="end" icon={<PinIcon className="h-3.5 w-3.5" />} title={`Arrive at ${to}`} last>
      {j.walkOut > 0 ? `Walk about ${Math.round(j.walkOut)} m (${walkMinutes(j.walkOut)} min). ` : ''}About {formatClock(j.arrive + (j.walkOut > 0 ? walkMinutes(j.walkOut) : 0))}.
    </Step>,
  );
  return <ol className="px-3 pb-3">{steps}</ol>;
}

function Step({ icon, title, children, accent, last = false }: { icon: ReactNode; title: string; children: ReactNode; accent?: string; last?: boolean }) {
  return (
    <li className="relative flex gap-2.5 pb-2.5 last:pb-0">
      {!last && <span aria-hidden className="absolute top-6 bottom-0 left-[11px] w-px bg-ink/15" />}
      <span className="z-[1] grid h-6 w-6 flex-none place-items-center rounded-full text-white" style={{ background: accent ?? 'var(--color-primary)' }}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 pt-0.5">
        <span className="block text-[12.5px] font-semibold leading-tight">{title}</span>
        <span className="mt-0.5 block text-[11.5px] leading-snug text-ink/70">{children}</span>
      </span>
    </li>
  );
}
