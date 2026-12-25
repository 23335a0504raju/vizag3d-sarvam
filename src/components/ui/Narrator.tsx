import { useEffect, useRef, useState } from 'react';
import { narration, NARRATION_LANGS, SarvamError, type Narration, type NarrationLang } from '../../services/sarvam';
import { playClip, type Clip } from '../../services/voicePlayer';
import type { Landmark } from '../../types';

type Status = 'idle' | 'loading' | 'playing' | 'paused';
const LANG_KEY = 'vizag.narrationLang';

const savedLang = (): NarrationLang => {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(LANG_KEY) : null;
  return NARRATION_LANGS.some((l) => l.id === v) ? (v as NarrationLang) : 'te-IN';
};

/**
 * "Listen": reads the landmark's story aloud with Sarvam Bulbul, in Telugu (default), Hindi or English. Telugu and
 * Hindi are translated from the verified English text by Sarvam Translate, and the translated text is shown with
 * the sentence being read in full ink. Stops when the landmark changes or the panel closes.
 */
export function Narrator({ landmark, active }: { landmark: Landmark; active: boolean }) {
  const [lang, setLang] = useState<NarrationLang>(savedLang);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string>();
  const [story, setStory] = useState<Narration>();
  const [part, setPart] = useState(0);
  const audioRef = useRef<Clip | null>(null);
  const runRef = useRef(0); // bumps on every stop, so a slow build can't start playing after it

  const stop = () => {
    runRef.current += 1;
    audioRef.current?.stop();
    audioRef.current = null;
    setStatus('idle');
    setStory(undefined);
    setPart(0);
  };

  useEffect(() => {
    setError(undefined);
    return stop;
  }, [landmark.id, lang]);
  useEffect(() => {
    if (!active) stop();
  }, [active]);

  const playFrom = (n: Narration, i: number, run: number) => {
    if (run !== runRef.current) return;
    if (i >= n.urls.length) {
      audioRef.current = null;
      setStatus('idle');
      setPart(0);
      return;
    }
    const clip = playClip(n.urls[i]);
    audioRef.current = clip;
    setPart(i);
    setStatus('playing');
    void clip.done.then((end) => {
      if (run !== runRef.current) return;
      if (end === 'ended') playFrom(n, i + 1, run);
      else if (end === 'refused') setStatus('paused'); // the browser wants a tap: Resume plays it
      else if (end === 'error') {
        setError('The audio could not be played.');
        stop();
      } else {
        // Another voice (the guide, the tour) took over the speaker.
        audioRef.current = null;
        setStatus('idle');
        setStory(undefined);
        setPart(0);
      }
    });
  };

  const toggle = async () => {
    setError(undefined);
    const audio = audioRef.current;
    if (status === 'playing' && audio) {
      audio.pause();
      setStatus('paused');
      return;
    }
    if (status === 'paused' && audio && story) {
      if (audio.paused && !(await audio.resume())) playFrom(story, part, runRef.current);
      else setStatus('playing');
      return;
    }
    if (status === 'loading') return;
    const run = ++runRef.current;
    setStatus('loading');
    try {
      const n = await narration(landmark, lang);
      if (run !== runRef.current) return;
      setStory(n);
      playFrom(n, 0, run);
    } catch (e) {
      if (run !== runRef.current) return;
      setStatus('idle');
      setError(e instanceof SarvamError ? e.message : 'Narration failed. Try again.');
    }
  };

  const pickLang = (id: NarrationLang) => {
    setLang(id);
    localStorage.setItem(LANG_KEY, id);
  };

  const label = status === 'loading' ? 'Preparing…' : status === 'playing' ? 'Pause' : status === 'paused' ? 'Resume' : 'Listen';
  const langName = NARRATION_LANGS.find((l) => l.id === lang)!.name;

  return (
    <div className="mt-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void toggle()}
          aria-label={`${label}: the story of ${landmark.name} in ${langName}`}
          aria-busy={status === 'loading'}
          className="inline-flex h-[34px] max-md:h-11 flex-none items-center gap-2 rounded-full bg-laterite px-4 text-[13px] font-semibold text-white shadow-[0_2px_8px_rgba(180,71,43,0.3)] transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98] disabled:opacity-60"
        >
          <PlayGlyph status={status} />
          {label}
        </button>
        <div role="radiogroup" aria-label="Narration language" className="flex min-w-0 gap-0.5 rounded-full bg-ink/[0.05] p-[3px]">
          {NARRATION_LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={lang === l.id}
              aria-label={l.name}
              onClick={() => pickLang(l.id)}
              className={`h-7 max-md:h-9 rounded-full px-2.5 text-[12.5px] font-semibold transition-all duration-200 ${
                lang === l.id ? 'bg-card text-ink shadow-[0_1px_3px_rgba(30,26,21,0.16)]' : 'text-ink/65 hover:text-ink'
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-[12px] leading-snug text-laterite">
          {error}
        </p>
      )}
      {story && lang !== 'en-IN' && (status === 'playing' || status === 'paused') && (
        <p lang={lang.slice(0, 2)} aria-live="polite" className="thin-scrollbar mt-2 max-h-[96px] overflow-y-auto rounded-[12px] bg-ink/[0.04] px-3 py-2 text-[13.5px] leading-relaxed">
          {story.parts.map((p, i) => (
            <span key={i} className={i === part ? 'text-ink' : 'text-ink/45'}>
              {p}{' '}
            </span>
          ))}
        </p>
      )}
      <p className="mt-1 text-[10.5px] text-ink/55">Voice: Sarvam Bulbul{lang !== 'en-IN' ? ' · translated by Sarvam Translate' : ''}</p>
    </div>
  );
}

function PlayGlyph({ status }: { status: Status }) {
  if (status === 'loading') return <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />;
  if (status === 'playing')
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <rect x="6" y="5" width="4" height="14" rx="1" />
        <rect x="14" y="5" width="4" height="14" rx="1" />
      </svg>
    );
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
    </svg>
  );
}
