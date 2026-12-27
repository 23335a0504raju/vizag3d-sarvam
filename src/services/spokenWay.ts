import type { AbOption } from './abBuses';
import { translate, type NarrationLang } from './sarvam';

/**
 * What the directions panel's "Listen" reads: one short paragraph built from the timetable or the road route, never
 * from a model, so every number in it is the one on screen. Telugu and Hindi are Sarvam Translate's rendering of it.
 */

/** "8:05 am": a clock as people say it (minutes after midnight IST; above 1440 is tomorrow). */
export function spokenClock(minute: number): string {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const h12 = h % 12 || 12;
  return `${h12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}${minute >= 1440 ? ' tomorrow' : ''}`;
}

const minutes = (m: number) => {
  const r = Math.max(1, Math.round(m));
  if (r < 60) return `${r} minute${r === 1 ? '' : 's'}`;
  const h = Math.floor(r / 60);
  const rest = r % 60;
  return `${h} hour${h === 1 ? '' : 's'}${rest ? ` ${rest} minute${rest === 1 ? '' : 's'}` : ''}`;
};

const distance = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} metres` : `${(m / 1000).toFixed(1)} kilometres`);

/** One bus, door to door: the walk to it, the bus and when, where to get off, the walk on, when you get there. */
export function busWay(a: string, b: string, o: AbOption, t: { walkIn: number; walkOut: number; board: number; arrive: number }): string {
  const bus = o.number || o.code;
  const parts = [`From ${a} to ${b} by bus.`];
  const stop = (name: string) => (/\b(stop|station|complex|junction|jn|point|centre|center)\b/i.test(name) ? name : `${name} stop`);
  parts.push(t.walkIn ? `Walk about ${minutes(t.walkIn)} to ${stop(o.board)}.` : `Get on at ${stop(o.board)}.`);
  // "going to RTC Complex" only when the bus goes on past B: said again it is noise.
  const goesOn = o.destination && !o.destination.toLowerCase().includes(b.toLowerCase()) && !b.toLowerCase().includes(o.destination.toLowerCase());
  parts.push(`Take bus ${bus}${goesOn ? `, going to ${o.destination},` : ''} at about ${spokenClock(t.board)}.`);
  parts.push(`Ride about ${minutes(o.rideMin)} and get off at ${o.alight}.`);
  if (t.walkOut) parts.push(`Then walk about ${minutes(t.walkOut)} to ${b}.`);
  parts.push(`You should reach ${b} at about ${spokenClock(t.arrive)}.`);
  parts.push('These are timetable times, not live.');
  return parts.join(' ');
}

/** On foot, by cycle or by road: the distance and the time. */
export function roadWay(a: string, b: string, mode: 'walk' | 'cycle' | 'drive', distanceM: number, minutesTaken: number, guess = false): string {
  const how = mode === 'walk' ? 'on foot' : mode === 'cycle' ? 'by cycle' : 'by road';
  return guess
    ? `From ${a} to ${b} ${how}: about ${distance(distanceM)} in a straight line, so roughly ${minutes(minutesTaken)}. This is an estimate, not a route.`
    : `From ${a} to ${b} ${how}: ${distance(distanceM)}, about ${minutes(minutesTaken)}. Follow the blue line on the map.`;
}

const said = new Map<string, Promise<string>>();
/** The paragraph in the chosen language, once per text and language (a failed translation is tried again next time). */
export function inLanguage(text: string, lang: NarrationLang): Promise<string> {
  if (lang === 'en-IN') return Promise.resolve(text);
  const key = `${lang}|${text}`;
  const hit = said.get(key);
  if (hit) return hit;
  const job = translate(text, lang);
  said.set(key, job);
  job.catch(() => said.delete(key));
  return job;
}
