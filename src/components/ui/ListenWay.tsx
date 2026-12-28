import { useEffect, useRef, useState } from 'react';
import { NARRATION_LANGS, SarvamError, SAY_STALL_S, sayUrl, speak, type NarrationLang } from '../../services/sarvam';
import { inLanguage } from '../../services/spokenWay';
import { playClip, unlockAudio, type Clip } from '../../services/voicePlayer';

const LANG_KEY = 'vizag.narrationLang';
const savedLang = (): NarrationLang => {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(LANG_KEY) : null;
  return NARRATION_LANGS.some((l) => l.id === v) ? (v as NarrationLang) : 'te-IN';
};

/**
 * "Listen" in the directions panel: reads the way shown (spokenWay.ts) aloud with Bulbul, in Telugu, Hindi or English
 * (the same language choice as a landmark's story). The words being read are shown under the button. Stops when the
 * way changes or the panel closes.
 */
/** `compact`: the button alone (the phone's folded sheet), in the language last picked. */
export function ListenWay({ text, compact }: { text: string; compact?: boolean }) {
  const [picked, setLang] = useState<NarrationLang>(savedLang);
  // The folded button has no picker: it follows the language last picked anywhere (the open panel's, a landmark's).
  const lang = compact ? savedLang() : picked;
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [shown, setShown] = useState<string>();
  const [error, setError] = useState<string>();
  const clip = useRef<Clip | null>(null);
  const run = useRef(0);

  const stop = () => {
    run.current++;
    clip.current?.stop();
    clip.current = null;
    setStatus('idle');
  };
  // Another way (other ends, mode or bus), another language, or the panel closing: stop reading the old one.
  useEffect(() => {
    stop();
    setShown(undefined);
    setError(undefined);
  }, [text, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps

  const play = async () => {
    if (status !== 'idle') return stop();
    unlockAudio();
    const mine = ++run.current;
    setError(undefined);
    setStatus('loading');
    try {
      const words = await inLanguage(text, lang);
      if (mine !== run.current) return;
      setShown(words);
      setStatus('playing');
      clip.current = playClip(sayUrl(words, lang), SAY_STALL_S);
      let end = await clip.current.done;
      if (mine !== run.current) return;
      if (end === 'error') {
        // The stream failed: download the clip whole instead.
        const url = URL.createObjectURL(await speak(words, lang, undefined, true));
        if (mine !== run.current) return URL.revokeObjectURL(url);
        clip.current = playClip(url);
        end = await clip.current.done;
        URL.revokeObjectURL(url);
      }
      if (mine !== run.current) return;
      if (end === 'refused') setError('The browser blocked the sound. Tap Listen again.');
      if (end === 'error') setError('The voice could not be played. Try again.');
      setStatus('idle');
    } catch (e) {
      if (mine !== run.current) return;
      setStatus('idle');
      setError(e instanceof SarvamError ? e.message : 'The voice could not be made. Try again.');
    }
  };

  const langName = NARRATION_LANGS.find((l) => l.id === lang)!.name;
  const label = status === 'loading' ? 'Preparing…' : status === 'playing' ? 'Stop' : 'Listen';
  if (compact)
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void play()}
          aria-label={`${label}: the way, in ${langName}`}
          aria-busy={status === 'loading'}
          className="max-md:tap relative inline-flex h-8 flex-none items-center gap-1.5 rounded-full bg-accent px-3 text-[12px] font-semibold text-white shadow-[0_2px_8px_rgba(242,107,58,0.3)]"
        >
          <span aria-hidden className="text-[10px]">{status === 'idle' ? '▶' : status === 'loading' ? '…' : '■'}</span>
          {error && status === 'idle' ? 'Try again' : label} · {NARRATION_LANGS.find((l) => l.id === lang)!.label}
        </button>
        {error && <span role="alert" className="sr-only">{error}</span>}
      </div>
    );
  return (
    <div className="mt-2.5">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void play()}
          aria-label={`${label}: the way, in ${langName}`}
          aria-busy={status === 'loading'}
          className="inline-flex h-8 flex-none items-center gap-1.5 rounded-full bg-accent px-3.5 text-[12.5px] font-semibold text-white shadow-[0_2px_8px_rgba(242,107,58,0.3)] max-md:h-10"
        >
          <span aria-hidden className="text-[10px]">{status === 'idle' ? '▶' : status === 'loading' ? '…' : '■'}</span>
          {label}
        </button>
        <div role="radiogroup" aria-label="Language to read the way in" className="flex min-w-0 gap-0.5 rounded-full bg-ink/[0.05] p-[3px]">
          {NARRATION_LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={lang === l.id}
              aria-label={l.name}
              onClick={() => {
                setLang(l.id);
                localStorage.setItem(LANG_KEY, l.id);
              }}
              className={`h-7 rounded-full px-2 text-[12px] font-semibold max-md:h-9 ${lang === l.id ? 'bg-card text-ink shadow-[0_1px_3px_rgba(11,31,51,0.16)]' : 'text-ink/65 hover:text-ink'}`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
      {shown && status === 'playing' && (
        <p lang={lang.slice(0, 2)} aria-live="polite" className="mt-1.5 text-[12.5px] leading-snug text-ink/80">
          {shown}
        </p>
      )}
      {error && <p className="mt-1.5 text-[12px] text-danger">{error}</p>}
    </div>
  );
}
