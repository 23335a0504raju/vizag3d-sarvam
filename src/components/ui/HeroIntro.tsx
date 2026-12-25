import { LANDMARKS } from '../../data/landmarks';
import { useCityStore } from '../../store/useCityStore';
import { ArrowIcon } from './icons';

/** Intro over the slowly orbiting miniature city; hands off to explore mode. */
export function HeroIntro() {
  const isExploring = useCityStore((s) => s.isExploring);
  const startExploring = useCityStore((s) => s.startExploring);

  return (
    <div
      aria-hidden={isExploring}
      inert={isExploring}
      className={`absolute right-5 bottom-[92px] left-5 z-[5] max-w-[640px] transition-all duration-700 ease-[var(--ease-out-soft)] sm:right-auto sm:bottom-[clamp(64px,12vh,140px)] sm:left-[clamp(22px,5.5vw,84px)] ${
        isExploring ? 'pointer-events-none -translate-y-8 opacity-0' : 'opacity-100'
      }`}
    >
      <span className="inline-flex items-center gap-2 font-mono text-[11.5px] font-medium tracking-[0.12em] text-ink/70 uppercase">
        <span className="h-1.5 w-1.5 rounded-full bg-primary" />
        Andhra Pradesh · Bay of Bengal
      </span>
      <h1 className="mt-5 mb-[18px] text-[44px] leading-none font-bold tracking-[-0.045em] sm:text-[clamp(42px,6.2vw,84px)]">
        Discover Vizag,
        <em className="text-primary block pb-1 font-display font-extrabold tracking-[-0.035em] not-italic">the City of Destiny.</em>
      </h1>
      <p className="max-w-[480px] text-base font-medium tracking-[-0.012em] text-ink/75 sm:text-[clamp(16px,1.35vw,19px)]">
        Fly over the real terrain, coastline and buildings of Visakhapatnam — its beaches, hills, museums and harbour on the
        Bay of Bengal.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-3.5">
        <button
          type="button"
          onClick={startExploring}
          className="inline-flex h-[52px] items-center gap-3 rounded-full bg-ink pr-2.5 pl-6 text-[13px] font-bold tracking-[0.08em] text-paper shadow-[0_8px_20px_-6px_rgba(11,31,51,0.45)] transition-all duration-300 ease-[var(--ease-out-soft)] hover:-translate-y-0.5 hover:bg-primary-deep active:scale-[0.98]"
        >
          EXPLORE THE CITY
          <span className="grid h-[34px] w-[34px] place-items-center rounded-full bg-accent text-paper">
            <ArrowIcon className="h-4 w-4" />
          </span>
        </button>
        <span className="hidden h-[52px] items-center gap-2 rounded-full px-5 text-[13.5px] text-ink/75 shadow-[inset_0_0_0_1.5px_rgba(11,31,51,0.2)] sm:inline-flex">
          <b className="text-ink">{LANDMARKS.length}</b> landmarks · beaches, hills &amp; heritage
        </span>
      </div>
    </div>
  );
}
