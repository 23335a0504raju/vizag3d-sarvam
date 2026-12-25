/**
 * A visit of several days, planned by Sarvam 105B and checked by the app. The model chooses which of the 14 landmarks
 * go on which day, in what order and at about what time, and writes a theme and a reason for each, in the user's
 * language; it may only use the landmarks it is given (any other id is dropped). The app then works out how to get
 * from one place to the next with the published bus timetable (or on foot when it is close), so every bus number and
 * time in the plan comes from the timetable, not from the model.
 */
import { LANDMARKS, getLandmark } from '../data/landmarks';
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
    'For each place give a suggested arrival time (HH:MM, 24-hour), minutes to spend there, and one short sentence on what to do or see there and why at that time of day (for example the sunset, a cooler morning, lunch nearby). Do not repeat the description word for word, and use no facts that are not given: no ticket prices, opening hours or distances.',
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
  const result = plan(timetable, schedule, pointEndpoint(fromLabel, from, schedule), pointEndpoint(to.name, to.location, schedule), after);
  const best = [...result.direct, ...result.change].sort((a, b) => a.arrive + a.walkOut / 75 - (b.arrive + b.walkOut / 75))[0];
  return best ? { kind: 'bus', journey: best } : { kind: 'none', metres: Math.round(metres) };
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
  const chosen = checked?.days ?? fallback(days, opts.start.location);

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
      const stop: TripStop = { landmark: s.l.id, arrive, suggested: s.time, stay: s.stay, why: s.why, from: atLabel, hop: h };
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
        place: getLandmark(s.landmark)?.name,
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
