import { useEffect, useState } from 'react';
import { LANDMARKS } from '../../data/landmarks';
import { formatDistance } from '../../geo/distance';
import { elevation, routing } from '../../services/registry';
import { endLabel, runRoute } from '../../services/routeRunner';
import type { TravelMode } from '../../services/types';
import { useCityStore, type RouteEnd } from '../../store/useCityStore';
import type { LonLat } from '../../types';

const MODES: { id: TravelMode; label: string }[] = [
  { id: 'walk', label: 'Walk' },
  { id: 'cycle', label: 'Cycle' },
  { id: 'drive', label: 'Drive' },
];

const sameEnd = (a: RouteEnd | null, b: RouteEnd | null) =>
  !!a && !!b && (a.kind === 'landmark' && b.kind === 'landmark' ? a.id === b.id : a.kind === 'place' && b.kind === 'place' && a.place.id === b.place.id);

const endKey = (e: RouteEnd) => (e.kind === 'landmark' ? `l:${e.id}` : `p:${e.place.id}`);

function formatDuration(s: number) {
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/**
 * Directions to (or from) a landmark or searched place, from the configured
 * RoutingProvider. The route is drawn on the 3D map by the engine.
 */
export function Directions({ target, role = 'to' }: { target: RouteEnd; role?: 'to' | 'from' }) {
  const routingState = useCityStore((s) => s.routing);
  const place = useCityStore((s) => s.place);
  const setRouteEnds = useCityStore((s) => s.setRouteEnds);
  const clearRoute = useCityStore((s) => s.clearRoute);
  const focusRoute = useCityStore((s) => s.focusRoute);

  const mine = sameEnd(role === 'to' ? routingState.to : routingState.from, target);
  const other = mine ? (role === 'to' ? routingState.from : routingState.to) : null;

  const options: RouteEnd[] = [
    ...(place && !(target.kind === 'place' && target.place.id === place.id) ? [{ kind: 'place' as const, place }] : []),
    ...LANDMARKS.filter((l) => !(target.kind === 'landmark' && target.id === l.id)).map((l) => ({ kind: 'landmark' as const, id: l.id })),
  ];
  const [choice, setChoice] = useState<string>('');
  const selected = options.find((o) => endKey(o) === choice) ?? (other ?? undefined);

  if (!routing) {
    return (
      <p className="tile rounded-2xl px-3.5 py-3 text-[12.5px] leading-snug text-ink/65">
        Walking, cycling and driving routes need a free openrouteservice key. Add ORS_API_KEY to .env.local (see “openrouteservice key” in the README) and restart the dev server.
      </p>
    );
  }

  const go = (mode: TravelMode = routingState.mode, end = selected) => {
    if (!end) return;
    setRouteEnds(role === 'to' ? { to: target, from: end, mode } : { from: target, to: end, mode });
    void runRoute();
  };

  const r = mine ? routingState : undefined;
  return (
    <div className="tile rounded-2xl p-3">
      <div className="flex items-center gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">{role === 'to' ? 'Start from' : 'Go to'}</span>
          <select
            value={selected ? endKey(selected) : ''}
            onChange={(e) => {
              setChoice(e.target.value);
              const end = options.find((o) => endKey(o) === e.target.value);
              if (end) go(routingState.mode, end);
            }}
            className="h-[34px] max-md:h-10 w-full rounded-xl bg-card px-2.5 text-[13px] font-semibold shadow-[inset_0_0_0_1px_rgba(11,31,51,0.12)] outline-none focus:shadow-[inset_0_0_0_1px_rgba(14,107,168,0.6)]"
          >
            <option value="" disabled>
              {role === 'to' ? 'Start from…' : 'Go to…'}
            </option>
            {options.map((o) => (
              <option key={endKey(o)} value={endKey(o)}>
                {o.kind === 'place' ? `📍 ${o.place.name}` : endLabel(o)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-none rounded-xl bg-ink/[0.05] p-0.5" role="radiogroup" aria-label="Travel mode">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={routingState.mode === m.id}
              onClick={() => (selected ? go(m.id) : setRouteEnds({ mode: m.id }))}
              className={`h-[30px] max-md:h-10 rounded-[10px] px-2.5 text-[12px] font-semibold transition-colors ${
                routingState.mode === m.id ? 'bg-card text-ink shadow-sm' : 'text-ink/65 hover:text-ink'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {r?.status === 'loading' && <p className="mt-2.5 text-[12.5px] text-ink/65">Finding a route…</p>}
      {r?.status === 'error' && <p className="mt-2.5 text-[12.5px] leading-snug text-danger">{r.error}</p>}
      {r?.status === 'ready' && r.route && (
        <div className="mt-2.5">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <b className="text-[17px] font-semibold tabular-nums">{formatDistance(r.route.distanceM)}</b>
            <span className="text-[13.5px] font-semibold text-ink/75 tabular-nums">{formatDuration(r.route.durationS)}</span>
            {r.route.ascentM !== undefined && (
              <span className="font-mono text-[11.5px] text-ink/65 tabular-nums">
                ↑{Math.round(r.route.ascentM)} m ↓{Math.round(r.route.descentM ?? 0)} m
              </span>
            )}
          </div>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={focusRoute} className="h-[30px] max-md:h-10 rounded-[10px] bg-ink/[0.06] px-3 text-[12px] font-semibold hover:bg-ink/[0.1]">
              Show route
            </button>
            <button type="button" onClick={clearRoute} className="h-[30px] max-md:h-10 rounded-[10px] px-3 text-[12px] font-semibold text-ink/65 hover:text-ink">
              Clear
            </button>
          </div>
          <p className="mt-2 text-[10.5px] leading-snug text-ink/65">
            Route {r.route.fromCache ? '(cached) ' : ''}by {r.route.provider.attribution}. Times are estimates.
          </p>
        </div>
      )}
    </div>
  );
}

/** "≈ 172 m above sea level", from the open Copernicus terrain grid. */
export function useElevation(p: LonLat | undefined): number | undefined {
  const [value, setValue] = useState<number | undefined>();
  useEffect(() => {
    let alive = true;
    setValue(undefined);
    if (p) void elevation.elevation([p]).then(([h]) => alive && setValue(h)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [p?.lon, p?.lat]);
  return value;
}
