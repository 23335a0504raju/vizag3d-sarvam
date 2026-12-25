import type { ReactNode } from 'react';
import { useCityStore } from '../../store/useCityStore';
import { scrollToSection } from '../../utils/scroll';
import { LogoMark } from './icons';

const REPO = 'https://github.com/23335a0504raju/vizag3d-sarvam';

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="font-mono text-[11px] font-medium tracking-[0.12em] text-ink/45 uppercase">{title}</h3>
      <ul className="mt-4 space-y-2.5 text-[14px]">{children}</ul>
    </div>
  );
}

const linkClass = 'text-ink/75 transition-colors hover:text-primary';

/** The page footer: what the site is, where to go, what powers the guide, and the data credits folded away. */
export function SiteFooter() {
  const startExploring = useCityStore((s) => s.startExploring);
  const go = (id: string, explore = false) => () => {
    scrollToSection(id);
    if (explore) startExploring();
  };

  return (
    <footer className="mt-10 border-t border-ink/10 bg-card">
      <div className="mx-auto grid max-w-[1320px] grid-cols-2 gap-x-6 gap-y-10 px-[18px] pt-14 pb-10 sm:px-[clamp(20px,6vw,96px)] md:grid-cols-[1.4fr_1fr_1fr_1fr] md:gap-8">
        <div className="col-span-2 md:col-span-1">
          <div className="flex items-center gap-2.5">
            <LogoMark className="h-9 w-9" />
            <span className="font-display text-[19px] font-bold tracking-[-0.03em]">Vizag 3D</span>
          </div>
          <p className="mt-4 max-w-[320px] text-[14px] leading-relaxed text-ink/65">
            A browser 3D map of Visakhapatnam: 242,709 buildings, its hills and beaches, city buses on their timetable, and a
            guide you can ask in Telugu, Hindi or English.
          </p>
          <a
            href="https://www.sarvam.ai"
            target="_blank"
            rel="noreferrer"
            className="mt-5 inline-flex items-center gap-2 rounded-full border border-ink/10 bg-paper py-1.5 pr-3.5 pl-2 text-[12.5px] font-semibold text-ink/80 transition-colors hover:border-primary/40 hover:text-primary"
          >
            <span className="h-2 w-2 rounded-full bg-accent shadow-[0_0_0_3px_rgba(242,107,58,0.2)]" />
            Powered by Sarvam AI
          </a>
        </div>

        <Column title="Explore">
          <li><button type="button" onClick={go('world', true)} className={linkClass}>The 3D map</button></li>
          <li><button type="button" onClick={go('attractions')} className={linkClass}>Attractions</button></li>
          <li><button type="button" onClick={go('about')} className={linkClass}>About Vizag</button></li>
          <li><button type="button" onClick={go('builder')} className={linkClass}>Who built it</button></li>
        </Column>

        <Column title="Ask Vizag">
          <li className="text-ink/75"><b className="font-semibold text-ink">Saaras</b> hears you</li>
          <li className="text-ink/75"><b className="font-semibold text-ink">Sarvam 105B</b> plans the answer</li>
          <li className="text-ink/75"><b className="font-semibold text-ink">Bulbul</b> speaks it</li>
          <li className="text-ink/75"><b className="font-semibold text-ink">Sarvam Translate</b> translates the stories</li>
        </Column>

        <Column title="Project">
          <li><a href={REPO} target="_blank" rel="noreferrer" className={linkClass}>Source on GitHub ↗</a></li>
          <li><span className="text-ink/75">Sarvam AI Year-End Hackathon 2026</span></li>
          <li><button type="button" onClick={go('builder')} className={linkClass}>Built by Raju Chowdavada</button></li>
        </Column>
      </div>

      <div className="border-t border-ink/10">
        <div className="mx-auto max-w-[1320px] px-[18px] py-5 text-[12.5px] text-ink/55 sm:px-[clamp(20px,6vw,96px)]">
          <details className="group">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
              <span>© 2026 Vizag 3D · Bus times are the published timetable, not live.</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-ink/70 hover:text-primary">
                Data & credits
                <span className="transition-transform group-open:rotate-180">▾</span>
              </span>
            </summary>
            <p className="mt-4 max-w-[900px] leading-relaxed">
              Map data, roads, landmark coordinates and building footprints © OpenStreetMap contributors (ODbL). Additional
              footprints: Microsoft Global ML Building Footprints (CDLA-Permissive-2.0) and Google Open Buildings v3 (CC BY
              4.0). Building heights: Google Open Buildings 2.5D Temporal (CC BY 4.0). Terrain: Copernicus DEM GLO-30 © DLR
              e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA.
              Imagery and Cesium ion layers are credited on the map. Photos: Wikimedia Commons, credited on each landmark.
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
