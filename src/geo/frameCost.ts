import { useCityStore } from '../store/useCityStore';
import { lowPower } from '../utils/device';
import { Cartesian3, type Scene } from 'cesium';

/**
 * How long one map frame takes on this device (ms, smoothed), so that what moves by itself (surf, buses) leaves a slow
 * phone time to answer a finger: with frames of 60 ms, asking for 20-30 a second kept it busy without a pause.
 */
let cost = 0;
let movedAt = -Infinity;

export function watchFrameCost(scene: Scene): () => void {
  let from = 0;
  const at = new Cartesian3();
  const dir = new Cartesian3();
  const offs = [
    scene.preUpdate.addEventListener(() => (from = performance.now())),
    scene.postRender.addEventListener(() => {
      const now = performance.now();
      cost += (now - from - cost) * 0.2;
      const { positionWC, directionWC } = scene.camera;
      if (!Cartesian3.equalsEpsilon(positionWC, at, 0, 0.01) || !Cartesian3.equalsEpsilon(directionWC, dir, 0, 1e-6)) {
        movedAt = now;
        holdStill();
      }
      Cartesian3.clone(positionWC, at);
      Cartesian3.clone(directionWC, dir);
    }),
  ];
  return () => offs.forEach((off) => off());
}

/**
 * On a phone the robot's floating took about 7 % of the frames while the map turned (botcost.mjs): it holds still while
 * the view moves (index.css, data-map-moving) and floats on after. Not on the opening screen, where the city always turns.
 */
let still = 0;
function holdStill() {
  if (still || !lowPower() || !useCityStore.getState().isExploring) return;
  document.documentElement.toggleAttribute('data-map-moving', true);
  const check = () => {
    if (viewMoving()) still = window.setTimeout(check, 250);
    else {
      still = 0;
      document.documentElement.removeAttribute('data-map-moving');
    }
  };
  still = window.setTimeout(check, 300);
}

/** Whether this device draws slowly (under about 40 frames a second at best). */
export const slowFrames = () => cost > 25;

/** Whether the view moved within the last moment (a finger on the map, a flight). */
export const viewMoving = () => performance.now() - movedAt < 250;

/** The wait before the next self-made frame: `wanted` ms, or four frames' worth where frames are slow. */
export const pace = (wanted: number) => Math.max(wanted, Math.min(400, cost * 4));
