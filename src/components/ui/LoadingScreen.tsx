import { useEffect, useState } from 'react';
import { useCityStore } from '../../store/useCityStore';

/** No progress for this long: say the connection is slow (the downloads retry stalls by themselves). */
const SLOW_MS = 10_000;
/** No progress for this long: offer a reload as well. */
const STUCK_MS = 40_000;

/**
 * The map's loading state: a small pill under the navbar, over a still picture of the city (CityPoster). It used to
 * cover the whole page, so nothing could be tapped for the 15-50 s a phone on a slow connection needs for the 3D map;
 * now the page works at once, and what is opened meanwhile the map shows when it arrives.
 */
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
    const t = window.setTimeout(() => setRemoved(true), 700);
    return () => window.clearTimeout(t);
  }, [ready]);

  if (removed) return null;
  const stuck = !ready && stalledMs >= STUCK_MS;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={ready ? 'The 3D city is ready' : 'Loading the 3D city'}
      className={`pointer-events-none absolute top-[72px] left-1/2 z-[7] w-[min(250px,calc(100%-24px))] -translate-x-1/2 transition-opacity duration-500 sm:top-[84px] ${ready ? 'opacity-0' : 'opacity-100'}`}
    >
      <div className="glass overflow-hidden rounded-2xl px-3.5 pt-2 pb-2.5">
        <p className="flex justify-between gap-3 text-[12.5px] font-semibold text-ink/80">
          <span>{stuck ? 'Taking longer than usual' : stalledMs >= SLOW_MS && !ready ? 'Slow connection, still loading' : 'Loading the 3D city'}</span>
          <span className="tabular-nums">{Math.round(progress * 100)}%</span>
        </p>
        <div className="mt-1.5 h-[3px] overflow-hidden rounded bg-ink/[0.08]">
          <div className="h-full origin-left rounded bg-primary transition-transform duration-300 ease-[var(--ease-out-soft)]" style={{ transform: `scaleX(${progress})` }} />
        </div>
        {stuck && (
          <button type="button" onClick={() => window.location.reload()} className="pointer-events-auto mt-2 h-9 w-full rounded-full bg-primary text-[13px] font-semibold text-white">
            Reload the page
          </button>
        )}
      </div>
    </div>
  );
}

/** A still picture of the opening view (made from the map itself, .data-work posters.mjs) until the 3D map fades in over it. */
export function CityPoster() {
  const time = useCityStore((s) => s.timeOfDay);
  const ready = useCityStore((s) => s.isSceneReady);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => setGone(true), 1200);
    return () => window.clearTimeout(t);
  }, [ready]);
  if (gone) return null;
  const src = (form: string) => `${import.meta.env.BASE_URL}poster/${time}-${form}.webp`;
  return (
    <picture>
      <source media="(max-aspect-ratio: 1/1)" srcSet={src('phone')} />
      <img src={src('wide')} alt="" fetchPriority="high" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
    </picture>
  );
}
