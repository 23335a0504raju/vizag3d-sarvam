import { useEffect, useMemo, useRef, useState } from 'react';
import { LANDMARKS } from '../../data/landmarks';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { formatClock, type BusSchedule } from '../../services/buses';
import { whereAmI } from '../../services/busLinks';
import { plan, pointEndpoint, stopEndpoint, walkMinutes, type Endpoint, type Journey, type Leg } from '../../services/planner';
import { loadTimetable, type Timetable } from '../../services/timetable';
import { endAt } from '../../services/abBuses';
import { loadMappedBuses, type MappedBuses } from '../../services/osmBuses';
import { loadLocalPlaces, type LocalPlaces } from '../../services/localPlaces';
import { useCityStore } from '../../store/useCityStore';
import { LoadError } from './LoadError';
import { AbList } from './AbList';

/**
 * "Plan a trip": pick a start and an end (a bus stop, a landmark or a named place) and see every bus whose path runs
 * from one to the other (AbList.tsx), then timed journeys, direct or with one change, from the published timetable
 * for the time shown in the bus panel. `onPicked` runs when a bus's stretch is drawn (a phone lowers its sheet).
 */
export function PlanTab({ schedule, minute, onPicked }: { schedule: BusSchedule; minute: number; onPicked?: () => void }) {
  const [timetable, setTimetable] = useState<Timetable>();
  const [failed, setFailed] = useState(false);
  const retry = useCityStore((s) => s.retry);
  useEffect(() => {
    setFailed(false);
    loadTimetable().then(setTimetable, () => setFailed(true));
  }, [retry]);
  const [from, setFrom] = useState<Endpoint | null>(null);
  const [to, setTo] = useState<Endpoint | null>(null);
  // OSM-mapped stops (the only source that knows stops such as Urvasi) and named places, for the pickers.
  const [mapped, setMapped] = useState<MappedBuses>();
  const [places, setPlaces] = useState<LocalPlaces>();
  useEffect(() => {
    loadMappedBuses().then(setMapped, () => undefined);
    loadLocalPlaces().then(setPlaces, () => undefined);
  }, []);
  // "A to B" from the top search: each end is the first suggestion its picker would make for that text.
  const request = useCityStore((s) => s.busPlan);
  const done = useRef(0);
  useEffect(() => {
    if (!request || done.current === request.key || !mapped || !places) return;
    done.current = request.key;
    const a = suggest(request.from, schedule, mapped, places)[0];
    const b = suggest(request.to, schedule, mapped, places)[0];
    setFrom(a ? a.pick() : null);
    setTo(b ? b.pick() : null);
  }, [request, mapped, places, schedule]);
  /** The two ends as "buses from A to B" takes them: the point and the stop points of the same name beside it. */
  const ab = useMemo(() => {
    if (!from?.at || !to?.at) return undefined;
    const stops = [...schedule.stops, ...(mapped?.stops ?? [])];
    // Each end also counts the stops named after it nearby ("MVP Colony" the stop, and "MVP", "MVP Colony Bus Stop").
    return { from: endAt(from.label, from.at, stops, { area: from.label }), to: endAt(to.label, to.at, stops, { area: to.label }) };
  }, [from, to, schedule, mapped]);

  const result = useMemo(() => (timetable && from && to ? plan(timetable, schedule, from, to, Math.floor(minute)) : undefined), [timetable, schedule, from, to, Math.floor(minute / 5)]); // eslint-disable-line react-hooks/exhaustive-deps
  const none = result && !result.direct.length && !result.change.length;

  return (
    <div className="thin-scrollbar mt-2 min-h-[72px] flex-1 overflow-y-auto">
      <Picker label="From" value={from} onChange={setFrom} schedule={schedule} mapped={mapped} places={places} />
      <div className="my-1 flex items-center gap-2">
        <span className="h-px flex-1 bg-ink/10" />
        <button
          type="button"
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
          disabled={!from && !to}
          className="rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold text-ink/65 max-md:min-h-10 hover:bg-ink/[0.06] disabled:opacity-40"
        >
          ⇅ Swap
        </button>
        <span className="h-px flex-1 bg-ink/10" />
      </div>
      <Picker label="To" value={to} onChange={setTo} schedule={schedule} mapped={mapped} places={places} />

      {failed && <LoadError className="mt-2">The bus timetable could not be loaded.</LoadError>}
      {!from || !to ? (
        <p className="mt-3 text-[12px] leading-snug text-ink/65">Pick a bus stop, a landmark or a place for both ends. Buses leaving from {formatClock(minute)} IST on, as published.</p>
      ) : !result ? (
        failed ? null : <p className="mt-3 text-[12.5px] text-ink/65">Looking…</p>
      ) : (
        <>
          {ab && <AbList schedule={schedule} from={ab.from} to={ab.to} minute={minute} onPicked={onPicked} />}
          {ab && (result.direct.length > 0 || result.change.length > 0) && <h4 className="mt-4 border-t border-ink/10 pt-3 text-[12.5px] font-bold">Timed journeys, stop to stop</h4>}
          {(!from.stops.length || !to.stops.length) && (
            <p className="mt-3 text-[12.5px] text-danger">No bus stop within 1.2 km of {!from.stops.length ? from.label : to.label}.</p>
          )}
          {none && from.stops.length > 0 && to.stops.length > 0 && (
            <p className="mt-3 text-[12.5px] text-ink/65">No bus runs between these in the next four hours, even with one change. Try another time or nearby stop.</p>
          )}
          {result.direct.length > 0 && <JourneyList title="Direct buses" journeys={result.direct} schedule={schedule} minute={minute} />}
          {result.change.length > 0 && <JourneyList title={result.direct.length ? 'Faster with a change' : 'With one change'} journeys={result.change} schedule={schedule} minute={minute} />}
          {(result.direct.length > 0 || result.change.length > 0) && (
            <p className="mt-2 text-[10.5px] leading-snug text-ink/65">
              Walks are straight-line distances at 75 m a minute, not routed. Only the feed’s stops are used; buses may stop in between. Scheduled, not live.
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function JourneyList({ title, journeys, schedule, minute }: { title: string; journeys: Journey[]; schedule: BusSchedule; minute: number }) {
  return (
    <section className="mt-3">
      <h4 className="text-[12.5px] font-bold">{title}</h4>
      <ul className="mt-1 space-y-1.5">
        {journeys.map((j) => (
          <li key={j.legs.map((l) => `${l.route}:${l.trip}`).join('>')} className="rounded-xl bg-ink/[0.04] p-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-[13px] font-semibold tabular-nums">
                {formatClock(j.depart)} → {formatClock(j.arrive)}
              </span>
              <span className="text-[11px] text-ink/65 tabular-nums">
                {j.arrive - j.depart} min{j.depart - minute >= 1 ? ` · leaves in ${Math.round(j.depart - minute)} min` : ' · leaving now'}
              </span>
            </div>
            {j.walkIn > 0 && <p className="mt-0.5 text-[11px] text-ink/65">Walk about {Math.round(j.walkIn)} m ({walkMinutes(j.walkIn)} min) to {j.legs[0].from.name}</p>}
            {j.legs.map((l, i) => (
              <LegRow key={`${l.route}:${l.trip}`} leg={l} schedule={schedule} change={i > 0 ? l.board - j.legs[i - 1].alight : undefined} />
            ))}
            {j.walkOut > 0 && <p className="mt-0.5 text-[11px] text-ink/65">Then walk about {Math.round(j.walkOut)} m ({walkMinutes(j.walkOut)} min)</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function LegRow({ leg, schedule, change }: { leg: Leg; schedule: BusSchedule; change?: number }) {
  const r = schedule.routes[leg.route];
  return (
    <>
      {change !== undefined && <p className="mt-1 text-[11px] font-semibold text-ink/65">Change at {leg.from.name}, wait {change} min</p>}
      <button
        type="button"
        onClick={() => useCityStore.getState().openBusDeparture(leg.route, leg.trip)}
        title={`Service ${leg.service}: open this route`}
        className="mt-1 flex w-full items-center gap-2 rounded-lg px-1 py-1 text-left max-md:min-h-10 hover:bg-ink/[0.06]"
      >
        <span className="w-[44px] flex-none rounded-md py-0.5 text-center font-mono text-[11px] font-bold text-white" style={{ background: BUS_TYPE_COLORS[r.type] }}>
          {r.osmRef || r.code}
        </span>
        <span className="min-w-0 flex-1 text-[12px] leading-tight">
          <span className="block truncate font-semibold">
            {leg.from.name} → {leg.to.name}
          </span>
          <span className="block text-[11px] text-ink/65 tabular-nums">
            {formatClock(leg.board)}–{formatClock(leg.alight)} · {leg.between} {leg.between === 1 ? 'stop' : 'stops'} between
          </span>
        </span>
      </button>
    </>
  );
}

/** What the pickers suggest for a text: landmarks, timetabled stops, OSM-mapped stops (Urvasi), then named places. */
function suggest(text: string, schedule: BusSchedule, mapped?: MappedBuses, places?: LocalPlaces) {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const stops = schedule.searchStops(q).slice(0, 5).map((p) => ({ key: `s${p.id}`, name: p.name, note: 'Bus stop', pick: () => stopEndpoint(p) }));
  const landmarks = LANDMARKS.filter((l) => [l.name, l.shortName].some((s) => s.toLowerCase().includes(q)))
    .slice(0, 3)
    .map((l) => ({ key: l.id, name: l.name, note: 'Landmark · nearest stops', pick: () => pointEndpoint(l.name, l.location, schedule) }));
  const seen = new Set([...landmarks, ...stops].map((o) => o.name.toLowerCase()));
  const fresh = <T extends { name: string }>(o: T) => {
    const k = o.name.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };
  const mappedStops = (mapped?.stops ?? [])
    .filter((p) => p.name.toLowerCase().includes(q))
    .filter(fresh)
    .slice(0, 3)
    .map((p) => ({ key: `m${p.id}`, name: p.name, note: 'Bus stop · mapped in OpenStreetMap', pick: () => pointEndpoint(p.name, p, schedule) }));
  const named = q.length < 3 || !places ? [] : places
    .search(q, 4)
    .filter(fresh)
    .slice(0, 3)
    .map((p) => ({ key: `p${p.id}`, name: p.name, note: `${p.kind ?? 'Place'} · nearest stops`, pick: () => pointEndpoint(p.name, p.location, schedule) }));
  return [...landmarks, ...stops, ...mappedStops, ...named];
}

/** A text field that suggests bus stops (timetabled and OSM-mapped), landmarks and named places. */
function Picker({ label, value, onChange, schedule, mapped, places }: { label: string; value: Endpoint | null; onChange: (e: Endpoint | null) => void; schedule: BusSchedule; mapped?: MappedBuses; places?: LocalPlaces }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState<string>();
  const q = text.trim().toLowerCase();
  const options = useMemo(() => suggest(q, schedule, mapped, places), [q, schedule, mapped, places]);

  return (
    <div className="relative">
      {value ? (
        <div className="flex items-center gap-2 rounded-xl border border-ink/15 bg-card px-3 py-1.5 text-[13px] max-md:min-h-10">
          <span className="w-9 flex-none text-[10.5px] font-bold tracking-[0.05em] text-ink/65 uppercase">{label}</span>
          <span className="min-w-0 flex-1 truncate font-semibold">{value.label}</span>
          <button type="button" onClick={() => onChange(null)} aria-label={`Change ${label.toLowerCase()}`} className="max-md:tap max-md:relative text-[12px] font-semibold text-primary">
            Change
          </button>
        </div>
      ) : (
        <>
          <input
            type="search"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && options[0]) {
                onChange(options[0].pick());
                setText('');
              }
            }}
            placeholder={`${label}: stop or landmark`}
            aria-label={`${label}: bus stop or landmark`}
            className="w-full rounded-xl border border-ink/15 bg-card px-3 py-1.5 text-[13px] max-md:min-h-10"
          />
          {locating && <p className="mt-1 text-[12px] text-primary">{locating}</p>}
          {open && !q && (
            <ul className="glass-dark absolute top-full right-0 left-0 z-10 mt-1 max-h-[220px] overflow-auto rounded-xl p-1">
              {!q && (
                <li>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setOpen(false);
                      setLocating('Finding you…');
                      whereAmI().then(
                        (here) => {
                          setLocating(undefined);
                          onChange(pointEndpoint('My location', here, schedule));
                        },
                        (e) => setLocating(e instanceof Error ? e.message : 'Your location could not be found.'),
                      );
                    }}
                    className="flex w-full flex-col rounded-lg px-2 py-1.5 text-left text-[12.5px] font-semibold hover:bg-ink/[0.06]"
                  >
                    My location
                    <small className="text-[11px] font-medium text-ink/65">Nearest stops within 1.2 km · stays in your browser</small>
                  </button>
                </li>
              )}
            </ul>
          )}
          {open && options.length > 0 && (
            <ul className="glass-dark absolute top-full right-0 left-0 z-10 mt-1 max-h-[220px] overflow-auto rounded-xl p-1">
              {options.map((o) => (
                <li key={o.key}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange(o.pick());
                      setText('');
                      setOpen(false);
                    }}
                    className="flex w-full flex-col rounded-lg px-2 py-1.5 text-left text-[12.5px] font-semibold hover:bg-ink/[0.06]"
                  >
                    {o.name}
                    <small className="text-[11px] font-medium text-ink/65">{o.note}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
