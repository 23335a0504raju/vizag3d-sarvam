/**
 * A visit of several days, planned by Sarvam 105B and checked by the app. The model chooses which of the 14 landmarks
 * go on which day, in what order and at about what time, and writes a theme and a reason for each, in the user's
 * language; it may only use the landmarks it is given (any other id is dropped). The app then works out how to get
 * from one place to the next with the published bus timetable (or on foot when it is close), so every bus number and
 * time in the plan comes from the timetable, not from the model.
 */
import { LANDMARKS, getLandmark } from '../data/landmarks';
import { landmarkName } from '../data/landmarkNames';
import type { Landmark, LonLat } from '../types';
import { formatClock, loadBuses, metresBetween, type BusSchedule } from './buses';
import { plan, pointEndpoint, walkMinutes, type Journey } from './planner';
import { loadTimetable, type Timetable } from './timetable';

export type Hop =
  | { kind: 'bus'; journey: Journey }
  | { kind: 'walk'; metres: number; minutes: number }
  /** No bus in the timetable for this hop at that time: the straight-line distance only. */
  | { kind: 'none'; metres: number };

export interface TripStop {
  landmark: string;
  /** Minutes after midnight: when you get there (from the bus or walk), else the suggested time. */
  arrive: number;
  /** The model's suggestion, minutes after midnight. */
  suggested: number;
  /** Suggested time to spend there, minutes (a suggestion, not data). */
  stay: number;
  why: string;
  /** The place's name in the plan's language, from the model (Telugu or Hindi plans only). */
  local?: string;
  from: string;
  hop: Hop;
}

export interface TripDay {
  theme: string;
  stops: TripStop[];
}

export interface TripPlan {
  id: number;
  title: string;
  start: { label: string; location: LonLat };
  days: TripDay[];
  /** sarvam: chosen by the model; fallback: the model's answer was unusable, so the app grouped places by distance. */
  madeBy: 'sarvam' | 'fallback';
  lang: 'te-IN' | 'hi-IN' | 'en-IN';
}

const LANG = { 'te-IN': 'Telugu (Telugu script)', 'hi-IN': 'Hindi (Devanagari script)', 'en-IN': 'English' } as const;
/** Closer than this, walk (straight line). */
const WALK_M = 1200;
/** How far to look for a stop when none within the usual walk has a bus. */
const WIDE_M = 2500;
const DAY_START = 8 * 60 + 30;

interface ModelPlan {
  title?: string;
  days?: { theme?: string; stops?: { id?: string; time?: string; stay_minutes?: number; why?: string }[] }[];
}

const hhmm = (t: unknown, fallback: number) => {
  const m = typeof t === 'string' ? t.match(/^(\d{1,2})[:.](\d{2})/) : null;
  const v = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  return v >= 6 * 60 && v <= 22 * 60 ? v : fallback;
};

function prompt(days: number, lang: keyof typeof LANG, start: string, interests: string): string {
  const places = LANDMARKS.map(
    (l) => `${l.id}: ${l.name} | ${l.area} | ${l.category} | ${l.location.lat.toFixed(4)},${l.location.lon.toFixed(4)}${l.best ? ` | best: ${l.best}` : ''} | ${l.tagline}`,
  ).join('\n');
  return [
    `Plan a ${days}-day visit to Visakhapatnam (Vizag) for a visitor starting each day from ${start}.${interests ? ` They like: ${interests}.` : ''}`,
    'Use ONLY these places (id: name | area | kind | lat,lon | best time if known | what it is):',
    places,
    'Rules: each place at most once; 2 to 4 places a day (fewer when there are more days than places allow); put places that are near each other (by lat,lon) on the same day, in an order that avoids going back and forth; temples in the morning, beaches and viewpoints in the late afternoon; days start around 09:00 and end by 20:00.',
    'For each place give a suggested arrival time (HH:MM, 24-hour), minutes to spend there, and one short sentence on what to do or see there. Do not repeat the description word for word, and do not mention the time of day (the bus times may move the visit). Use no facts that are not given: nothing about crowds, food, ticket prices, opening hours, distances or what is nearby.',
    `Write "title", "theme" and "why" in ${LANG[lang]}; keep the ids exactly as given.`,
    'Reply with JSON only, no other text: {"title":"...","days":[{"theme":"...","stops":[{"id":"...","time":"09:00","stay_minutes":90,"why":"..."}]}]}',
  ].join('\n');
}

function parse(text: string): ModelPlan | undefined {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return undefined;
  try {
    return JSON.parse(text.slice(a, b + 1)) as ModelPlan;
  } catch {
    return undefined;
  }
}

async function ask(content: string, signal?: AbortSignal): Promise<ModelPlan | undefined> {
  const res = await fetch('/api/sarvam/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content }], tools: [], max_tokens: 1800 }),
    signal,
  });
  if (!res.ok) return undefined;
  const body = (await res.json()) as { message?: { content?: string | null } };
  return parse(body.message?.content ?? '');
}

/** The model's days, kept only where they name real landmarks; undefined when nothing usable is left. */
function check(m: ModelPlan | undefined, days: number): { title: string; days: { theme: string; stops: { l: Landmark; time: number; stay: number; why: string }[] }[] } | undefined {
  if (!m?.days?.length) return undefined;
  const used = new Set<string>();
  const out = m.days.slice(0, days).map((d) => ({
    theme: String(d.theme ?? '').slice(0, 120),
    stops: (d.stops ?? [])
      .map((s, i) => ({ l: getLandmark(String(s.id ?? '')), s, i }))
      .filter((x): x is typeof x & { l: Landmark } => Boolean(x.l) && !used.has(x.l!.id) && Boolean(used.add(x.l!.id)))
      .slice(0, 5)
      .map(({ l, s, i }) => ({
        l,
        time: hhmm(s.time, 9 * 60 + i * 150),
        stay: Math.min(240, Math.max(30, Math.round(Number(s.stay_minutes) || 90))),
        why: String(s.why ?? l.tagline).slice(0, 240),
      }))
      .sort((a, b) => a.time - b.time),
  }));
  if (!out.some((d) => d.stops.length)) return undefined;
  return { title: String(m.title ?? '').slice(0, 120), days: out };
}

/** A day the model left empty (once, day 5 of 5 had no place it had not used already) gets up to 3 of the places no
 *  day has, nearest-next from the start; the "why" is then the place's own description. */
function fillEmptyDays<D extends { theme: string; stops: { l: Landmark; time: number; stay: number; why: string }[] }>(days: D[], start: LonLat): D[] {
  const used = new Set(days.flatMap((d) => d.stops.map((s) => s.l.id)));
  const left = LANDMARKS.filter((l) => !used.has(l.id));
  for (const d of days) {
    if (d.stops.length || !left.length) continue;
    let at = start;
    for (let i = 0; i < 3 && left.length; i++) {
      left.sort((a, b) => metresBetween(a.location, at) - metresBetween(b.location, at));
      const l = left.shift()!;
      d.stops.push({ l, time: 9 * 60 + i * 150, stay: 90, why: l.tagline });
      at = l.location;
    }
  }
  return days.filter((d) => d.stops.length);
}

type PlanStop = { l: Landmark; time: number; stay: number; why: string };
/** Most places a day may get by a move (the model plans up to 5). */
const MAX_A_DAY = 5;
/** A move or swap is made only if it shortens the plan's spread by at least this much (m). */
const GAIN_M = 1500;

/** Length of a day: from the start through its stops in order. */
const dayLength = (start: LonLat, stops: PlanStop[]) => stops.reduce((sum, s, i) => sum + metresBetween(i ? stops[i - 1].l.location : start, s.l.location), 0);

/** How spread out a day is: the mean distance between its places, times their count (0 for one place). */
function spread(stops: PlanStop[]): number {
  let sum = 0;
  for (let i = 0; i < stops.length; i++) for (let j = i + 1; j < stops.length; j++) sum += metresBetween(stops[i].l.location, stops[j].l.location);
  return stops.length > 1 ? (2 * sum) / (stops.length - 1) : 0;
}

/**
 * The model's days, checked on the map: it put Rushikonda and IT SEZ (north) on one day with Dolphin's Nose, the port
 * and Yarada (south, 15 km away). Single moves (to a day with room) and swaps between days are tried, the one that most
 * shortens the plan's spread made, until none gains GAIN_M; then a day that goes back and forth is put in nearest-next
 * order, keeping the model's times in sequence and its first place first. Which places, the reasons and the stays stay
 * the model's.
 */
export function tidyDays<D extends { theme: string; stops: PlanStop[] }>(days: D[], start: LonLat): D[] {
  for (let round = 0; round < 12; round++) {
    const base = days.map((d) => spread(d.stops));
    let best: { gain: number; apply: () => void } | undefined;
    const consider = (gain: number, apply: () => void) => {
      if (gain >= GAIN_M && (!best || gain > best.gain)) best = { gain, apply };
    };
    days.forEach((a, ai) =>
      a.stops.forEach((s, si) =>
        days.forEach((b, bi) => {
          if (ai === bi) return;
          const aLess = a.stops.filter((_, k) => k !== si);
          // Move s from a to b.
          if (aLess.length && b.stops.length < MAX_A_DAY) {
            const gain = base[ai] + base[bi] - spread(aLess) - spread([...b.stops, s]);
            consider(gain, () => {
              const last = b.stops[b.stops.length - 1];
              a.stops = aLess;
              b.stops = [...b.stops, { ...s, time: last ? Math.min(19 * 60, last.time + last.stay + 30) : s.time }];
            });
          }
          // Swap s with each place t of b (each keeps the other's time slot).
          if (bi > ai)
            b.stops.forEach((t, ti) => {
              const a2 = a.stops.map((x, k) => (k === si ? { ...t, time: s.time } : x));
              const b2 = b.stops.map((x, k) => (k === ti ? { ...s, time: t.time } : x));
              consider(base[ai] + base[bi] - spread(a2) - spread(b2), () => {
                a.stops = a2;
                b.stops = b2;
              });
            });
        }),
      ),
    );
    if (!best) break;
    best.apply();
  }
  for (const d of days) d.stops.sort((x, y) => x.time - y.time);
  for (const d of days) {
    if (d.stops.length < 3) continue;
    // The model's first place stays first (a temple at dawn); the rest nearest-next, used only if it saves a good part
    // of the way.
    const [first, ...left] = d.stops;
    const order: PlanStop[] = [first];
    let at = first.l.location;
    while (left.length) {
      left.sort((a, b) => metresBetween(a.l.location, at) - metresBetween(b.l.location, at));
      order.push(left.shift()!);
      at = order[order.length - 1].l.location;
    }
    if (dayLength(start, order) < dayLength(start, d.stops) * 0.75) {
      const times = d.stops.map((x) => x.time).sort((a, b) => a - b);
      d.stops = order.map((x, i) => ({ ...x, time: times[i] }));
    }
  }
  return days.filter((d) => d.stops.length);
}

/** If the model's plan can't be used: nearest-next order from the start, split evenly over the days. */
function fallback(days: number, start: LonLat) {
  const left = [...LANDMARKS];
  const order: Landmark[] = [];
  let at = start;
  while (left.length) {
    left.sort((a, b) => metresBetween(a.location, at) - metresBetween(b.location, at));
    const next = left.shift()!;
    order.push(next);
    at = next.location;
  }
  const per = Math.max(2, Math.min(4, Math.ceil(order.length / days)));
  return Array.from({ length: days }, (_, d) => ({
    theme: '',
    stops: order.slice(d * per, d * per + per).map((l, i) => ({ l, time: 9 * 60 + i * 150, stay: 90, why: l.tagline })),
  })).filter((d) => d.stops.length);
}

/** How to get from one point to the next, leaving after `after`: walk if close, else the soonest bus to arrive. */
function hop(from: LonLat, fromLabel: string, to: Landmark, after: number, schedule: BusSchedule, timetable: Timetable): Hop {
  const metres = metresBetween(from, to.location);
  if (metres < WALK_M) return { kind: 'walk', metres: Math.round(metres), minutes: walkMinutes(metres) };
  const best = (wide: boolean) => {
    const at = (label: string, p: LonLat) => (wide ? pointEndpoint(label, p, schedule, WIDE_M, 6) : pointEndpoint(label, p, schedule));
    const result = plan(timetable, schedule, at(fromLabel, from), at(to.name, to.location), after);
    return [...result.direct, ...result.change].sort((a, b) => a.arrive + a.walkOut / 75 - (b.arrive + b.walkOut / 75))[0];
  };
  // Some landmarks (Rushikonda, Yarada) have no timetable stop within 1.2 km: then a longer walk to a bus beats none.
  const found = best(false) ?? best(true);
  return found ? { kind: 'bus', journey: found } : { kind: 'none', metres: Math.round(metres) };
}

let seq = 0;

export async function makeTripPlan(opts: { days: number; start: { label: string; location: LonLat }; interests?: string; lang: TripPlan['lang']; signal?: AbortSignal }): Promise<TripPlan> {
  const days = Math.min(7, Math.max(1, Math.round(opts.days)));
  const [schedule, timetable, model] = await Promise.all([
    loadBuses(),
    loadTimetable(),
    ask(prompt(days, opts.lang, opts.start.label, opts.interests ?? ''), opts.signal).catch((e) => {
      if (opts.signal?.aborted) throw e;
      return undefined;
    }),
  ]);
  let checked = check(model, days);
  // One more try if the first answer was not usable JSON.
  if (!checked && !opts.signal?.aborted) checked = check(await ask(prompt(days, opts.lang, opts.start.label, opts.interests ?? ''), opts.signal).catch(() => undefined), days);
  const chosen = tidyDays(fillEmptyDays(checked?.days ?? fallback(days, opts.start.location), opts.start.location), opts.start.location);

  const out: TripDay[] = chosen.map((d) => {
    let at = opts.start.location;
    let atLabel = opts.start.label;
    let t = DAY_START;
    const stops: TripStop[] = d.stops.map((s) => {
      // Leave in time for the suggested hour, but never before the last place is done.
      const leave = Math.max(t, s.time - 75);
      const h = hop(at, atLabel, s.l, leave, schedule, timetable);
      const arrive =
        h.kind === 'bus' ? Math.round(h.journey.arrive + (h.journey.walkOut > 0 ? walkMinutes(h.journey.walkOut) : 0)) : h.kind === 'walk' ? leave + h.minutes : Math.max(t, s.time);
      const stop: TripStop = { landmark: s.l.id, arrive, suggested: s.time, stay: s.stay, why: s.why, local: landmarkName(s.l.id, opts.lang), from: atLabel, hop: h };
      t = Math.max(arrive, s.time) + s.stay;
      at = s.l.location;
      atLabel = s.l.name;
      return stop;
    });
    return { theme: d.theme, stops };
  });
  return { id: ++seq, title: checked?.title || `${days}-day Vizag plan`, start: opts.start, days: out, madeBy: checked ? 'sarvam' : 'fallback', lang: opts.lang };
}

/** What the guide's model is told: enough to sum the plan up, no more. */
export function planForModel(p: TripPlan, schedule?: BusSchedule) {
  return {
    title: p.title,
    starting_each_day_from: p.start.label,
    days: p.days.map((d, i) => ({
      day: i + 1,
      theme: d.theme,
      places: d.stops.map((s) => ({
        place: s.local ?? getLandmark(s.landmark)?.name,
        arrive: formatClock(s.arrive),
        getting_there:
          s.hop.kind === 'walk'
            ? `walk ${s.hop.minutes} min`
            : s.hop.kind === 'bus'
              ? `bus ${s.hop.journey.legs.map((l) => (schedule ? schedule.routes[l.route].osmRef || schedule.routes[l.route].code : '')).join(' then ')} at ${formatClock(s.hop.journey.depart)}`
              : 'no bus in the timetable at that time',
      })),
    })),
    note: 'The whole plan, with every bus step by step, is shown in the trip panel. Times are suggestions; bus times are the published timetable.',
    how_to_answer: 'Say the title and one line per day (its theme and two or three place names) in at most four short sentences. Do not list bus numbers or times: the panel shows them.',
  };
}
