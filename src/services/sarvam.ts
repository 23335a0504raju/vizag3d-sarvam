import type { Landmark } from '../types';
import { askServer, fetchData, NoAnswerError } from '../utils/fetchWithTimeout';

/**
 * Sarvam AI, through the server proxy in api/sarvam.js (the key never reaches the browser):
 * - Bulbul text-to-speech narrates a landmark's story, in Telugu, Hindi or English;
 * - Sarvam Translate turns the English story into Telugu or Hindi first;
 * - Saaras speech-to-text turns a spoken search ("సింహాచలం ఎలా వెళ్ళాలి?") into text, as spoken and in English.
 */
const BASE = '/api/sarvam';

export type NarrationLang = 'te-IN' | 'hi-IN' | 'en-IN';
export const NARRATION_LANGS: { id: NarrationLang; label: string; name: string }[] = [
  { id: 'te-IN', label: 'తెలుగు', name: 'Telugu' },
  { id: 'hi-IN', label: 'हिन्दी', name: 'Hindi' },
  { id: 'en-IN', label: 'English', name: 'English' },
];

export class SarvamError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Longest wait for a whole answer (ms), several times the usual one; then the call is sent once more. */
const LIMIT = { chat: 12_000, translate: 15_000, tts: 40_000, ttsFast: 20_000, stt: 20_000, translit: 6_000 };

async function call(path: string, init: RequestInit, limitMs: number, attempts = 2, what = 'voice service'): Promise<Response> {
  let res: Response;
  try {
    res = await askServer(`${BASE}/${path}`, { method: 'POST', ...init }, limitMs, attempts);
  } catch (e) {
    if (init.signal?.aborted) throw e;
    if (e instanceof NoAnswerError) throw new SarvamError(`The ${what} is taking too long to answer. Please try again.`, 0);
    throw new SarvamError(`Could not reach the ${what}. Check the connection.`, 0);
  }
  if (!res.ok) {
    let message = `The ${what} had an error (${res.status}).`;
    try {
      message = ((await res.json()) as { error?: string }).error ?? message;
    } catch {
      /* not JSON */
    }
    throw new SarvamError(message, res.status);
  }
  return res;
}

const postJson = (path: string, body: unknown, signal: AbortSignal | undefined, limitMs: number, attempts?: number, what?: string) =>
  call(path, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }, limitMs, attempts, what);

/** One turn of Sarvam 105B. A long answer (a trip plan) needs a longer `limitMs`. */
export async function chatTurn<T>(body: unknown, signal?: AbortSignal, limitMs = LIMIT.chat, attempts = 2): Promise<T> {
  return (await postJson('chat', body, signal, limitMs, attempts, 'guide')).json() as Promise<T>;
}

export async function translate(text: string, to: Exclude<NarrationLang, 'en-IN'>, signal?: AbortSignal): Promise<string> {
  const res = await postJson('translate', { text, to }, signal, LIMIT.translate);
  return ((await res.json()) as { text: string }).text;
}

/** `fast`: Bulbul v4 Flash, about twice as quick to answer, for the guide's live replies (see api/sarvam.js). It is used
 *  after the streamed voice failed or stalled, so it is itself the second try and is sent once. */
export async function speak(text: string, lang: NarrationLang, signal?: AbortSignal, fast = false): Promise<Blob> {
  const res = await postJson('tts', fast ? { text, lang, fast } : { text, lang }, signal, fast ? LIMIT.ttsFast : LIMIT.tts, fast ? 1 : 2);
  return res.blob();
}

/** A streamed reply for an <audio src> (GET, see api/sarvam.js "say"): it starts playing ~0.3 s after the request. */
export const sayUrl = (text: string, lang: NarrationLang) => `${BASE}?path=say&lang=${lang}&text=${encodeURIComponent(text)}`;

/** Seconds of silence after which a streamed reply is given up and fetched whole (see playClip). */
export const SAY_STALL_S = 7;

/** Indic-script text (Telugu, Devanagari, …), which the English place index can't match until it is spelled in Roman. */
export const hasIndicScript = (text: string) => /[\u0900-\u0DFF]/.test(text);

const latinCache = new Map<string, Promise<string>>();
/** "సింహాచలం" -> "Simhachalam" (Sarvam transliteration), once per text. */
export function toLatin(text: string, signal?: AbortSignal): Promise<string> {
  const hit = latinCache.get(text);
  if (hit) return hit;
  const job = postJson('translit', { text }, signal, LIMIT.translit).then(async (r) => ((await r.json()) as { text: string }).text.trim());
  latinCache.set(text, job);
  job.catch(() => latinCache.delete(text));
  return job;
}

export interface Heard {
  /** The words as spoken, in their own script. */
  transcript: string;
  /** The same in English: what the map searches. */
  english: string;
  /** BCP-47 code Saaras detected, e.g. te-IN. */
  language: string | null;
}

/** `spokenOnly`: skip the English pass (one Saaras call, half the cost); `english` then comes back empty. */
export async function transcribe(audio: Blob, keyterms: string[], signal?: AbortSignal, spokenOnly = false): Promise<Heard> {
  const params = new URLSearchParams();
  if (keyterms.length) params.set('keyterms', JSON.stringify(keyterms.slice(0, 50)));
  if (spokenOnly) params.set('only', 'transcribe');
  const qs = params.size ? `?${params}` : '';
  const res = await call(`stt${qs}`, { headers: { 'Content-Type': audio.type.split(';')[0] || 'audio/webm' }, body: audio, signal }, LIMIT.stt);
  return (await res.json()) as Heard;
}

/* ---------------------------------------------------------------- narration */

/** Splits text into sentence-aligned pieces of at most `max` characters, so each fits one API call. */
export function chunkText(text: string, max: number): string[] {
  const sentences = text.match(/[^.!?।]+[.!?।]+["'”’)]*\s*|[^.!?।]+$/g) ?? [text];
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && (cur + s).length > max) {
      out.push(cur.trim());
      cur = '';
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** What the narrator reads: the name, its one line, then the story. Only verified text from landmarks.ts. */
export function narrationScript(l: Landmark): string {
  return [`${l.name}.`, l.tagline, l.history, l.culture].join(' ');
}

export interface Narration {
  /** The text of each piece, in the narration's language (shown while it plays). */
  parts: string[];
  /** One audio clip per piece, as object URLs. */
  urls: string[];
}

/** A short fingerprint of a text (FNV-1a), so pre-made narration is used only while the story it was made from is unchanged. */
export function textKey(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

interface NarrationIndex {
  /** landmark id -> language -> what was made, from scripts/sarvam/narrate.mjs. */
  items: Record<string, Partial<Record<NarrationLang, { key: string; parts: string[]; files: string[] }>>>;
}
let indexLoad: Promise<NarrationIndex | undefined> | undefined;
const NARRATION_BASE = `${import.meta.env.BASE_URL}data/narration/`;
const loadIndex = () =>
  (indexLoad ??= fetchData(`${NARRATION_BASE}index.json`)
    .then((r) => (r.ok ? (r.json() as Promise<NarrationIndex>) : undefined))
    .catch(() => undefined));

// English pieces stay under 900 characters: Telugu or Hindi text runs longer, and must stay under Bulbul's 2,500.
const CHUNK = 900;
const cache = new Map<string, Promise<Narration>>();

/**
 * Builds (once per landmark and language, then from memory) the narration: translate each piece if needed, then
 * synthesise them all in parallel. A failed build is forgotten, so the next tap tries again.
 */
export function narration(l: Landmark, lang: NarrationLang): Promise<Narration> {
  const key = `${l.id}|${lang}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const job = (async () => {
    // Pre-made audio first (instant, no API call); made live only when there is none or the story has changed since.
    const made = (await loadIndex())?.items[l.id]?.[lang];
    if (made && made.key === textKey(narrationScript(l))) return { parts: made.parts, urls: made.files.map((f) => NARRATION_BASE + f) };
    const english = chunkText(narrationScript(l), CHUNK);
    const parts = lang === 'en-IN' ? english : await Promise.all(english.map((p) => translate(p, lang)));
    const blobs = await Promise.all(parts.map((p) => speak(p, lang)));
    return { parts, urls: blobs.map((b) => URL.createObjectURL(b)) };
  })();
  cache.set(key, job);
  job.catch(() => cache.delete(key));
  return job;
}
