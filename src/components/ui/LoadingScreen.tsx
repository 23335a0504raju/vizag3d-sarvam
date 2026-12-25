import { useEffect, useState } from 'react';
import { useCityStore } from '../../store/useCityStore';
import { LogoMark } from './icons';

const FADE_MS = 900;

export function LoadingScreen() {
  const ready = useCityStore((s) => s.isSceneReady);
  const progress = useCityStore((s) => s.loadProgress);
  const step = useCityStore((s) => s.loadStep);
  const [removed, setRemoved] = useState(false);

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
          Vizag <em className="font-display font-extrabold not-italic text-primary">Explorer</em>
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
      </div>
    </div>
  );
}
