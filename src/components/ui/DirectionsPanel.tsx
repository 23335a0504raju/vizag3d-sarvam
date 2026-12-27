import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { formatDistance } from '../../geo/distance';
import { whereAmI } from '../../services/busLinks';
import { busClock, formatClock, loadBuses, type BusPath, type BusSchedule } from '../../services/buses';
import { abEndOf, crowMetres, endpointOf, roadEnd, suggestEnds, type EndOption } from '../../services/dirEnds';
import { loadLocalPlaces, type LocalPlaces } from '../../services/localPlaces';
import { loadMappedBuses, type MappedBuses } from '../../services/osmBuses';
import { plan, walkMinutes, type Journey, type Leg } from '../../services/planner';
import { routing } from '../../services/registry';
import { runRoute } from '../../services/routeRunner';
import { loadTimetable, type Timetable } from '../../services/timetable';
import { selectSheetOpen, useCityStore, type DirEnd, type DirMode } from '../../store/useCityStore';
import type { AbOption } from '../../services/abBuses';
import { busWay, roadWay } from '../../services/spokenWay';
import { AbList, doorToDoor } from './AbList';
import { ListenWay } from './ListenWay';
import { CopyLink } from './CopyLink';
import { CloseIcon } from './icons';
import { LoadError } from './LoadError';
import { SheetGrip3, useIsPhone, type Sheet3 } from './PhoneSheet';

const MODES: { id: DirMode; label: string }[] = [
  { id: 'bus', label: 'Bus' },
  { id: 'walk', label: 'Walk' },
  { id: 'cycle', label: 'Cycle' },
  { id: 'drive', label: 'Drive' },
];

/** Typical speeds for a straight-line guess when road routing is not set up (m a minute), with the usual 1.3 detour. */
const CROW_SPEED: Record<Exclude<DirMode, 'bus'>, number> = { walk: 75, cycle: 230, drive: 450 };
const DETOUR = 1.3;

/** Short, for the tabs: "12 min", "1h 29m". */
const tabMinutes = (m: number) => {
  const r = Math.max(1, Math.round(m));
  return r < 60 ? `${r} min` : `${Math.floor(r / 60)}h${r % 60 ? ` ${r % 60}m` : ''}`;
};

export function formatMinutes(m: number) {
  const r = Math.max(1, Math.round(m));
  return r < 60 ? `${r} min` : r % 60 ? `${Math.floor(r / 60)} h ${r % 60} min` : `${r / 60} h`;
}

/**
 * Directions, as a street map has them: From and To with a swap, and Bus · Walk · Cycle · Drive. Bus lists every
 * timetabled bus from A to B door to door (AbList.tsx) and draws the picked one as walk, bus stretch, walk; the
 * others are routed on the road network by openrouteservice. A and B are pinned on the map and framed together. On a
 * wide screen it sits on the left; on a phone it is a three-height bottom sheet.
 */
export function DirectionsPanel() {
  const d = useCityStore((s) => s.directions);
  const isExploring = useCityStore((s) => s.isExploring);
  // On a phone the guide and the cards are bottom sheets too: the directions wait under them.
  // Phone: under the guide, a card, the trip plan or Map data (which fill the screen), only one sheet shows.
  const covered = useCityStore((s) => s.guideOpen || selectSheetOpen(s) || s.tripOpen || s.dataPanelOpen);
  const guideOpen = useCityStore((s) => s.guideOpen);
  const phone = useIsPhone();
  // On a wide screen beside the guide, whose answer lists the buses already: the two ends and the tabs only, until asked.
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [guideOpen, d.key]);
  const compact = guideOpen && !phone && !expanded && Boolean(d.from && d.to);
  const [size, setSize] = useState<Sheet3>('half');
  // The map frames A and B above the sheet: told its height (geo/engine.ts reframes when it grows to half).
  useEffect(() => useCityStore.getState().setDirSheet(phone ? size : 'peek'), [size, phone]);
  useEffect(() => {
    if (!d.open) return;
    // Both ends known: a peek (the way, the four tabs) over a map that shows it; one to type: the keyboard's height.
    setSize(d.from && d.to ? 'peek' : 'full');
  }, [d.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const [schedule, setSchedule] = useState<BusSchedule>();
  const [mapped, setMapped] = useState<MappedBuses>();
  const [places, setPlaces] = useState<LocalPlaces>();
  const [failed, setFailed] = useState(false);
  const retry = useCityStore((s) => s.retry);
  useEffect(() => {
    if (!d.open) return;
    setFailed(false);
    loadBuses().then(setSchedule, () => setFailed(true));
    loadMappedBuses().then(setMapped, () => undefined);
    loadLocalPlaces().then(setPlaces, () => undefined);
  }, [d.open, retry]);

  // Times for the tabs: the bus list's best door to door, and each road mode once it has been routed.
  // Tagged with the ends it was found for: the list reports it in the same commit the ends change in.
  const [busBestFor, setBusBest] = useState<{ minutes: number; label: string; key: string } | null>(null);
  const routingState = useCityStore((s) => s.routing);
  const stretch = useCityStore((s) => (s.busPath?.span ? s.busPath : null));
  const [roadTimes, setRoadTimes] = useState<Partial<Record<DirMode, number>>>({});
  // What Listen reads, reported by the tab's body: also offered on the phone's peek, where the body is folded away.
  const [sentence, setSentence] = useState<string>();
  const onSentence = useCallback((t: string | undefined) => setSentence(t), []);
  const endsKey = `${d.from?.name}|${d.from?.location.lon}|${d.to?.name}|${d.to?.location.lon}`;
  const busBest = busBestFor?.key === endsKey ? busBestFor : null;
  useEffect(() => setRoadTimes({}), [endsKey]);
  useEffect(() => {
    const r = routingState;
    if (r.status === 'ready' && r.route && d.from && d.to && r.from?.kind === 'place' && r.from.place.id === roadEnd(d.from, 'a').place.id && r.to?.kind === 'place' && r.to.place.id === roadEnd(d.to, 'b').place.id)
      setRoadTimes((t) => ({ ...t, [r.mode]: r.route!.durationS / 60 }));
  }, [routingState]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d.open || !isExploring) return null;
  const { openDirections, closeDirections } = useCityStore.getState();
  const setEnd = (which: 'from' | 'to', end: DirEnd | null) => openDirections({ [which]: end });
  const ready = Boolean(d.from && d.to);
  // The bus drawn on the map (picked here or by the guide), by the number on it.
  const drawn = stretch && schedule ? schedule.routes[stretch.route].osmRef || schedule.routes[stretch.route].code : undefined;
  const tabTime = (m: DirMode) => (m === 'bus' ? (busBest ? tabMinutes(busBest.minutes) : undefined) : roadTimes[m] !== undefined ? tabMinutes(roadTimes[m]!) : undefined);

  return (
    <div
      role="region"
      aria-label="Directions"
      data-map-cover
      data-sheet={size}
      data-compact={compact}
      className={`group/sheet glass thin-scrollbar absolute right-[64px] bottom-9 left-2.5 z-[8] flex flex-col overflow-y-auto rounded-[22px] p-3.5 max-md:pt-5 md:top-[96px] md:right-auto md:bottom-auto md:left-6 md:max-h-[calc(100%-184px)] md:w-[360px] ${
        phone ? (size === 'full' ? 'h-[80svh]' : size === 'half' ? 'h-[52svh]' : '') : ''
      } ${covered ? 'max-md:hidden' : ''}`}
    >
      {phone && <SheetGrip3 size={size} onSize={setSize} />}
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-[18px] font-medium max-md:text-[17px]">Directions</h3>
        <span className="flex-1" />
        {phone && ready && sentence && (
          <span className="hidden max-md:group-data-[sheet=peek]/sheet:block">
            <ListenWay text={sentence} compact />
          </span>
        )}
        {ready && (d.from?.kind !== 'your location' || d.to?.kind !== 'your location') && (
          <span className="max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[compact=true]/sheet:hidden">
            <CopyLink />
          </span>
        )}
        <button type="button" onClick={closeDirections} aria-label="Close directions" title="Close directions" className="max-md:tap max-md:relative grid h-7 w-7 flex-none place-items-center rounded-full text-ink/65 hover:bg-ink/[0.06] hover:text-ink">
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Phone peek: the two ends and the best way, one tap from the rest. */}
      <button type="button" onClick={() => (phone ? setSize('half') : setExpanded(true))} className="mt-1.5 hidden w-full items-center gap-2 text-left max-md:group-data-[sheet=peek]/sheet:flex md:group-data-[compact=true]/sheet:flex">
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
          <Letter which="A" /> {d.from?.name ?? 'Start?'} <span className="text-ink/50">→</span> <Letter which="B" /> {d.to?.name ?? 'Where to?'}
        </span>
        <span className="flex-none text-[12px] font-semibold text-primary">{d.mode === 'bus' && drawn ? drawn : d.mode === 'bus' && busBest ? busBest.label : 'More'} {phone ? '↑' : '▾'}</span>
      </button>


      <div className="mt-2 flex items-stretch gap-2 max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[compact=true]/sheet:hidden">
          <div className="min-w-0 flex-1 space-y-1.5">
            <EndField which="A" label="From" value={d.from} onChange={(e) => setEnd('from', e)} schedule={schedule} mapped={mapped} places={places} autoFocus={!d.from} focusKey={d.key} onFocus={() => phone && setSize('full')} />
            <EndField which="B" label="To" value={d.to} onChange={(e) => setEnd('to', e)} schedule={schedule} mapped={mapped} places={places} autoFocus={Boolean(d.from) && !d.to} focusKey={d.key} onFocus={() => phone && setSize('full')} />
          </div>
          <button
            type="button"
            onClick={() => openDirections({ from: d.to, to: d.from })}
            disabled={!d.from && !d.to}
            aria-label="Swap start and destination"
            title="Swap"
            className="grid w-9 flex-none place-items-center self-center rounded-full text-[18px] text-ink/65 max-md:min-h-10 hover:bg-ink/[0.06] hover:text-ink disabled:opacity-40"
          >
            ⇅
          </button>
      </div>

        <div
          className="mt-2.5 grid grid-cols-4 gap-1 rounded-xl bg-ink/[0.05] p-0.5"
          role="tablist"
          aria-label="How to go"
          onKeyDown={(e) => {
            // Tabs as a keyboard expects: arrows, Home and End move between them, the focus going along.
            const i = MODES.findIndex((m) => m.id === d.mode);
            const next = e.key === 'ArrowRight' ? (i + 1) % MODES.length : e.key === 'ArrowLeft' ? (i + MODES.length - 1) % MODES.length : e.key === 'Home' ? 0 : e.key === 'End' ? MODES.length - 1 : -1;
            if (next < 0) return;
            e.preventDefault();
            openDirections({ mode: MODES[next].id });
            (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
          }}
        >
          {MODES.map((m) => {
            const t = ready ? tabTime(m.id) : undefined;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={d.mode === m.id}
                tabIndex={d.mode === m.id ? 0 : -1}
                onClick={() => openDirections({ mode: m.id })}
                className={`flex min-h-[38px] flex-col items-center justify-center rounded-[10px] px-1 text-[12px] leading-tight font-semibold transition-colors max-md:min-h-11 ${
                  d.mode === m.id ? 'bg-card text-ink shadow-sm' : 'text-ink/65 hover:text-ink'
                }`}
              >
                {m.label}
                {t && <small className="font-mono text-[10.5px] font-medium tabular-nums text-ink/65">{t}</small>}
              </button>
            );
          })}
        </div>

      <div className="max-md:group-data-[sheet=peek]/sheet:hidden md:group-data-[compact=true]/sheet:hidden">
        {failed && d.mode === 'bus' && <LoadError className="mt-2">The bus timetable could not be loaded.</LoadError>}
        {!ready ? (
          <p className="mt-3 text-[12.5px] leading-snug text-ink/65">
            {d.from || d.to ? `Where ${d.from ? 'to' : 'from'}? ` : ''}Type a place, a bus stop or a landmark, or pick My location.
          </p>
        ) : d.mode === 'bus' ? (
          schedule ? (
            <BusBody schedule={schedule} mapped={mapped} from={d.from!} to={d.to!} onSentence={onSentence} onBest={(b) => setBusBest(b && { ...b, key: endsKey })} onPicked={() => phone && setSize('peek')} />
          ) : (
            !failed && <p className="mt-3 text-[12.5px] text-ink/65">Loading the bus timetable…</p>
          )
        ) : (
          <RoadBody mode={d.mode} from={d.from!} to={d.to!} onSentence={onSentence} />
        )}
      </div>
    </div>
  );
}

/** Tells the panel what the shown tab's Listen reads (cleared when the tab's body changes or goes). */
function Report({ text, to }: { text: string | undefined; to: (t: string | undefined) => void }) {
  useEffect(() => {
    to(text);
    return () => to(undefined);
  }, [text, to]);
  return null;
}

function Letter({ which }: { which: 'A' | 'B' }) {
  return (
    <span aria-hidden className={`inline-grid h-[18px] w-[18px] flex-none place-items-center rounded-full align-[-3px] text-[10.5px] font-extrabold text-white ${which === 'A' ? 'bg-[#1e8e3e]' : 'bg-[#d93025]'}`}>
      {which}
    </span>
  );
}

/** One end: a text box that suggests places, stops and landmarks (and My location), showing the picked name. */
function EndField({ which, label, value, onChange, schedule, mapped, places, autoFocus, focusKey, onFocus }: { which: 'A' | 'B'; label: string; value: DirEnd | null; onChange: (e: DirEnd | null) => void; schedule?: BusSchedule; mapped?: MappedBuses; places?: LocalPlaces; autoFocus?: boolean; focusKey: number; onFocus?: () => void }) {
  const [text, setText] = useState(value?.name ?? '');
  const [editing, setEditing] = useState(false);
  const [locating, setLocating] = useState<string>();
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing) setText(value?.name ?? '');
  }, [value, editing]);
  // Opened for this end (a card's "Directions", the rail): the box takes the focus. Not on a phone, where the
  // keyboard would cover the map before anything is typed.
  useEffect(() => {
    if (autoFocus && window.matchMedia('(min-width: 768px)').matches) input.current?.focus();
  }, [focusKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = editing ? text.trim() : '';
  const options = useMemo(() => (q ? suggestEnds(q, schedule, mapped, places) : []), [q, schedule, mapped, places]);
  useEffect(() => setActive(0), [q]);
  const pick = (end: DirEnd) => {
    onChange(end);
    setEditing(false);
    input.current?.blur();
  };
  const mine = async () => {
    setEditing(false);
    input.current?.blur();
    setLocating('Finding you…');
    try {
      const here = await whereAmI();
      setLocating(undefined);
      onChange({ name: 'My location', location: here, kind: 'your location' });
    } catch (e) {
      setLocating(e instanceof Error ? e.message : 'Your location could not be found.');
    }
  };
  // My location while the box is empty; typing, the matches (Enter takes the first).
  const list: (EndOption | 'me')[] = !editing ? [] : q ? options : ['me'];

  return (
    <div className="relative">
      <div className="flex items-center gap-2 rounded-xl border border-ink/15 bg-card px-2.5 focus-within:border-primary/60">
        <Letter which={which} />
        <input
          ref={input}
          type="text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setEditing(true);
          }}
          onFocus={(e) => {
            setEditing(true);
            e.currentTarget.select();
            onFocus?.();
          }}
          onBlur={() => window.setTimeout(() => setEditing(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
            } else if (e.key === 'Enter') {
              const o = list[active];
              if (o === 'me') void mine();
              else if (o) pick(o.end);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditing(false);
              setText(value?.name ?? '');
              input.current?.blur();
            }
          }}
          placeholder={label === 'From' ? 'Start: place, stop or landmark' : 'Where to?'}
          aria-label={label}
          autoComplete="off"
          className="h-9 min-w-0 flex-1 bg-transparent text-[13.5px] font-semibold outline-none placeholder:font-medium placeholder:text-ink/45 max-md:h-10"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange(null);
              setText('');
              input.current?.focus();
            }}
            aria-label={`Clear ${label.toLowerCase()}`}
            className="max-md:tap max-md:relative grid h-6 w-6 flex-none place-items-center rounded-full text-ink/55 hover:bg-ink/[0.06]"
          >
            <CloseIcon className="h-3 w-3" />
          </button>
        )}
      </div>
      {locating && <p className="mt-1 text-[12px] text-primary">{locating}</p>}
      {list.length > 0 && (
        <ul role="listbox" aria-label={`${label} suggestions`} className="glass-dark absolute top-full right-0 left-0 z-20 mt-1 max-h-[240px] overflow-auto rounded-xl p-1">
          {list.map((o, i) => (
            <li key={o === 'me' ? 'me' : o.key}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (o === 'me' ? void mine() : pick(o.end))}
                className={`flex w-full flex-col rounded-lg px-2 py-1.5 text-left text-[12.5px] font-semibold max-md:min-h-10 ${i === active ? 'bg-ink/[0.08]' : 'hover:bg-ink/[0.06]'}`}
              >
                {o === 'me' ? 'My location' : o.name}
                <small className="text-[11px] font-medium text-ink/65">{o === 'me' ? 'Where your browser says you are · not sent anywhere' : o.note}</small>
              </button>
            </li>
          ))}
          {q.length >= 2 && !options.length && <li className="px-2 py-1.5 text-[12px] text-ink/65">Nothing called “{q}” yet. Try a nearby stop or area.</li>}
        </ul>
      )}
    </div>
  );
}

/** By bus: every bus from A to B door to door, then the timetable's stop-to-stop journeys (with a change). */
function BusBody({ schedule, mapped, from, to, onBest, onPicked, onSentence }: { schedule: BusSchedule; mapped?: MappedBuses; from: DirEnd; to: DirEnd; onSentence: (t: string | undefined) => void; onBest: (b: { minutes: number; label: string } | null) => void; onPicked: () => void }) {
  const offset = useCityStore((s) => s.busOffset);
  const [minute, setMinute] = useState(() => Math.floor(busClock(offset)));
  // The clock offset `minute` was worked out with: set with it, so the list and its "new leave time" agree.
  const [minuteOffset, setMinuteOffset] = useState(offset);
  useEffect(() => {
    const tick = () => {
      const o = useCityStore.getState().busOffset;
      setMinute(Math.floor(busClock(o)));
      setMinuteOffset(o);
    };
    tick();
    const t = window.setInterval(tick, 15_000);
    return () => window.clearInterval(t);
  }, [offset]);
  // Memoised: AbList takes a new A or B as new ends (and clears the drawn stretch).
  const ab = useMemo(() => ({ from: abEndOf(from, schedule, mapped), to: abEndOf(to, schedule, mapped) }), [from, to, schedule, mapped]);
  const [timetable, setTimetable] = useState<Timetable>();
  useEffect(() => {
    loadTimetable().then(setTimetable, () => undefined);
  }, []);
  const ends = useMemo(() => ({ from: endpointOf(from, schedule), to: endpointOf(to, schedule) }), [from, to, schedule]);
  const result = useMemo(() => (timetable ? plan(timetable, schedule, ends.from, ends.to, minute) : undefined), [timetable, schedule, ends, Math.floor(minute / 5)]); // eslint-disable-line react-hooks/exhaustive-deps
  const [journeys, setJourneys] = useState(false);
  const [abCount, setAbCount] = useState<number>();
  const draw = (p: BusPath | null) => useCityStore.getState().showBusStretch(p);
  const tooNear = crowMetres(from, to) < 500;
  const [shown, setShown] = useState<AbOption | null>(null);
  const onShown = useCallback((o: AbOption | null) => setShown(o), []);
  const shownTime = shown ? doorToDoor(shown, minute) : undefined;
  const sentence = shown && shownTime ? busWay(from.name, to.name, shown, shownTime) : tooNear ? roadWay(from.name, to.name, 'walk', crowMetres(from, to), (crowMetres(from, to) * DETOUR) / CROW_SPEED.walk, true) : undefined;
  const count = (result?.direct.length ?? 0) + (result?.change.length ?? 0);

  return (
    <div className="mt-2.5">
      <LeaveAt minute={minute} offset={offset} />
      {sentence && <ListenWay text={sentence} />}
      <Report text={sentence} to={onSentence} />
      {tooNear ? (
        <p className="mt-2 text-[12.5px] leading-snug text-ink/75">
          {from.name} and {to.name} are {Math.round(crowMetres(from, to))} m apart: walking is quicker than any bus.
        </p>
      ) : (
        <AbList
          schedule={schedule}
          from={ab.from}
          to={ab.to}
          minute={minute}
          onPath={draw}
          onPicked={onPicked}
          autoPick
          byArrival
          onShown={onShown}
          pickKey={`${Math.round(minuteOffset)}`}
          onBest={(b) => {
            onBest(b);
            setAbCount(b ? 1 : 0);
          }}
        />
      )}
      {result && count > 0 && (
        <section className="mt-3 border-t border-ink/10 pt-2.5">
          <button type="button" onClick={() => setJourneys((v) => !v)} aria-expanded={journeys || abCount === 0} className="flex w-full items-center justify-between text-left text-[12.5px] font-bold max-md:min-h-10">
            Timed journeys, stop to stop ({count}{result.change.length ? ', some with a change' : ''})
            <span aria-hidden className={`transition-transform ${journeys || abCount === 0 ? 'rotate-180' : ''}`}>▾</span>
          </button>
          {(journeys || abCount === 0) && (
            <>
              {result.direct.length > 0 && <JourneyList title="Direct buses" journeys={result.direct} schedule={schedule} minute={minute} />}
              {result.change.length > 0 && <JourneyList title={result.direct.length ? 'Faster with a change' : 'With one change'} journeys={result.change} schedule={schedule} minute={minute} />}
              <p className="mt-2 text-[10.5px] leading-snug text-ink/65">Published timetable, timing points only. Walks are straight lines at 75 m a minute. Scheduled, not live.</p>
            </>
          )}
        </section>
      )}
      {result && !count && abCount === 0 && <p className="mt-3 text-[12.5px] text-ink/65">No bus runs between these in the next four hours, even with one change. Try Walk or Drive, or a nearby stop.</p>}
    </div>
  );
}

/**
 * "Leave at": the time the bus list plans from. It is the bus clock (the bus panel's slider), so the buses on the map
 * are those of that time too; Now goes back to the present. Today only: the timetable has no dates.
 */
function LeaveAt({ minute, offset }: { minute: number; offset: number }) {
  const { setBusOffset, busNow } = useCityStore.getState();
  const speed = useCityStore((s) => s.busSpeed);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink/70">
      <label className="flex items-center gap-1.5">
        <span>{offset === 0 && speed === 1 ? 'Leaving now,' : 'Leaving at'}</span>
        <input
          type="time"
          step={60}
          value={formatClock(minute)}
          onChange={(e) => {
            const [h, m] = e.target.value.split(':').map(Number);
            if (Number.isFinite(h) && Number.isFinite(m)) setBusOffset(h * 60 + m - busClock(0));
          }}
          aria-label="Leave at, time today (IST)"
          className="h-8 rounded-lg border border-ink/15 bg-card px-1.5 font-mono text-[12.5px] font-semibold text-ink tabular-nums max-md:h-10"
        />
        <span>IST</span>
      </label>
      {(offset !== 0 || speed !== 1) && (
        <button type="button" onClick={busNow} className="max-md:tap relative rounded-full px-2 py-0.5 text-[12px] font-semibold text-primary hover:bg-primary/10">
          Leave now
        </button>
      )}
    </div>
  );
}

/** On foot, by cycle or by road: openrouteservice's route, drawn and framed; a straight-line guess without it. */
function RoadBody({ mode, from, to, onSentence }: { mode: Exclude<DirMode, 'bus'>; from: DirEnd; to: DirEnd; onSentence: (t: string | undefined) => void }) {
  const r = useCityStore((s) => s.routing);
  const a = roadEnd(from, 'a');
  const b = roadEnd(to, 'b');
  const isMine = (x: typeof r) => x.from?.kind === 'place' && x.from.place.id === a.place.id && x.to?.kind === 'place' && x.to.place.id === b.place.id && x.mode === mode;
  const mine = isMine(r);
  useEffect(() => {
    // Checked against the store now, not this render: the guide asks for the same route right after opening the
    // panel, and asking again cancelled its request ("the route could not be calculated", with the route drawn).
    if (!routing || isMine(useCityStore.getState().routing)) return;
    useCityStore.getState().setRouteEnds({ from: a, to: b, mode });
    void runRoute();
  }, [mine, mode, a.place.id, b.place.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the road tab (to Bus, or closing) takes its line off the map.
  useEffect(() => () => useCityStore.getState().clearRoute(), []);

  if (!routing) {
    const m = crowMetres(from, to);
    return (
      <div className="mt-3 text-[12.5px] leading-snug">
        <p>
          <b className="font-semibold tabular-nums">{formatDistance(m)}</b> in a straight line, so about <b className="font-semibold tabular-nums">{formatMinutes((m * DETOUR) / CROW_SPEED[mode])}</b> {mode === 'walk' ? 'on foot' : mode === 'cycle' ? 'by cycle' : 'by road'}.
        </p>
        <ListenWay text={roadWay(from.name, to.name, mode, m, (m * DETOUR) / CROW_SPEED[mode], true)} />
        <Report text={roadWay(from.name, to.name, mode, m, (m * DETOUR) / CROW_SPEED[mode], true)} to={onSentence} />
        <p className="mt-1.5 text-[11.5px] text-ink/65">Road routes are not set up on this copy of the site (openrouteservice), so this is a guess from the distance, not a route.</p>
      </div>
    );
  }
  if (!mine || r.status === 'loading' || r.status === 'idle') return <p className="mt-3 text-[12.5px] text-ink/65">Finding a route…</p>;
  if (r.status === 'error') return <p className="mt-3 text-[12.5px] leading-snug text-danger">{r.error}</p>;
  if (!r.route) return null;
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <b className="text-[20px] font-semibold tabular-nums">{formatMinutes(r.route.durationS / 60)}</b>
        <span className="text-[13.5px] font-semibold text-ink/75 tabular-nums">{formatDistance(r.route.distanceM)}</span>
        {r.route.ascentM !== undefined && (
          <span className="font-mono text-[11.5px] text-ink/65 tabular-nums">
            ↑{Math.round(r.route.ascentM)} m ↓{Math.round(r.route.descentM ?? 0)} m
          </span>
        )}
      </div>
      <p className="mt-1 text-[12px] text-ink/65">
        {mode === 'drive' ? 'By car, bike, auto or taxi, at typical speeds; no live traffic.' : mode === 'cycle' ? 'By bicycle on the road network.' : 'On foot, on the mapped roads and paths.'}
      </p>
      <button type="button" onClick={() => useCityStore.getState().focusRoute()} className="mt-2 h-8 rounded-full bg-ink/[0.06] px-3.5 text-[12px] font-semibold hover:bg-ink/[0.1] max-md:h-10">
        Show the whole route
      </button>
      <ListenWay text={roadWay(from.name, to.name, mode, r.route.distanceM, r.route.durationS / 60)} />
      <Report text={roadWay(from.name, to.name, mode, r.route.distanceM, r.route.durationS / 60)} to={onSentence} />
      <p className="mt-2 text-[10.5px] leading-snug text-ink/65">
        Route {r.route.fromCache ? '(cached) ' : ''}by {r.route.provider.attribution}. Times are estimates.
      </p>
    </div>
  );
}

export function JourneyList({ title, journeys, schedule, minute }: { title: string; journeys: Journey[]; schedule: BusSchedule; minute: number }) {
  return (
    <section className="mt-2">
      <h4 className="text-[12px] font-bold text-ink/80">{title}</h4>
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
