import { useEffect, useRef } from 'react';
import { GeoEngine } from '../../geo/engine';
import { useCityStore } from '../../store/useCityStore';
import { mapFonts } from '../../utils/fonts';

/**
 * Owns the CesiumJS viewer. The effect runs once per mount: under React
 * StrictMode the first instance is destroyed before the second is created, so
 * there is never more than one live viewer. All later interaction goes through
 * the Zustand store, which the engine subscribes to directly, so UI state
 * changes never re-create or reload the scene.
 */
export default function CesiumCityViewer() {
  const containerRef = useRef<HTMLDivElement>(null);
  const creditsRef = useRef<HTMLDivElement>(null);
  const ready = useCityStore((s) => s.isSceneReady);

  useEffect(() => {
    const container = containerRef.current;
    const credits = creditsRef.current;
    if (!container || !credits) return;
    let engine: GeoEngine | null = null;
    let gone = false;
    const start = () => {
      try {
        engine = new GeoEngine(container, credits);
        engine.init().catch((e: unknown) => {
          console.error('[vizag] geographic engine failed', e);
          useCityStore.getState().addNotice({
            id: 'engine',
            level: 'error',
            text: `The 3D map could not finish loading: ${e instanceof Error ? e.message : String(e)}`,
          });
          useCityStore.getState().setSceneReady(false);
        });
      } catch (e) {
        // Typically: WebGL is unavailable or disabled.
        console.error('[vizag] could not start CesiumJS', e);
        useCityStore.getState().addNotice({
          id: 'webgl',
          level: 'error',
          text: 'This browser could not start the 3D map (WebGL is unavailable or disabled). Turn on hardware acceleration and reload.',
        });
        useCityStore.getState().setSceneReady(false);
      }
    };
    void mapFonts().then(() => gone || start());
    return () => {
      gone = true;
      engine?.destroy();
    };
  }, []);

  return (
    <>
      <div ref={containerRef} className={`cesium-host absolute inset-0 transition-opacity duration-700 ${ready ? 'opacity-100' : 'opacity-0'}`} />
      <div
        ref={creditsRef}
        className="cesium-credits pointer-events-auto absolute right-2 bottom-1 z-[5] max-w-[calc(100%-16px)] text-right"
      />
    </>
  );
}
