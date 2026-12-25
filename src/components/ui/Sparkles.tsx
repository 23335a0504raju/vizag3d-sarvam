import { useEffect, useMemo, type CSSProperties, type RefObject } from 'react';

/** The same scatter on every render and every visit: a tiny seeded generator, not Math.random. */
function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const SEA_SPARKS = ['#7fd3ff', '#0e6ba8', '#f26b3a', '#ffd9a8'];
export const NIGHT_SPARKS = ['#ffffff', '#b8ecff', '#ffd9a8'];

interface SparklesProps {
  count?: number;
  seed?: number;
  /** CSS colours the stars are picked from. */
  colors?: string[];
  /** Largest star, px. */
  size?: number;
  className?: string;
}

/**
 * Twinkling four-point stars scattered over the parent (which must be positioned). Pure CSS animation on
 * opacity and transform, so it costs the page next to nothing; still under prefers-reduced-motion.
 */
export function Sparkles({ count = 18, seed = 7, colors = SEA_SPARKS, size = 14, className = '' }: SparklesProps) {
  const stars = useMemo(() => {
    const r = seeded(seed);
    return Array.from({ length: count }, () => ({
      left: r() * 100,
      top: r() * 100,
      s: size * (0.35 + r() * 0.65),
      color: colors[Math.floor(r() * colors.length)],
      d: 2.4 + r() * 3.2,
      delay: -r() * 6,
      o: 0.55 + r() * 0.45,
    }));
  }, [count, seed, colors, size]);

  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {stars.map((st, i) => (
        <svg
          key={i}
          className="sparkle"
          viewBox="0 0 24 24"
          width={st.s}
          height={st.s}
          style={{ left: `${st.left}%`, top: `${st.top}%`, color: st.color, '--d': `${st.d}s`, '--delay': `${st.delay}s`, '--o': st.o } as CSSProperties}
        >
          <path d="M12 0c.6 6.2 5.8 11.4 12 12-6.2.6-11.4 5.8-12 12-.6-6.2-5.8-11.4-12-12C6.2 11.4 11.4 6.2 12 0Z" fill="currentColor" />
        </svg>
      ))}
    </div>
  );
}

/** Moves a `.spotlight` element's light to the cursor (sets --mx and --my, once a frame at most). */
export function useSpotlight(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(pointer: coarse)').matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = el.getBoundingClientRect();
        el.style.setProperty('--mx', `${e.clientX - box.left}px`);
        el.style.setProperty('--my', `${e.clientY - box.top}px`);
      });
    };
    el.addEventListener('pointermove', onMove);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('pointermove', onMove);
    };
  }, [ref]);
}
