/**
 * One audio element for every voice in the app (the guide's replies, a landmark's story, the narrated tour).
 *
 * iPhone and iPad Safari only let a page play sound from an element that has already played inside a tap. All three
 * voices start after a network wait (the reply, the narration index), which is no longer "inside the tap", so a fresh
 * `new Audio()` there is refused. This element is played once, silently, on the first tap anywhere on the page; from
 * then on Safari lets it play anything. Desktop browsers don't need this and are not affected.
 *
 * One element also means one voice at a time: starting a clip stops the one before it.
 */

/** 'refused': the browser would not play without a tap (should not happen once unlocked; a tap on Listen retries). */
export type ClipEnd = 'ended' | 'stopped' | 'error' | 'refused';

export interface Clip {
  /** Settles once: when the clip plays to its end, is stopped (or replaced by another clip), or fails to play. */
  readonly done: Promise<ClipEnd>;
  pause(): void;
  /** Resolves false when the browser refuses to play. */
  resume(): Promise<boolean>;
  stop(): void;
  readonly paused: boolean;
}

let el: HTMLAudioElement | null = null;
let unlocked = false;
let current: { id: number; finish: (end: ClipEnd) => void } | null = null;
let nextId = 0;

const element = () => (el ??= new Audio());

/** 0.05 s of silence as a WAV data URL (made here, so there is no file to fetch). */
function silence(): string {
  const samples = 400; // 8 kHz, 16-bit mono
  const buf = new DataView(new ArrayBuffer(44 + samples * 2));
  const text = (o: number, s: string) => [...s].forEach((c, i) => buf.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  buf.setUint32(4, 36 + samples * 2, true);
  text(8, 'WAVEfmt ');
  buf.setUint32(16, 16, true);
  buf.setUint16(20, 1, true);
  buf.setUint16(22, 1, true);
  buf.setUint32(24, 8000, true);
  buf.setUint32(28, 16000, true);
  buf.setUint16(32, 2, true);
  buf.setUint16(34, 16, true);
  text(36, 'data');
  buf.setUint32(40, samples * 2, true);
  let bin = '';
  new Uint8Array(buf.buffer).forEach((b) => (bin += String.fromCharCode(b)));
  return `data:audio/wav;base64,${btoa(bin)}`;
}

/** Call from inside a tap or key press. Harmless when already unlocked or while a clip is playing. */
export function unlockAudio(): void {
  if (unlocked || current || typeof Audio === 'undefined') return;
  const a = element();
  a.src = silence();
  a.play().then(
    () => {
      unlocked = true;
      if (!current) a.pause();
    },
    () => undefined,
  );
}

if (typeof document !== 'undefined') {
  // Safari counts touchend, click and keydown as the user's gesture; pointerdown alone does not unlock media.
  const onGesture = () => {
    unlockAudio();
    if (unlocked) for (const t of ['touchend', 'click', 'keydown']) document.removeEventListener(t, onGesture, true);
  };
  for (const t of ['touchend', 'click', 'keydown']) document.addEventListener(t, onGesture, { capture: true, passive: true });
}

/**
 * Plays a clip (a URL or object URL) on the shared element, stopping whatever was playing. `stallS`: for a voice streamed
 * from the server, end with 'error' when nothing has been heard for that many seconds (a request that never answers
 * fires no event of its own). Seconds are counted by a timer, so a phone that slept does not count as a stall.
 */
export function playClip(url: string, stallS?: number): Clip {
  current?.finish('stopped');
  const a = element();
  const id = ++nextId;
  let settle!: (end: ClipEnd) => void;
  const done = new Promise<ClipEnd>((resolve) => (settle = resolve));
  let over = false;
  let watch = 0;
  const finish = (end: ClipEnd) => {
    if (over) return;
    over = true;
    window.clearInterval(watch);
    if (current?.id === id) {
      current = null;
      a.onended = a.onerror = null;
      if (end !== 'ended') a.pause();
    }
    settle(end);
  };
  current = { id, finish };
  a.onended = () => finish('ended');
  a.onerror = () => finish('error');
  a.src = url;
  if (stallS) {
    let heard = 0;
    let still = 0;
    watch = window.setInterval(() => {
      if (a.currentTime !== heard || a.paused) still = 0;
      else if (++still >= stallS) finish('error');
      heard = a.currentTime;
    }, 1000);
  }
  a.play().catch((e: unknown) => finish(e instanceof DOMException && e.name === 'NotAllowedError' ? 'refused' : 'error'));
  return {
    done,
    pause: () => {
      if (!over) a.pause();
    },
    resume: async () => {
      if (over) return false;
      try {
        await a.play();
        return true;
      } catch {
        return false;
      }
    },
    stop: () => finish('stopped'),
    get paused() {
      return over || a.paused;
    },
  };
}
