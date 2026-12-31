import { useEffect, useRef, useState, type ComponentType, type SVGProps } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { selectSlotTaken, useCityStore } from '../../store/useCityStore';
import { locateMe } from '../../services/myLocation';
import {
  BuildingIcon,
  BusIcon,
  CameraIcon,
  CompassIcon,
  ControlIcon,
  DirectionsIcon,
  DiscoverIcon,
  LayersIcon,
  LensIcon,
  SparkleIcon,
  LocateIcon,
  OrbitIcon,
  ResetIcon,
  TourIcon,
  WalkIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './icons';

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

interface Option {
  label: string;
  /** One short line on what it does. */
  desc: string;
  Icon: Icon;
  onClick: () => void;
  /** Toggle state: undefined for one-shot actions. */
  active?: boolean;
  /** Left out of the group's dot: a look that is on by default (the lens, the realistic look), so the dot would never go out. */
  quiet?: boolean;
}

interface Group {
  id: string;
  label: string;
  Icon: Icon;
  options: Option[];
}

/**
 * The rail on the right: zoom, then three groups (View, Explore, Layers) that each open a small menu beside the
 * rail, and the city buses on their own. Six buttons instead of twelve; a group lights up while one of its
 * options is on.
 */
export function ControlRail() {
  const isExploring = useCityStore((s) => s.isExploring);
  const slotTaken = useCityStore(selectSlotTaken);
  const meStatus = useCityStore((st) => st.meStatus);
  const flags = useCityStore(
    useShallow((st) => ({
      autoRotate: st.autoRotate,
      lens: st.lens,
      realistic: st.realistic,
      discoverOpen: st.discoverOpen,
      tour: st.tour,
      street: st.street,
      control: st.control,
      dataPanelOpen: st.dataPanelOpen,
      buildingData: st.buildingData,
      busesOn: st.busesOn,
      busSheet: st.busSheet,
      directions: st.directions.open,
    })),
  );
  // Actions never change; reading them once keeps the rail out of unrelated store updates (the camera moves often).
  const s = { ...useCityStore.getState(), ...flags };
  const [openId, setOpenId] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // A click anywhere else or Escape closes the menu.
  useEffect(() => {
    if (!openId) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpenId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenId(null);
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [openId]);
  useEffect(() => {
    if (!isExploring) setOpenId(null);
  }, [isExploring]);

  const groups: Group[] = [
    {
      id: 'view',
      label: 'View',
      Icon: CameraIcon,
      options: [
        { label: 'Reset view', desc: 'Back to the bay and Beach Road', Icon: ResetIcon, onClick: s.resetView },
        { label: 'Auto-rotate', desc: 'Slowly circle the middle of the screen', Icon: OrbitIcon, onClick: s.toggleAutoRotate, active: s.autoRotate },
        { label: 'Miniature lens', desc: 'Tilt-shift blur: the city as a scale model', Icon: LensIcon, onClick: s.toggleLens, active: s.lens, quiet: true },
        { label: 'Realistic look', desc: 'Shadows, reflections and glow; slower on phones', Icon: SparkleIcon, onClick: s.toggleRealistic, active: s.realistic, quiet: true },
      ],
    },
    {
      id: 'explore',
      label: 'Explore',
      Icon: CompassIcon,
      options: [
        { label: 'Discover', desc: 'Places near where you look, by kind', Icon: DiscoverIcon, onClick: s.toggleDiscover, active: s.discoverOpen },
        { label: 'Cinematic tour', desc: 'Fly round every landmark, narrated', Icon: TourIcon, onClick: s.toggleTour, active: s.tour },
        { label: 'Street level', desc: 'Walk the roads: W A S D, Esc to leave', Icon: WalkIcon, onClick: s.toggleStreet, active: s.street },
        { label: 'Control Room', desc: 'Population density and live bus figures', Icon: ControlIcon, onClick: s.toggleControl, active: s.control },
      ],
    },
    {
      id: 'layers',
      label: 'Layers',
      Icon: LayersIcon,
      options: [
        { label: 'Map data', desc: 'Terrain, buildings, imagery, roads', Icon: LayersIcon, onClick: () => s.setDataPanelOpen(!s.dataPanelOpen), active: s.dataPanelOpen },
        { label: 'Height data', desc: 'Colour buildings by where heights came from', Icon: BuildingIcon, onClick: s.toggleBuildingData, active: s.buildingData },
      ],
    },
  ];

  const btn = (on: boolean, open = false) =>
    `relative grid h-11 w-11 place-items-center rounded-[13px] transition-colors duration-200 md:h-[42px] md:w-[42px] ${
      open ? 'bg-ink text-card' : on ? 'bg-primary/10 text-primary' : 'text-ink/70 hover:bg-ink/[0.06] hover:text-ink'
    }`;
  const tip = (text: string) => (
    <span
      role="tooltip"
      className="pointer-events-none absolute top-1/2 right-full z-10 mr-2.5 hidden -translate-y-1/2 rounded-lg bg-ink px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap text-card opacity-0 transition-opacity duration-150 group-hover:opacity-100 md:block"
    >
      {text}
    </span>
  );
  // While a menu is open the rail sits above the Discover and Map data panels, which its menu would otherwise open under.
  const hr = <hr className="mx-2 my-[3px] h-px border-0 bg-ink/[0.08]" />;

  return (
    <div
      ref={ref}
      data-map-cover
      aria-hidden={!isExploring}
      inert={!isExploring}
      className={`glass absolute right-2.5 bottom-[136px] ${openId ? 'z-[23]' : 'z-[6]'} flex flex-col gap-0.5 rounded-[18px] p-[5px] transition-all duration-700 ease-[var(--ease-out-soft)] md:top-1/2 md:bottom-auto md:-translate-y-1/2 ${
        slotTaken ? 'max-md:pointer-events-none max-md:opacity-0 md:right-(--slot-clear)' : 'md:right-6'
      } ${isExploring ? 'opacity-100' : 'pointer-events-none translate-x-4 opacity-0'}`}
    >
      <div className="group relative">
        <button type="button" aria-label="Zoom in" onClick={() => s.zoom(0.7)} className={btn(false)}>
          <ZoomInIcon />
        </button>
        {tip('Zoom in')}
      </div>
      <div className="group relative">
        <button type="button" aria-label="Zoom out" onClick={() => s.zoom(1.4)} className={btn(false)}>
          <ZoomOutIcon />
        </button>
        {tip('Zoom out')}
      </div>
      <div className="group relative">
        <button
          type="button"
          aria-label={meStatus === 'finding' ? 'Finding your location' : 'Show my location'}
          aria-pressed={meStatus === 'on'}
          onClick={locateMe}
          className={`${btn(meStatus === 'on')} ${meStatus === 'on' ? '!text-[#1a73e8]' : ''}`}
        >
          <LocateIcon className={meStatus === 'finding' ? 'animate-pulse' : undefined} />
        </button>
        {tip(meStatus === 'finding' ? 'Finding you…' : 'Show my location')}
      </div>
      {hr}
      {groups.map((g) => {
        const open = openId === g.id;
        const on = g.options.some((o) => o.active && !o.quiet);
        return (
          <div key={g.id} className="group relative">
            <button
              type="button"
              aria-label={g.label}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpenId(open ? null : g.id)}
              className={btn(on, open)}
            >
              <g.Icon />
              {on && !open && <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-accent" />}
            </button>
            {!open && tip(g.label)}
            {open && (
              <div
                role="menu"
                aria-label={g.label}
                className="glass absolute top-1/2 right-full z-20 mr-2.5 w-[268px] -translate-y-1/2 rounded-2xl p-1.5 max-md:top-auto max-md:bottom-0 max-md:w-[min(268px,calc(100vw-84px))] max-md:translate-y-0"
              >
                <p className="px-2.5 pt-1.5 pb-1 font-mono text-[10.5px] tracking-[0.12em] text-ink/50 uppercase">{g.label}</p>
                {g.options.map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    role={o.active === undefined ? 'menuitem' : 'menuitemcheckbox'}
                    aria-checked={o.active}
                    onClick={() => {
                      o.onClick();
                      setOpenId(null);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-ink/[0.05]"
                  >
                    <span className={`grid h-8 w-8 flex-none place-items-center rounded-[10px] ${o.active ? 'bg-primary text-white' : 'bg-ink/[0.06] text-ink/75'}`}>
                      <o.Icon width={16} height={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-ink">{o.label}</span>
                      <span className="block truncate text-[11.5px] text-ink/60">{o.desc}</span>
                    </span>
                    {o.active !== undefined && (
                      <span aria-hidden className={`relative h-[18px] w-8 flex-none rounded-full transition-colors ${o.active ? 'bg-primary' : 'bg-ink/15'}`}>
                        <span className={`absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white shadow transition-[left] ${o.active ? 'left-[16px]' : 'left-[2px]'}`} />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {hr}
      <div className="group relative">
        <button type="button" aria-label="Directions" aria-pressed={s.directions} onClick={() => (s.directions ? s.closeDirections() : s.openDirections())} className={btn(s.directions)}>
          <DirectionsIcon />
        </button>
        {tip(s.directions ? 'Close directions' : 'Directions: bus, walk, cycle, drive')}
      </div>
      <div className="group relative">
        <button type="button" aria-label={!s.busesOn ? 'City buses' : s.busSheet ? 'Turn city buses off' : 'Show the bus panel'} aria-pressed={s.busesOn} onClick={s.toggleBuses} className={btn(s.busesOn)}>
          <BusIcon />
        </button>
        {tip(!s.busesOn ? 'City buses' : s.busSheet ? 'City buses: on (press to turn off)' : 'Show the bus panel')}
      </div>
    </div>
  );
}
