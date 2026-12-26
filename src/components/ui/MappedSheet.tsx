import { useEffect, useRef, useState } from 'react';
import { MAPPED_ROUTE_COLOR } from '../../geo/busColors';
import { loadBuses, metresBetween, type BusSchedule } from '../../services/buses';
import { loadMappedBuses, type MappedBuses } from '../../services/osmBuses';
import { useCityStore } from '../../store/useCityStore';
import { usePanelFocus } from '../../hooks/usePanelFocus';
import { LoadError } from './LoadError';
import { CloseIcon } from './icons';
import { SheetGrip3, useIsPhone, type Sheet3 } from './PhoneSheet';

/** Timetabled stops this close to a mapped stop are offered from its sheet (m, straight line). */
const NEAR_M = 900;

/**
 * A bus route by its public number, or a named stop, as mapped in OpenStreetMap (services/osmBuses.ts). These
 * have no published timetable, and the sheet says so; a stop's sheet points to the timetabled stops near it.
 */
export function MappedSheet() {
  const route = useCityStore((s) => s.mappedRoute);
  const stop = useCityStore((s) => s.mappedStop);
  const isExploring = useCityStore((s) => s.isExploring);
  const guideOpen = useCityStore((s) => s.guideOpen);
  const open = (route !== null || stop !== null) && isExploring && !guideOpen;

  const [data, setData] = useState<{ mapped: MappedBuses; schedule?: BusSchedule }>();
  const [failed, setFailed] = useState(false);
  const retry = useCityStore((s) => s.retry);
  useEffect(() => {
    if (!open || data) return;
    setFailed(false);
    loadMappedBuses().then(
      (mapped) => {
        setData({ mapped });
        loadBuses().then((schedule) => setData({ mapped, schedule }), () => undefined);
      },
      () => setFailed(true),
    );
  }, [open, data, retry]);

  // Keep the last view rendered while the panel slides away.
  const last = useRef<{ route: number | null; stop: number | null }>({ route: null, stop: null });
  if (route !== null || stop !== null) last.current = { route, stop };
  const shown = last.current;
  // On a phone: a peek (the number, where it goes or the stop's name, one line), half (the list), nearly full.
  const phone = useIsPhone();
  const [size, setSize] = useState<Sheet3>('peek');
  useEffect(() => {
    if (!open) setSize('peek');
  }, [open]);
  const peek = phone && size === 'peek';
  const more = () => setSize('half');
  const panelRef = useRef<HTMLElement>(null);
  usePanelFocus(panelRef, open);

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      data-panel
      aria-label={shown.stop !== null ? 'Bus stop (mapped)' : 'Bus route (mapped)'}
      aria-hidden={!open}
      inert={!open}
      data-sheet={size}
      className={`group/sheet glass-dark outline-none absolute inset-x-2 bottom-2 z-20 flex ${phone ? (size === 'full' ? 'h-[80svh]' : size === 'half' ? 'h-[52svh]' : '') : ''} flex-col overflow-hidden rounded-[28px] transition-all duration-700 ease-[var(--ease-out-soft)] md:inset-x-auto md:top-[90px] md:right-5 md:bottom-5 md:h-auto md:w-(--sheet-w) md:rounded-[32px] ${
        open ? 'translate-x-0 translate-y-0 opacity-100' : 'pointer-events-none invisible translate-y-20 opacity-0 md:translate-x-16 md:translate-y-0'
      }`}
    >
      {data && shown.stop !== null && <StopView key={`s${shown.stop}`} id={shown.stop} fromRoute={shown.route} peek={peek} onMore={more} {...data} />}
      {data && shown.stop === null && shown.route !== null && <RouteView key={`r${shown.route}`} id={shown.route} mapped={data.mapped} peek={peek} onMore={more} />}
      {!data && open && (failed ? <LoadError className="p-6">The mapped bus routes could not be loaded.</LoadError> : <p className="p-6 text-[13px] text-ink/65">Loading…</p>)}
      {phone && <SheetGrip3 size={size} onSize={setSize} />}
    </aside>
  );
}

/** The one line under the title at a phone's peek; a tap opens the sheet to half. */
function PeekLine({ text, more, onMore }: { text: string; more: string; onMore: () => void }) {
  return (
    <button type="button" onClick={onMore} className="mt-1 block w-full text-left">
      <span className="block text-[12.5px] text-ink/75 tabular-nums">{text}</span>
      <span className="mt-0.5 block text-[12px] font-semibold text-primary">{more} · show ↑</span>
    </button>
  );
}

function Badge({ text }: { text: string }) {
  return (
    <span className="min-w-[46px] flex-none rounded-md px-1.5 py-0.5 text-center font-mono text-[11px] font-bold text-white" style={{ background: MAPPED_ROUTE_COLOR }}>
      {text || '—'}
    </span>
  );
}

function Header({ label, onClose, back }: { label: string; onClose: () => void; back?: { text: string; go: () => void } }) {
  return (
    <div className="flex items-center justify-between gap-2">
      {back ? (
        <button type="button" onClick={back.go} className="max-md:tap max-md:relative rounded-full bg-ink/[0.06] px-3 py-1 text-[12px] font-semibold hover:bg-ink/[0.12]">
          ← {back.text}
        </button>
      ) : (
        <span className="rounded-full bg-ink/[0.08] px-2.5 py-0.5 text-[10.5px] font-bold tracking-[0.05em] uppercase">{label}</span>
      )}
      <button type="button" onClick={onClose} aria-label="Close" className="max-md:tap max-md:relative glass-edge ml-auto grid h-8 w-8 flex-none place-items-center rounded-full bg-card transition-transform hover:scale-110">
        <CloseIcon className="h-4 w-4" />
      </button>
    </div>
  );
}

function Source({ osm, when }: { osm?: string; when: string | null }) {
  const id = osm?.slice(1);
  return (
    <p className="mt-4 text-[10.5px] leading-snug text-ink/65">
      As mapped in{' '}
      <a className="text-primary hover:underline" href={id ? `https://www.openstreetmap.org/relation/${id}` : 'https://www.openstreetmap.org/'} target="_blank" rel="noopener noreferrer">
        OpenStreetMap
      </a>{' '}
      (© OpenStreetMap contributors, ODbL){when ? `, data of ${when.slice(0, 10)}` : ''}. Volunteers map routes; one may have changed since. Check with APSRTC before you travel.
    </p>
  );
}

function RouteView({ id, mapped, peek, onMore }: { id: number; mapped: MappedBuses; peek: boolean; onMore: () => void }) {
  const r = mapped.routes[id];
  const { selectMappedRoute, selectMappedStop } = useCityStore.getState();
  const others = mapped.sameNumber(id);
  return (
    <>
      <header className="flex-none px-5 pt-4 pb-3 max-md:px-4 max-md:pt-5 max-md:pb-2.5">
        <Header label="Mapped · no timetable" onClose={() => selectMappedRoute(null)} />
        <div className="mt-2 flex items-center gap-2.5 max-md:mt-1.5">
          <Badge text={r.ref} />
          <h2 className="min-w-0 font-display text-[21px] leading-[1.15] font-medium tracking-[-0.02em] text-balance max-md:text-[18px]">{mapped.label(id)}</h2>
        </div>
        {peek && <PeekLine text={`${r.stops.length} stops mapped · no timetable, so no times`} more="Stops" onMore={onMore} />}
        <p className="mt-2 rounded-xl bg-turmeric/15 px-3 py-2 text-[12px] leading-snug text-ink/75 max-md:group-data-[sheet=peek]/sheet:hidden">
          <b>No timetable.</b> APSRTC’s open timetable doesn’t list {r.ref ? `route ${r.ref}` : 'this route'}, so there are no times and no buses for it on the map. The path and
          stops below are as volunteers mapped them.
        </p>
        {others.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5 max-md:group-data-[sheet=peek]/sheet:hidden">
            {others.map((o) => (
              <button key={o} type="button" onClick={() => selectMappedRoute(o)} className="max-md:tap max-md:relative rounded-full bg-ink/[0.06] px-3 py-1 text-[12px] font-semibold hover:bg-ink/[0.12]">
                ⇄ {mapped.label(o)}
              </button>
            ))}
          </div>
        )}
      </header>
      <div className={`${peek ? 'hidden' : ''} thin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-5`}>
        <h3 className="text-[13.5px] font-bold">
          Stops <span className="text-[11.5px] font-medium text-ink/65">({r.stops.length} named inside the map)</span>
        </h3>
        <ol className="mt-1.5">
          {r.stops.map((s, i) => {
            const p = mapped.stops[s];
            return (
              <li key={`${s}:${i}`}>
                <button type="button" onClick={() => selectMappedStop(s, p)} className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left max-md:min-h-10 hover:bg-ink/[0.06]">
                  <span className="grid h-5 w-5 flex-none place-items-center rounded-full border-2 text-[10px] font-bold tabular-nums" style={{ borderColor: MAPPED_ROUTE_COLOR }}>
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{p.name}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <Source osm={r.osm} when={mapped.timestamp} />
      </div>
    </>
  );
}

function StopView({ id, fromRoute, mapped, schedule, peek, onMore }: { id: number; fromRoute: number | null; mapped: MappedBuses; schedule?: BusSchedule; peek: boolean; onMore: () => void }) {
  const p = mapped.stops[id];
  const { selectMappedRoute, selectMappedStop, selectBusStop } = useCityStore.getState();
  const routes = mapped.routesAt(id);
  const near = schedule
    ? schedule
        .places()
        .map((q) => ({ q, m: metresBetween(q, p) }))
        .filter((x) => x.m <= NEAR_M)
        .sort((a, b) => a.m - b.m)
        .slice(0, 4)
    : [];
  const close = () => {
    selectMappedStop(null);
    selectMappedRoute(null);
  };
  return (
    <>
      <header className="flex-none px-5 pt-4 pb-3 max-md:px-4 max-md:pt-5 max-md:pb-2.5">
        <Header
          label="Bus stop · mapped"
          onClose={close}
          back={fromRoute !== null ? { text: `Route ${mapped.routes[fromRoute].ref || mapped.label(fromRoute)}`, go: () => selectMappedStop(null) } : undefined}
        />
        <h2 className="mt-2 font-display text-[23px] leading-[1.15] font-medium tracking-[-0.02em] text-balance max-md:mt-1 max-md:text-[19px]">{p.name}</h2>
        {peek ? (
          <PeekLine
            text={
              !schedule
                ? 'Mapped stop · no published times'
                : near.length
                  ? `Timetabled stop ${Math.round(near[0].m / 10) * 10} m away: ${near[0].q.name}`
                  : `No timetabled stop within ${NEAR_M} m`
            }
            more={routes.length ? `${routes.length} mapped ${routes.length === 1 ? 'route' : 'routes'}, stops nearby` : 'Stops nearby'}
            onMore={onMore}
          />
        ) : (
          <p className="mt-1 text-[12px] text-ink/65">Bus stop as mapped in OpenStreetMap. No published times for it.</p>
        )}
      </header>
      <div className={`${peek ? 'hidden' : ''} thin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-5`}>
        <section>
          <h3 className="text-[13.5px] font-bold">Timetabled stops nearby</h3>
          {!schedule && <p className="mt-1 text-[12.5px] text-ink/65">Loading the timetable…</p>}
          {schedule && !near.length && <p className="mt-1 text-[12.5px] text-ink/65">No stop in APSRTC’s open timetable within {NEAR_M} m.</p>}
          <ul className="mt-1.5">
            {near.map(({ q, m }) => (
              <li key={q.id}>
                <button type="button" onClick={() => selectBusStop(q.id, { lon: q.lon, lat: q.lat })} className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left max-md:min-h-10 hover:bg-ink/[0.06]">
                  <span className="h-2.5 w-2.5 flex-none rounded-full border-[2.5px] border-ink bg-card" />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{q.name}</span>
                  <span className="flex-none font-mono text-[11px] text-ink/65 tabular-nums">{Math.round(m / 10) * 10} m · next buses</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        {routes.length > 0 && (
          <section className="mt-4">
            <h3 className="text-[13.5px] font-bold">Mapped routes calling here</h3>
            <ul className="mt-1.5">
              {routes.map((r) => (
                <li key={r}>
                  <button type="button" onClick={() => selectMappedRoute(r)} className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left max-md:min-h-10 hover:bg-ink/[0.06]">
                    <Badge text={mapped.routes[r].ref} />
                    <span className="min-w-0 flex-1 truncate text-[13px]">{mapped.label(r)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <Source when={mapped.timestamp} />
      </div>
    </>
  );
}
