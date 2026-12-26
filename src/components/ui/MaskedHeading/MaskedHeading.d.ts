import type { CSSProperties, HTMLAttributes, JSX } from 'react';

/** Types for the React Bits MaskedHeading (MaskedHeading.jsx): a heading whose letters are windows onto an image or video. */
export interface MaskedHeadingProps extends Omit<HTMLAttributes<HTMLElement>, 'style'> {
  text?: string;
  tag?: string;
  mediaType?: 'image' | 'video';
  src?: string;
  poster?: string;
  fillScale?: number;
  parallax?: number;
  drift?: number;
  hoverZoom?: number;
  brightness?: number;
  saturation?: number;
  grayscale?: boolean;
  tint?: string;
  spotlight?: boolean;
  spotlightRadius?: number;
  outline?: boolean;
  outlineColor?: string;
  outlineWidth?: number;
  reveal?: 'rise' | 'scale' | 'blur' | 'wipe' | 'fade' | 'none';
  duration?: number;
  stagger?: number;
  trigger?: 'view' | 'mount' | 'hover';
  align?: 'left' | 'center' | 'right';
  weight?: number;
  tracking?: number;
  lineHeight?: number;
  textScale?: number;
  className?: string;
  style?: CSSProperties;
}

declare const MaskedHeading: (props: MaskedHeadingProps) => JSX.Element;
export default MaskedHeading;
