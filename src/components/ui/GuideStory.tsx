import { useEffect, useRef, useState } from 'react';
import { getLandmark } from '../../data/landmarks';
import { narration, NARRATION_LANGS, SarvamError, type Narration, type NarrationLang } from '../../services/sarvam';
import { playClip, type Clip } from '../../services/voicePlayer';
import { useCityStore } from '../../store/useCityStore';

/**
 * A landmark's story read aloud inside the guide's answer (the read_story tool): the same narration as the landmark
 * card's Listen (pre-made where there is one), with the piece being read shown. It starts by itself the first time
 * it shows; Stop and Play again after. Another voice (a new question, the tour) stops it.
 */
/** Story cards that have started by themselves: reopening the guide shows them again without replaying them. */
const played = new WeakSet<object>();

export function GuideStory({ id, lang, once }: { id: string; lang: NarrationLang; once: object }) {
  const l = getLandmark(id);
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [story, setStory] = useState<Narration>();
  const [part, setPart] = useState(0);
  const [error, setError] = useState<string>();
  const clip = useRef<Clip | null>(null);
  const run = useRef(0);

  const stop = () => {
    run.current++;
    clip.current?.stop();
    clip.current = null;
    setStatus('idle');
  };
  const playFrom = (n: Narration, i: number, mine: number) => {
    if (mine !== run.current) return;
    if (i >= n.urls.length) {
      setStatus('idle');
      setPart(0);
      return;
    }
    setPart(i);
    setStatus('playing');
    clip.current = playClip(n.urls[i]);
    void clip.current.done.then((end) => {
      if (mine !== run.current) return;
      if (end === 'ended') playFrom(n, i + 1, mine);
      else {
        if (end === 'refused') setError('The browser blocked the sound. Tap Play.');
        else if (end === 'error') setError('The audio could not be played.');
        setStatus('idle');
      }
    });
  };
  const play = async () => {
    if (!l) return;
    if (status !== 'idle') return stop();
    const mine = ++run.current;
    setError(undefined);
    setStatus('loading');
    try {
      const n = await narration(l, lang);
      if (mine !== run.current) return;
      setStory(n);
      playFrom(n, 0, mine);
    } catch (e) {
      if (mine !== run.current) return;
      setStatus('idle');
      setError(e instanceof SarvamError ? e.message : 'The story could not be read. Try again.');
    }
  };
  // Closing the guide stops it: there is no Stop to tap once the answer is gone.
  const guideOpen = useCityStore((s) => s.guideOpen);
  useEffect(() => {
    if (!guideOpen) stop();
  }, [guideOpen]);
  // Started a moment after mounting, so development's double mount (mount, unmount, mount) plays it once.
  useEffect(() => {
    if (played.has(once)) return stop;
    const t = window.setTimeout(() => {
      played.add(once);
      void play();
    }, 0);
    return () => {
      window.clearTimeout(t);
      stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!l) return null;
  const langName = NARRATION_LANGS.find((x) => x.id === lang)!.label;
  return (
    <div className="mt-2 rounded-[16px] bg-card p-3 shadow-[0_0_0_1px_rgba(11,31,51,0.09),0_4px_12px_-6px_rgba(16,42,72,0.18)]">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => void play()}
          aria-label={`${status === 'idle' ? 'Play' : 'Stop'} the story of ${l.name}`}
          aria-busy={status === 'loading'}
          className="grid h-9 w-9 flex-none place-items-center rounded-full bg-accent text-[12px] text-white shadow-[0_2px_8px_rgba(242,107,58,0.3)] max-md:h-11 max-md:w-11"
        >
          <span aria-hidden>{status === 'idle' ? '▶' : status === 'loading' ? '…' : '■'}</span>
        </button>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold">The story of {l.name}</span>
          <span className="block text-[12px] text-ink/60">
            {langName} · {status === 'loading' ? 'preparing…' : status === 'playing' && story ? `part ${part + 1} of ${story.urls.length}` : 'tap to listen'}
          </span>
        </span>
        <button type="button" onClick={() => useCityStore.getState().selectLandmark(l.id)} className="flex-none rounded-full bg-ink/[0.06] px-3 py-1 text-[12px] font-semibold hover:bg-ink/[0.12] max-md:min-h-10">
          Card
        </button>
      </div>
      {status === 'playing' && story && (
        <p lang={lang.slice(0, 2)} aria-live="polite" className="mt-2 line-clamp-4 text-[12.5px] leading-snug text-ink/80">
          {story.parts[part]}
        </p>
      )}
      {error && <p className="mt-1.5 text-[12px] text-danger">{error}</p>}
    </div>
  );
}
