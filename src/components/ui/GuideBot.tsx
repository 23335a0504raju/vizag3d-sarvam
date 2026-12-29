import { useEffect, useId, useRef, useState } from 'react';
import { MicIcon } from './icons';

/**
 * Ask Vizag's robot: a white head with a dark visor, glowing eyes, a coral antenna and headset. It blinks by itself
 * (a class set for a moment every few seconds: an endless CSS animation inside an SVG would redraw it every frame).
 */
export function GuideBot({ wave = false, className = '' }: { wave?: boolean; className?: string }) {
  const id = useId();
  const eyes = useRef<SVGGElement>(null);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let shut = 0;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      eyes.current?.classList.add('bot-blink');
      shut = window.setTimeout(() => eyes.current?.classList.remove('bot-blink'), 130);
    }, 3400);
    return () => {
      window.clearInterval(t);
      window.clearTimeout(shut);
    };
  }, []);
  return (
    <svg aria-hidden viewBox="0 0 100 100" className={`block overflow-visible ${className}`}>
      <defs>
        <linearGradient id={`${id}s`} x1="30" y1="16" x2="70" y2="96" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ffffff" />
          <stop offset="1" stopColor="#c3d9ec" />
        </linearGradient>
        <linearGradient id={`${id}v`} x1="30" y1="30" x2="70" y2="62" gradientUnits="userSpaceOnUse">
          <stop stopColor="#14507f" />
          <stop offset="1" stopColor="#071c31" />
        </linearGradient>
      </defs>
      {/* Arms: the right one waves in the greeting. */}
      <path d="M31 77q-11 1-13 11" fill="none" stroke="#8fb4d3" strokeWidth="6.5" strokeLinecap="round" />
      <g className={wave ? 'bot-wave' : undefined} style={{ transformOrigin: '69px 77px' }}>
        <path d={wave ? 'M69 78q19 2 26-15' : 'M69 77q11 1 13 11'} fill="none" stroke="#8fb4d3" strokeWidth="6.5" strokeLinecap="round" />
        {wave && <circle cx="96" cy="60" r="6" fill="#fff" stroke="#8fb4d3" strokeWidth="2.5" />}
      </g>
      {/* Body, with a coral light. */}
      <path d="M31 73h38l-3.5 17a8 8 0 0 1-8 6.5h-15a8 8 0 0 1-8-6.5Z" fill={`url(#${id}s)`} stroke="#8fb4d3" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="50" cy="84" r="4" fill="#f26b3a" />
      {/* Antenna */}
      <path d="M50 21v-9" stroke="#8fb4d3" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="50" cy="9" r="5.5" fill="#f26b3a" stroke="#fff" strokeWidth="1.8" />
      {/* Head */}
      <rect x="11" y="37" width="12" height="20" rx="6" fill="#f26b3a" />
      <rect x="77" y="37" width="12" height="20" rx="6" fill="#f26b3a" />
      <rect x="17" y="20" width="66" height="52" rx="22" fill={`url(#${id}s)`} stroke="#8fb4d3" strokeWidth="2" />
      <rect x="25" y="29" width="50" height="34" rx="15" fill={`url(#${id}v)`} />
      <g ref={eyes} className="bot-eyes" fill="#7fe3ff">
        <ellipse cx="39.5" cy="43" rx="4.8" ry="6" />
        <ellipse cx="60.5" cy="43" rx="4.8" ry="6" />
      </g>
      <path d="M43.5 53.5q6.5 5 13 0" fill="none" stroke="#7fe3ff" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

const STAY_MS = 3800;
const FLY_MS = 1150;

/**
 * The robot on the opening screen: it pops up large, waves and says what it is for, then flies to the launcher's place
 * (`target`) and hands over to it. Leaves at once when the person starts exploring (`leave`); a tap opens the guide.
 */
export function BotGreeting({ target, leave, onOpen, onHome }: { target: () => HTMLElement | null; leave: boolean; onOpen: () => void; onHome: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [going, setGoing] = useState(false);
  const home = useRef(onHome);
  home.current = onHome;

  useEffect(() => {
    if (leave) return setGoing(true);
    const t = window.setTimeout(() => setGoing(true), STAY_MS);
    return () => window.clearTimeout(t);
  }, [leave]);

  useEffect(() => {
    if (!going) return;
    const from = box.current?.getBoundingClientRect();
    const to = target()?.getBoundingClientRect();
    if (!box.current || !from?.width || !to?.width) return home.current();
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const s = to.width / from.width;
    // One transform on one element, so it stays smooth while the map loads on the main thread.
    const fly = box.current.animate(
      [
        { transform: 'none', easing: 'cubic-bezier(0.4, 0, 0.7, 0.6)' },
        { transform: `translate(${dx * 0.35}px, ${dy * 0.2 - 46}px) scale(${1 - (1 - s) * 0.3}) rotate(-9deg)`, offset: 0.4, easing: 'cubic-bezier(0.3, 0.4, 0.3, 1)' },
        { transform: `translate(${dx}px, ${dy}px) scale(${s})` },
      ],
      { duration: FLY_MS, fill: 'forwards' },
    );
    // By the clock: a page in the background may never report the animation's end.
    const t = window.setTimeout(() => home.current(), FLY_MS);
    return () => {
      window.clearTimeout(t);
      fly.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [going]);

  return (
    <div className="pointer-events-none absolute top-[max(150px,calc(100svh-610px))] left-1/2 z-[24] w-0 md:top-[47%] md:left-[74%]">
      <div className={`absolute top-[74px] left-0 w-[268px] -translate-x-1/2 transition-opacity duration-300 md:top-auto md:bottom-[108px] md:w-[270px] ${going ? 'opacity-0' : ''}`}>
        <button
          type="button"
          onClick={onOpen}
          className={`bot-say block w-full rounded-2xl bg-white px-4 py-2.5 text-center shadow-[0_16px_36px_-14px_rgba(16,42,72,0.5)] ${going ? '' : 'pointer-events-auto'}`}
        >
          <b className="block text-[15px] leading-snug text-ink">నమస్కారం! Ask me about Vizag</b>
          <span className="mt-0.5 flex items-center justify-center gap-1 text-[12.5px] font-medium text-ink/70">
            <MicIcon className="h-3.5 w-3.5 text-accent-deep" />
            Speak in తెలుగు, हिन्दी or English
          </span>
        </button>
      </div>
      <div ref={box} className="absolute -top-[68px] -left-[68px] h-[136px] w-[136px] will-change-transform md:-top-[92px] md:-left-[92px] md:h-[184px] md:w-[184px]">
        <button type="button" onClick={onOpen} aria-label="Ask Vizag, the voice guide" className={`bot-pop block h-full w-full ${going ? '' : 'pointer-events-auto'}`}>
          <GuideBot wave={!going} className="h-full w-full drop-shadow-[0_14px_18px_rgba(16,42,72,0.35)]" />
        </button>
      </div>
    </div>
  );
}
