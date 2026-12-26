import { useEffect, useRef, useState } from 'react';

/**
 * Bottom-sheet behaviour for phones (under 768 px wide); on wider screens the panels are side panels and none of this
 * applies. camera.ts frames a target clear of a sheet a third of the screen tall (SHEET_SHARE).
 */

/**
 * Scrolls the nearest scrolling box round `el` so that `el` sits at its top. Only that box moves: scrollIntoView
 * also scrolled the page on phones.
 */
export function scrollWithin(el: Element | null | undefined, gap = 8) {
  let box = el?.parentElement;
  while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  if (!el || !box) return;
  box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - gap, behavior: 'smooth' });
}

/** A phone screen (under 768 px wide), following the window as it resizes or turns. */
export function useIsPhone() {
  const query = '(max-width: 767px)';
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

/**
 * Three heights for a phone sheet, as map apps have: a peek (a line or two and the essentials, the map stays in view),
 * half the screen (a list), and nearly all of it.
 */
export type Sheet3 = 'peek' | 'half' | 'full';
const BIGGER: Record<Sheet3, Sheet3> = { peek: 'half', half: 'full', full: 'full' };
const SMALLER: Record<Sheet3, Sheet3> = { peek: 'peek', half: 'peek', full: 'half' };

/** The drag handle of a three-height sheet: swipe up for one size bigger, down for smaller; a tap steps through them. */
export function SheetGrip3({ size, onSize }: { size: Sheet3; onSize: (s: Sheet3) => void }) {
  const start = useRef<number | null>(null);
  const step = () => onSize(size === 'full' ? 'peek' : BIGGER[size]);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={size === 'full' ? 'Show less' : 'Show more'}
      aria-expanded={size !== 'peek'}
      onPointerDown={(e) => {
        start.current = e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerUp={(e) => {
        if (start.current === null) return;
        const dy = e.clientY - start.current;
        start.current = null;
        if (dy < -20) onSize(dy < -160 ? 'full' : BIGGER[size]);
        else if (dy > 20) onSize(dy > 160 ? 'peek' : SMALLER[size]);
        else step();
      }}
      onPointerCancel={() => (start.current = null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          step();
        }
      }}
      className="absolute inset-x-0 top-0 z-30 grid h-[18px] cursor-grab touch-none place-items-center md:hidden"
    >
      <span className="h-[4px] w-10 rounded-full bg-ink/30 shadow-[0_0_0_1px_rgba(255,255,255,0.45)]" />
    </div>
  );
}
