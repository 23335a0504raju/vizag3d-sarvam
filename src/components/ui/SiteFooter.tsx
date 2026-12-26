import { useRef, type ReactNode } from 'react';
import { useReveal } from '../../hooks/useReveal';
import { useCityStore } from '../../store/useCityStore';
import { scrollToSection } from '../../utils/scroll';
import { ArrowIcon, GitHubIcon, LogoMark } from './icons';
import MaskedHeading from './MaskedHeading/MaskedHeading';
import { NIGHT_SPARKS, Sparkles } from './Sparkles';

const REPO = 'https://github.com/23335a0504raju/vizag3d-sarvam';
/** Rushikonda beach, Amit Chattopadhyay, CC BY 2.0 (Wikimedia Commons): the same photo the Rushikonda landmark uses. */
const WORDMARK_PHOTO =
  'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a5/Rushikonda_beach_view_001.jpg/960px-Rushikonda_beach_view_001.jpg';

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rise-in">
      <h3 className="font-mono text-[11px] font-medium tracking-[0.14em] text-[#7fd3ff]/70 uppercase">{title}</h3>
      <ul className="mt-4 space-y-2.5 text-[14px]">{children}</ul>
    </div>
  );
}

const linkClass =
  'group inline-flex items-center gap-1.5 text-white/70 transition-colors duration-300 hover:text-white [&>i]:-mr-1.5 [&>i]:h-px [&>i]:w-0 [&>i]:bg-accent [&>i]:transition-all [&>i]:duration-300 hover:[&>i]:mr-0 hover:[&>i]:w-3';

/**
 * The page footer, the bay at night: a wave edge, starlight, a way back into the map or the guide, the links,
 * which Sarvam model does what, and the data credits folded away.
 */
export function SiteFooter() {
  const ref = useRef<HTMLElement>(null);
  useReveal(ref);
  const startExploring = useCityStore((s) => s.startExploring);
  const go = (id: string, explore = false) => () => {
    scrollToSection(id);
    if (explore) startExploring();
  };
  const ask = () => {
    scrollToSection('world');
    startExploring();
    useCityStore.getState().setGuideOpen(true);
  };

  return (
    <footer ref={ref} className="relative isolate mt-2 overflow-hidden bg-[#07182b] text-white">
      {/* The shore line: the page's paper meets the night sea in a wave. */}
      <svg aria-hidden viewBox="0 0 1440 80" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-[56px] w-full text-paper sm:h-[80px]">
        <path fill="currentColor" d="M0 0h1440v34c-120 26-240 38-360 30S840 30 720 30 480 58 360 62 120 52 0 34Z" />
        <path fill="none" stroke="rgb(127 211 255 / 0.35)" strokeWidth="1.5" d="M0 44c120 18 240 28 360 24S600 40 720 40s240 28 360 32 240-6 360-28" />
      </svg>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <span className="aurora top-[10%] left-[-10%] h-[360px] w-[520px] bg-[#0e6ba8] opacity-50" />
        <span className="aurora top-[30%] right-[-12%] h-[320px] w-[460px] bg-[#f26b3a] opacity-25 [animation-delay:-9s]" />
        <Sparkles count={46} seed={23} size={11} colors={NIGHT_SPARKS} />
      </div>

      <div className="mx-auto max-w-[1320px] px-[18px] pt-24 sm:px-[clamp(20px,6vw,96px)] sm:pt-32">
        {/* Call to action */}
        <div className="reveal flex flex-col items-start justify-between gap-6 rounded-[28px] border border-white/10 bg-white/[0.04] p-6 backdrop-blur-sm sm:p-8 md:flex-row md:items-center">
          <div>
            <h2 className="text-[clamp(24px,2.8vw,36px)] leading-tight font-bold tracking-[-0.035em]">
              The city is waiting. <span className="bg-gradient-to-r from-[#7fd3ff] to-accent bg-clip-text text-transparent">Fly in, or just ask.</span>
            </h2>
            <p className="mt-2 text-[14px] text-white/60">Ask in Telugu, Hindi or English: buses, the way somewhere, a landmark’s story.</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={go('world', true)}
              className="group inline-flex h-12 items-center gap-2 rounded-full bg-white px-5 text-[14px] font-bold text-ink shadow-[0_10px_30px_-10px_rgba(127,211,255,0.7)] transition-transform duration-300 hover:-translate-y-0.5"
            >
              Explore the 3D map
              <ArrowIcon className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
            </button>
            <button
              type="button"
              onClick={ask}
              className="inline-flex h-12 items-center gap-2 rounded-full border border-white/20 px-5 text-[14px] font-bold text-white transition-all duration-300 hover:-translate-y-0.5 hover:border-accent hover:bg-accent/15"
            >
              <span className="h-2 w-2 animate-pulse rounded-full bg-accent shadow-[0_0_0_4px_rgba(242,107,58,0.25)]" />
              Ask Vizag
            </button>
          </div>
        </div>

        <div className="reveal mt-16 grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[1.5fr_1fr_1fr_1fr] md:gap-8">
          <div className="rise-in col-span-2 md:col-span-1">
            <div className="flex items-center gap-2.5">
              <LogoMark className="h-10 w-10 drop-shadow-[0_0_14px_rgba(127,211,255,0.35)]" />
              <span className="font-display text-[20px] font-bold tracking-[-0.03em]">Vizag 3D</span>
            </div>
            <p className="mt-4 max-w-[340px] text-[14px] leading-relaxed text-white/60">
              A browser 3D map of Visakhapatnam: 242,709 buildings, its hills and beaches, city buses on their timetable,
              and a guide you can ask in Telugu, Hindi or English.
            </p>
            <a
              href="https://www.sarvam.ai"
              target="_blank"
              rel="noreferrer"
              className="group relative mt-5 inline-flex items-center gap-2 overflow-hidden rounded-full border border-white/15 bg-white/[0.06] py-1.5 pr-4 pl-2 text-[12.5px] font-semibold text-white/85 transition-colors hover:border-accent/60"
            >
              <span aria-hidden className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-[480%]" />
              <span className="h-2 w-2 rounded-full bg-accent shadow-[0_0_0_3px_rgba(242,107,58,0.3),0_0_12px_rgba(242,107,58,0.8)]" />
              Powered by Sarvam AI
            </a>
          </div>

          <Column title="Explore">
            <li><button type="button" onClick={go('world', true)} className={linkClass}><i />The 3D map</button></li>
            <li><button type="button" onClick={go('attractions')} className={linkClass}><i />Attractions</button></li>
            <li><button type="button" onClick={go('about')} className={linkClass}><i />About Vizag</button></li>
            <li><button type="button" onClick={go('builder')} className={linkClass}><i />Who built it</button></li>
          </Column>

          <Column title="Ask Vizag">
            <li className="text-white/60"><b className="font-semibold text-white">Saaras</b> hears you</li>
            <li className="text-white/60"><b className="font-semibold text-white">Sarvam 105B</b> plans the answer</li>
            <li className="text-white/60"><b className="font-semibold text-white">Bulbul</b> speaks it</li>
            <li className="text-white/60"><b className="font-semibold text-white">Sarvam Translate</b> translates the stories</li>
          </Column>

          <Column title="Project">
            <li>
              <a href={REPO} target="_blank" rel="noreferrer" className={linkClass}>
                <i />
                <GitHubIcon className="h-4 w-4" /> Source on GitHub
              </a>
            </li>
            <li className="text-white/60">Sarvam AI Year-End Hackathon 2026</li>
            <li><button type="button" onClick={go('builder')} className={linkClass}><i />Built by Raju Chowdavada</button></li>
          </Column>
        </div>
      </div>

      {/* The name, large, with Rushikonda's sea showing through the letters; the photo drifts under them and follows the pointer. */}
      <div aria-hidden className="mx-auto mt-10 max-w-[1320px] overflow-hidden px-[18px] sm:px-[clamp(20px,6vw,96px)]">
        <MaskedHeading
          text="Vizag 3D"
          tag="p"
          src={WORDMARK_PHOTO}
          className="font-display whitespace-nowrap"
          align="center"
          weight={800}
          tracking={-0.06}
          lineHeight={1}
          textScale={0.16}
          reveal="rise"
          trigger="view"
          fillScale={1.3}
          parallax={14}
          spotlight
          spotlightRadius={120}
          outline
          outlineColor="rgb(127 211 255 / 0.35)"
          brightness={1.2}
          style={{ paddingBottom: '0.2em' }}
        />
      </div>

      <div className="relative border-t border-white/10">
        <div className="mx-auto max-w-[1320px] px-[18px] py-5 text-[12.5px] text-white/50 sm:px-[clamp(20px,6vw,96px)]">
          <details className="group">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
              <span>© 2026 Vizag 3D · Bus times are the published timetable, not live.</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-white/75 hover:text-white">
                Data & credits
                <span className="transition-transform group-open:rotate-180">▾</span>
              </span>
            </summary>
            <p className="mt-4 max-w-[900px] leading-relaxed">
              Map data, roads, landmark coordinates and building footprints © OpenStreetMap contributors (ODbL). Additional
              footprints: Microsoft Global ML Building Footprints (CDLA-Permissive-2.0) and Google Open Buildings v3 (CC BY
              4.0). Building heights: Google Open Buildings 2.5D Temporal (CC BY 4.0). Terrain: Copernicus DEM GLO-30 © DLR
              e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA.
              Imagery and Cesium ion layers are credited on the map. Photos: Wikimedia Commons, credited on each landmark; the photo in the footer’s name is Rushikonda beach by
              Amit Chattopadhyay (CC BY 2.0).
              Bus timetables, stops and live positions (unofficial): reclaim.city, github.com/reclaimchennai/apsrtc (ODbL),
              collected from APSRTC’s Live Track app. Population density (Control Room): Meta High Resolution Population
              Density Maps, Meta Data for Good and CIESIN Columbia University (CC BY 4.0). Walking, cycling and driving
              routes: openrouteservice, © OpenStreetMap contributors.
            </p>
          </details>
        </div>
      </div>
    </footer>
  );
}
