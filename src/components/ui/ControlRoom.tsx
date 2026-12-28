import { NARRATION_LANGS } from '../../services/sarvam';
import { stopTourVoice, tourLang } from '../../services/tourVoice';
import { useEffect, useState } from 'react';
import { useCityStore } from '../../store/useCityStore';
import { ageSeconds, liveStatusText } from '../../services/liveBuses';
import { loadPopulation, POP_LEGEND, type Population } from '../../services/population';

/** Fixed facts about the dataset (see PORTFOLIO.md); the live figures below come from the bus feed. */
const CITY = [
  ['Buildings', '242,709'],
  ['Road network', '≈ 6,480 km'],
  ['Scheduled routes', '221'],
  ['Named places', '2,262'],
] as const;

/**
 * The Control Room panel (shown while the mode is on) and the captions for the cinematic tour and street level.
 * Every number here is real: counts from the bundled data, and what the live bus feed reports right now.
 */
export function ControlRoom() {
  const control = useCityStore((s) => s.control);
  const busPanel = useCityStore((s) => s.busesOn && s.busSheet);
  const tour = useCityStore((s) => s.tour);
  const tourStop = useCityStore((s) => s.tourStop);
  const tourVoice = useCityStore((s) => s.tourVoice);
  const setTourVoice = useCityStore((s) => s.setTourVoice);
  const street = useCityStore((s) => s.street);
  const live = useCityStore((s) => s.liveBuses);
  const liveStatus = useCityStore((s) => s.liveStatus);
  const liveWords = liveStatusText(liveStatus, live.length, useCityStore((s) => s.timetableBuses));
  const liveOff = !live.length && (liveStatus.state === 'offline' || liveStatus.state === 'error');
  const centre = useCityStore((s) => s.viewCentre);
  const byPop = useCityStore((s) => s.controlPop);
  const toggleByPop = useCityStore((s) => s.toggleControlPop);
  const [pop, setPop] = useState<Population>();
  // Phones show the live figures only; the city table and the sources fold behind "Details".
  const [more, setMore] = useState(false);
  const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  // The panel starts with the live figures only (folded to one line on a phone), so the map stays visible.
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (control) setOpen(!window.matchMedia('(max-width: 767px)').matches);
  }, [control]);
  const left = busPanel ? 'md:left-[356px]' : 'md:left-6';
  // Phone: Map data opens over the top left, where the folded bar and the panel sit.
  const hidden = useCityStore((s) => s.dataPanelOpen) ? 'max-md:hidden' : '';
  useEffect(() => {
    if (control && !pop) loadPopulation().then(setPop, () => undefined);
  }, [control, pop]);
  const here = pop && centre ? pop.densityAt(centre.lon, centre.lat) : undefined;
  const within = pop && centre ? pop.peopleWithin(centre.lon, centre.lat, 1000) : undefined;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!control) return;
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, [control]);

  const moving = live.filter((b) => (b.speed ?? 0) > 0.8);
  const avgKmh = moving.length ? (moving.reduce((a, b) => a + (b.speed ?? 0), 0) / moving.length) * 3.6 : 0;
  const median = live.length ? [...live].map((b) => ageSeconds(b, now)).sort((a, b) => a - b)[live.length >> 1] : 0;
  const stat = 'flex items-baseline justify-between gap-6 border-b border-cyan-300/10 py-1.5 last:border-0';

  return (
    <>
      {control && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          className={`pointer-events-auto absolute top-[72px] left-2.5 z-[6] md:top-[96px] ${left} ${hidden} flex min-h-11 max-w-[calc(100%-84px)] items-center gap-2 rounded-full border border-cyan-300/25 bg-[#04162b]/80 px-3.5 py-2 text-left text-[12px] text-cyan-50 shadow-[0_0_24px_rgba(30,160,255,0.25)] backdrop-blur-md`}
        >
          <span className="flex-none text-[10px] font-semibold tracking-[0.12em] text-cyan-300 uppercase">Control room</span>
          <span className="truncate font-mono tabular-nums">
            {live.length ? `${live.length} live` : liveOff ? 'GPS off' : liveStatus.state === 'waiting' ? '…' : '0 live'}{here !== undefined ? ` · ${(Math.round(here / 100) * 100).toLocaleString('en-IN')}/km²` : ''}
          </span>
          <span aria-hidden className="flex-none text-cyan-300">▾</span>
        </button>
      )}
      {control && open && (
        <aside className={`pointer-events-auto absolute top-[96px] ${left} ${hidden} z-[6] w-[270px] max-h-[calc(100svh-220px)] overflow-y-auto thin-scrollbar rounded-2xl border border-cyan-300/25 bg-[#04162b]/80 p-4 text-cyan-50 shadow-[0_0_40px_rgba(30,160,255,0.25)] backdrop-blur-md max-md:top-[72px] max-md:left-2.5 max-md:max-h-[calc(100svh-72px-200px)] max-md:w-[196px] max-md:p-3`}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11px] font-semibold tracking-[0.18em] text-cyan-300 uppercase max-md:text-[10px] max-md:tracking-[0.12em]">Vizag City Control Room</p>
            <button type="button" onClick={() => setOpen(false)} aria-expanded aria-label="Fold the Control Room panel" className="tap relative -mt-1 -mr-1 grid h-6 w-6 flex-none place-items-center rounded-full text-cyan-300 hover:bg-cyan-300/15">
              ▴
            </button>
          </div>
          <p className="mt-2 text-[11px] tracking-wider text-cyan-200/80 uppercase">{live.length ? 'Buses now (live GPS)' : 'Live GPS buses'}</p>
          <div className="mt-1 font-mono text-4xl font-light text-white tabular-nums max-md:text-3xl">{liveOff ? 'Off' : liveStatus.state === 'waiting' && !live.length ? '…' : live.length}</div>
          <div className="mt-1 text-xs text-cyan-100/80">
            {live.length ? `${moving.length} moving · avg ${avgKmh.toFixed(0)} km/h · median report ${Math.round(median / 60)} min old` : liveWords.note}
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px] tracking-wider text-cyan-200/80 uppercase">
            <span>Population density</span>
            <button
              type="button"
              onClick={toggleByPop}
              aria-pressed={byPop}
              className={`max-md:tap relative rounded-full border px-2 py-0.5 text-[10px] tracking-wider ${byPop ? 'border-cyan-300/60 bg-cyan-300/15 text-cyan-100' : 'border-cyan-300/20 text-cyan-200/80'}`}
            >
              {byPop ? 'On' : 'Off'}
            </button>
          </div>
          <div className="mt-1 font-mono text-2xl font-light text-white tabular-nums max-md:text-xl">
            {here === undefined ? '—' : `${Math.round(here / 100) * 100 >= 1000 ? (Math.round(here / 100) * 100).toLocaleString('en-IN') : Math.round(here / 10) * 10}`}
            <span className="ml-1.5 font-sans text-xs text-cyan-100/80 max-md:ml-0 max-md:block">people / km² at the centre</span>
          </div>
          {within !== undefined && <p className="mt-1 text-xs text-cyan-100/80">≈ {(Math.round(within / 1000) * 1000).toLocaleString('en-IN')} people within 1 km</p>}
          <div className="mt-2 h-2 rounded-full" style={{ background: `linear-gradient(90deg, ${POP_LEGEND.map((l) => l.css).join(',')})` }} />
          <div className="mt-0.5 flex justify-between font-mono text-[10px] text-cyan-100/80">
            <span>1.5k</span>
            <span>12k</span>
            <span>40k+</span>
          </div>
          {pop && <p className="mt-1.5 text-[11px] text-cyan-100/80">{pop.meta.total.toLocaleString('en-IN')} people modelled in the 3D area</p>}
          <button
            type="button"
            onClick={() => setMore((m) => !m)}
            aria-expanded={more}
            className="tap relative mt-3 text-[11px] tracking-wider text-cyan-200/80 uppercase underline-offset-2 hover:underline"
          >
            {more ? 'Less' : 'Details and sources'}
          </button>
          <div className={more ? '' : 'hidden'}>
            <div className="mt-3 text-[11px] tracking-wider text-cyan-200/80 uppercase">City data</div>
            <dl className="mt-1 text-[13px]">
              {CITY.map(([k, v]) => (
                <div key={k} className={stat}>
                  <dt className="text-cyan-100/80">{k}</dt>
                  <dd className="font-mono text-white tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[10.5px] leading-snug text-cyan-100/80">
              Density: Meta High Resolution Population Density (CC BY 4.0), modelled from satellite-detected buildings and census totals, smoothed to about 100 m; not a count per building. Bus feed is unofficial and minutes old; bus movement between reports is an estimate.
            </p>
          </div>
        </aside>
      )}
      {tour && (
        <div className="pointer-events-none absolute inset-x-0 top-[76px] z-[6] grid place-items-center px-4 text-center max-md:pr-[72px] max-md:pl-2.5 md:top-auto md:bottom-[100px]">
          <div className="rounded-2xl bg-black/70 px-6 py-3 text-white backdrop-blur-sm">
            <p className="text-[11px] tracking-[0.2em] text-white/80 uppercase">
              Cinematic tour{tourStop ? ` · ${tourStop.index + 1} of ${tourStop.total}` : ''} · {coarse ? 'tap the map to stop' : 'click the map or press Esc to stop'}
            </p>
            {tourStop && <p className="mt-1 text-xl font-semibold">{tourStop.name}</p>}
            {tourStop && <p className="mt-0.5 max-w-[520px] text-sm text-white/90">{tourStop.tagline}</p>}
            <button
              type="button"
              onClick={() => {
                setTourVoice(!tourVoice);
                if (tourVoice) stopTourVoice();
              }}
              aria-pressed={tourVoice}
              className="pointer-events-auto mt-2 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold text-white hover:bg-white/25 max-md:min-h-10"
            >
              {tourVoice ? `🔊 Narration on · ${NARRATION_LANGS.find((l) => l.id === tourLang())?.label}` : '🔇 Narration off'}
            </button>
          </div>
        </div>
      )}
      {street && (
        <div className={`pointer-events-none absolute inset-x-0 z-[6] grid place-items-center px-4 md:bottom-8 ${coarse ? 'top-[76px]' : 'bottom-[110px]'}`}>
          <p className="rounded-full bg-black/55 px-4 py-2 text-[13px] text-white backdrop-blur-sm">
            {coarse ? 'Street level · stick to walk · push to the edge to run · drag to look' : 'Street level · W A S D or arrows to walk · Shift to run · drag to look · Esc to leave'}
          </p>
        </div>
      )}
    </>
  );
}
