import { useRef } from 'react';
import { CATEGORIES, categoryText } from '../../data/categories';
import { LANDMARKS } from '../../data/landmarks';
import { Photo } from '../ui/Photo';
import { useReveal } from '../../hooks/useReveal';
import { formatLonLat } from '../../geo/distance';
import { useCityStore } from '../../store/useCityStore';
import { scrollToSection } from '../../utils/scroll';

export function AttractionsSection() {
  const ref = useRef<HTMLElement>(null);
  const select = useCityStore((s) => s.selectLandmark);
  const mapReady = useCityStore((s) => s.isSceneReady);
  useReveal(ref);

  return (
    <section ref={ref} id="attractions" className="relative mx-auto max-w-[1320px] px-[18px] pt-10 pb-[84px] sm:px-[clamp(20px,6vw,96px)] sm:pb-[130px]">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <span className="reveal inline-block text-[13px] font-semibold text-primary">Attractions</span>
          <h2 className="reveal mt-3 text-[clamp(36px,4.6vw,62px)] leading-[1.04] font-bold tracking-[-0.045em]">
            Every landmark, <em className="text-primary font-display font-extrabold not-italic">one click away.</em>
          </h2>
        </div>
        <p className="reveal max-w-[380px] text-ink/70">
          Pick any destination to fly straight to its real location on the 3D map and open its story.
        </p>
      </div>

      <div className="mt-10 grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4">
        {LANDMARKS.map((l, i) => {
          const c = CATEGORIES[l.category];
          const photo = l.image;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => {
                select(l.id);
                scrollToSection('world');
              }}
              className="reveal glass-edge group overflow-hidden rounded-[26px] bg-card p-[7px] text-left transition-[transform,box-shadow] duration-500 ease-[var(--ease-out-soft)] hover:-translate-y-1.5 hover:shadow-[0_0_0_1px_rgba(11,31,51,0.14),0_22px_44px_-14px_rgba(16,42,72,0.4)]"
            >
              <div className="relative aspect-[16/10] overflow-hidden rounded-[20px] bg-paper-2">
                {/* Photos wait for the map: on a slow connection they took bandwidth from the terrain and buildings. */}
                {photo && !mapReady ? null : photo ? (
                  <Photo
                    fallback={<span className="grid h-full place-items-center px-6 text-center text-[12.5px] text-ink/65">The photo could not be loaded</span>}
                    src={photo.src}
                    alt={photo.caption}
                    title={`Photo: ${photo.author} · ${photo.license} · Wikimedia Commons`}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-700 ease-[var(--ease-out-soft)] group-hover:scale-[1.06]"
                  />
                ) : (
                  <span className="grid h-full place-items-center px-6 text-center text-[12.5px] text-ink/65">No free photo available</span>
                )}
                <span className="glass-edge absolute top-2.5 left-2.5 grid h-6 place-items-center rounded-full bg-card/90 text-ink px-2.5 font-mono text-[11px] font-medium backdrop-blur-md">
                  {String(i + 1).padStart(2, '0')}
                </span>
              </div>
              <div className="px-3 pt-3.5 pb-3">
                <h3 className="text-base leading-snug font-semibold tracking-[-0.02em]">{l.name}</h3>
                <p className="mt-0.5 text-[13px] text-ink/65">{l.area}</p>
                <p className="mt-0.5 font-mono text-[11px] text-ink/65 tabular-nums">{formatLonLat(l.location)}</p>
                <span
                  className="mt-3 inline-flex h-6 items-center gap-1.5 rounded-full bg-ink/[0.04] px-2.5 text-[11.5px] font-semibold"
                  style={{ color: categoryText(c.color) }}
                >
                  <i className="h-1.5 w-1.5 rounded-full" style={{ background: c.color }} />
                  {c.label}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
