import { lazy, Suspense, useEffect, useRef } from 'react';
import { AboutSection } from './components/sections/AboutSection';
import { AttractionsSection } from './components/sections/AttractionsSection';
import { BuilderSection } from './components/sections/BuilderSection';
import { BusHoverCard } from './components/ui/BusHoverCard';
import { BusPanel } from './components/ui/BusPanel';
import { ControlRail } from './components/ui/ControlRail';
import { ControlRoom } from './components/ui/ControlRoom';
import { DiscoverPanel } from './components/ui/DiscoverPanel';
import { DataPanel } from './components/ui/DataPanel';
import { ExploreHint, ScrollCue } from './components/ui/ExploreHint';
import { GeoNotices } from './components/ui/GeoNotices';
import { HeroIntro } from './components/ui/HeroIntro';
import { LandmarkDock } from './components/ui/LandmarkDock';
import { LiveBusCard } from './components/ui/LiveBusCard';
import { LandmarkDrawer } from './components/ui/LandmarkDrawer';
import { LoadingScreen } from './components/ui/LoadingScreen';
import { GuidePanel } from './components/ui/GuidePanel';
import { MapCards } from './components/ui/MapCards';
import { Navbar } from './components/ui/Navbar';
import { PinLabel } from './components/ui/PinLabel';
import { RouteSheet } from './components/ui/RouteSheet';
import { StopSheet } from './components/ui/StopSheet';
import { StreetPad } from './components/ui/StreetPad';
import { MappedSheet } from './components/ui/MappedSheet';
import { BusLinks } from './components/ui/BusLinks';
import { useCityStore } from './store/useCityStore';
import { useEscape } from './hooks/useEscape';

/** CesiumJS is large, so the map is code-split and loaded after the page shell. */
const CesiumCityViewer = lazy(() =>
  import('./components/scene/CesiumCityViewer').catch((e: unknown) => {
    // Offline, or a new version replaced the file while the page was open: say so rather than leave a blank page.
    console.error('[vizag] the map code did not load', e);
    const s = useCityStore.getState();
    s.addNotice({ id: 'engine', level: 'error', text: 'The 3D map could not be downloaded. Check the connection and reload the page.' });
    s.setSceneReady(false);
    return { default: () => <></> };
  }),
);

export default function App() {
  const worldRef = useRef<HTMLElement>(null);
  const isExploring = useCityStore((s) => s.isExploring);
  const setWorldVisible = useCityStore((s) => s.setWorldVisible);

  useEscape();

  // Pause the 3D frame loop while the world is scrolled out of view.
  useEffect(() => {
    const el = worldRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setWorldVisible(entry.isIntersecting), { threshold: 0.02 });
    io.observe(el);
    return () => io.disconnect();
  }, [setWorldVisible]);

  return (
    <>
      <Navbar />
      <main className="bg-paper">
        <section
          ref={worldRef}
          id="world"
          className="relative h-svh min-h-[560px] overflow-hidden bg-paper-2 select-none"
        >
          <Suspense fallback={null}>
            <CesiumCityViewer />
          </Suspense>
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_50%,transparent_60%,rgba(12,44,80,0.14)_100%)]" />
          <div
            className={`pointer-events-none absolute inset-0 bg-[linear-gradient(0deg,rgba(244,247,250,0.96)_0%,rgba(244,247,250,0.7)_45%,rgba(244,247,250,0)_74%)] transition-opacity duration-1000 sm:bg-[linear-gradient(90deg,rgba(244,247,250,0.94)_0%,rgba(244,247,250,0.72)_34%,rgba(244,247,250,0)_60%)] ${
              isExploring ? 'opacity-0' : 'opacity-100'
            }`}
          />
          <GeoNotices />
          <PinLabel />
          <BusHoverCard />
          <LiveBusCard />
          <HeroIntro />
          <ExploreHint />
          <LandmarkDock />
          <ControlRail />
          <ControlRoom />
          <StreetPad />
          <DiscoverPanel />
          <MapCards />
          <BusPanel />
          <DataPanel />
          <ScrollCue />
          <LandmarkDrawer />
          <RouteSheet />
          <StopSheet />
          <MappedSheet />
          <BusLinks />
          <GuidePanel />
        </section>
        <AboutSection />
        <AttractionsSection />
        <BuilderSection />
        <footer className="mx-auto flex max-w-[1320px] flex-wrap justify-between gap-5 border-t border-ink/10 px-[18px] py-9 text-[13px] text-ink/70 sm:px-[clamp(20px,6vw,96px)]">
          <span>
            © Vizag 3D · An interactive 3D map of Visakhapatnam ·{' '}
            <a href="#builder" className="font-semibold text-ink/70 hover:text-primary hover:underline">
              Built by Raju Chowdavada
            </a>
          </span>
          <span className="max-w-[720px]">
            Map data, roads, landmark coordinates and building footprints © OpenStreetMap contributors (ODbL). Additional
            footprints: Microsoft Global ML Building Footprints (CDLA-Permissive-2.0) and Google Open Buildings v3 (CC BY 4.0).
            Building heights: Google Open Buildings
            2.5D Temporal (CC BY 4.0). Terrain: Copernicus DEM GLO-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space
            GmbH 2014-2018, provided under COPERNICUS by the EU and ESA. Imagery and Cesium ion layers are credited on the map.
            Photos: Wikimedia Commons, credited on each landmark. Bus timetables, stops and live positions (unofficial): reclaim.city,
            github.com/reclaimchennai/apsrtc (ODbL), collected from APSRTC’s Live Track app. Population density (Control Room): Meta High Resolution Population Density Maps, Meta Data for Good and CIESIN Columbia University (CC BY 4.0).
          </span>
        </footer>
      </main>
      <LoadingScreen />
    </>
  );
}
