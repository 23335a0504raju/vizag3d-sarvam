import type { ComponentType, SVGProps } from 'react';
import { useCityStore } from '../../store/useCityStore';
import { BuildingIcon, BusIcon, ControlIcon, DiscoverIcon, TourIcon, WalkIcon, LayersIcon, LensIcon, OrbitIcon, ResetIcon, ZoomInIcon, ZoomOutIcon } from './icons';

interface RailButton {
  /** Short name, shown in bold on the tooltip and used as the accessible name. */
  label: string;
  /** What it does, in plain words, shown under the name. */
  desc: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  onClick: () => void;
  /** Toggle state: undefined for one-shot buttons. */
  active?: boolean;
}

/**
 * The vertical rail on the right: camera, ways to explore, and map layers. Each button has a name and a sentence on
 * what it does (a tooltip on hover or keyboard focus; the sentence is also its accessible description).
 */
export function ControlRail() {
  const isExploring = useCityStore((s) => s.isExploring);
  // The landmark drawer and the bus route panel take the same place on the right.
  const isDrawerOpen = useCityStore((s) => s.isDrawerOpen || s.busRoute !== null || s.busStop !== null || s.mappedRoute !== null || s.mappedStop !== null);
  const autoRotate = useCityStore((s) => s.autoRotate);
  const lens = useCityStore((s) => s.lens);
  const dataPanelOpen = useCityStore((s) => s.dataPanelOpen);
  const setDataPanelOpen = useCityStore((s) => s.setDataPanelOpen);
  const buildingData = useCityStore((s) => s.buildingData);
  const toggleBuildingData = useCityStore((s) => s.toggleBuildingData);
  const zoom = useCityStore((s) => s.zoom);
  const busesOn = useCityStore((s) => s.busesOn);
  const toggleBuses = useCityStore((s) => s.toggleBuses);
  const resetView = useCityStore((s) => s.resetView);
  const toggleAutoRotate = useCityStore((s) => s.toggleAutoRotate);
  const toggleLens = useCityStore((s) => s.toggleLens);
  const tour = useCityStore((s) => s.tour);
  const street = useCityStore((s) => s.street);
  const control = useCityStore((s) => s.control);
  const discoverOpen = useCityStore((s) => s.discoverOpen);
  const toggleDiscover = useCityStore((s) => s.toggleDiscover);
  const toggleTour = useCityStore((s) => s.toggleTour);
  const toggleStreet = useCityStore((s) => s.toggleStreet);
  const toggleControl = useCityStore((s) => s.toggleControl);

  const groups: RailButton[][] = [
    [
      { label: 'Zoom in', desc: 'Move the camera closer to the point in the middle of the screen. The mouse wheel does the same.', Icon: ZoomInIcon, onClick: () => zoom(0.7) },
      { label: 'Zoom out', desc: 'Move the camera further away from the point in the middle of the screen.', Icon: ZoomOutIcon, onClick: () => zoom(1.4) },
    ],
    [
      { label: 'Reset view', desc: 'Fly back to the opening view: the bay and Beach Road, looking north-west.', Icon: ResetIcon, onClick: resetView },
      { label: 'Auto-rotate', desc: 'Slowly circle the point in the middle of the screen. Touch the map to stop.', Icon: OrbitIcon, onClick: toggleAutoRotate, active: autoRotate },
    ],
    [
      { label: 'Discover', desc: 'List places near where you are looking, filter them by kind (beaches, temples, colleges…), or fly to a random one.', Icon: DiscoverIcon, onClick: toggleDiscover, active: discoverOpen },
      { label: 'Cinematic tour', desc: 'Fly through all the landmarks one after another, circling each. Click the map to stop.', Icon: TourIcon, onClick: toggleTour, active: tour },
      { label: 'Street level', desc: 'Drop to eye height on the nearest road and walk: W A S D or arrows (on a touch screen, the stick), Shift to run, drag to look, Esc to leave. Walls stop you; trees do not.', Icon: WalkIcon, onClick: toggleStreet, active: street },
      { label: 'Control Room', desc: 'A hologram of the city around a circle of real model: coloured by population density, with live bus figures and the density at the middle of the screen.', Icon: ControlIcon, onClick: toggleControl, active: control },
    ],
    [
      { label: 'City buses', desc: 'Show scheduled and live GPS buses on the map and open the route list, stop search and trip planner.', Icon: BusIcon, onClick: toggleBuses, active: busesOn },
      { label: 'Map data', desc: 'Choose the terrain, buildings, imagery and roads, and see where each layer comes from.', Icon: LayersIcon, onClick: () => setDataPanelOpen(!dataPanelOpen), active: dataPanelOpen },
      { label: 'Height data', desc: 'Colour every building by where its height came from: recorded in OpenStreetMap, from its storeys, from Google’s satellite heights, or a default.', Icon: BuildingIcon, onClick: toggleBuildingData, active: buildingData },
      { label: 'Miniature lens', desc: 'Blur the top and bottom of close views, as a tilt-shift camera does, so the city looks like a scale model.', Icon: LensIcon, onClick: toggleLens, active: lens },
    ],
  ];

  return (
    <div
      aria-hidden={!isExploring}
      inert={!isExploring}
      className={`glass max-md:no-scrollbar absolute right-2.5 bottom-[104px] z-[6] flex flex-col max-md:max-h-[calc(100svh-180px)] max-md:overflow-y-auto gap-0.5 rounded-[18px] p-[5px] transition-all duration-700 ease-[var(--ease-out-soft)] md:top-1/2 md:right-6 md:bottom-auto md:-translate-y-1/2 ${
        isDrawerOpen ? 'max-md:pointer-events-none max-md:opacity-0 md:right-[464px]' : ''
      } ${isExploring ? 'opacity-100' : 'pointer-events-none translate-x-4 opacity-0'}`}
    >
      {groups.map((group, gi) => (
        <div key={gi} className="flex flex-none flex-col gap-0.5">
          {gi > 0 && <hr className="mx-2 my-[3px] h-px border-0 bg-ink/[0.06]" />}
          {group.map(({ label, desc, Icon, onClick, active }) => (
            <div key={label} className="group relative">
              <button
                type="button"
                aria-label={label}
                aria-describedby={`rail-tip-${label}`}
                aria-pressed={active}
                onClick={onClick}
                className={`grid h-11 w-11 place-items-center rounded-[13px] transition-colors duration-200 md:h-[42px] md:w-[42px] ${
                  active ? 'bg-primary/10 text-primary' : 'text-ink/70 hover:bg-ink/[0.06] hover:text-ink'
                }`}
              >
                <Icon />
              </button>
              <span
                id={`rail-tip-${label}`}
                role="tooltip"
                className="glass pointer-events-none absolute top-1/2 right-full z-10 mr-3 hidden w-[250px] -translate-y-1/2 rounded-2xl px-3.5 py-2.5 text-left opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 md:block"
              >
                <span className="flex items-center justify-between gap-2 text-[13px] font-semibold text-ink">
                  {label}
                  {active !== undefined && (
                    <span className={`rounded-full px-1.5 py-px text-[10px] tracking-wider uppercase ${active ? 'bg-primary/15 text-primary' : 'bg-ink/[0.06] text-ink/65'}`}>{active ? 'On' : 'Off'}</span>
                  )}
                </span>
                <span className="mt-1 block text-[12px] leading-snug font-normal text-ink/70">{desc}</span>
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
