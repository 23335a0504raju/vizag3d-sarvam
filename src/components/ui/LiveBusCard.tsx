import { useCallback, useEffect, useState } from 'react';
import { loadBuses, type BusSchedule } from '../../services/buses';
import { ageSeconds, ageText, arrivalClock, arrivals, lateText, liveRoute, loadLiveRoutes, nextStop, type LiveRoutes } from '../../services/liveBuses';
import { loadTimetable, type Timetable } from '../../services/timetable';
import { liveCardAnchor } from '../../store/labelAnchor';
import { useCityStore } from '../../store/useCityStore';

/** Card over a live bus, under the mouse, tapped or picked from the list (geo/liveBusLayer.ts places it). */
export function LiveBusCard() {
  const id = useCityStore((s) => s.liveCard);
  const bus = useCityStore((s) => s.liveBuses.find((b) => b.id === s.liveCard));
  const drawn = useCityStore((s) => s.liveRoute);
  const [routes, setRoutes] = useState<LiveRoutes>();
  const [data, setData] = useState<{ schedule: BusSchedule; timetable: Timetable }>();
  useEffect(() => {
    if (!id) return;
    void loadLiveRoutes().then(setRoutes, () => undefined);
    void Promise.all([loadBuses(), loadTimetable()]).then(
      ([schedule, timetable]) => setData({ schedule, timetable }),
      () => undefined,
    );
  }, [id]);

  const ref = useCallback((el: HTMLDivElement | null) => {
    liveCardAnchor.el = el;
  }, []);

  const info = bus && (routes?.info(bus) ?? { number: bus.code, code: bus.code, name: '', type: '' });
  const path = bus && routes?.path(bus);
  const next = bus && path ? nextStop(bus, path) : undefined;
  const ahead = bus && path ? arrivals(bus, path).slice(0, 3) : [];
  const late = bus && lateText(bus);
  const city = bus && info && data ? liveRoute(bus, info.code, data.schedule, data.timetable) : undefined;

  return (
    <div ref={ref} className="pointer-events-none invisible absolute top-0 left-0 z-[9] opacity-0 will-change-transform">
      {bus && info && (
        <div className="glass-dark pointer-events-auto w-max max-w-[260px] -translate-x-1/2 -translate-y-full rounded-[14px] px-3.5 py-2.5 text-[12.5px] text-ink/70" role="status">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-[#15803d] px-1.5 py-0.5 font-mono text-[13px] font-bold text-white">{routes?.tag(bus) ?? info.number}</span>
            <span className="text-[10.5px] font-bold tracking-[0.05em] text-[#166534] uppercase">Live GPS</span>
          </div>
          <b className="mt-1 block text-[13.5px] leading-snug font-semibold text-ink">{info.name || 'Route not named'}</b>
          {info.type && <span className="block text-[11.5px]">{info.type} · APSRTC code {info.code}{info.number === info.code && ' (no public number known)'}</span>}
          {late && <span className={`block font-semibold ${bus.late! >= 180 ? 'text-[#9a3412]' : 'text-[#166534]'}`}>{late === 'on time' ? 'Running on time' : `Running ${late}`}</span>}
          {ahead.length > 0 ? (
            <ul aria-label="Next stops, expected times" className="my-0.5">
              {ahead.map((a) => (
                <li key={a.along} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{a.name}</span>
                  <span className="flex-none font-mono text-[11.5px] text-ink tabular-nums">≈ {arrivalClock(a.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            next && <span className="block">Next stop: {next}</span>
          )}
          <span className="block">
            {(bus.speed ?? 0) < 1 ? 'Stopped at its last report, ' : 'Last GPS report '}
            {ageText(ageSeconds(bus))}
          </span>
          {(bus.speed ?? 0) >= 1 && <span className="block text-[11.5px]">Movement since then is estimated.</span>}
          <div className="mt-1 flex flex-wrap gap-x-3">
            {path && (
              <button type="button" onClick={() => useCityStore.setState({ liveRoute: drawn === bus.id ? null : bus.id, livePinned: true })} className="font-semibold text-primary hover:underline">
                {drawn === bus.id ? 'Hide route' : 'Show route'}
              </button>
            )}
            {city !== undefined && (
              <button type="button" onClick={() => useCityStore.getState().selectBusRoute(city)} className="font-semibold text-primary hover:underline">
                Timetable →
              </button>
            )}
          </div>
          <span className="mt-1 block text-[11px] text-ink/65">Unofficial feed (reclaim.city)</span>
        </div>
      )}
    </div>
  );
}
