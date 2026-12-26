import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  BUILDING_SOURCES,
  GEO_MODE,
  IMAGERY_SOURCES,
  TERRAIN_SOURCES,
  type SourceInfo,
} from '../../geo/config';
import { onUsageChange } from '../../services/quota';
import { servicesStatus, usageGuards } from '../../services/registry';
import { selectSlotTaken, useCityStore, type DataSources } from '../../store/useCityStore';
import { usePanelFocus } from '../../hooks/usePanelFocus';
import { CloseIcon } from './icons';

/**
 * Map data panel: choose terrain, buildings and imagery providers, toggle
 * overlays, see what each external service is and how much of its free quota
 * this browser has used today.
 */
export function DataPanel() {
  const open = useCityStore((s) => s.dataPanelOpen);
  const setOpen = useCityStore((s) => s.setDataPanelOpen);
  const sources = useCityStore((s) => s.sources);
  const setSource = useCityStore((s) => s.setSource);
  const roads = useCityStore((s) => s.roads);
  const toggleRoads = useCityStore((s) => s.toggleRoads);
  const mapLabels = useCityStore((s) => s.mapLabels);
  const toggleMapLabels = useCityStore((s) => s.toggleMapLabels);
  const trees = useCityStore((s) => s.trees);
  const toggleTrees = useCityStore((s) => s.toggleTrees);
  const outlines = useCityStore((s) => s.outlines);
  const toggleOutlines = useCityStore((s) => s.toggleOutlines);
  const buildingData = useCityStore((s) => s.buildingData);
  const toggleBuildingData = useCityStore((s) => s.toggleBuildingData);
  const slotTaken = useCityStore(selectSlotTaken);

  const usageVersion = useSyncExternalStore(onUsageChange, () => usageGuards.map((g) => g.usedToday()).join(','));
  const [proxyUsage, setProxyUsage] = useState<Record<string, { used: number; limit: number }> | null>(null);
  useEffect(() => {
    if (!open || servicesStatus.routing.via !== 'dev-proxy') return;
    fetch(`${__ORS_DEV_PROXY__}/_usage`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setProxyUsage)
      .catch(() => setProxyUsage(null));
  }, [open, usageVersion]);

  const panelRef = useRef<HTMLDivElement>(null);
  usePanelFocus(panelRef, open);

  if (!open) return null;
  const routingVia = servicesStatus.routing.via;

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      data-panel
      role="dialog"
      aria-label="Map data"
      className={`glass-dark thin-scrollbar outline-none absolute top-[84px] right-[72px] bottom-[104px] left-2.5 z-[21] md:left-auto md:w-[min(360px,calc(100%-20px))] animate-[pop_0.25s_var(--ease-out-soft)] overflow-y-auto rounded-[24px] p-4 md:top-[96px]  md:bottom-auto md:max-h-[calc(100%-190px)] ${
        slotTaken ? 'md:right-[calc(var(--slot-clear)+64px)]' : 'md:right-[84px]'
      }`}
    >
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-display text-[19px] font-medium">Map data</h3>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close map data" className="max-md:tap max-md:relative grid h-7 w-7 place-items-center rounded-full text-ink/65 hover:bg-ink/[0.06] hover:text-ink">
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      <SourceGroup title="Terrain" list={TERRAIN_SOURCES} kind="terrain" value={sources.terrain} onChange={setSource} />
      <SourceGroup title="3D buildings" list={BUILDING_SOURCES} kind="buildings" value={sources.buildings} onChange={setSource} />
      <SourceGroup title="Imagery" list={IMAGERY_SOURCES} kind="imagery" value={sources.imagery} onChange={setSource} />

      <h4 className="mt-4 mb-1.5 text-[11px] font-bold tracking-[0.05em] text-ink/65 uppercase">Overlays</h4>
      <Toggle label="Roads (OpenStreetMap)" on={roads} onClick={toggleRoads} />
      <Toggle label="Place and road names (OpenStreetMap)" on={mapLabels} onClick={toggleMapLabels} />
      <Toggle label="Trees (stylised, in mapped woods and parks)" on={trees} onClick={toggleTrees} />
      <Toggle label="Park and sanctuary outlines" on={outlines} onClick={toggleOutlines} />
      <Toggle label="Colour buildings by height source" on={buildingData} onClick={toggleBuildingData} />

      <h4 className="mt-4 mb-1.5 text-[11px] font-bold tracking-[0.05em] text-ink/65 uppercase">Services</h4>
      <div className="tile space-y-1.5 rounded-2xl px-3.5 py-3 text-[12.5px] leading-snug">
        <p>
          <b className="font-semibold">Routing and place search:</b>{' '}
          {routingVia ? (
            <>
              openrouteservice{' '}
              <span className="text-ink/65">
                ({routingVia === 'dev-proxy' ? 'key held by the dev server' : routingVia === 'proxy' ? 'via your proxy' : 'key in the browser'})
              </span>
            </>
          ) : (
            <span className="text-ink/65">not configured (needs a free openrouteservice key)</span>
          )}
        </p>
        <p>
          <b className="font-semibold">Elevation:</b> Copernicus GLO-30, served with the site <span className="text-ink/65">(no API calls)</span>
        </p>
        <p>
          <b className="font-semibold">Cesium ion:</b>{' '}
          {GEO_MODE === 'ion' ? 'your token' : GEO_MODE === 'eval' ? 'evaluation token (development only)' : <span className="text-ink/65">no token</span>}
        </p>
        {routingVia &&
          usageGuards.map((g) => {
            const snap = g.snapshot();
            return (
              <p key={g.key} className="font-mono text-[11px] text-ink/65 tabular-nums">
                {snap.label}: {snap.usedToday}/{snap.dailyLimit} today in this browser
              </p>
            );
          })}
        {proxyUsage &&
          Object.entries(proxyUsage).map(([k, v]) => (
            <p key={k} className="font-mono text-[11px] text-ink/65 tabular-nums">
              Server cap, {k}: {v.used}/{v.limit} today
            </p>
          ))}
      </div>

      <h4 className="mt-4 mb-1.5 text-[11px] font-bold tracking-[0.05em] text-ink/65 uppercase">Attribution</h4>
      <ul className="space-y-1 text-[11.5px] leading-snug text-ink/65">
        <li>Roads, trees, land use, landmark positions and models, outlines, building footprints: © OpenStreetMap contributors (ODbL)</li>
        <li>Additional footprints: Microsoft Global ML Building Footprints (CDLA-Permissive-2.0); Google Open Buildings v3 (CC BY 4.0)</li>
        <li>Building heights: Google Open Buildings 2.5D Temporal, 2023 (CC BY 4.0)</li>
        <li>Ground cover where OpenStreetMap maps none: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium (CC BY 4.0)</li>
        <li>Terrain: Copernicus DEM GLO-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA</li>
        {routingVia && <li>Routes and places: © openrouteservice.org by HeiGIT, map data © OpenStreetMap contributors</li>}
        <li>Bus timetables and stops: reclaim.city, github.com/reclaimchennai/apsrtc (ODbL), from APSRTC’s Live Track app; paths and route numbers © OpenStreetMap contributors</li>
        <li>Imagery and ion layers: credited at the bottom of the map</li>
      </ul>
    </div>
  );
}

function SourceGroup<K extends keyof DataSources>({
  title,
  list,
  kind,
  value,
  onChange,
}: {
  title: string;
  list: SourceInfo<DataSources[K]>[];
  kind: K;
  value: DataSources[K];
  onChange: (kind: K, id: DataSources[K]) => void;
}) {
  return (
    <fieldset className="mt-3">
      <legend className="mb-1.5 text-[11px] font-bold tracking-[0.05em] text-ink/65 uppercase">{title}</legend>
      <div className="space-y-1">
        {list.map((s) => {
          const disabled = Boolean(s.unavailable);
          return (
            <label
              key={s.id}
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 transition-colors ${
                value === s.id ? 'bg-primary/[0.08]' : disabled ? 'cursor-not-allowed' : 'hover:bg-ink/[0.05]'
              }`}
            >
              <input
                type="radio"
                name={`source-${kind}`}
                checked={value === s.id}
                disabled={disabled}
                onChange={() => onChange(kind, s.id)}
                className="mt-[3px] accent-[#0e6ba8]"
              />
              <span className="min-w-0">
                <span className={`block text-[13px] font-semibold ${disabled ? 'text-ink/65' : ''}`}>{s.label}</span>
                {(s.unavailable || s.detail) && (
                  <span className="block text-[11.5px] leading-snug text-ink/65">{s.unavailable ?? s.detail}</span>
                )}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function Toggle({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-[13px] font-semibold hover:bg-ink/[0.05]"
    >
      {label}
      <span className={`relative h-[18px] w-[32px] flex-none rounded-full transition-colors ${on ? 'bg-primary' : 'bg-ink/20'}`}>
        <span className={`absolute top-[2px] h-[14px] w-[14px] rounded-full bg-card shadow transition-all ${on ? 'left-[16px]' : 'left-[2px]'}`} />
      </span>
    </button>
  );
}
