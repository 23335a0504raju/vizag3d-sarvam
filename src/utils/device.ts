/** Phones, and machines with four cores or fewer or 4 GB of memory or less: lighter drawing, nothing decorative while idle. */
export const lowPower = (): boolean =>
  window.matchMedia('(max-width: 760px)').matches || (navigator.hardwareConcurrency ?? 8) <= 4 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;

/** Whether the realistic look starts on: computers only, not phones (held sideways too), tablets or the slow machines above. */
export const realisticAtStart = (): boolean => !lowPower() && !window.matchMedia('(hover: none) and (pointer: coarse)').matches;
