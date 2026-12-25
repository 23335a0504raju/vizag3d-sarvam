import { useEffect, useState } from 'react';
import { useCityStore } from '../../store/useCityStore';
import { LogoMark } from './icons';

const FADE_MS = 900;
/** No progress for this long: say the connection is slow (the downloads retry stalls by themselves). */
const SLOW_MS = 10_000;
/** No progress for this long: offer a reload as well. */
const STUCK_MS = 40_000;

export function LoadingScreen() {
  const ready = useCityStore((s) => s.isSceneReady);
  const progress = useCityStore((s) => s.loadProgress);
  const step = useCityStore((s) => s.loadStep);
  const [removed, setRemoved] = useState(false);
  const [stalledMs, setStalledMs] = useState(0);

  // How long the bar has stood still; it restarts whenever the step or the percentage moves.
  useEffect(() => {
    if (ready) return;
    setStalledMs(0);
    const start = performance.now();
    const t = window.setInterval(() => setStalledMs(performance.now() - start), 1000);
    return () => window.clearInterval(t);
  }, [ready, progress, step]);

  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => setRemoved(true), FADE_MS + 200);
    return () => window.clearTimeout(t);
  }, [ready]);

  if (removed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-50 grid place-items-center bg-paper transition-opacity ease-out ${
        ready ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      style={{ transitionDuration: `${FADE_MS}ms`, transitionDelay: '200ms' }}
    >
      <div className="w-[min(320px,78vw)] text-center">
        <div className="mx-auto mb-[22px] h-16 w-16 animate-[float_3.2s_ease-in-out_infinite] drop-shadow-[0_8px_16px_rgba(14,52,64,0.28)]">
          <LogoMark />
        </div>
        <h2 className="text-[22px] font-bold tracking-[-0.02em]">
          Vizag <em className="font-display font-extrabold not-italic text-primary">3D</em>
        </h2>
        <p className="mt-1 text-[13px] text-ink/65">Loading real terrain and buildings</p>
        <div className="mt-[26px] mb-3 h-1 overflow-hidden rounded bg-ink/[0.05]">
          <div
            className="h-full origin-left rounded bg-primary transition-transform duration-300 ease-[var(--ease-out-soft)]"
            style={{ transform: `scaleX(${progress})` }}
          />
        </div>
        <div className="flex justify-between text-xs text-ink/70">
          <span>{step}…</span>
          <span className="tabular-nums">{Math.round(progress * 100)}%</span>
        </div>
        {!ready && stalledMs >= SLOW_MS && (
          <p className="mt-4 text-[12.5px] leading-snug text-ink/70">
            {stalledMs >= STUCK_MS ? 'This is taking much longer than usual.' : 'Slow connection: still downloading, retrying where needed.'}
          </p>
        )}
        {!ready && stalledMs >= STUCK_MS && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="tap mt-3 inline-flex h-10 items-center rounded-full bg-primary px-5 text-[13.5px] font-semibold text-white hover:bg-primary-deep"
          >
            Reload the page
          </button>
        )}
      </div>
    </div>
  );
}
