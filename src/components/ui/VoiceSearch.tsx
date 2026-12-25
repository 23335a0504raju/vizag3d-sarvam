import { useEffect, useRef, useState } from 'react';
import { LANDMARKS } from '../../data/landmarks';
import { SarvamError, transcribe, type Heard } from '../../services/sarvam';

/** Search: a place or a short question. */
const MAX_MS = 8000;
/** Quiet after speech for this long ends the recording, so one tap is enough. */
const SILENCE_MS = 1200;
/**
 * The guide: whole questions ("I have 5 days, plan Vizag with buses") run past 8 s, and people pause mid-sentence; a
 * Telugu question was cut off and answered half-heard. Saaras REST takes up to 30 s.
 */
export const LONG = { maxMs: 25_000, silenceMs: 1800 } as const;
/** Never stopped for quiet sooner than this after the tap. */
const MIN_MS = 1500;

/**
 * Names Saaras should expect: the landmarks and well-known Vizag areas, so "Simhachalam" isn't heard as something
 * else. Passed as keyterms (at most 50).
 */
const KEYTERMS = [
  ...new Set([
    ...LANDMARKS.flatMap((l) => [l.name, l.shortName]),
    'Visakhapatnam', 'Vizag', 'Gajuwaka', 'MVP Colony', 'Dwaraka Nagar', 'Madhurawada', 'Rushikonda', 'Yarada',
    'Bheemunipatnam', 'Maddilapalem', 'Jagadamba', 'Steel Plant', 'Pendurthi', 'NAD Junction', 'Arilova', 'Seethammadhara',
    'Asilmetta', 'Railway Station', 'RTC Complex', 'Beach Road', 'Andhra University', 'Hanumanthawaka', 'Anakapalli',
  ]),
].slice(0, 50);

const LEADS = [
  /^(please|hey|ok|okay)\s+/i,
  /^(can|could) you\s+/i,
  /^(show|take|tell|find|search|give)( me)?( for)?( the)?( way| route| directions| buses| bus)?( to| for| of)?\s+/i,
  /^(how (do|can|should) (i|we)|how to) (go|get|reach|travel|come)( to)?\s+/i,
  /^(where is|where's|where are)\s+/i,
  /^where (can|do|will|should) (i|we) (get|find|catch|take|board) (a |the )?(bus(es)?|auto|cab|train)( to| for)?\s+/i,
  /^(i|we) (want|wanna|need|have) to (go|get|reach)( to)?\s+/i,
  /^(directions?|route|way)( to| for)?\s+/i,
  /^(which|what) (bus(es)?|route)( number)?( goes| go| will go)?( to| for)?\s+/i,
  /^bus(es)?( number)?( to| for)?\s+/i,
  /^(to|the)\s+/i,
];
const TAILS = [/\s+(please|from here|by bus|bus(es)?|route|location|place|now)$/i];

/** Turns a spoken request in English ("How do I get to Kailasagiri by bus?") into a search ("Kailasagiri"). */
export function toQuery(english: string): { query: string; bus: boolean } {
  let s = english.trim().replace(/["“”]/g, '').replace(/[?.!,।]+$/g, '').trim();
  const bus = /\bbus(es)?\b/i.test(s);
  for (let changed = true; changed; ) {
    changed = false;
    for (const re of [...LEADS, ...TAILS]) {
      const next = s.replace(re, '').trim();
      if (next && next !== s) {
        s = next;
        changed = true;
      }
    }
  }
  // Still a sentence ("Where can I get a bus to Kailasagiri")? Keep what follows the last "to" / "for".
  if (s.split(/\s+/).length > 4) {
    const tail = s.match(/\b(?:to|for|towards)\s+((?:(?!\b(?:to|for|towards)\b).)+)$/i)?.[1]?.trim();
    if (tail) s = toQuery(tail).query;
  }
  return { query: s, bus };
}

type State = 'idle' | 'asking' | 'recording' | 'working';

/**
 * Calls `onQuiet` once the speaker has said something and then been quiet for SILENCE_MS. The level that counts as
 * speech is set from the first 300 ms (the room's own noise), so a noisy street needs a louder voice than a quiet room.
 * `ctx` must be made inside the tap: iPhone Safari starts an AudioContext made after an await suspended, and a
 * suspended one reads pure silence (the mic would then always run the full 8 s).
 */
/** Loudest room noise (RMS) the floor may take; speech is three times the floor. Noisy street mics measure ~0.01-0.03. */
const MAX_FLOOR = 0.025;

function watchSilence(ctx: AudioContext | undefined, stream: MediaStream, onQuiet: () => void, onLevel?: (rms: number) => void, silenceMs = SILENCE_MS): () => void {
  if (!ctx) return () => undefined;
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const started = performance.now();
  let floor = 0;
  let samples = 0;
  let spoke = false;
  let quietSince = 0;
  const timer = window.setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    const level = Math.sqrt(sum / buf.length);
    onLevel?.(level);
    const now = performance.now();
    if (now - started < 300) {
      // Skip the zeros before the stream flows. Capped: someone who starts talking at once would otherwise set the
      // "room noise" to their own voice, and nothing after it would count as speech (the mic then ran the full 8 s).
      if (level > 0.0005) floor = Math.min(MAX_FLOOR, (floor * samples + level) / ++samples);
      return;
    }
    const speech = level > Math.max(0.012, floor * 3);
    if (speech) {
      spoke = true;
      quietSince = 0;
    } else if (spoke) {
      quietSince ||= now;
      if (now - quietSince > silenceMs && now - started > MIN_MS) onQuiet();
    }
  }, 100);
  return () => {
    window.clearInterval(timer);
    void ctx.close().catch(() => undefined);
  };
}

export type VoiceState = State;

/**
 * Records one spoken question (up to 8 s; stops by itself after a pause) and sends it to Saaras. `level` holds the mic
 * loudness (RMS, about 0-0.3) while recording, for a visual that follows the voice; it is read, not rendered.
 * `spokenOnly`: the caller needs only the words as spoken, not an English version (see transcribe).
 */
export function useVoiceCapture({
  onHeard,
  onError,
  spokenOnly = false,
  maxMs = MAX_MS,
  silenceMs = SILENCE_MS,
}: {
  onHeard: (heard: Heard) => void;
  onError: (message: string) => void;
  spokenOnly?: boolean;
  maxMs?: number;
  silenceMs?: number;
}) {
  const [state, setState] = useState<State>('idle');
  const recRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);
  const level = useRef(0);
  // The latest callbacks, so a recording that ends after a re-render reports to the current ones.
  const cb = useRef({ onHeard, onError });
  cb.current = { onHeard, onError };
  const supported = typeof window !== 'undefined' && 'MediaRecorder' in window && Boolean(navigator.mediaDevices?.getUserMedia);

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      abortRef.current?.abort();
      if (recRef.current?.state === 'recording') recRef.current.stop();
    },
    [],
  );

  const start = async () => {
    setState('asking');
    // Made before the first await, while this still counts as the user's tap (see watchSilence).
    let ctx: AudioContext | undefined;
    try {
      ctx = new AudioContext();
    } catch {
      ctx = undefined;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch {
      void ctx?.close().catch(() => undefined);
      setState('idle');
      cb.current.onError('Microphone access was refused. Allow it in the browser to search by voice.');
      return;
    }
    // Chrome and Firefox record webm/opus, Safari mp4/aac; Saaras accepts both.
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopListening = watchSilence(ctx, stream, () => rec.state === 'recording' && rec.stop(), (rms) => (level.current = rms), silenceMs);
    rec.onstop = async () => {
      window.clearTimeout(timerRef.current);
      stopListening();
      level.current = 0;
      stream.getTracks().forEach((t) => t.stop());
      const audio = new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/webm' });
      if (audio.size < 2000) {
        setState('idle');
        cb.current.onError('Nothing was recorded. Hold the phone closer and try again.');
        return;
      }
      setState('working');
      const ctl = new AbortController();
      abortRef.current = ctl;
      try {
        const heard = await transcribe(audio, KEYTERMS, ctl.signal, spokenOnly);
        if (!(spokenOnly ? heard.transcript : heard.english).trim()) cb.current.onError('No words were heard. Try again a little louder.');
        else cb.current.onHeard(heard);
      } catch (e) {
        if (!ctl.signal.aborted) cb.current.onError(e instanceof SarvamError ? e.message : 'Voice search failed. Try again.');
      } finally {
        if (!ctl.signal.aborted) setState('idle');
      }
    };
    recRef.current = rec;
    rec.start();
    setState('recording');
    timerRef.current = window.setTimeout(() => rec.state === 'recording' && rec.stop(), maxMs);
  };

  /** Tap: start listening, or stop early while listening. */
  const toggle = () => {
    if (state === 'recording') recRef.current?.stop();
    else if (state === 'idle') void start();
  };

  return { state, toggle, level, supported };
}

/** Microphone button: tap to speak (up to 8 s), tap again to stop early. Calls `onHeard` with what Saaras heard. */
export function MicButton({ onHeard, onError, idleLabel = 'Search by voice, in Telugu, Hindi or English', className, spokenOnly = false }: { onHeard: (heard: Heard) => void; onError: (message: string) => void; idleLabel?: string; className?: string; spokenOnly?: boolean }) {
  const { state, toggle, supported } = useVoiceCapture({ onHeard, onError, spokenOnly });
  if (!supported) return null;
  const onClick = toggle;

  const label =
    state === 'recording' ? 'Listening… stops when you pause, or tap' : state === 'working' ? 'Understanding…' : idleLabel;

  return (
    <button
      type="button"
      onClick={onClick}
      // Keep focus in the search box, so its results list stays open while recording.
      onMouseDown={(e) => e.preventDefault()}
      aria-label={label}
      title={label}
      aria-pressed={state === 'recording'}
      className={`tap grid place-items-center rounded-full transition-colors duration-200 ${className ?? 'absolute top-1/2 right-1.5 h-7 w-7 -translate-y-1/2'} ${
        state === 'recording' ? 'animate-pulse bg-danger text-white' : 'text-ink/65 hover:bg-ink/[0.07] hover:text-ink'
      }`}
    >
      {state === 'working' || state === 'asking' ? (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-ink/25 border-t-ink/70" aria-hidden />
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
        </svg>
      )}
    </button>
  );
}
