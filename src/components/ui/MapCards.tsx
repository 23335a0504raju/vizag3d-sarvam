import { useEffect, useState } from 'react';
import { formatLonLat } from '../../geo/distance';
import { useCityStore } from '../../store/useCityStore';
import { Directions, useElevation } from './Directions';
import { CloseIcon } from './icons';

const HEIGHT_SOURCE_TEXT: Record<string, string> = {
  'osm-height': 'recorded in OpenStreetMap (height tag)',
  'osm-levels': 'estimated from floors recorded in OpenStreetMap (3.2 m a floor)',
  'google-2.5d': 'Google Open Buildings 2.5D (2023 satellite estimate)',
  default: 'no data: drawn at about 3 m',
};

/** Small cards on the map: a place found by search, and the building last clicked. */
export function MapCards() {
  const place = useCityStore((s) => s.place);
  const showPlace = useCityStore((s) => s.showPlace);
  const building = useCityStore((s) => s.pickedBuilding);
  const setPicked = useCityStore((s) => s.setPickedBuilding);
  const isDrawerOpen = useCityStore((s) => s.isDrawerOpen);
  const isExploring = useCityStore((s) => s.isExploring);
  // The bus panel's place on the left: only while it is shown (closed, the buses stay on but take no room).
  const busesOn = useCityStore((s) => s.busesOn && s.busSheet);
  const elevationM = useElevation(place?.location);
  // On a phone the directions stay folded until asked for, so the card stays small.
  const [directions, setDirections] = useState(false);
  useEffect(() => setDirections(false), [place?.id]);

  if (!isExploring || (!place && !building)) return null;

  return (
    <div
      data-map-cover
      className={`pointer-events-none absolute bottom-9 left-2.5 z-[7] flex w-[min(340px,calc(100%-80px))] flex-col gap-2 md:bottom-[86px] md:left-6 ${
        isDrawerOpen ? 'max-md:hidden' : ''
      } ${busesOn ? 'max-md:hidden md:!left-[352px]' : ''}`}
    >
      {building && (
        <div className="glass pointer-events-auto rounded-2xl px-4 py-3 text-[12.5px] leading-snug" role="status">
          <div className="flex items-start justify-between gap-2">
            <b className="text-[13.5px] font-semibold">{building.name || 'Building'}</b>
            <button type="button" onClick={() => setPicked(null)} aria-label="Close building details" className="max-md:tap max-md:relative -mt-0.5 -mr-1 grid h-6 w-6 place-items-center rounded-full text-ink/65 hover:bg-ink/[0.06]">
              <CloseIcon className="h-3 w-3" />
            </button>
          </div>
          {building.height !== undefined && (
            <p className="mt-1">
              <b className="font-semibold tabular-nums">{building.height.toFixed(1)} m</b> tall:{' '}
              <span className="text-ink/65">{HEIGHT_SOURCE_TEXT[building.heightSource ?? 'default'] ?? building.heightSource}</span>
            </p>
          )}
          <p className="mt-1 text-ink/65">
            Footprint:{' '}
            {building.footprint === 'microsoft' ? (
              'Microsoft Global ML Building Footprints'
            ) : building.footprint === 'google' ? (
              'Google Open Buildings v3 (machine-detected)'
            ) : building.osmId ? (
              <a
                className="text-primary hover:underline"
                target="_blank"
                rel="noopener noreferrer"
                href={`https://www.openstreetmap.org/${building.osmId[0] === 'r' ? 'relation' : 'way'}/${building.osmId.slice(1)}`}
              >
                OpenStreetMap {building.osmId[0] === 'r' ? 'relation' : 'way'} {building.osmId.slice(1)}
              </a>
            ) : (
              'OpenStreetMap'
            )}
          </p>
        </div>
      )}
      {place && (
        <div className="glass pointer-events-auto rounded-2xl px-4 py-3" role="region" aria-label="Searched place">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <b className="block truncate text-[14px] font-semibold">{place.name}</b>
              <span className="block truncate text-[12px] text-ink/65">{place.label}</span>
              <span className="block font-mono text-[11px] text-ink/65 tabular-nums max-md:hidden">
                {formatLonLat(place.location)}
                {elevationM !== undefined && ` · ≈${Math.round(elevationM)} m above sea level`}
              </span>
            </div>
            <button type="button" onClick={() => showPlace(null)} aria-label="Remove place" className="max-md:tap max-md:relative -mt-0.5 -mr-1 grid h-6 w-6 flex-none place-items-center rounded-full text-ink/65 hover:bg-ink/[0.06]">
              <CloseIcon className="h-3 w-3" />
            </button>
          </div>
          {!directions && (
            <button type="button" onClick={() => setDirections(true)} className="mt-1.5 h-10 rounded-[10px] bg-ink/[0.06] px-3 text-[12px] font-semibold md:hidden">
              Directions
            </button>
          )}
          <div className={`mt-2.5 ${directions ? '' : 'max-md:hidden'}`}>
            <Directions target={{ kind: 'place', place }} role="from" />
          </div>
        </div>
      )}
    </div>
  );
}
