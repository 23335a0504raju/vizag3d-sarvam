/** Lets taps, scrolling and map frames in between slices of a long job. */
const pause: () => Promise<void> = (() => {
  const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return s?.yield ? () => s.yield!() : () => new Promise<void>((r) => setTimeout(r, 0));
})();

/** A breather for one long job: `await` it often; it only pauses once the job has held the page for `budget` ms. */
export function breather(budget = 8): () => Promise<void> | undefined {
  let since = performance.now();
  return () => {
    if (performance.now() - since < budget) return undefined;
    return pause().then(() => void (since = performance.now()));
  };
}

/** After the next frame (or shortly, in a tab that draws none). */
export const nextFrame = () =>
  new Promise<void>((r) => {
    const t = setTimeout(r, 250);
    requestAnimationFrame(() => {
      clearTimeout(t);
      setTimeout(r, 0);
    });
  });
