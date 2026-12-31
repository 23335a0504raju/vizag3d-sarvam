import { getLandmark, LANDMARKS } from '../data/landmarks';
import { useCityStore, withGuideKept, type DirEnd } from '../store/useCityStore';
import { resolveEnd, roadEnd } from './dirEnds';
import type { Landmark, LonLat } from '../types';
import { loadRoads } from '../geo/sources/roadsData';
import { askLocation, inVizag } from './myLocation';
import { busNumber, formatClock, loadBuses, metresBetween, realClock, type BusSchedule, type StopPlace } from './buses';
import { loadLocalPlaces, sound } from './localPlaces';
import { hasIndicScript, toLatin } from './translit';
import { routing } from './registry';
import { runRoute } from './routeRunner';
import type { Place, TravelMode } from './types';
import { plan, pointEndpoint, stopEndpoint, walkMinutes, type Endpoint, type Journey } from './planner';
import { unbackedNumbers } from './groundedNumbers';
import { askedLanguage, englishWords, halfWritten, ownScript, tidyAnswer } from './guideText';
import { chatTurn, type NarrationLang } from './sarvam';
import { loadTimetable } from './timetable';
import { loadMappedBuses } from './osmBuses';
import { makeTripPlan, planForModel, type TripPlan } from './tripPlan';
import { arrivalClock, loadLiveRoutes } from './liveBuses';
import { busKey, describe, forModel, liveNow, liveNumbers, liveUnavailable, type LiveNow, type LiveSeen } from './guideLive';
import { abPath, busesAtoB, endAt, type AbEnd, type AbOption } from './abBuses';

/**
 * "Ask Vizag": a city guide on Sarvam 105B with tool calling. The model never answers bus questions from memory:
 * it calls the app's own tools (the bundled timetable and trip planner, the place index, the verified landmark texts,
 * the 3D camera), and the app runs them here in the browser. The server proxy (api/sarvam.js /chat) only relays.
 */

type Role = 'system' | 'user' | 'assistant' | 'tool';
interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
export interface ChatMessage {
  role: Role;
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

/** What a tool showed, for the panel to draw under the answer (real data, not the model's retelling of it). */
export type GuideCard =
  | { kind: 'journeys'; from: string; to: string; direct: Journey[]; change: Journey[]; minute: number; live: (LiveSeen | undefined)[] }
  /** Every bus whose path runs from A to B (abBuses.ts), drawn as a list the person can tap (AbList.tsx). */
  | { kind: 'ab'; from: AbEnd; to: AbEnd; minute: number }
  | { kind: 'place'; name: string; note: string }
  | { kind: 'nearby'; title: string; places: Place[] }
  | { kind: 'landmark'; id: string }
  /** A landmark's story read aloud (the pre-made narration): the guide plays it instead of speaking its reply. */
  | { kind: 'story'; id: string; lang: NarrationLang }
  | { kind: 'busRoute'; route: number; bus: string; name: string; live: LiveSeen[] }
  | { kind: 'mappedRoute'; route: number; bus: string; name: string; stops: number; live: LiveSeen[] }
  | { kind: 'live'; title: string; buses: LiveSeen[]; note?: string; routes?: { number: string; name: string; route?: number }[] }
  | { kind: 'trip'; plan: TripPlan }
  | { kind: 'route'; from: string; to: string; mode: TravelMode; distanceM: number; durationS: number; ascentM?: number; attribution: string };

export interface GuideTurn {
  /** The whole conversation after this turn, to send back next time. */
  history: ChatMessage[];
  answer: string;
  cards: GuideCard[];
}

/* ------------------------------------------------------------------ places */

interface Resolved {
  label: string;
  location: LonLat;
  landmark?: Landmark;
  stop?: StopPlace;
  kind: string;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * What people in Vizag call a place, mapped to its name in the data. "Complex" is the RTC Complex (Dwaraka bus
 * station); asked for buses "to Complex", the guide matched "Thotlakonda Buddhist Complex" instead.
 */
const ALIASES: Record<string, string> = {
  complex: 'RTC Complex',
  // "Station" alone found "Wireless Station"; in Vizag it is the railway station.
  station: 'Railway Station',
  'the station': 'Railway Station',
  'railway station': 'Railway Station',
  'vizag station': 'Railway Station',
  'vizag railway station': 'Railway Station',
  'visakhapatnam railway station': 'Railway Station',
  'train station': 'Railway Station',
  'bus complex': 'RTC Complex',
  'rtc bus stand': 'RTC Complex',
  'dwaraka bus station': 'RTC Complex',
  'dwarakanagar bus station': 'RTC Complex',
  'dwaraka nagar bus station': 'RTC Complex',
  // How speech-to-text writes "RTC Complex" when it is said in Telugu (ఆర్టిజ్ కాంప్లెక్స్ came back as "Artiz Complex").
  rtc: 'RTC Complex',
  'r t c complex': 'RTC Complex',
  'rtc complex road': 'RTC Complex',
  'complex road': 'RTC Complex',
  'artiz complex': 'RTC Complex',
  'artis complex': 'RTC Complex',
  'artic complex': 'RTC Complex',
  'arts complex': 'RTC Complex',
  'artc complex': 'RTC Complex',
  // "Beach Road" in Vizag is the seafront road from RK Beach; the index has no roads, and "beach" found one 15 km north.
  'beach road': 'RK Beach',
  'rk beach road': 'RK Beach',
  'the beach road': 'RK Beach',
};

/** Words that say what kind of place it is, not which: on their own they must not pick a landmark. */
const GENERIC = new Set('the a of at in near to beach beaches museum park temple complex memorial sanctuary buddhist sea hill hills area road bus stop station'.split(' '));

/** True when the query names a landmark only in part ("Thotlakonda" for "Thotlakonda Buddhist Complex"), by a distinctive word. */
function partlyNames(q: string, l: Landmark): boolean {
  if (!q.split(' ').some((w) => !GENERIC.has(w))) return false;
  return [l.name, l.shortName].some((n) => norm(n).includes(q) || (q.length > 5 && q.includes(norm(n))));
}

/**
 * Finds a named place: a landmark of that exact name, then a bus stop of that exact name, then a landmark named in
 * part, then the OSM place index, then any stop.
 */
/**
 * Cities and towns outside the map that people ask buses to: their names also start Vizag shop names ("Hyderabad Irani
 * Chai"), so "bus from Gajuwaka to Hyderabad" planned a trip to a tea shop. They are not looked up.
 */
const OUTSIDE = new Set(['hyderabad', 'secunderabad', 'vijayawada', 'amaravati', 'guntur', 'chennai', 'madras', 'bangalore', 'bengaluru', 'delhi', 'new delhi', 'mumbai', 'bombay', 'kolkata', 'calcutta', 'pune', 'rajahmundry', 'rajamahendravaram', 'kakinada', 'tirupati', 'nellore', 'kurnool', 'warangal', 'bhubaneswar', 'puri', 'srikakulam', 'araku', 'araku valley', 'eluru', 'ongole', 'kadapa', 'anantapur']);
// Compared loosely: Telugu and Hindi names come back as "haidaraabaad", "vijayavaada", "dillii".
const loose = (n: string) => norm(n).replace(/[\u200c\u200d]/g, '').replace(/(.)\1+/g, '$1');
const OUTSIDE_LOOSE = new Set([...OUTSIDE, 'haidarabad', 'haidarabadu', 'vijayavada', 'dili', 'rajamandri', 'shrikakulam', 'srikakulam', 'bengaluru', 'tirupathi'].map(loose));
export const isOutside = (name: string) => OUTSIDE_LOOSE.has(loose(hasIndicScript(name) ? toLatin(name) : name));
/** What a tool says when a place isn't found: plainly "outside the city" for the cities above. */
const notFound = (name: unknown) =>
  isOutside(String(name ?? ''))
    ? `${name} is outside Visakhapatnam. This app has only the city's own buses (the APSRTC city timetable) and places in and around Vizag, so it cannot plan that trip. Say so, and suggest a long-distance bus or train from RTC Complex or the Railway Station.`
    : `Could not find ${name} in Visakhapatnam.`;

const MY_PLACE = /^(my (current )?location|me|here|current location|where i am|my place)$/;

/** The named road a point is on: the nearest within 40 m. */
function roadAt(index: Awaited<ReturnType<typeof loadRoads>>, p: { lon: number; lat: number }): string | undefined {
  const kx = 111_320 * Math.cos((p.lat * Math.PI) / 180);
  const ky = 110_650;
  let best = 40;
  let name: string | undefined;
  for (const road of index.roads) {
    if (!road.name) continue;
    const c = road.coords;
    for (let i = 0; i + 3 < c.length; i += 2) {
      const [ax, ay, bx, by] = [(c[i] - p.lon) * kx, (c[i + 1] - p.lat) * ky, (c[i + 2] - p.lon) * kx, (c[i + 3] - p.lat) * ky];
      const t = Math.min(1, Math.max(0, -(ax * (bx - ax) + ay * (by - ay)) / Math.max(1e-6, (bx - ax) ** 2 + (by - ay) ** 2)));
      const d = Math.hypot(ax + (bx - ax) * t, ay + (by - ay) * t);
      if (d < best) [best, name] = [d, road.name.split(/\s*[,;]\s*/)[0].trim()];
    }
  }
  return name;
}

export async function resolvePlace(name: string, schedule?: BusSchedule): Promise<Resolved | undefined> {
  // A name passed in Telugu or Hindi letters ("కంచరపాలెం"): looked up in English letters.
  if (hasIndicScript(name)) name = toLatin(name);
  const asked = norm(name);
  if (!asked || OUTSIDE_LOOSE.has(loose(asked))) return undefined;
  // "Near me", "from here": the blue dot, once the person has shown their location on the map.
  if (MY_PLACE.test(asked)) {
    const me = useCityStore.getState().me;
    if (!me) return undefined;
    const area = await loadLocalPlaces()
      .then((p) => p.area(me))
      .catch(() => undefined);
    return { label: area ? `your location (${area.name})` : 'your location', location: { lon: me.lon, lat: me.lat }, kind: 'your location' };
  }
  const q = norm(ALIASES[asked] ?? asked);
  const exactLm = LANDMARKS.find((l) => [l.name, l.shortName, l.id].some((n) => norm(n) === q));
  if (exactLm) return { label: exactLm.name, location: exactLm.location, landmark: exactLm, kind: 'landmark' };
  // The same name spelled another way ("kailaasagiri", from Telugu letters): the landmark, not "Kailasagiri Sign".
  const qSound = sound(q).replace(/ /g, '');
  const soundLm = qSound.length >= 5 ? LANDMARKS.find((l) => [l.name, l.shortName].some((n) => n && sound(n).replace(/ /g, '') === qSound)) : undefined;
  if (soundLm) return { label: soundLm.name, location: soundLm.location, landmark: soundLm, kind: 'landmark' };
  const exactStop = schedule?.places().find((p) => norm(p.name) === q);
  if (exactStop) return { label: exactStop.name, location: exactStop, stop: exactStop, kind: 'bus stop' };
  // "Jagadamba Centre", "Gurudwara Junction": the stop of the bare name. The place index found "Jagadamba Fast Food
  // Centre", 5 km away, and the guide sent people to Marripalem.
  const bareQ = q.replace(/ (junction|jn|centre|center|circle|area|bus stop|bus stand|stop)$/, '');
  const bareStop = bareQ !== q && bareQ ? schedule?.places().find((p) => norm(p.name) === bareQ) : undefined;
  if (bareStop) return { label: bareStop.name, location: bareStop, stop: bareStop, kind: 'bus stop' };
  const lm = LANDMARKS.find((l) => partlyNames(q, l));
  if (lm) return { label: lm.name, location: lm.location, landmark: lm, kind: 'landmark' };
  try {
    const places = await loadLocalPlaces();
    // Then as people add to a name: "Urvashi Theatre", "Urvasi Junction", "Urvashi area" found nothing.
    const plain = name.replace(/\btheatre\b/gi, 'Theater').replace(/\bcentre\b/gi, 'Center');
    const bare = plain.replace(/\s+\b(junction|jn|area|road|circle|centre|center|side|theater|cinema)\.?\s*$/i, '').trim();
    const hit = [name, plain, bare].filter((n, i, all) => n && all.indexOf(n) === i).map((n) => places.search(n, 1)[0]).find(Boolean);
    if (hit) return { label: hit.name, location: hit.location, kind: hit.kind ?? 'place' };
  } catch {
    /* index unavailable: try the stops */
  }
  const stop = schedule?.searchStops(name)[0];
  if (stop) return { label: stop.name, location: stop, stop, kind: 'bus stop' };
  return nearlyNamed(q, schedule);
}

/** Edit distance between two short strings. */
function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/**
 * Last try, a name spelled a letter off: asked in Telugu for "ఊర్వశి", the model passed "Urvasri", and the guide said
 * it could not find Urvasi. Landmarks first, then timetable stops, then OSM-mapped stops; one letter off, two in a long
 * name. Reached only where every other search found nothing.
 */
async function nearlyNamed(q: string, schedule?: BusSchedule): Promise<Resolved | undefined> {
  const key = sound(q.replace(/ (junction|jn|centre|center|circle|area|bus stop|bus stand|stop|theatre|theater)$/, '')).replace(/ /g, '');
  if (key.length < 5) return undefined;
  const allowed = key.length >= 9 ? 2 : 1;
  const close = (n: string) => {
    const k = sound(n).replace(/ /g, '');
    return Math.abs(k.length - key.length) <= allowed && editDistance(k, key) <= allowed;
  };
  const lm = LANDMARKS.find((l) => [l.name, l.shortName].some((n) => n && close(n)));
  if (lm) return { label: lm.name, location: lm.location, landmark: lm, kind: 'landmark' };
  const st = schedule?.places().find((p) => close(p.name));
  if (st) return { label: st.name, location: st, stop: st, kind: 'bus stop' };
  const mapped = (await loadMappedBuses().catch(() => undefined))?.stops.find((p) => close(p.name));
  if (mapped) return { label: mapped.name, location: { lon: mapped.lon, lat: mapped.lat }, kind: 'bus stop' };
  return undefined;
}

/**
 * Every stop the trip can use: stops named after the place ("Gajuwaka", "Old Gajuwaka", "New Gajuwaka") and the stops
 * within walking distance of it. With only the one exact stop, the planner missed buses from the area's other stops.
 */
function endpointFor(p: Resolved, asked: string, schedule: BusSchedule): Endpoint {
  const near = pointEndpoint(p.label, p.location, schedule).stops;
  // A stop carrying the place's name as a whole word ("Old Gajuwaka" for "Gajuwaka") is in that area: someone "in
  // Gajuwaka" may be at any of them, so no walk is counted (it said "walk 2284 m to Old Gajuwaka" from the Gajuwaka
  // stop). "Pedarushikonda" is not "Rushikonda", and a far one (a depot 3 km off) keeps its walk.
  const area = norm(asked); // letters, digits and spaces only, so safe inside a RegExp
  const word = new RegExp(`(^| )${area}( |$)`);
  const named = [...schedule.searchStops(asked), ...(p.stop ? [p.stop] : [])]
    .filter((s) => metresBetween(s, p.location) < 4000)
    .slice(0, 4)
    .map((place) => {
      const metres = metresBetween(place, p.location);
      return { place, metres: p.stop?.id === place.id || (area && word.test(norm(place.name)) && metres < 2500) ? 0 : metres };
    });
  const seen = new Set<number>();
  const stops = [...named, ...near].filter((s) => !seen.has(s.place.id) && seen.add(s.place.id)).slice(0, 6);
  return stops.length === 1 && stops[0].metres === 0 ? stopEndpoint(stops[0].place) : { label: p.label, stops };
}

/**
 * One end for "buses from A to B": the place, and the stops of the asked name beside it. OpenStreetMap maps a stop
 * called Urvasi where the place index has "Urvasi Theater" and the timetable has nothing of that name, so a stop of
 * the very name asked, within 1.5 km, gives the point and the label.
 */
async function abEndFor(p: Resolved, asked: string, schedule: BusSchedule): Promise<AbEnd> {
  if (hasIndicScript(asked)) asked = toLatin(asked);
  const mapped = await loadMappedBuses().catch(() => undefined);
  const stops = [...schedule.stops, ...(mapped?.stops ?? [])];
  // "Urvasi Theatre", "Urvasi Junction" (as the model or the place index spell it) still mean the stop "Urvasi".
  const bare = (t: string) => norm(t).replace(/ (junction|jn|area|road|circle|centre|center|side|theater|theatre|cinema|bus stop)$/, '');
  const keys = [...new Set([asked, p.label].flatMap((t) => [norm(t), bare(t)]).filter(Boolean))];
  const near = (k: string) => stops.filter((s) => norm(s.name) === k && metresBetween(s, p.location) < 1500).sort((x, y) => metresBetween(x, p.location) - metresBetween(y, p.location));
  const named = keys.map(near).find((list) => list.length) ?? [];
  // The other stops of that name nearby count too: "MVP Colony" is also one timetable stop, but the suburb's buses
  // stop at "MVP Colony Bus Stop" and "MVP" (1 bus from the one stop to the railway station, 15 from its stops).
  const area = named[0]?.name ?? (ALIASES[norm(asked)] ?? asked);
  const end = endAt(named[0]?.name ?? p.label, named[0] ?? p.location, stops, { area });
  return named.length ? { label: end.label, points: [...end.points, { lon: p.location.lon, lat: p.location.lat }] } : end;
}

/** One bus from busesAtoB, as the model gets it. */
const describeAb = (o: AbOption) => ({
  bus: o.number || o.code,
  ...(o.number ? {} : { note: 'APSRTC route code; the number on the bus is not known' }),
  towards: o.destination,
  board_at: o.board,
  get_off_at: o.alight,
  ...(o.near ? { walk_after: metresText(o.walkOut) } : {}),
  ...(o.walkIn > 60 ? { walk_to_board: metresText(o.walkIn) } : {}),
  ride_min: o.rideMin,
  // Tomorrow's times marked: a 3-a-day bus at 15:02 listed 19:40, 08:00, 12:50, and the answer said "next around 12:50".
  // Only today's while there are any: "next at 10:15" was read out at 19:00 for tomorrow's bus.
  next_at_board_about: (o.next[0] < 1440 ? o.next.filter((m) => m < 1440) : o.next).map((m) => (m >= 1440 ? `${formatClock(m - 1440)} tomorrow` : formatClock(m))),
  ...(o.every ? { every_min_about: o.every } : {}),
  ...(o.live.length ? { live_on_the_way: o.live.length } : {}),
  ...(o.liveAt ? { live_bus_expected_at_board_about: arrivalClock(o.liveAt) } : {}),
});

/** "18:30", "6:30 pm", "6 pm" -> minutes after midnight; undefined when absent or unreadable. */
function parseTime(text: unknown): number | undefined {
  if (typeof text !== 'string') return undefined;
  const m = text.trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/);
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  return h < 24 && min < 60 ? h * 60 + min : undefined;
}

const describeJourney = (j: Journey, s: BusSchedule) => ({
  leave: formatClock(j.depart),
  arrive: formatClock(j.arrive),
  minutes: Math.round(j.arrive - j.depart),
  walk_to_first_stop_min: j.walkIn > 0 ? walkMinutes(j.walkIn) : 0,
  walk_after_last_stop_min: j.walkOut > 0 ? walkMinutes(j.walkOut) : 0,
  buses: j.legs.map((l) => ({
    bus: busNumber(s.routes[l.route]),
    route: s.routes[l.route].name,
    board_at: l.from.name,
    board_time: formatClock(l.board),
    get_off_at: l.to.name,
    get_off_time: formatClock(l.alight),
  })),
});

/* ------------------------------------------------------------------- tools */

interface Tool {
  description: string;
  parameters: Record<string, unknown>;
  run: (args: Record<string, unknown>, cards: GuideCard[], ctx: ToolCtx) => Promise<unknown>;
}

interface ToolCtx {
  lang: 'te-IN' | 'hi-IN' | 'en-IN';
  signal?: AbortSignal;
  /** The places this answer has put on the map so far: each keeps its pin (the map once kept only the last one). */
  shown: Place[];
}

/** Puts a place on the map with those this answer showed before it, the camera framing them all. */
/** A directions end as a map place: the label people asked by ("Urvasi"), at the place found. */
/**
 * The buses from A to B the model is told about: with three or more that have a number on the bus, only those (a Hindi
 * answer once read out a dozen route codes such as AB01 and KM02, which no bus shows).
 */
function forTheModel(ab: AbOption[]): AbOption[] {
  // Buses done for the day are left out while others still run, and the first to arrive comes first: at 7:00 the answer
  // called an 08:02 bus the soonest, over one at 07:17 with a walk at the end.
  const today = ab.filter((o) => (o.next[0] ?? Infinity) < 1440);
  const list = today.length ? today : ab;
  const arrive = (o: AbOption) => (o.next[0] ?? Infinity) + o.rideMin + walkMinutes(o.walkOut);
  const byArrival = list.map((o, i) => ({ o, i })).sort((x, y) => arrive(x.o) - arrive(y.o) || x.i - y.i).map((x) => x.o);
  const numbered = byArrival.filter((o) => o.number);
  return numbered.length >= 3 ? numbered.slice(0, 10) : [...numbered, ...byArrival.filter((o) => !o.number)].slice(0, 8);
}
/** The bus drawn on the map: the first the model is told about, so the answer and the map name the same bus. */
const firstNumbered = (ab: AbOption[]): AbOption | undefined => forTheModel(ab)[0];

/** The A to B buses the model was told about in this turn, and the one drawn: see drawNamedBus. */
let offered: { schedule: BusSchedule; options: AbOption[]; drawn: AbOption } | undefined;

/**
 * The map draws the first bus of the A to B list; the model sometimes leads with another one it was told about (bus 99
 * with a walk, "the quickest", over 411V). After the answer, the first listed bus the answer names is drawn instead, so
 * the map shows the bus the user hears first. A number counts only as a whole word, not a time, a distance or minutes.
 */
/** Which of these bus names the answer says first (index), as a whole word: not a time (12:30), minutes or a distance. */
export function firstNamed(answer: string, names: string[]): number | undefined {
  let best: { at: number; i: number } | undefined;
  names.forEach((name, i) => {
    if (!name) return;
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Latin letters and digits join a name ("28" is not in "28A"); Telugu endings may ("28లో"); a full stop ends a
    // sentence unless a digit follows (9.13 is a time); minutes and distances are not buses.
    const re = new RegExp(`(?<![A-Za-z0-9/])(?<!\\d[:.])${esc}(?![A-Za-z0-9/])(?![:.]\\d)(?!\\s*(?:min|minute|km|m\\b|मिनट|किलो|कि\\.?मी|मीटर|నిమి|కి\\.?మీ|కిలో|మీటర))`, 'i');
    const m = re.exec(answer);
    if (m && (!best || m.index < best.at)) best = { at: m.index, i };
  });
  return best?.i;
}

function drawNamedBus(answer: string) {
  const o = offered;
  offered = undefined;
  if (!o) return;
  const names = forTheModel(o.options).map((opt) => opt.number || opt.code);
  const i = firstNamed(answer, names);
  const best = i === undefined ? undefined : { opt: forTheModel(o.options)[i] };
  if (!best || best.opt === o.drawn) return;
  const st = useCityStore.getState();
  // Only while the drawn bus is still the guide's (nothing else was picked meanwhile).
  if (st.busPath?.key === abPath(o.schedule, o.drawn).key) st.showBusStretch(abPath(o.schedule, best.opt));
}

const endPlace = (label: string, p: Resolved): Place => ({ id: `end:${label}`, name: label, label: p.kind, location: p.location, kind: p.kind });

function markPlace(ctx: ToolCtx, p: Resolved) {
  const place: Place = { id: `guide:${p.label}`, name: p.label, label: p.kind, location: p.location, kind: p.kind };
  ctx.shown = [...ctx.shown.filter((q) => q.id !== place.id), place];
  useCityStore.getState().showPlaces(ctx.shown);
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** find_nearby's kinds: what people ask for, and the place kinds in the OpenStreetMap index (build_places.py). */
const NEARBY: Record<string, string[]> = {
  atm: ['ATM', 'Bank'],
  bank: ['Bank'],
  petrol_pump: ['Petrol pump'],
  pharmacy: ['Pharmacy'],
  hospital: ['Hospital'],
  clinic: ['Clinic', 'Hospital'],
  dentist: ['Dentist'],
  restaurant: ['Restaurant', 'Food court'],
  cafe: ['Cafe'],
  fast_food: ['Fast food'],
  sweets_bakery: ['Bakery', 'Sweet shop', 'Ice cream'],
  supermarket: ['Supermarket', 'Department store', 'Shop'],
  mall: ['Mall'],
  clothes: ['Clothes shop', 'Shoe shop'],
  mobile_electronics: ['Mobile shop', 'Electronics'],
  hotel: ['Hotel', 'Guest house', 'Hostel'],
  post_office: ['Post office'],
  police: ['Police station'],
  temple: ['Place of worship'],
  park: ['Park', 'Garden'],
  cinema: ['Cinema'],
  bus_station: ['Bus station'],
};
/** Mapped as banks, but offices no customer goes to ("HSBC BPO" was given as the nearest ATM). */
const BANK_OFFICE = /\b(BPO|(zonal|regional|head|circle) office)\b/i;
/** The area find_nearby looks in (west, south, east, north): the place index's box. */
const NEARBY_BOX = [83.0, 17.5, 83.6, 18.0] as const;
/** Distances rounded for speech: 1494 m was read out as "1494 metres". */
const metresText = (m: number) => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);

const TOOLS: Record<string, Tool> = {
  plan_bus_trip: {
    description:
      'Find APSRTC city buses between two places in Visakhapatnam from the published timetable: direct buses and trips with one change, with stops and times. Use English place names; "from" is where the user starts. Also draws the best bus route on the map.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start: a place, area, landmark or bus stop name in English, e.g. "Gajuwaka"' },
        to: { type: 'string', description: 'Destination in English, e.g. "Rushikonda". In Vizag "Complex" means RTC Complex, the main bus station. "Railway station" or "station" is Visakhapatnam Railway Station, which is not RTC Complex. Pass the places the user named; never swap one for another.' },
        leave_at: { type: 'string', description: 'Optional departure time, 24-hour "HH:MM" IST; omit for now' },
        bus: { type: 'string', description: 'Optional: one bus number the user asks about between these places, e.g. "1T", to get its times' },
      },
      required: ['from', 'to'],
    },
    run: async (args, cards) => {
      const [schedule, timetable] = await Promise.all([loadBuses(), loadTimetable()]);
      const [a, b] = await Promise.all([resolvePlace(str(args.from), schedule), resolvePlace(str(args.to), schedule)]);
      if (!a || !b) return { error: notFound(!a ? args.from : args.to) };
      const from = endpointFor(a, ALIASES[norm(str(args.from))] ?? str(args.from), schedule);
      const to = endpointFor(b, ALIASES[norm(str(args.to))] ?? str(args.to), schedule);
      if (!from.stops.length || !to.stops.length) return { error: `No bus stop within 1.2 km of ${!from.stops.length ? a.label : b.label}.` };
      const minute = parseTime(args.leave_at) ?? Math.floor(realClock());
      const result = plan(timetable, schedule, from, to, minute);
      // Every bus whose road path runs from A to B: the planner's timing points miss stops such as Urvasi, and it
      // once offered only CH03 for Urvasi -> RTC Complex, where 6A, 28, 28A and dozens more run.
      const [abFrom, abTo, liveRoutes, liveBuses] = await Promise.all([
        abEndFor(a, str(args.from), schedule),
        abEndFor(b, str(args.to), schedule),
        loadLiveRoutes().catch(() => undefined),
        liveNow().then((n) => n.buses, () => undefined),
      ]);
      const mappedStops = (await loadMappedBuses().catch(() => undefined))?.stops;
      const ab = busesAtoB(schedule, abFrom, abTo, minute, { routes: liveRoutes, live: liveBuses, stops: mappedStops });
      const abFirst = firstNumbered(ab);
      const direct = result.direct.slice(0, 3);
      const change = result.change.slice(0, direct.length ? 1 : 3);
      // For each trip: a bus of its first route live by GPS now and still coming to the boarding stop, if any.
      const now = direct.length || change.length ? await liveNow().catch(() => undefined) : undefined;
      const liveFor = (j: Journey): LiveSeen | undefined => {
        if (!now) return undefined;
        const code = busKey(schedule.routes[j.legs[0].route].code);
        return now.buses
          .filter((bus) => busKey(now.routes.info(bus).code) === code)
          .map((bus) => describe(bus, now, j.legs[0].from))
          .filter((d) => d.toPlace)
          .sort((x, y) => x.toPlace!.metres - y.toPlace!.metres)[0];
      };
      const live = [...direct, ...change].map(liveFor);
      if (ab.length) cards.push({ kind: 'ab', from: abFrom, to: abTo, minute });
      cards.push({ kind: 'journeys', from: a.label, to: b.label, direct, change, minute, live });
      // Directions: A and B pins on the map, the camera on both and the way between (asked "Kancharapalem to RTC
      // Complex", only an RTC Complex card opened and the map stayed where it was).
      const ends = { a: endPlace(ab.length ? abFrom.label : a.label, a), b: endPlace(ab.length ? abTo.label : b.label, b) };
      // The best trip's first bus is drawn on the map and framed at once, as "Show this bus's route on the map" does;
      // asked "Simhachalam to beach", the answer listed trips but the map showed none.
      const best = (direct[0] ?? change[0])?.legs[0];
      if (ab.length) {
        // Only the first bus's stretch from A to B, not its whole route across the city; the list offers the rest.
        useCityStore.getState().showDirections(ends.a, ends.b, abPath(schedule, abFirst!), { a: abFrom, b: abTo });
        offered = { schedule, options: ab, drawn: abFirst! };
      } else if (best) {
        const st = useCityStore.getState();
        st.busesOn || st.toggleBuses();
        withGuideKept(() => useCityStore.getState().openBusDeparture(best.route, best.trip));
        // The first bus's route is drawn, but the camera frames the two ends: B was off screen with 10K's whole route.
        useCityStore.setState({ busFrame: false });
        useCityStore.getState().showDirections(ends.a, ends.b);
      } else useCityStore.getState().showDirections(ends.a, ends.b);
      // "At 6 pm": the directions panel and the buses on the map are of that time too (its Leave now goes back).
      // No time asked: the answer is for now, so the clock goes back to now (it may still stand at an earlier "6 pm").
      const clock = useCityStore.getState();
      if (parseTime(args.leave_at) !== undefined) clock.setBusOffset(minute - realClock());
      else if (clock.busOffset !== 0 || clock.busSpeed !== 1) clock.busNow();
      const withLive = (j: Journey, i: number) => {
        const l = live[i];
        return { ...describeJourney(j, schedule), ...(l ? { live_bus_coming: `${l.number} is ${forModel(l).towards_your_place}, now ${forModel(l).where_now} (GPS ${forModel(l).reported})` } : {}) };
      };
      const abDirect = ab.filter((o) => !o.near);
      // Asked in general to mention walks, the model left out 1 km after 111V in two answers of three: said outright here.
      const wanted = str(args.bus).replace(/[\s-]/g, '').toUpperCase();
      const named = wanted ? ab.find((o) => o.number.toUpperCase().split('/').includes(wanted) || o.code.toUpperCase() === wanted) : undefined;
      const list = named ? [named, ...forTheModel(ab).filter((o) => o !== named)] : forTheModel(ab);
      const lead = list[0] as AbOption | undefined;
      const firstWalk = lead?.near ? ` You must also say this: bus ${lead.number || lead.code} does not go all the way, there is a ${metresText(lead.walkOut)} walk at the end.` : '';
      return {
        // The stop's own name where one was matched ("Urvasi", not the place index's "Urvasi Theater").
        from: ab.length ? abFrom.label : a.label,
        to: ab.length ? abTo.label : b.label,
        leaving_after: formatClock(minute),
        ...(ab.length
          ? {
              all_buses_a_to_b: {
                count_direct: abDirect.length,
                count_with_walk_at_end: ab.length - abDirect.length,
                // The numbers on the bus are what people look for at the stop: with three or more of them, only those
                // (a Hindi answer once read out a dozen route codes such as AB01 and KM02, which no bus shows).
                ...(() => {
                  // Only the first bus has its times: given all of them, the second's were read out too, whatever the note said.
                  // For another bus the model calls again with that bus.
                  const rest = list.slice(1).map((o) => ({ bus: o.number || o.code, ...(o.near ? { walk_after: metresText(o.walkOut) } : {}) }));
                  return { first_bus: describeAb(list[0]), other_buses: rest, ...(ab.length > list.length ? { more_in_the_panel: ab.length - list.length } : {}) };
                })(),
                on_the_map: 'The map draws the first of these buses your answer names, so never say which bus is drawn.',
                note: `Every timetabled route whose road path passes the start and then the end, the first to arrive first. The panel shows every bus with its times, so speak only two short sentences, 25 words at most in all: the first bus with where to board, its next time (one time only) and the ride in minutes; then only the number of one of other_buses without walk_after, which also goes to the end place, not back; its road may differ (skip this if there is none). Times of another bus, if asked: call again with bus. Times at the boarding point are about (worked out between timing points).${firstWalk}`,
              },
            }
          : {}),
        // With direct buses from A to B, the timed stop-to-stop trips stay in the panel only: given both, answers mixed
        // them ("bus 99 from Convent", "BM06 and AB01", a 28-minute ride where the list said 40).
        ...(abDirect.length
          ? {}
          : {
              direct: direct.map((j, i) => withLive(j, i)),
              with_one_change: change.map((j, i) => withLive(j, direct.length + i)),
            }),
        note: abDirect.length
          ? 'Answer from all_buses_a_to_b. Walks are straight-line estimates.'
          : direct.length || change.length
            ? 'Times are the published timetable; live_bus_coming, where given, is a bus of that route on live GPS now, which may not be the timetabled trip. Walks are straight-line estimates. The panel shows each trip step by step.'
            : 'No bus in the next four hours, even with one change.',
      };
    },
  },

  get_directions: {
    description:
      'Directions on foot, by cycle, or by car, bike, auto or taxi (drive) on the real road network (openrouteservice) between two places in Visakhapatnam: distance, travel time and climb. Draws the route on the 3D map. For buses use plan_bus_trip instead.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start: a place, area, landmark or bus stop name in English' },
        to: { type: 'string', description: 'Destination in English' },
        mode: { type: 'string', enum: ['walk', 'cycle', 'drive'], description: 'walk: on foot. cycle: bicycle only. drive: car, motorbike or scooter (in India "bike" means a motorbike), auto or taxi. Default walk.' },
      },
      required: ['from', 'to'],
    },
    run: async (args, cards) => {
      const schedule = await loadBuses().catch(() => undefined);
      const [a, b] = await Promise.all([resolvePlace(str(args.from), schedule), resolvePlace(str(args.to), schedule)]);
      if (!a || !b) return { error: notFound(!a ? args.from : args.to) };
      const mode: TravelMode = args.mode === 'cycle' || args.mode === 'drive' ? args.mode : 'walk';
      // The directions panel, on this mode, with A and B pinned; the route is asked for here so its answer can be read.
      const end = (p: Resolved): DirEnd => ({ name: p.label, location: p.location, kind: p.kind, ...(p.landmark && { landmark: p.landmark.id }), ...(p.stop && { stop: p.stop.id }) });
      const store = useCityStore.getState();
      store.startExploring(); // leave the landing hero; the route's framing below replaces its overview flight
      store.openDirections({ from: end(a), to: end(b), mode });
      store.setRouteEnds({ from: roadEnd(end(a), 'a'), to: roadEnd(end(b), 'b'), mode });
      await runRoute(); // draws the route on the map and frames it
      // The panel may have asked for the same route meanwhile (and so cancelled this one): wait for that answer.
      let r = useCityStore.getState().routing;
      if (r.status === 'loading')
        r = await new Promise((done) => {
          const stop = useCityStore.subscribe((s) => s.routing.status !== 'loading' && (stop(), clearTimeout(t), done(s.routing)));
          const t = setTimeout(() => (stop(), done(useCityStore.getState().routing)), 16_000);
        });
      if (r.status !== 'ready' || !r.route) return { error: r.error ?? 'The route could not be calculated.' };
      const { distanceM, durationS, ascentM, descentM, provider } = r.route;
      cards.push({ kind: 'route', from: a.label, to: b.label, mode, distanceM, durationS, ascentM, attribution: provider.attribution });
      return {
        from: a.label,
        to: b.label,
        mode,
        distance_km: Math.round(distanceM / 100) / 10,
        minutes: Math.max(1, Math.round(durationS / 60)),
        climb_m: ascentM !== undefined ? Math.round(ascentM) : undefined,
        descent_m: descentM !== undefined ? Math.round(descentM) : undefined,
        shown_on_map: true,
        note: 'Typical speeds from openrouteservice; no live traffic.',
      };
    },
  },

  find_place: {
    description: 'Look up a place, area, landmark or bus stop in Visakhapatnam by name and show it on the 3D map. Returns what it is and where.',
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'Place name in English' } }, required: ['name'] },
    run: async (args, cards, ctx) => {
      const schedule = await loadBuses().catch(() => undefined);
      const p = await resolvePlace(str(args.name), schedule);
      if (!p) return { error: notFound(args.name) };
      if (p.landmark) {
        useCityStore.getState().selectLandmark(p.landmark.id, { card: false }); // its card would fold the guide and hide the answer
        cards.push({ kind: 'landmark', id: p.landmark.id });
      } else {
        markPlace(ctx, p);
        cards.push({ kind: 'place', name: p.label, note: p.kind });
      }
      const nearestLandmark = LANDMARKS.map((l) => ({ l, d: metresBetween(l.location, p.location) })).sort((x, y) => x.d - y.d)[0];
      return { name: p.label, kind: p.kind, shown_on_map: true, nearest_landmark: `${nearestLandmark.l.name}, ${(nearestLandmark.d / 1000).toFixed(1)} km` };
    },
  },

  find_nearby: {
    description:
      'The nearest everyday places of one kind to a place in Visakhapatnam, from OpenStreetMap: ATMs, banks, petrol pumps, pharmacies, hospitals, clinics, restaurants, cafes, supermarkets, hotels and more. Returns up to 5 with their distance in a straight line, and shows them on the 3D map. Use for "nearest ATM", "a pharmacy near RK Beach", "restaurants near Dwaraka Nagar". Only as complete as OpenStreetMap: say so if few are found.',
    parameters: {
      type: 'object',
      properties: {
        what: { type: 'string', enum: Object.keys(NEARBY), description: 'Kind of place' },
        near: { type: 'string', description: 'Place, area or landmark in English to measure from' },
      },
      required: ['what', 'near'],
    },
    run: async (args, cards, ctx) => {
      const kinds = NEARBY[str(args.what)];
      if (!kinds) return { error: `Unknown kind ${args.what}.` };
      const [schedule, places] = await Promise.all([loadBuses().catch(() => undefined), loadLocalPlaces()]);
      const from = await resolvePlace(str(args.near), schedule);
      if (!from) return { error: notFound(args.near) };
      // Within about 5 km: a straight-line nearest further away is not "near".
      const found = places
        .nearby(kinds, from.location, NEARBY_BOX, 8)
        .filter((p) => (p.distance ?? 0) <= 5000 && !(p.kind === 'Bank' && BANK_OFFICE.test(p.name)))
        .slice(0, 5);
      // OpenStreetMap has 10 ATMs here and about 300 banks, so banks are offered too, but never called ATMs.
      const banksForAtm = str(args.what) === 'atm' && found.some((p) => p.kind === 'Bank');
      const atms = found.filter((p) => p.kind === 'ATM').map((p) => p.name);
      const bankNote = atms.length
        ? ` The only mapped ATMs here: ${atms.join(', ')}. The others are bank branches, not mapped ATMs.`
        : ' None of these is a mapped ATM: all are bank branches. Say in two sentences that no ATM is mapped near here, and that the nearest bank (name, distance) may have one.';
      if (!found.length) return { error: `No ${str(args.what).replace(/_/g, ' ')} within 5 km of ${from.label} in OpenStreetMap.` };
      ctx.shown = [];
      for (const p of [...found].reverse()) markPlace(ctx, { label: p.name, location: p.location, kind: p.kind ?? 'place' });
      cards.push({ kind: 'nearby', title: `Near ${from.label}`, places: found });
      return {
        near: from.label,
        count: found.length,
        found: found.map((p) => ({ name: p.name, kind: p.kind, straight_line: metresText(p.distance ?? 0), area: p.label.split(' near ')[1] ?? '' })),
        shown_on_map: true,
        note: `Straight-line distances from OpenStreetMap; opening hours are not known.${banksForAtm ? bankNote : ''}`,
      };
    },
  },

  where_am_i: {
    description: 'Finds where the user is now with the device\'s location (the browser asks them to allow it) and shows it on the map: the area, road, nearest known place, landmark and bus stop. Use for "where am I", "locate me", "show my location", "tell me exactly where I am".',
    parameters: { type: 'object', properties: {} },
    run: async (_args, _cards, ctx) => {
      const me = await askLocation(ctx.signal);
      if (!inVizag(me.lon, me.lat)) return { outside_visakhapatnam: true, note: 'The user is outside Visakhapatnam; this map and its data cover Vizag only.' };
      const [schedule, places, roads] = await Promise.all([loadBuses().catch(() => undefined), loadLocalPlaces().catch(() => undefined), loadRoads().catch(() => undefined)]);
      const area = places?.area(me);
      const place = places?.nearest(me);
      const landmark = [...LANDMARKS].sort((a, b) => metresBetween(a.location, me) - metresBetween(b.location, me))[0];
      const stop = schedule?.places().reduce((best, p) => (metresBetween(p, me) < metresBetween(best, me) ? p : best));
      useCityStore.getState().flyToMe();
      // A computer without GPS is placed by its network, often a kilometre or more off: no road or shop is named then.
      if (me.accuracy > 150)
        return {
          probably_near: area?.name,
          possible_error: metresText(me.accuracy),
          shown_on_map: true,
          how_to_answer: 'This device gave only a rough position. Say the user is probably in or near that area, that the real spot can be up to possible_error away, and that a phone with GPS on gives the exact place. Name no road, shop or bus stop.',
        };
      return {
        area: area?.name,
        road: roads && roadAt(roads, me),
        nearest_place: place && `${place.name} (${place.kind})`,
        nearest_place_distance: place && metresText(place.metres),
        nearest_landmark: landmark.name,
        landmark_distance: metresText(metresBetween(landmark.location, me)),
        nearest_bus_stop: stop?.name,
        bus_stop_distance: stop && metresText(metresBetween(stop, me)),
        location_accuracy: metresText(me.accuracy),
        shown_on_map: true,
        how_to_answer: 'Say the area, the road and the nearest place if given, then the nearest bus stop with its distance. The blue dot on the map shows the spot.',
      };
    },
  },
  landmark_info: {
    description: `Verified history, culture and facts about one of the city's 14 landmarks, and opens its panel on the map. Landmarks: ${LANDMARKS.map((l) => l.name).join('; ')}.`,
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'Landmark name' } }, required: ['name'] },
    run: async (args, cards) => {
      const p = await resolvePlace(str(args.name));
      const l = p?.landmark;
      if (!l) return { error: `${args.name} is not one of the 14 landmarks in this app.` };
      useCityStore.getState().selectLandmark(l.id, { card: false }); // its card would fold the guide and hide the answer
      cards.push({ kind: 'landmark', id: l.id });
      return { name: l.name, area: l.area, tagline: l.tagline, history: l.history, culture: l.culture, facts: l.facts, nearby: l.near.map((id) => getLandmark(id)?.name).filter(Boolean) };
    },
  },

  read_story: {
    description:
      "Reads one landmark's verified story aloud with a recorded voice, in Telugu, Hindi or English, and shows it on the map. Use when the user asks to hear, listen to, narrate or read out a landmark's story or history. After it, reply in one short sentence that the story is playing; don't retell it.",
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Landmark name' },
        language: { type: 'string', enum: ['te', 'hi', 'en'], description: "The language to read it in: the one the user asks for, else the user's own language" },
      },
      required: ['name', 'language'],
    },
    run: async (args, cards) => {
      const p = await resolvePlace(str(args.name));
      const l = p?.landmark;
      if (!l) return { error: `${args.name} is not one of the 14 landmarks in this app.` };
      const lang: NarrationLang = args.language === 'hi' ? 'hi-IN' : args.language === 'en' ? 'en-IN' : 'te-IN';
      useCityStore.getState().selectLandmark(l.id, { card: false });
      cards.push({ kind: 'story', id: l.id, lang });
      const language = { 'te-IN': 'Telugu', 'hi-IN': 'Hindi', 'en-IN': 'English' }[lang];
      // The voice reads the story; a reply that retold it gave facts the tool never gave (seen in Hindi).
      return { name: l.name, playing: true, language, reply_with: `Only one short sentence in the user's language saying the story of ${l.name} is now playing in ${language}. No facts about the place.` };
    },
  },

  control_app: {
    description:
      'Change the app itself, not to look something up: the light (morning, sunset, night), the cinematic tour, street level (optionally at a named place), the bus clock (bus_time: see the buses as at another time today), the card of a landmark (open_card), the Control Room, the Discover panel, city buses on the map, map layers (map_names, roads, trees, height_data, lens, realistic, outlines), reset the view, zoom, show my location, open the directions panel for two places, or close the open panels. Only when the user asks for one of these changes: never for a question the app cannot answer (weather, news, prices).',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['morning', 'sunset', 'night', 'tour', 'street_level', 'bus_time', 'open_card', 'control_room', 'discover', 'buses', 'map_names', 'roads', 'trees', 'height_data', 'lens', 'realistic', 'outlines', 'reset_view', 'zoom_in', 'zoom_out', 'my_location', 'directions', 'close_panels'],
          description: 'morning, sunset, night: the light. map_names: the names written on the map. trees: the 3D trees (చెట్లు, पेड़). roads: the road lines. realistic: the realistic look (shadows, reflections, glow). The others: what to turn on, off, open or do.',
        },
        on: { type: 'boolean', description: 'true to turn on or open, false to turn off, hide or close. Default true.' },
        from: { type: 'string', description: 'directions only: start, in English' },
        to: { type: 'string', description: 'directions only: destination, in English' },
        mode: { type: 'string', enum: ['bus', 'walk', 'cycle', 'drive'], description: 'directions only; default bus' },
        place: { type: 'string', description: 'street_level: where to stand (optional); open_card: the landmark. In English.' },
        time: { type: 'string', description: 'bus_time only: 24-hour HH:MM today, e.g. "18:00" for 6 pm, or "now"' },
      },
      required: ['action'],
    },
    run: async (args, cards, ctx) => {
      const s = useCityStore.getState();
      const on = args.on !== false;
      const action = str(args.action);
      // Toggles only when the state differs, so "turn it on" twice keeps it on.
      const set = (now: boolean, toggle: () => void) => now !== on && toggle();
      // Says what changed: asked in Hindi to remove the trees, the model hid the names and answered that the trees were gone.
      const WHAT: Record<string, string> = { map_names: 'the names written on the map', trees: 'the 3D trees', roads: 'the road lines', height_data: 'the building height colours', lens: 'the miniature lens blur', realistic: 'the realistic look (shadows, water reflections, glow)', outlines: 'the area outlines' };
      const state = (now: boolean) => ({ done: true, changed: WHAT[action] ?? action, now: now ? 'on' : 'off', note: 'If this is not what the user asked to change, call control_app again: put this one back and change the right one.' });
      s.startExploring();
      const layers: Record<string, [boolean, () => void]> = {
        map_names: [s.mapLabels, s.toggleMapLabels],
        roads: [s.roads, s.toggleRoads],
        trees: [s.trees, s.toggleTrees],
        height_data: [s.buildingData, s.toggleBuildingData],
        lens: [s.lens, s.toggleLens],
        realistic: [s.realistic, s.toggleRealistic],
        outlines: [s.outlines, s.toggleOutlines],
        tour: [s.tour, s.toggleTour],
        street_level: [s.street, s.toggleStreet],
        control_room: [s.control, s.toggleControl],
        discover: [s.discoverOpen, s.toggleDiscover],
        buses: [s.busesOn && s.busSheet, s.toggleBuses],
      };
      if (action === 'morning' || action === 'sunset' || action === 'night') {
        s.setTimeOfDay(action);
        return { done: true, light_now: action };
      }
      if (action === 'street_level' && on && str(args.place)) {
        const p = await resolvePlace(str(args.place));
        if (!p) return { error: notFound(args.place) };
        s.enterStreetAt(p.location);
        return { done: true, now: 'on', at: p.label, note: 'W A S D or the on-screen stick walk; Esc leaves.' };
      }
      if (action === 'bus_time') {
        const t = str(args.time).trim().toLowerCase();
        const m = t.match(/^(\d{1,2})(?::(\d{2}))?$/);
        if (t !== 'now' && (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59)) return { error: 'Give the time as 24-hour HH:MM, e.g. 18:00, or now.' };
        // Buses on first: turning them on starts their clock at now.
        if (!s.busesOn) s.toggleBuses();
        if (t === 'now') {
          useCityStore.getState().setBusOffset(0);
          return { done: true, buses_at: 'now', note: 'Buses follow the published timetable, not live GPS.' };
        }
        const minute = Number(m![1]) * 60 + Number(m![2] ?? 0);
        useCityStore.getState().setBusOffset(minute - realClock());
        return { done: true, buses_at: `${String(m![1]).padStart(2, '0')}:${m![2] ?? '00'} IST today`, note: 'The map shows the timetabled buses at that time (not live GPS). The Now button under the bus panel clock goes back to the present time.' };
      }
      if (action === 'open_card') {
        const p = await resolvePlace(str(args.place));
        if (!p?.landmark) return { error: p ? `${p.label} has no card: only the 14 landmarks do. Use find_place to show it.` : notFound(args.place) };
        s.selectLandmark(p.landmark.id);
        return { done: true, card: p.landmark.name, note: 'The card covers the guide on a phone; the guide button brings it back.' };
      }
      if (layers[action]) {
        const [now, toggle] = layers[action];
        // Buses on with their panel folded: turning them "on" shows the panel, "off" takes them away.
        if (action === 'buses' && !on && s.busesOn) {
          if (s.busSheet) toggle();
          else useCityStore.setState({ busesOn: false });
        } else set(now, toggle);
        return { ...state(on), ...(action === 'tour' && on ? { note: 'Tapping the map stops the tour.' } : {}), ...(action === 'street_level' && on ? { note: 'W A S D or the on-screen stick walk; Esc leaves.' } : {}) };
      }
      switch (action) {
        case 'reset_view':
          s.resetView();
          return { done: true };
        case 'zoom_in':
        case 'zoom_out':
          s.zoom(action === 'zoom_in' ? 0.6 : 1.6);
          return { done: true };
        case 'my_location':
          return TOOLS.where_am_i.run({}, cards, ctx);
        case 'directions': {
          const [from, to] = await Promise.all([str(args.from) ? resolveEnd(str(args.from)) : undefined, str(args.to) ? resolveEnd(str(args.to)) : undefined]);
          const mode = args.mode === 'walk' || args.mode === 'cycle' || args.mode === 'drive' ? args.mode : 'bus';
          s.openDirections({ ...(from && { from }), ...(to && { to }), mode });
          return { done: true, panel: 'directions', from: from?.name, to: to?.name, mode, ...(str(args.from) && !from ? { not_found: args.from } : {}), ...(str(args.to) && !to ? { not_found: args.to } : {}) };
        }
        case 'close_panels':
          s.closeDirections();
          s.closeDrawer();
          s.setDataPanelOpen(false);
          if (s.discoverOpen) s.toggleDiscover();
          s.selectBusRoute(null);
          s.showPlace(null);
          return { done: true };
      }
      return { error: `Unknown action ${action}.` };
    },
  },

  cannot_answer: {
    description:
      'For a question this app has no data for (weather, news, prices, opening hours, events, anything outside Visakhapatnam): changes nothing. Then say plainly you cannot answer that, and offer what the app does: city buses, directions, places nearby and the landmarks.',
    parameters: { type: 'object', properties: { topic: { type: 'string', description: 'What was asked, in a few words' } }, required: ['topic'] },
    run: async (args) => ({ answerable: false, topic: str(args.topic), app_has: ['city buses (published timetable, live GPS when available)', 'walking, cycling and driving directions', 'places and services nearby', '14 landmarks with their stories', 'trip plans'] }),
  },

  about_guide: {
    description:
      'For a greeting, thanks, small talk, "who are you", "what can you do" or "help" (నువ్వు ఏమి చేయగలవు, आप क्या कर सकते हैं): changes nothing. Then answer warmly in two or three sentences with two examples to try.',
    parameters: { type: 'object', properties: {} },
    run: async () => ({
      can: ['find city buses between two places with times', 'directions on foot, by cycle or by car', 'nearest hospital, ATM, hotel and more', 'tell or read aloud the stories of 14 landmarks', 'plan a trip of 1 to 7 days', 'run the map: night light, tour, street level, buses at another time'],
      speaks: ['Telugu', 'Hindi', 'English'],
    }),
  },

  list_landmarks: {
    description: 'The 14 landmarks in this app, with their kind and area, for "what should I see" questions.',
    parameters: { type: 'object', properties: {} },
    run: async () => LANDMARKS.map((l) => ({ name: l.name, kind: l.category, area: l.area, tagline: l.tagline })),
  },

  show_bus_route: {
    description:
      'Show one city bus route on the 3D map by the number on the bus or its APSRTC code (e.g. "28A", "10K", "F091"), with its stops and the buses on it live by GPS right now and where each one is. Looks in the published timetable, the routes mapped in OpenStreetMap and the live GPS feed. Only numbers returned by a tool or given by the user exist; never suggest other numbers.',
    parameters: { type: 'object', properties: { number: { type: 'string', description: 'The bus number or code exactly as the user says it ("28" stays "28"; never add or change letters)' } }, required: ['number'] },
    run: async (args, cards) => {
      const asked = str(args.number);
      const key = busKey(asked);
      if (!key) return { error: 'No bus number given.' };
      const [schedule, mapped, live] = await Promise.all([loadBuses(), loadMappedBuses().catch(() => undefined), liveNow().catch(() => undefined)]);
      const onRoute = (match: (numbers: string[], code: string) => boolean) =>
        live ? live.buses.filter((b) => { const i = live.routes.info(b); return match(liveNumbers(i.number), busKey(i.code)); }).map((b) => describe(b, live)) : [];
      const liveFacts = (buses: LiveSeen[]) => ({
        live_now_count: buses.length,
        live_now: buses.slice(0, 6).map(forModel),
        ...(live ? (liveUnavailable(live.status) ? { live_note: liveUnavailable(live.status) } : {}) : { live_note: 'Live GPS could not be reached.' }),
      });
      const store = useCityStore.getState();
      store.busesOn || store.toggleBuses(); // green-ringed live buses show on the map

      // 1. The published timetable, by the number on the bus or APSRTC's code (exact only: "28" is not "28A").
      const route = schedule.routes.findIndex((r) => liveNumbers(r.osmRef).includes(key) || busKey(r.code) === key);
      if (route >= 0) {
        const r = schedule.routes[route];
        // The route is drawn and framed with the guide kept open (its panel would fold the guide and hide the answer).
        withGuideKept(() => store.selectBusRoute(route));
        const buses = onRoute((numbers, code) => code === busKey(r.code) || liveNumbers(r.osmRef).some((n) => numbers.includes(n)));
        cards.push({ kind: 'busRoute', route, bus: busNumber(r), name: r.name, live: buses });
        return { bus: busNumber(r), route: r.name, source: 'published APSRTC timetable', trips_per_day: schedule.tripsPerDay(route), shown_on_map: true, ...liveFacts(buses) };
      }
      // 2. Routes mapped in OpenStreetMap (public numbers such as 28A; their stops, no times).
      const m = mapped?.routes.find((r) => r.ref && busKey(r.ref) === key);
      if (mapped && m) {
        withGuideKept(() => store.selectMappedRoute(m.id));
        const buses = onRoute((numbers) => numbers.includes(key));
        cards.push({ kind: 'mappedRoute', route: m.id, bus: m.ref, name: `${m.from} – ${m.to}`, stops: m.stops.length, live: buses });
        return {
          bus: m.ref,
          route: `${m.from} – ${m.to}`,
          stops: m.stops.length,
          source: 'mapped in OpenStreetMap; the open timetable has no times for it',
          shown_on_map: true,
          ...liveFacts(buses),
        };
      }
      // 3. Only in the live feed: buses with this number on the road now.
      const buses = onRoute((numbers, code) => numbers.includes(key) || code === key);
      if (buses.length) {
        cards.push({ kind: 'live', title: `Bus ${asked.toUpperCase()} live now`, buses });
        return { bus: asked.toUpperCase(), source: 'live GPS feed only (not in the open timetable or OpenStreetMap)', ...liveFacts(buses) };
      }
      const similar = [
        ...new Set([
          ...schedule.routes.flatMap((r) => r.osmRef.split('/')).filter((n) => n && busKey(n).startsWith(key)),
          ...(mapped?.routes.map((r) => r.ref).filter((n) => n && busKey(n).startsWith(key)) ?? []),
        ]),
      ].slice(0, 6);
      return { error: `No bus numbered ${asked} in the open timetable, OpenStreetMap or the live GPS feed right now.${similar.length ? ` Numbers that exist: ${similar.join(', ')}.` : ''}` };
    },
  },

  plan_trip: {
    description:
      'Plan a visit of 1 to 7 days around Visakhapatnam, day by day: which of the 14 landmarks to see each day, at about what time, and the city buses between them from the published timetable (or walking when close). Opens the whole plan in a panel with every bus step by step. Use for "N days in Vizag", "trip plan", "itinerary", "what should I see in 2 days".',
    parameters: {
      type: 'object',
      properties: {
        days: { type: 'integer', description: 'Number of days, 1 to 7' },
        start_from: { type: 'string', description: 'Where they stay or start each day, in English; omit if not said (RTC Complex is used)' },
        interests: { type: 'string', description: 'Optional: what they like, in English (beaches, history, temples, nature...)' },
      },
      required: ['days'],
    },
    run: async (args, cards, ctx) => {
      const days = Math.min(7, Math.max(1, Math.round(Number(args.days) || 0)));
      if (!days) return { error: 'How many days was not given.' };
      const schedule = await loadBuses();
      const startName = str(args.start_from) || 'RTC Complex';
      const start = (await resolvePlace(ALIASES[norm(startName)] ?? startName, schedule)) ?? (await resolvePlace('RTC Complex', schedule));
      if (!start) return { error: notFound(startName) };
      const trip = await makeTripPlan({ days, start: { label: start.label, location: start.location }, interests: str(args.interests), lang: ctx.lang, signal: ctx.signal });
      // Beside the guide on a wide screen; on a phone the card under the answer opens it.
      useCityStore.getState().setTrip(trip, window.matchMedia('(min-width: 768px)').matches);
      cards.push({ kind: 'trip', plan: trip });
      return planForModel(trip, schedule);
    },
  },

  live_buses: {
    description:
      'City buses live by GPS right now, with where each one is in words (area and next stop). Give "near" to list the live buses whose route passes that place, still coming towards it (how many stops away), or "number" for one bus number. Give "near" and "via" for buses through two places ("buses via A and B", "buses on the A to B road"): returns the routes that pass both and the buses on them live now. Shows the places and the buses on the 3D map. Use for "which buses are coming", "where is my bus", "live buses".',
    parameters: {
      type: 'object',
      properties: {
        near: { type: 'string', description: 'A place, area or bus stop in English' },
        via: { type: 'string', description: 'Optional second place the route must also pass, in English' },
        number: { type: 'string', description: 'Optional bus number, e.g. "28A"' },
      },
    },
    run: async (args, cards, ctx) => {
      // The places first: they are shown, and the routes through two of them are known, even with live GPS down.
      const schedule = str(args.near) || str(args.via) ? await loadBuses().catch(() => undefined) : undefined;
      let where: Resolved | undefined;
      let via: Resolved | undefined;
      if (str(args.near)) {
        where = await resolvePlace(str(args.near), schedule);
        if (!where) return { error: notFound(args.near) };
        markPlace(ctx, where);
      }
      if (str(args.via)) {
        via = await resolvePlace(str(args.via), schedule);
        if (!via) return { error: notFound(args.via) };
        markPlace(ctx, via);
      }
      const now: LiveNow | undefined = await liveNow().catch(() => undefined);
      // Through two places: the routes whose path passes both (APSRTC's route data), and the buses on them now.
      const both = where && via ? (now?.routes ?? (await loadLiveRoutes().catch(() => undefined)))?.passingAll([where.location, via.location]) : undefined;
      // Two places: directions from the first to the second, as plan_bus_trip shows them (A and B pins, the camera on
      // both, the first bus's stretch). Asked about Kancharapalem and RTC Complex, the map stayed on RK Beach.
      let abCard: GuideCard | undefined;
      let abInfo: Record<string, unknown> | undefined;
      if (where && via && schedule) {
        const [abFrom, abTo] = await Promise.all([abEndFor(where, str(args.near), schedule), abEndFor(via, str(args.via), schedule)]);
        const mappedStops = (await loadMappedBuses().catch(() => undefined))?.stops;
        const minute = Math.floor(realClock());
        const ab = busesAtoB(schedule, abFrom, abTo, minute, { routes: now?.routes, live: now?.buses, stops: mappedStops });
        const ends = { a: endPlace(ab.length ? abFrom.label : where.label, where), b: endPlace(ab.length ? abTo.label : via.label, via) };
        if (ab.length) {
          abCard = { kind: 'ab', from: abFrom, to: abTo, minute };
          const first = firstNumbered(ab)!;
          useCityStore.getState().showDirections(ends.a, ends.b, abPath(schedule, first), { a: abFrom, b: abTo });
          offered = { schedule, options: ab, drawn: first };
          const direct = ab.filter((o) => !o.near);
          abInfo = {
            count_direct: direct.length,
            first_direct: direct.slice(0, 4).map((o) => o.number || o.code),
            on_the_map: 'The map draws the first of these buses your answer names, so never say which bus is drawn.',
          };
        } else useCityStore.getState().showDirections(ends.a, ends.b);
      }
      const off = now ? liveUnavailable(now.status) : 'Live GPS could not be reached.';
      if (off && !both?.length) {
        // Live GPS down: the timetabled buses from A to B still answer it.
        if (!abCard) return { error: off };
        cards.push(abCard);
        return { place: where?.label, via: via?.label, live: off, timetabled_buses_from_place_to_via: abInfo, shown: 'Both places and the first bus\'s stretch are on the map; the panel lists every bus.' };
      }
      const store = useCityStore.getState();
      store.busesOn || store.toggleBuses();
      const key = busKey(str(args.number));
      let list: LiveSeen[] = [];
      if (now && !off) {
        let buses = key ? now.buses.filter((b) => liveNumbers(now.routes.info(b).number).includes(key) || busKey(now.routes.info(b).code) === key) : now.buses;
        if (both && where && via) {
          const codes = new Set(both.map((r) => busKey(r.code)));
          buses = buses.filter((b) => codes.has(busKey(now.routes.info(b).code)));
          // Coming to the first place if still ahead of it, else to the second.
          list = buses
            .map((b) => { const d = describe(b, now, where.location); return d.toPlace ? d : describe(b, now, via.location); })
            .sort((a, b) => (a.toPlace?.metres ?? Infinity) - (b.toPlace?.metres ?? Infinity));
        } else {
          const seen = buses.map((b) => describe(b, now, where?.location));
          list = where ? seen.filter((b) => b.toPlace).sort((a, b) => a.toPlace!.metres - b.toPlace!.metres) : seen;
        }
      }
      const shown = list.slice(0, 8);
      cards.push({
        kind: 'live',
        title: both && where && via ? `Live buses via ${where.label} and ${via.label}` : where ? `Live buses coming to ${where.label}` : key ? `Bus ${str(args.number).toUpperCase()} live now` : 'Live buses now',
        buses: shown,
        note: off ?? (list.length ? undefined : 'None right now.'),
        // Each route through both, opening in the bus panel (stops, times, its live buses) where the timetable has it.
        ...(both?.length && {
          routes: both.map((r) => {
            const i = schedule?.routes.findIndex((t) => busKey(t.code) === busKey(r.code)) ?? -1;
            return { number: r.number, name: r.name, ...(i >= 0 && { route: i }) };
          }),
        }),
      });
      if (abCard) cards.push(abCard);
      return {
        ...(where ? { place: where.label } : {}),
        ...(via ? { via: via.label } : {}),
        ...(abInfo ? { timetabled_buses_from_place_to_via: abInfo } : {}),
        ...(both
          ? {
              routes_via_both: both.slice(0, 5).map((r) => `${r.number} (${r.name})`),
              how_many_routes_via_both: both.length,
              shown: 'Both places and any live buses on these routes are on the map; the panel lists every route and opens each one. Say how many routes (they are routes, not buses) and at most 4 numbers.',
            }
          : {}),
        live_buses_found: list.length,
        buses: shown.map(forModel),
        note: off ? `${off} The routes are from APSRTC's route data.` : 'Unofficial live GPS, positions a few seconds to minutes old. Expected times are estimates (the timetable plus how late the bus runs now): say "about".',
      };
    },
  },
};

// Directions need the openrouteservice proxy; without it the guide is simply not offered the tool.
const TOOL_LIST = Object.entries(TOOLS)
  .filter(([name]) => name !== 'get_directions' || routing)
  .map(([name, t]) => ({ type: 'function' as const, function: { name, description: t.description, parameters: t.parameters } }));

const LANG_NAMES = { 'te-IN': 'Telugu (Telugu script)', 'hi-IN': 'Hindi (Devanagari script)', 'en-IN': 'English' } as const;

/** Said instead when the model keeps stating numbers no tool gave it. */
const NOT_FOUND = {
  'te-IN': 'క్షమించండి, ఆ వివరాలు ఇప్పుడు నాకు దొరకలేదు. దయచేసి మళ్ళీ ప్రయత్నించండి.',
  'hi-IN': 'माफ़ कीजिए, अभी मुझे यह जानकारी नहीं मिल पाई। कृपया फिर से पूछिए।',
  'en-IN': "Sorry, I couldn't get that information just now. Please try again.",
} as const;

/** A failed tool's result: the error, and a reminder that nothing may be made up in its place. */
const failed = (error: string) => ({ error, note: 'Nothing was found or calculated. Tell the user you could not get it; do not estimate any distance, time, fare or number.' });

/** What the guide may say about live GPS: the feed can be offline for hours, and then no bus on the map is live. */
function liveNote(): string {
  const { liveStatus } = useCityStore.getState();
  if (liveStatus.state === 'offline' || liveStatus.state === 'error')
    return 'Live bus GPS is not available right now: never say a bus is live, tracked or running late; if asked, say live tracking is offline and give the published timetable.';
  return 'Bus times from plan_bus_trip are the published timetable. Live positions come only from live_buses and from show_bus_route (live_now): say a bus is live only when they return it, give where it is (area, next stop) as they say. Give a live arrival time or how late a bus runs only when a tool returned it, and say "about"; never work one out yourself.';
}

function systemPrompt(lang: keyof typeof LANG_NAMES): string {
  return [
    'You are "Vizag Guide", a friendly local guide inside a 3D map app of Visakhapatnam (Vizag), Andhra Pradesh, India.',
    `Current time in Vizag: ${formatClock(realClock())} IST.`,
    `The user's latest message is in ${LANG_NAMES[lang].replace(/ \(.*/, '')}: reply only in ${LANG_NAMES[lang]}, even if they typed it in English letters. Pass place names to tools in English.`,
    lang === 'en-IN' ? '' : `In your reply write every place name in ${LANG_NAMES[lang]} letters, never in English letters or half in each; bus numbers and codes (G035, 28A) stay exactly as the tool gives them.`,
    'In Vizag "Complex" means RTC Complex, the main bus station at Dwaraka Nagar.',
    'Your replies are read aloud, so keep them short: two to four plain sentences, no lists, no markdown, no emojis. Write every number in digits.',
    'Every number you say (distance, time, minutes, fare, count, bus number, year) must come from a tool result in this conversation. If a tool returns an error or finds nothing, say plainly that you could not get it and stop there: never estimate or guess a distance, time, fare or bus yourself.',
    'For "where is the bus now", "which buses are coming to X" or "live buses", call live_buses. For "and back?", "return bus" (తిరిగి రావడానికి, वापसी), call only plan_bus_trip with the last two places swapped. For buses through two places ("buses via X and Y", "buses on the X to Y road"), call live_buses once with near and via; it also shows both places.',
    'For a visit of several days, an itinerary or "what to see in N days", call plan_trip; then sum the plan up in two or three sentences (the panel shows the rest).',
    'For buses, routes, times, stops or getting somewhere, always call plan_bus_trip or show_bus_route and use only what they return. Never invent bus numbers, times or stops. If a tool finds nothing, say so and suggest a nearby alternative.',
    routing
      ? 'When the user asks about going on foot, by cycle, car, bike, scooter, auto or taxi, or how far or how long the road is, call get_directions (walk, cycle or drive) instead of plan_bus_trip, and give the distance and time it returns. Use plan_bus_trip for buses, and whenever no way of travelling is named: "how do I get to", "how to reach" or "how do I go from A to B" means by city bus, so call plan_bus_trip, not get_directions.'
      : '',
    'For the nearest ATM, bank, petrol pump, pharmacy, hospital, restaurant, cafe, supermarket, hotel or similar near a place, call find_nearby; give the names and straight-line distances it returns. Its distances are straight-line, not by road.',
    'For the 14 landmarks always call landmark_info, then retell two or three concrete facts from its history, culture or facts fields (names, dates, what is there), translated into the user\'s language. Never answer with a generic sentence like "here is the information". Use find_place to show any other place on the map.',
    'To hear a landmark\'s story read aloud (listen, narrate, read it out, "కథ వినిపించు", "कहानी सुनाओ"), call read_story, not landmark_info.',
    'For a greeting, thanks or "what can you do", call about_guide and nothing else.',
    'To change the app itself (the light or time of day, the tour, street level, the Control Room, Discover, buses on or off, map layers, reset the view, zoom, my location, opening the directions panel, closing panels), call control_app and then say in one short sentence what changed.',
    'Women, girls and transgender persons of Andhra Pradesh travel free on City Ordinary and Metro Express buses with an original photo ID that shows it (the Stree Shakti scheme); mention it only when asked about fares, tickets or free travel. You have no other fares: say so.',
    'The map moves when tools run, so you can say "I have shown it on the map". Timetables are published schedules, not live tracking.',
    useCityStore.getState().me
      ? 'The user has shared their location (the blue dot).'
      : 'The user\'s location is not known yet, but the tools find it themselves: never ask the user to share it or to press a button before you have called the tool, even if you said so earlier.',
    'For "near me", "from here" or "to here", pass "my location" as the place to the tools. For "where am I", "locate me" or "show my location" (నేను ఎక్కడ ఉన్నాను, मैं कहाँ हूँ), always call where_am_i.',
    liveNote(),
  ]
    .filter(Boolean)
    .join(' ');
}

const chat = (messages: ChatMessage[], mustUseTool: boolean, signal?: AbortSignal) =>
  chatTurn<{ message: ChatMessage }>({ messages, tools: TOOL_LIST, tool_choice: mustUseTool ? 'required' : 'auto' }, signal);

/** Keep the conversation inside the proxy's limits: the system prompt plus the most recent turns. */
function trim(history: ChatMessage[]): ChatMessage[] {
  const rest = history.filter((m) => m.role !== 'system');
  let start = Math.max(0, rest.length - 24);
  // Never start on a tool result whose call was cut off.
  while (start < rest.length && rest[start].role !== 'user') start++;
  return rest.slice(start);
}

/** One user turn: ask, run the tools the model calls (up to 4 rounds), and return its final answer. */
export async function askGuide(previous: ChatMessage[], text: string, signal?: AbortSignal): Promise<GuideTurn> {
  const history: ChatMessage[] = [...trim(previous), { role: 'user', content: text }];
  const cards: GuideCard[] = [];
  const lang = askedLanguage(text);
  let nudged = false;
  let corrected = false;
  let shortened = false;
  let respelled = false;
  const system = systemPrompt(lang);
  const ctx: ToolCtx = { lang, signal, shown: [] };
  offered = undefined;
  for (let round = 0; round < 6; round++) {
    // Round 0 must call a tool: answering from memory, the model invented landmark facts (a "1920s British park").
    const { message } = await chat([{ role: 'system', content: system }, ...history], round === 0, signal);
    history.push({ role: 'assistant', content: message.content ?? null, ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}) });
    if (!message.tool_calls?.length) {
      const answer = tidyAnswer(ownScript((message.content ?? '').trim(), lang));
      history[history.length - 1].content = answer;
      // Now and then the model writes a tool call as text ('[{"name": ...'); ask once more for a spoken answer.
      if ((/^[[{]/.test(answer) || !answer) && !nudged) {
        nudged = true;
        history.pop();
        history.push({ role: 'system', content: `Now answer the user in two to four plain spoken sentences in ${LANG_NAMES[lang]}. No JSON, no tool calls.` });
        continue;
      }
      // Numbers no tool returned are refused: once the model said "15 km, 20 minutes" after the map service failed.
      const sources = [system, ...history.filter((m) => m.role === 'tool' || m.role === 'user').map((m) => m.content ?? '')];
      const unbacked = unbackedNumbers(answer, sources);
      if (unbacked.length) {
        if (!corrected) {
          corrected = true;
          history.pop();
          history.push({ role: 'system', content: `Your answer stated ${unbacked.join(', ')}, which no tool returned. Answer again in ${LANG_NAMES[lang]} using only numbers from the tool results; if a tool failed, say you could not get that information, with no numbers for it.` });
          continue;
        }
        history[history.length - 1] = { role: 'assistant', content: NOT_FOUND[lang] };
        return { history: history.filter((m) => m.role !== 'system'), answer: NOT_FOUND[lang], cards };
      }
      const half = lang === 'en-IN' ? undefined : halfWritten(answer) ?? englishWords(answer);
      if (half && !respelled) {
        respelled = true;
        history.pop();
        history.push({ role: 'system', content: `"${half}" is in English letters. Give the same answer again with every word and name wholly in ${LANG_NAMES[lang]} letters; only bus numbers and short forms in capitals stay as they are.` });
        continue;
      }
      // Bus answers with three buses and all their times ran to half a minute of speech; the panel lists them.
      if (!shortened && answer.length > 430 && cards.some((c) => c.kind === 'ab')) {
        shortened = true;
        history.pop();
        history.push({ role: 'system', content: `Too long to speak: the panel lists every bus. Answer again in ${LANG_NAMES[lang]} in two short sentences: the first bus with where to board, its next time and the ride (and the walk at the end, if you said one), then only the number of one other bus.` });
        continue;
      }
      // A trip plan is read in its panel; spoken, the whole list ran past a minute (Telugu, 5 days). Asked once to cut it.
      if (!shortened && answer.length > 420 && cards.some((c) => c.kind === 'trip')) {
        shortened = true;
        history.pop();
        history.push({ role: 'system', content: `Too long to speak: the trip panel already shows every place and bus. Answer again in ${LANG_NAMES[lang]} in at most three short sentences: the plan's title and number of days, then the highlight of two or three days in a few words each. No bus numbers or times.` });
        continue;
      }
      drawNamedBus(answer);
      return { history: history.filter((m) => m.role !== 'system'), answer, cards };
    }
    for (const call of message.tool_calls) {
      const tool = TOOLS[call.function.name];
      let result: unknown;
      try {
        const args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>;
        // "Near me", "from here": the device is asked where it is before the tool looks the place up.
        if (Object.values(args).some((v) => typeof v === 'string' && MY_PLACE.test(norm(v)))) await askLocation(signal);
        result = tool ? await tool.run(args, cards, ctx) : { error: `Unknown tool ${call.function.name}` };
      } catch (e) {
        result = { error: e instanceof Error ? e.message : String(e) };
      }
      if (result && typeof result === 'object' && 'error' in result) result = failed(String((result as { error: unknown }).error));
      history.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  return { history, answer: 'Sorry, I could not finish that. Please ask again more simply.', cards };
}

/** The language to speak a reply in, from its script. */
export function replyLanguage(text: string): 'te-IN' | 'hi-IN' | 'en-IN' {
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te-IN';
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  return 'en-IN';
}
