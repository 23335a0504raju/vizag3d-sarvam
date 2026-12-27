import { useEffect, useState } from 'react';
import { HEIGHT_DATA_COLORS } from '../../geo/config';
import { useCityStore } from '../../store/useCityStore';
import { CloseIcon } from './icons';

const TONE = {
  info: 'border-primary/40 text-ink',
  warning: 'border-turmeric/60 text-ink',
  error: 'border-danger/60 text-ink',
} as const;

/**
 * True once `on` has held for `showAfter` ms, and false again once it has been off for `hideAfter` ms.
 * The tile queue empties and refills many times a second while the camera moves (auto-rotate), so the
 * raw flag would make the indicator blink.
 */
function useSteady(on: boolean, showAfter: number, hideAfter: number) {
  const [steady, setSteady] = useState(false);
  useEffect(() => {
    if (on === steady) return;
    const t = window.setTimeout(() => setSteady(on), on ? showAfter : hideAfter);
    return () => window.clearTimeout(t);
  }, [on, steady, showAfter, hideAfter]);
  return steady;
}

/** Data-source status: missing token, failed layers and so on. Never hidden silently. */
export function GeoNotices() {
  const notices = useCityStore((s) => s.notices);
  const dismiss = useCityStore((s) => s.dismissNotice);
  const tilesLoading = useCityStore((s) => s.tilesLoading);
  const ready = useCityStore((s) => s.isSceneReady);
  const buildingData = useCityStore((s) => s.buildingData);
  const buildingSource = useCityStore((s) => s.sources.buildings);
  const drawerOpen = useCityStore((s) => s.isDrawerOpen);
  const exploring = useCityStore((s) => s.isExploring);
  const autoRotate = useCityStore((s) => s.autoRotate);
  const tour = useCityStore((s) => s.tour);
  // Only a long download shows: a fly to a landmark streams tiles for a few seconds, which is normal and needs no notice.
  // While the camera moves on its own (hero, auto-rotate, tour), tiles stream without end; the indicator would only be noise.
  const streaming = useSteady(ready && tilesLoading && exploring && !autoRotate && !tour, 5000, 800);

  // Info notices are background status: they fade after a few seconds. Warnings and errors stay until dismissed.
  const infoIds = notices.filter((n) => n.level === 'info').map((n) => n.id).join('|');
  useEffect(() => {
    if (!infoIds) return;
    const t = window.setTimeout(() => infoIds.split('|').forEach(dismiss), 8000);
    return () => window.clearTimeout(t);
  }, [infoIds, dismiss]);

  return (
    <>
    {ready && (
      <div
        role="status"
        aria-hidden={!streaming}
        className={`pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2px] overflow-hidden transition-opacity duration-500 ${streaming ? 'opacity-100' : 'opacity-0'}`}
      >
        <span className="sr-only">Streaming map tiles</span>
        <span className={`${streaming ? 'tile-bar' : ''} block h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-primary to-transparent`} />
      </div>
    )}
    <div className={`pointer-events-none absolute top-[72px] left-1/2 z-[8] flex w-[min(640px,calc(100%-20px))] -translate-x-1/2 flex-col items-center gap-2 sm:top-[84px] ${
        drawerOpen ? 'lg:left-[calc((100%-460px)/2)] lg:w-[min(600px,calc(100%-500px))]' : ''
      }`}>
      {notices.map((n) => (
        <div
          key={n.id}
          role={n.level === 'error' ? 'alert' : 'status'}
          className={`glass pointer-events-auto flex max-w-[520px] items-center gap-2 rounded-full border-l-[3px] py-1 pr-1 pl-3.5 text-[12px] leading-snug ${TONE[n.level]}`}
        >
          <p className="flex-1 py-0.5">{n.text}</p>
          <button
            type="button"
            onClick={() => dismiss(n.id)}
            aria-label="Dismiss message"
            className="max-md:tap relative grid h-6 w-6 flex-none place-items-center rounded-full text-ink/65 hover:bg-ink/[0.06] hover:text-ink"
          >
            <CloseIcon className="h-3 w-3" />
          </button>
        </div>
      ))}
      {buildingData && buildingSource !== 'none' && (
        <div role="status" className="glass pointer-events-auto rounded-2xl px-4 py-2.5 text-[12px] leading-snug text-ink/80 max-md:max-w-[calc(100%-62px)] max-md:self-start">
          <b className="block text-[12.5px] text-ink">Where building heights come from</b>
          <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {(
              [
                ['height', 'Recorded height (OSM height tag)'],
                ['levels', 'Estimated from recorded floors (OSM)'],
                ...(buildingSource === 'vizag-open' ? ([['google', 'Satellite estimate (Google Open Buildings 2.5D, 2023)']] as const) : []),
                ['estimated', 'No height data: drawn at ≈3 m'],
              ] as const
            ).map(([key, text]) => (
              <span key={key} className="inline-flex items-center gap-1.5">
                <i className="h-2.5 w-2.5 rounded-sm" style={{ background: HEIGHT_DATA_COLORS[key] }} />
                {text}
              </span>
            ))}
          </span>
        </div>
      )}
    </div>
    </>
  );
}
