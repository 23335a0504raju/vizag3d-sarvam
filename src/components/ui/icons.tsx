import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

const base: IconProps = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};

const icon = (children: ReactNode) => (p: IconProps) => (
  <svg {...base} {...p}>
    {children}
  </svg>
);

export const SunriseIcon = icon(<path d="M12 3v4M4.9 8.9l1.4 1.4M19.1 8.9l-1.4 1.4M3 17h18M7 17a5 5 0 0 1 10 0M5 21h14" />);
export const SunsetIcon = icon(<path d="M3 15h18M7 15a5 5 0 0 1 10 0M5 19h14M9 22h6M12 2v5l-2-2M12 7l2-2" />);
export const MoonIcon = icon(<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />);
export const ResetIcon = icon(
  <>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </>,
);
export const CloseIcon = icon(<path d="M6 6l12 12M18 6L6 18" />);
export const SearchIcon = icon(
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </>,
);
export const ZoomInIcon = icon(<path d="M12 5v14M5 12h14" />);
export const ZoomOutIcon = icon(<path d="M5 12h14" />);
export const LocateIcon = icon(
  <>
    <circle cx="12" cy="12" r="6.5" />
    <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
  </>,
);
export const OrbitIcon = icon(
  <>
    <ellipse cx="12" cy="12" rx="10" ry="4" />
    <circle cx="12" cy="12" r="2.2" />
  </>,
);
export const SparkleIcon = icon(<path d="M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />);
export const LensIcon = icon(
  <>
    <circle cx="12" cy="12" r="8" />
    <path d="M4 12h16" />
    <circle cx="12" cy="12" r="2.5" />
  </>,
);
export const BuildingIcon = icon(<path d="M4 21V9l6-3v15M10 21V3l10 4v14M3 21h18M13.5 9h3M13.5 13h3M13.5 17h3" />);
export const BusIcon = icon(
  <>
    <rect x="4" y="4" width="16" height="13" rx="3" />
    <path d="M4 11h16M7.5 17v2.5M16.5 17v2.5M8 14h.01M16 14h.01" />
  </>,
);
export const LayersIcon = icon(<path d="M12 3 3 8l9 5 9-5-9-5ZM3 13l9 5 9-5M3 17.5l9 5 9-5" />);
export const OutlineIcon = icon(<path d="M5 6.5 10 4l5 3 4-1.5v12L15 19l-5-3-5 2.5v-12Z" strokeDasharray="2.5 2.5" />);
export const PinIcon = icon(
  <>
    <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </>,
);
export const ArrowIcon = ({ direction = 'right', ...p }: IconProps & { direction?: 'left' | 'right' | 'down' | 'up' }) => (
  <svg
    {...base}
    {...p}
    style={{ transform: direction === 'left' ? 'scaleX(-1)' : direction === 'down' ? 'rotate(90deg)' : direction === 'up' ? 'rotate(-90deg)' : undefined, ...p.style }}
  >
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Brand mark: the sun rising behind a headland (Dolphin's Nose) over the Bay of Bengal. Same artwork as public/favicon.svg. */
export const LogoMark = (p: IconProps) => (
  <svg viewBox="0 0 64 64" fill="none" aria-hidden {...p}>
    <defs>
      <linearGradient id="vz-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#1F5560" />
        <stop offset="1" stopColor="#0E3440" />
      </linearGradient>
      <linearGradient id="vz-sun" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#F2B84B" />
        <stop offset="1" stopColor="#D2562F" />
      </linearGradient>
      <clipPath id="vz-clip">
        <rect width="64" height="64" rx="15" />
      </clipPath>
    </defs>
    <g clipPath="url(#vz-clip)">
      <rect width="64" height="64" fill="url(#vz-bg)" />
      <circle cx="43" cy="24" r="9.5" fill="url(#vz-sun)" />
      <path d="M0 47C10 42 14 27 28 25c10-1 14 9 36 19v20H0Z" fill="#F3ECE0" />
      <path d="M-2 53q9-5 18 0t18 0 18 0 18 0" stroke="#5CB9B0" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M-2 60q9-5 18 0t18 0 18 0 18 0" stroke="#5CB9B0" strokeWidth="3.4" strokeLinecap="round" opacity="0.55" />
    </g>
  </svg>
);

/** Filled brand marks for profile links (GitHub's Octocat silhouette, LinkedIn's "in"), drawn at 24 units. */
const mark = (d: string) => (p: IconProps) => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
    <path d={d} />
  </svg>
);
export const GitHubIcon = mark(
  'M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z',
);
export const LinkedInIcon = mark(
  'M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13ZM7.12 20.45H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z',
);

/** Directions: a turn arrow in a road sign's diamond. */
export const DirectionsIcon = icon(<path d="M12 2.8 21.2 12 12 21.2 2.8 12 12 2.8ZM9.5 15v-3.2a1.3 1.3 0 0 1 1.3-1.3h4.4M13.4 8.4l2 2.1-2 2.1" />);
export const TourIcon = icon(<path d="M4 4l16 7-7 2-2 7-7-16zM13 13l5 5" />);
export const WalkIcon = icon(
  <>
    <circle cx="13" cy="4.5" r="1.8" />
    <path d="M9 21l2.5-6-2-2.5 1-4.5 3 1.5 2 3M11.5 15l3.5 1.5V21M10.5 8.5L7.5 10" />
  </>,
);
export const ControlIcon = icon(
  <>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M7 20h10M12 16v4M6.5 12l3-3 2.5 2 4-4" />
  </>,
);
export const DiscoverIcon = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M15.5 8.5l-2 5-5 2 2-5z" />
  </>,
);
export const CameraIcon = icon(
  <>
    <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
    <circle cx="12" cy="13" r="3.2" />
  </>,
);
export const CompassIcon = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="m15.5 8.5-2 5-5 2 2-5z" />
  </>,
);
export const InfoIcon = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5M12 7.6v.2" />
  </>,
);
export const PhotosIcon = icon(
  <>
    <rect x="3" y="5" width="15" height="13" rx="2.5" />
    <path d="m3.5 15 4-4 3.5 3.5 2.5-2.5 4.5 4.5M21 8v10.5a2.5 2.5 0 0 1-2.5 2.5H7" />
    <circle cx="13.5" cy="9" r="1.3" />
  </>,
);

/** A solid microphone, to read as one at a glance. */
export function MicIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill="currentColor" stroke="none" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3.5M8.5 21.5h7" />
    </svg>
  );
}
