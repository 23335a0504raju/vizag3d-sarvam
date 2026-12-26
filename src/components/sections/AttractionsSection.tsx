import { useEffect, useMemo, useRef, useState } from 'react';
import { CATEGORIES } from '../../data/categories';
import { LANDMARKS } from '../../data/landmarks';
import { ArcCardCarousel, type ArcCardItem } from '../ui/ArcCardCarousel';
import { useReveal } from '../../hooks/useReveal';
import { useCityStore } from '../../store/useCityStore';
import { scrollToSection } from '../../utils/scroll';

export function AttractionsSection() {
  const ref = useRef<HTMLElement>(null);
  const select = useCityStore((s) => s.selectLandmark);
  const mapReady = useCityStore((s) => s.isSceneReady);
  useReveal(ref);
  // Scrolled near the wheel, the photos load even if the map is still loading: they were blank cards until it had.
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: '800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);

  // Landmarks with a free photo, in the app's order, served from /photos (Wikimedia refused 7 of 13 hotlinked at once
  // with HTTP 429). Photos wait for the map or the scroll: on a slow connection they took bandwidth from the terrain.
  const shown = useMemo(() => LANDMARKS.filter((l) => l.image), []);
  const items: ArcCardItem[] = useMemo(
    () =>
      shown.map((l) => ({
        src: mapReady || near ? l.image!.src : '',
        alt: l.image!.caption,
        title: l.name,
        meta: `${CATEGORIES[l.category].label} · ${l.area}`,
        credit: `Photo: ${l.image!.author} · ${l.image!.license} · Wikimedia Commons`,
      })),
    [shown, mapReady, near],
  );

  return (
    <>
      <section ref={ref} id="attractions" className="relative mx-auto max-w-[1320px] px-[18px] pt-10 pb-6 sm:px-[clamp(20px,6vw,96px)] sm:pb-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <span className="reveal inline-block text-[13px] font-semibold text-primary">Attractions</span>
            <h2 className="reveal mt-3 text-[clamp(36px,4.6vw,62px)] leading-[1.04] font-bold tracking-[-0.045em]">
              Every landmark, <em className="font-display font-extrabold text-primary not-italic">one click away.</em>
            </h2>
          </div>
          <p className="reveal max-w-[380px] text-ink/70">
            Scroll to turn the wheel. Pick a landmark to fly straight to its real location on the 3D map and open its story.
          </p>
        </div>
      </section>
      <ArcCardCarousel
        items={items}
        ariaLabel="Landmarks of Visakhapatnam"
        scrollPerCard={0.32}
        step={13}
        radius={18}
        action={{
          label: 'FLY THERE',
          onClick: (i) => {
            select(shown[i].id);
            scrollToSection('world');
          },
        }}
      />
    </>
  );
}
