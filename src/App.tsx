import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BusHoverCard } from './components/ui/BusHoverCard';
import { BusPanel } from './components/ui/BusPanel';
import { DirectionsPanel } from './components/ui/DirectionsPanel';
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
import { CityPoster, LoadingScreen } from './components/ui/LoadingScreen';
import { GuidePanel } from './components/ui/GuidePanel';
import { TripPanel } from './components/ui/TripPanel';
import { MapCards } from './components/ui/MapCards';
import { Navbar } from './components/ui/Navbar';
import { PinLabel } from './components/ui/PinLabel';
import { RouteSheet } from './components/ui/RouteSheet';
import { StopSheet } from './components/ui/StopSheet';
import { StreetPad } from './components/ui/StreetPad';
import { MappedSheet } from './components/ui/MappedSheet';
import { BusLinks } from './components/ui/BusLinks';
import { DirLinks } from './components/ui/DirLinks';
import { useCityStore } from './store/useCityStore';
import { useEscape } from './hooks/useEscape';
import { lowPower } from './utils/device';
import { NEED_SECTIONS } from './utils/scroll';

/**
 * The map chunk, tried 3 times. On the live site a cold CDN edge broke its download (ERR_HTTP2_PING_FAILED) and the
 * visit ended on "could not be downloaded" though a second try worked.
 */
async function importViewer() {
  for (let attempt = 0; ; attempt++) {
    try {
      return await import('./components/scene/CesiumCityViewer');
    } catch (e) {
      if (attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
}

/** One automatic reload per 5 minutes when the chunk still fails (a browser may keep a failed module import). */
const RELOAD_KEY = 'vizag:chunk-reload';

/** CesiumJS is large, so the map is code-split and loaded after the page shell. */
const CesiumCityViewer = lazy(() =>
  importViewer().catch((e: unknown) => {
    // Offline, or a new version replaced the file while the page was open: say so rather than leave a blank page.
    console.error('[vizag] the map code did not load', e);
    try {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
      if (navigator.onLine && Date.now() - last > 5 * 60_000) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        window.location.reload();
        return { default: () => <></> };
      }
    } catch {
      /* storage blocked: show the message */
    }
    const s = useCityStore.getState();
    s.addNotice({ id: 'engine', level: 'error', text: 'The 3D map could not be downloaded. Check the connection and reload the page.' });
    s.setSceneReady(false);
    return { default: () => <></> };
  }),
);

const loadBelow = () => import('./components/sections/BelowTheMap');
/** A failed download here would otherwise take the whole page down (the map too): tried again, then a line in its place. */
const BelowTheMap = lazy(() =>
  loadBelow()
    .catch(() => new Promise((r) => setTimeout(r, 1500)).then(loadBelow))
    .catch((e: unknown) => {
      console.error('[vizag] the sections below the map did not load', e);
      return { default: BelowMissing };
    }),
);

function BelowMissing() {
  return (
    <div role="alert" className="flex flex-col items-center gap-4 px-6 py-24 text-center text-ink">
      <p>This part of the page could not be downloaded.</p>
      <button type="button" onClick={() => window.location.reload()} className="rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white">
        Reload the page
      </button>
    </div>
  );
}

export default function App() {
  const worldRef = useRef<HTMLElement>(null);
  const isExploring = useCityStore((s) => s.isExploring);
  const setWorldVisible = useCityStore((s) => s.setWorldVisible);

  useEscape();
  const ready = useCityStore((s) => s.isSceneReady);

  // The page first, then the map: its code starts downloading once the first screen has been painted.
  const [mapOn, setMapOn] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => window.setTimeout(() => setMapOn(true), 0));
    return () => cancelAnimationFrame(raf);
  }, []);

  // The sections under the map: when the page is scrolled towards them or a link asks for them. Laying them out took a
  // phone 1.3 s before the first tap. Fast machines get them as soon as the map is up.
  const [below, setBelow] = useState(false);
  const belowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (below) return;
    const on = () => setBelow(true);
    // One pixel in: they touch the screen's lower edge from the start, which counts as seen.
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && on(), { rootMargin: '0px 0px -1px 0px' });
    if (belowRef.current) io.observe(belowRef.current);
    window.addEventListener(NEED_SECTIONS, on);
    const t = ready ? window.setTimeout(() => (lowPower() ? void loadBelow().catch(() => undefined) : on()), 1500) : 0;
    return () => {
      io.disconnect();
      window.removeEventListener(NEED_SECTIONS, on);
      window.clearTimeout(t);
    };
  }, [below, ready]);

  // Pause the 3D frame loop while the world is scrolled out of view.
  useEffect(() => {
    const el = worldRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setWorldVisible(entry.isIntersecting), { threshold: 0.02 });
    io.observe(el);
    return () => io.disconnect();
  }, [setWorldVisible]);

  // The sections below the map hold their looping effects still while out of sight (index.css, data-still).
  useEffect(() => {
    const box = belowRef.current;
    if (!box) return;
    const io = new IntersectionObserver((entries) => entries.forEach((e) => e.target.toggleAttribute('data-still', !e.isIntersecting)), { rootMargin: '120px' });
    // They arrive with their lazy chunk.
    const watch = () => {
      for (const el of box.children) io.observe(el);
    };
    const mo = new MutationObserver(watch);
    mo.observe(box, { childList: true });
    watch();
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, []);

  return (
    <>
      <Navbar />
      <main className="bg-paper">
        <section
          ref={worldRef}
          id="world"
          data-map-state={ready ? 'ready' : 'loading'}
          className="relative h-svh min-h-[560px] overflow-hidden bg-paper-2 select-none"
        >
          <CityPoster />
          <Suspense fallback={null}>{mapOn && <CesiumCityViewer />}</Suspense>
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_50%,transparent_60%,rgba(12,44,80,0.14)_100%)]" />
          <div
            className={`pointer-events-none absolute inset-0 bg-[linear-gradient(0deg,rgba(244,247,250,0.96)_0%,rgba(244,247,250,0.7)_45%,rgba(244,247,250,0)_74%)] transition-opacity duration-1000 sm:bg-[linear-gradient(90deg,rgba(244,247,250,0.94)_0%,rgba(244,247,250,0.72)_34%,rgba(244,247,250,0)_60%)] ${
              isExploring ? 'opacity-0' : 'opacity-100'
            }`}
          />
          <LoadingScreen />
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
          <DirectionsPanel />
          <DataPanel />
          <ScrollCue />
          <LandmarkDrawer />
          <RouteSheet />
          <StopSheet />
          <MappedSheet />
          <BusLinks />
          <DirLinks />
          <GuidePanel />
          <TripPanel />
        </section>
        <div ref={belowRef} className={below ? '' : 'h-[200svh]'}>
          <Suspense fallback={<div className="h-[200svh]" />}>{below && <BelowTheMap />}</Suspense>
        </div>
      </main>
    </>
  );
}
