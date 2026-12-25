import { useRef } from 'react';
import { CATEGORIES, CATEGORY_ORDER } from '../../data/categories';
import { LANDMARKS } from '../../data/landmarks';
import { useReveal } from '../../hooks/useReveal';
import type { CategoryId } from '../../types';
import { useCityStore } from '../../store/useCityStore';
import { scrollToSection } from '../../utils/scroll';

const STATS: { value: string; sup?: string; text: string }[] = [
  { value: '1933', text: 'Visakhapatnam Port opens in the shelter of Dolphin’s Nose' },
  { value: '1971', text: 'The naval war remembered at the Victory at Sea memorial' },
  { value: '2020', text: 'Rushikonda becomes one of India’s first Blue Flag beaches' },
  { value: String(LANDMARKS.length), text: 'Landmarks, each pinned at its mapped coordinates' },
];

/** The brightest photo of each kind, for its card. */
const COVER: Record<CategoryId, string> = { beach: 'rushikonda', heritage: 'tu-142', nature: 'kailasagiri', temple: 'simhachalam', modern: 'vizag-port' };

export function AboutSection() {
  const ref = useRef<HTMLElement>(null);
  const setFilter = useCityStore((s) => s.setCategoryFilter);
  const startExploring = useCityStore((s) => s.startExploring);
  const mapReady = useCityStore((s) => s.isSceneReady);
  useReveal(ref);

  return (
    <section ref={ref} id="about" className="relative mx-auto max-w-[1320px] px-[18px] py-[84px] sm:px-[clamp(20px,6vw,96px)] sm:py-[130px]">
      <div className="grid items-end gap-3 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
        <div>
          <span className="reveal inline-block text-[13px] font-semibold text-primary">About Visakhapatnam</span>
          <h2 className="reveal mt-3 mb-5 text-[clamp(36px,4.6vw,62px)] leading-[1.04] font-bold tracking-[-0.045em]">
            A harbour city <em className="text-primary font-display font-extrabold not-italic">shaped by hills and sea.</em>
          </h2>
        </div>
        <p className="reveal max-w-[540px] text-lg leading-relaxed tracking-[-0.012em] text-ink/75">
          Visakhapatnam grew around one of the finest natural harbours on India’s east coast, sheltered by the Dolphin’s Nose
          headland. Today it is home to the Eastern Naval Command, a major port and a steel plant, and a long arc of beaches
          backed by the green ridges of the Eastern Ghats.
        </p>
      </div>

      <div className="reveal mt-[72px] grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3.5">
        {STATS.map((s) => (
          <div key={s.text} className="border-t-2 border-ink pt-5 pr-4 pb-2">
            <b className="block text-[34px] leading-none font-bold tracking-[-0.05em] lg:text-[46px]">{s.value}</b>
            <span className="mt-3 block text-[13.5px] leading-normal text-ink/70">{s.text}</span>
          </div>
        ))}
      </div>

      <div className="mt-24">
        <div className="reveal flex items-end justify-between gap-6">
          <div>
            <span className="inline-block text-[13px] font-semibold text-primary">Five ways to see the city</span>
            <h3 className="mt-2 text-[clamp(24px,2.6vw,34px)] leading-tight font-bold tracking-[-0.035em]">Pick a mood, we fly you there.</h3>
          </div>
          <span className="hidden shrink-0 text-[13px] text-ink/55 md:block">Tap a card to filter the 3D map</span>
        </div>
        <div className="-mx-[18px] mt-6 flex snap-x snap-mandatory gap-3 overflow-x-auto px-[18px] pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:overflow-visible sm:px-0 md:grid-cols-3 xl:grid-cols-5 xl:gap-3.5">
          {CATEGORY_ORDER.map((id, i) => {
            const c = CATEGORIES[id];
            const places = LANDMARKS.filter((l) => l.category === id);
            const photo = (places.find((l) => l.id === COVER[id]) ?? places.find((l) => l.image))?.image;
            return (
              <button
                key={id}
                type="button"
                aria-label={`${c.label}: ${places.length} places, show them on the 3D map`}
                onClick={() => {
                  setFilter(id);
                  startExploring();
                  scrollToSection('world');
                }}
                className="reveal group relative flex aspect-[4/5] w-[74%] shrink-0 snap-start flex-col justify-end overflow-hidden rounded-[22px] text-left text-white shadow-[0_1px_2px_rgba(16,42,72,0.1),0_16px_34px_-16px_rgba(16,42,72,0.55)] transition-[transform,box-shadow] duration-500 ease-[var(--ease-out-soft)] hover:-translate-y-1.5 hover:shadow-[0_1px_2px_rgba(16,42,72,0.12),0_26px_44px_-16px_rgba(16,42,72,0.6)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary sm:w-auto xl:aspect-[3/4.4]"
                style={{ background: `linear-gradient(160deg, ${c.color}, #0b1f33)` }}
              >
                {photo && mapReady && (
                  <img
                    src={photo.src}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-[var(--ease-out-soft)] group-hover:scale-[1.06]"
                  />
                )}
                <span className="absolute inset-0 bg-[linear-gradient(to_top,rgba(8,22,38,0.94)_10%,rgba(8,22,38,0.7)_45%,rgba(8,22,38,0.08)_75%)]" />
                <span className="absolute top-4 left-4 flex items-center gap-2 rounded-full bg-white/90 py-1 pr-3 pl-1.5 text-[12px] font-semibold text-ink backdrop-blur">
                  <i className="block h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />
                  {places.length} {places.length === 1 ? 'place' : 'places'}
                </span>
                <span className="absolute top-4 right-4 font-mono text-[12px] text-white/70">0{i + 1}</span>
                <span className="relative block px-5 pb-5">
                  <b className="block text-[22px] leading-tight font-bold tracking-[-0.03em]">{c.label}</b>
                  <span className="mt-1 block text-[13px] text-white/75">{c.blurb}</span>
                  <span className="mt-3 block text-[12px] leading-snug text-white/60">{places.map((l) => l.name).join(' · ')}</span>
                  <span className="mt-4 inline-flex items-center gap-2 text-[13px] font-semibold">
                    Show on the map
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-white text-ink transition-transform duration-400 group-hover:translate-x-1">→</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
