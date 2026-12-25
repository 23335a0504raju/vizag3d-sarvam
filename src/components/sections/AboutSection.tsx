import { useRef } from 'react';
import { CATEGORIES, CATEGORY_ORDER } from '../../data/categories';
import { LANDMARKS } from '../../data/landmarks';
import { useReveal } from '../../hooks/useReveal';
import { useCityStore } from '../../store/useCityStore';
import { scrollToSection } from '../../utils/scroll';

const STATS: { value: string; sup?: string; text: string }[] = [
  { value: '1933', text: 'Visakhapatnam Port opens in the shelter of Dolphin’s Nose' },
  { value: '1971', text: 'The naval war remembered at the Victory at Sea memorial' },
  { value: '2020', text: 'Rushikonda becomes one of India’s first Blue Flag beaches' },
  { value: String(LANDMARKS.length), text: 'Landmarks, each pinned at its mapped coordinates' },
];

export function AboutSection() {
  const ref = useRef<HTMLElement>(null);
  const setFilter = useCityStore((s) => s.setCategoryFilter);
  const startExploring = useCityStore((s) => s.startExploring);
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
        <span className="reveal inline-block text-[13px] font-semibold text-primary">Five ways to see the city</span>
        <div className="mt-[22px] grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-5">
          {CATEGORY_ORDER.map((id) => {
            const c = CATEGORIES[id];
            const n = LANDMARKS.filter((l) => l.category === id).length;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setFilter(id);
                  startExploring();
                  scrollToSection('world');
                }}
                className="reveal glass-edge group relative flex flex-col items-start justify-start overflow-hidden rounded-[26px] bg-card px-5 pt-[22px] pb-5 text-left transition-[transform,box-shadow] duration-400 ease-[var(--ease-out-soft)] hover:-translate-y-1 hover:shadow-[0_0_0_1px_rgba(11,31,51,0.14),0_18px_36px_-12px_rgba(16,42,72,0.35)]"
              >
                <span
                  className="absolute -top-8 -right-8 h-[110px] w-[110px] rounded-full opacity-15 transition-opacity duration-400 group-hover:opacity-30"
                  style={{ background: c.color }}
                />
                <i className="mb-10 block h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />
                <b className="block text-lg font-semibold tracking-[-0.02em]">{c.label}</b>
                <span className="text-[13px] text-ink/65">
                  {c.blurb} · {n}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
