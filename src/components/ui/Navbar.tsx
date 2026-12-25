import { useEffect, useState, type ComponentType, type SVGProps } from 'react';
import { useCityStore } from '../../store/useCityStore';
import type { TimeOfDay } from '../../types';
import { scrollBehavior, scrollToSection } from '../../utils/scroll';
import { CompassIcon, InfoIcon, LogoMark, MoonIcon, PhotosIcon, SunriseIcon, SunsetIcon } from './icons';
import { SearchBox } from './SearchBox';

const TIMES: { id: TimeOfDay; label: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { id: 'morning', label: 'Morning', Icon: SunriseIcon },
  { id: 'sunset', label: 'Sunset', Icon: SunsetIcon },
  { id: 'night', label: 'Night', Icon: MoonIcon },
];

export function Navbar() {
  const timeOfDay = useCityStore((s) => s.timeOfDay);
  const setTimeOfDay = useCityStore((s) => s.setTimeOfDay);
  const startExploring = useCityStore((s) => s.startExploring);
  const [solid, setSolid] = useState(false);

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const links = [
    {
      label: 'Explore the map',
      Icon: CompassIcon,
      onClick: () => {
        scrollToSection('world');
        startExploring();
      },
    },
    { label: 'Attractions', Icon: PhotosIcon, onClick: () => scrollToSection('attractions') },
    { label: 'About Vizag', Icon: InfoIcon, onClick: () => scrollToSection('about') },
  ];

  return (
    <header
      className={`glass-nav fixed top-2.5 left-1/2 z-40 flex h-[52px] w-[calc(100%-20px)] -translate-x-1/2 items-center gap-2.5 rounded-[18px] pr-2 pl-3 transition-[background] duration-500 sm:top-3.5 sm:h-[56px] sm:w-auto sm:max-w-[calc(100%-28px)] sm:gap-2.5 sm:rounded-[20px] sm:pr-2.5 sm:pl-4 ${
        solid ? 'glass-nav-solid' : timeOfDay === 'night' ? 'glass-nav-night' : ''
      }`}
    >
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: scrollBehavior() })}
        className="relative flex flex-none items-center gap-2.5 max-sm:tap"
        aria-label="Vizag 3D — back to top"
      >
        <LogoMark className="h-8 w-8 drop-shadow-[0_2px_4px_rgba(14,52,64,0.25)]" />
        <span className="hidden items-center gap-1.5 text-[16px] leading-none font-semibold tracking-[-0.02em] whitespace-nowrap sm:inline-flex">
          Vizag
          <b className="rounded-md bg-primary px-1.5 py-[3px] text-[10.5px] font-bold tracking-[0.06em] text-white">3D</b>
        </span>
      </button>

      <nav className="hidden gap-0.5 rounded-[14px] bg-(--glass-well) p-1 shadow-[inset_0_0_0_1px_var(--glass-ring),0_1px_2px_rgba(11,31,51,0.06)] md:flex">
        {links.map((l) => (
          <span key={l.label} className="group relative">
            <button
              type="button"
              onClick={l.onClick}
              aria-label={l.label}
              className="grid h-[34px] w-[38px] place-items-center rounded-[10px] text-ink/70 transition-colors hover:bg-(--glass-hover) hover:text-ink"
            >
              <l.Icon className="h-[18px] w-[18px]" />
            </button>
            <span role="tooltip" className="pointer-events-none absolute top-full left-1/2 z-10 mt-2 -translate-x-1/2 rounded-lg bg-ink px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap text-card opacity-0 transition-opacity duration-150 group-hover:opacity-100">
              {l.label}
            </span>
          </span>
        ))}
      </nav>

      <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 sm:ml-0 sm:flex-none">
        <SearchBox />
        <div role="radiogroup" aria-label="Time of day" className="flex flex-none rounded-[14px] bg-(--glass-well) p-1 shadow-[inset_0_0_0_1px_var(--glass-ring),0_1px_2px_rgba(11,31,51,0.06)]">
          {TIMES.map(({ id, label, Icon }) => {
            const active = id === timeOfDay;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={label}
                title={label}
                onClick={() => setTimeOfDay(id)}
                className={`grid h-[34px] w-[34px] place-items-center rounded-[10px] max-sm:h-10 max-sm:w-10 transition-all duration-300 ${
                  active
                    ? 'bg-(--glass-thumb) text-(--glass-thumb-ink) shadow-[0_1px_3px_rgba(11,31,51,0.18)]'
                    : 'text-ink/65 hover:text-ink'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
