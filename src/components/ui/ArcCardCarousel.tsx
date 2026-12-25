import * as React from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

/**
 * Arc Card Carousel, after "Curved Arc Image Carousel" by @kedhareswer on 21st.dev, adapted for this app: its colours
 * come from our theme tokens, the caption can carry an action button and a photo credit (the landmark photos are
 * CC BY / CC BY-SA and must be credited), and images load without a referrer, as Wikimedia's hotlinked photos need.
 *
 * Photo cards hang on the rim of a wheel whose hub sits off the left edge, so only a gentle arc of them shows. The card
 * on the wheel's equator lies flat; every card above it tips back and every card below tips forward, each turned to
 * face the hub. The page scroll drives it: the stage pins while you scroll through the section, the wheel rolls one card
 * per stretch of scroll, and when you stop it settles on the nearest card. Beside the flat card, its number, title and
 * a line of meta swap in. One number, the position, drives every card; frames are written straight to each card's
 * transform.
 */

gsap.registerPlugin(ScrollTrigger);

export type ArcCardItem = {
  src: string;
  alt?: string;
  /** Shown beside the flat card. Without any titles the caption is left out. */
  title?: string;
  /** A small line under the title. */
  meta?: string;
  /** Photo credit, shown small under the meta. */
  credit?: string;
};

export type ArcCardCarouselProps = {
  items: ArcCardItem[];
  /** Height of the pinned stage. **Must be a definite length.** */
  height?: string;
  /** Scroll per card, as a fraction of the stage height. */
  scrollPerCard?: number;
  /** Degrees of the wheel between neighbouring cards. */
  step?: number;
  /** Card corner radius in px. */
  radius?: number;
  /** Show the number, title and meta beside the flat card. */
  caption?: boolean;
  /**
   * Scroll on forever: past the last card the wheel comes round to the first again. The page can't scroll beyond the
   * section, so use it only as the page or a full-screen view.
   */
  loop?: boolean;
  /** A button in the caption, acting on the flat card. */
  action?: { label: string; onClick: (index: number) => void };
  onIndexChange?: (index: number) => void;
  ariaLabel?: string;
  className?: string;
};

// #region wheel
/** Where item `i` sits relative to the position, wrapped to [-n/2, n/2). */
export function offsetOf(i: number, pos: number, n: number): number {
  if (n <= 0) return 0;
  const d = (((i - pos) % n) + n) % n;
  return d >= n / 2 ? d - n : d;
}

/** Cards on the rim: the list repeated to at least ten, so the wrap happens off screen. */
export function ringSize(len: number): number {
  return len > 0 ? Math.ceil(10 / len) * len : 0;
}

export function wrapIndex(i: number, n: number): number {
  if (n <= 0) return 0;
  return ((Math.round(i) % n) + n) % n;
}

/**
 * Proportions measured off the reference at 680px tall: the flat card is 0.30 of the height wide, its centre 0.284 in
 * from the left, and the hub 0.71 of the height behind it. `u` is that height, shrunk on narrow stages.
 */
export function geometry(w: number, h: number) {
  const u = Math.min(h, w / 0.47);
  const cardW = 0.3 * u;
  return { cardW, cardH: cardW / 1.65, radius: 0.71 * u, hubX: 0.284 * u - 0.71 * u, hubY: 0.475 * h };
}

/** Centre and turn (degrees) of a card `d` steps after the flat one. Later cards wait above. */
export function place(d: number, stepDeg: number, g: { radius: number; hubX: number; hubY: number }) {
  const deg = -d * stepDeg;
  const a = (deg * Math.PI) / 180;
  return { x: g.hubX + g.radius * Math.cos(a), y: g.hubY + g.radius * Math.sin(a), rot: deg };
}

/** Card steps along the section. Looping, the section runs one step past the last card, back round to the first. */
export function spans(count: number, loop: boolean): number {
  return Math.max(0, loop ? count : count - 1);
}

/** The wheel's position for a scroll progress (0-1) after `laps` trips through the section. */
export function positionAt(progress: number, laps: number, steps: number): number {
  return (progress + laps) * steps;
}

/** Scroll offset inside the section that brings card `i` flat. */
export function scrollFor(i: number, steps: number, start: number, end: number): number {
  return steps > 0 ? start + (i / steps) * (end - start) : start;
}
// #endregion

const CSS =
  '.acc-track{position:relative}' +
  '.acc-stage{position:sticky;top:0;overflow:hidden}' +
  '.acc-card{position:absolute;left:0;top:0;overflow:hidden;will-change:transform;cursor:pointer;' +
  'box-shadow:0 1px 2px rgba(11,31,51,.08),0 18px 40px -12px rgba(16,42,72,.45);background:var(--color-paper-2)}' +
  '.acc-card>img{display:block;width:100%;height:100%;max-width:none;object-fit:cover;pointer-events:none}' +
  '.acc-card:focus-visible{outline:2px solid var(--color-primary);outline-offset:3px}' +
  '.acc-cap{position:absolute;right:6vw;transform:translateY(-50%);color:var(--color-ink);pointer-events:none}' +
  '.acc-num{font-family:var(--font-mono);font-size:13px;letter-spacing:.08em;font-variant-numeric:tabular-nums;color:var(--color-primary);margin:0 0 18px}' +
  '.acc-title{margin:0;font-family:var(--font-display);font-size:clamp(34px,5vw,76px);line-height:.98;letter-spacing:-.04em;font-weight:800}' +
  '.acc-meta{margin:18px 0 0;font-size:16px;color:rgb(11 31 51 / .65);max-width:420px}' +
  '.acc-credit{margin:10px 0 0;font-size:11px;color:rgb(11 31 51 / .5)}' +
  '.acc-act{pointer-events:auto;margin-top:22px;display:inline-flex;align-items:center;gap:8px;height:46px;padding:0 20px;border-radius:999px;' +
  'background:var(--color-ink);color:#fff;font-size:13px;font-weight:700;letter-spacing:.04em;transition:background .2s}' +
  '.acc-act:hover{background:var(--color-primary)}' +
  '.acc-cap[data-narrow]{left:0 !important;right:0;top:auto !important;bottom:0;transform:none;padding:56px 20px 20px;' +
  'background:linear-gradient(to top,var(--color-paper) calc(100% - 56px),transparent)}' +
  '.acc-cap[data-narrow] .acc-num{margin-bottom:8px}' +
  '.acc-cap[data-narrow] .acc-title{font-size:30px}' +
  '.acc-cap[data-narrow] .acc-meta{margin-top:8px;font-size:13px}' +
  '.acc-cap[data-narrow] .acc-act{margin-top:12px;height:40px}' +
  '.acc-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}';

export function ArcCardCarousel({
  items,
  height = '100svh',
  scrollPerCard = 0.6,
  step = 14,
  radius = 10,
  caption = true,
  loop = false,
  action,
  onIndexChange,
  ariaLabel = 'Photo carousel',
  className = '',
}: ArcCardCarouselProps) {
  const count = items.length;
  const n = ringSize(count);
  const cards = React.useMemo(() => Array.from({ length: n }, (_, i) => items[i % count]), [items, n, count]);
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const capRef = React.useRef<HTMLDivElement | null>(null);
  const cardRefs = React.useRef<(HTMLDivElement | null)[]>([]);
  const pos = React.useRef({ v: 0 });
  const st = React.useRef<ScrollTrigger | null>(null);
  const geo = React.useRef(geometry(1, 1));
  const [index, setIndex] = React.useState(0);
  const [narrow, setNarrow] = React.useState(false);
  const [reduced, setReduced] = React.useState(false);
  const onIndexRef = React.useRef(onIndexChange);
  onIndexRef.current = onIndexChange;
  const showCaption = caption && items.some((it) => it.title);

  const placeCaption = React.useCallback(() => {
    const cap = capRef.current;
    const el = stageRef.current;
    if (!cap || !el) return;
    const g = geo.current;
    cap.style.top = g.hubY + 'px';
    cap.style.left = g.hubX + g.radius + g.cardW / 2 + Math.max(24, 0.06 * el.clientHeight) + 'px';
  }, []);

  const render = React.useCallback(() => {
    const g = geo.current;
    const p = pos.current.v;
    for (let i = 0; i < n; i++) {
      const el = cardRefs.current[i];
      if (!el) continue;
      const d = offsetOf(i, p, n);
      const c = place(d, step, g);
      el.style.transform = 'translate3d(' + (c.x - g.cardW / 2).toFixed(2) + 'px,' + (c.y - g.cardH / 2).toFixed(2) + 'px,0) rotate(' + c.rot.toFixed(3) + 'deg)';
      // Earlier cards (below) overlap later ones.
      el.style.zIndex = String(Math.round((n - d) * 10));
    }
    const now = wrapIndex(p, count);
    setIndex((prev) => (prev === now ? prev : now));
  }, [n, count, step]);

  React.useEffect(() => {
    onIndexRef.current?.(index);
  }, [index]);

  React.useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Size: every length is a fraction of the stage height.
  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const g = geometry(el.clientWidth, el.clientHeight);
      geo.current = g;
      for (const c of cardRefs.current) {
        if (!c) continue;
        c.style.width = g.cardW + 'px';
        c.style.height = g.cardH + 'px';
      }
      placeCaption();
      setNarrow(el.clientWidth < 0.9 * el.clientHeight || el.clientWidth < 640);
      render();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [render, placeCaption]);

  React.useLayoutEffect(placeCaption, [showCaption, placeCaption]);

  // The page scroll rolls the wheel; letting go settles on the nearest card. The wheel chases the scroll with a lag.
  const steps = spans(count, loop);
  React.useEffect(() => {
    const track = trackRef.current;
    if (!track || count < 2) return;
    let laps = 0;
    let target = 0;
    const trigger = ScrollTrigger.create({
      trigger: track,
      start: 'top top',
      end: 'bottom bottom',
      snap: reduced ? undefined : { snapTo: 1 / steps, duration: { min: 0.5, max: 1.4 }, delay: 0.12, ease: 'power2.inOut' },
      onUpdate: (self) => {
        // Looping: the bottom of the section looks like its top, so jump there unseen.
        if (loop && self.progress >= 1 && self.direction > 0) {
          laps += 1;
          self.scroll(self.start + 1);
          return;
        }
        target = positionAt(self.progress, laps, steps);
      },
    });
    // At the very top there is no scroll left to fire onUpdate, so a wheel up wraps.
    const onWheel = (e: WheelEvent) => {
      if (!loop || e.deltaY >= 0 || trigger.scroll() > trigger.start + 1) return;
      const r = track.getBoundingClientRect();
      if (r.top > 1 || r.bottom < window.innerHeight - 1) return;
      laps -= 1;
      trigger.scroll(trigger.end - 1);
    };
    window.addEventListener('wheel', onWheel, { passive: true });
    target = positionAt(trigger.progress, 0, steps);
    pos.current.v = target;
    const tick = (_t: number, dt: number) => {
      const p = pos.current.v;
      const next = reduced ? target : p + (target - p) * (1 - Math.exp(-dt / 110));
      if (Math.abs(next - p) < 1e-4 && next === target) return;
      pos.current.v = Math.abs(target - next) < 1e-4 ? target : next;
      render();
    };
    gsap.ticker.add(tick);
    st.current = trigger;
    render();
    return () => {
      gsap.ticker.remove(tick);
      window.removeEventListener('wheel', onWheel);
      trigger.kill();
      st.current = null;
    };
  }, [count, steps, loop, reduced, render]);

  // The caption swaps in with the flat card.
  React.useEffect(() => {
    const cap = capRef.current;
    if (!cap || reduced) return;
    const tw = gsap.fromTo(cap.querySelectorAll('.acc-num,.acc-title,.acc-meta,.acc-credit,.acc-act'), { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, ease: 'power2.out', stagger: 0.05 });
    return () => void tw.kill();
  }, [index, reduced]);

  const bringFlat = (i: number) => {
    const s = st.current;
    if (!s) return;
    if (i % count === index && action) {
      action.onClick(index);
      return;
    }
    window.scrollTo({ top: scrollFor(i % count, steps, s.start, s.end), behavior: reduced ? 'auto' : 'smooth' });
  };

  const current = items[index];
  return (
    <div
      ref={trackRef}
      className={'acc-track ' + className}
      style={{ height: 'calc(' + height + ' * ' + (1 + steps * scrollPerCard) + ')' }}
      role="region"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
    >
      <style>{CSS}</style>
      <div ref={stageRef} className="acc-stage" style={{ height }}>
        {cards.map((it, i) => (
          <div
            key={i}
            ref={(el) => {
              cardRefs.current[i] = el;
            }}
            className="acc-card"
            style={{ borderRadius: radius }}
            role="button"
            tabIndex={i < count ? 0 : -1}
            aria-roledescription="slide"
            aria-label={(it.title ?? it.alt ?? 'Card') + ', ' + ((i % count) + 1) + ' of ' + count}
            onClick={() => bringFlat(i)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                bringFlat(i);
              }
            }}
          >
            {it.src && <img src={it.src} alt={it.alt ?? ''} draggable={false} decoding="async" loading="lazy" referrerPolicy="no-referrer" />}
          </div>
        ))}
        {showCaption && current && (
          <div ref={capRef} className="acc-cap" data-narrow={narrow ? '' : undefined} style={{ zIndex: n * 20 }}>
            <p className="acc-num">
              {String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
            </p>
            {current.title && <h3 className="acc-title">{current.title}</h3>}
            {current.meta && <p className="acc-meta">{current.meta}</p>}
            {current.credit && <p className="acc-credit">{current.credit}</p>}
            {action && (
              <button type="button" className="acc-act" onClick={() => action.onClick(index)}>
                {action.label} →
              </button>
            )}
          </div>
        )}
        <p className="acc-sr" aria-live="polite">
          {count ? 'Card ' + (index + 1) + ' of ' + count + (current?.title ? ': ' + current.title : '') : ''}
        </p>
      </div>
    </div>
  );
}
