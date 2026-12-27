import type { Scene } from 'cesium';

/**
 * How long one map frame takes on this device (ms, smoothed), so that what moves by itself (surf, buses) leaves a slow
 * phone time to answer a finger: with frames of 60 ms, asking for 20-30 a second kept it busy without a pause.
 */
let cost = 0;

export function watchFrameCost(scene: Scene): () => void {
  let from = 0;
  const offs = [
    scene.preUpdate.addEventListener(() => (from = performance.now())),
    scene.postRender.addEventListener(() => (cost += (performance.now() - from - cost) * 0.2)),
  ];
  return () => offs.forEach((off) => off());
}

/** Whether this device draws slowly (under about 40 frames a second at best). */
export const slowFrames = () => cost > 25;

/** The wait before the next self-made frame: `wanted` ms, or four frames' worth where frames are slow. */
export const pace = (wanted: number) => Math.max(wanted, Math.min(400, cost * 4));
