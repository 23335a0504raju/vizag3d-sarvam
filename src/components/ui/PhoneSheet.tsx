import { useEffect, useRef, useState } from 'react';

/**
 * Bottom-sheet behaviour for phones (under 768 px wide); on wider screens the panels are side panels and none of this applies.
 * A sheet opens compact, so most of the map stays in view, and grows when its grip is dragged up or tapped.
 * Compact is a fixed height (title and one or two essentials), expanded is 62 % of the screen; camera.ts frames the
 * target for a sheet of SHEET_SHARE (between the two).
 */

/** Tailwind needs the class names written out in full. */
export const SHEET_HEIGHT = { peek: 'max-md:h-[164px]', full: 'max-md:h-[62svh]' } as const;

export type SheetSize = 'peek' | 'full';

/** The sheet's size; it goes back to compact whenever it closes, so each opening starts small. */
export function useSheet(open: boolean) {
  const [size, setSize] = useState<SheetSize>('peek');
  useEffect(() => {
    if (!open) setSize('peek');
  }, [open]);
  return [size, setSize] as const;
}

/** The drag handle at the top of a phone sheet: drag or swipe up to expand, down to shrink, tap to switch. */
export function SheetGrip({ size, onSize }: { size: SheetSize; onSize: (s: SheetSize) => void }) {
  const start = useRef<number | null>(null);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={size === 'peek' ? 'Show more' : 'Show less'}
      aria-expanded={size === 'full'}
      onPointerDown={(e) => {
        start.current = e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerUp={(e) => {
        if (start.current === null) return;
        const dy = e.clientY - start.current;
        start.current = null;
        if (dy < -20) onSize('full');
        else if (dy > 20) onSize('peek');
        else onSize(size === 'peek' ? 'full' : 'peek');
      }}
      onPointerCancel={() => (start.current = null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSize(size === 'peek' ? 'full' : 'peek');
        }
      }}
      className="absolute inset-x-0 top-0 z-30 grid h-[22px] cursor-grab touch-none place-items-center md:hidden"
    >
      <span className="h-[4px] w-10 rounded-full bg-ink/30 shadow-[0_0_0_1px_rgba(255,255,255,0.45)]" />
    </div>
  );
}

/** A strip at the bottom of a compact sheet that opens it fully (the sheet needs the `group/sheet` class and `data-sheet`). */
export function SheetMore({ onSize, label = 'Show more' }: { onSize: (s: SheetSize) => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={() => onSize('full')}
      className="flex h-8 flex-none items-center justify-center gap-1.5 border-t border-ink/[0.07] text-[13px] font-semibold text-primary md:hidden group-data-[sheet=full]/sheet:hidden"
    >
      {label} <span aria-hidden>↑</span>
    </button>
  );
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
