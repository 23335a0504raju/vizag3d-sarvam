/**
 * Screen room for the labels written over the map: the page's bars and cards that cover it, and the boxes the live
 * buses' labels took, so the timetable buses' labels keep clear of both.
 */
export const COVERS =
  'header, nav, [data-map-cover], [aria-label^="Open Ask Vizag"], [aria-label^="Close Ask Vizag"], [aria-label="Ask Vizag, the voice guide"], [aria-label="City buses (scheduled)"]';

let cached: { at: number; canvas: HTMLCanvasElement; boxes: number[] } | undefined;

/** Boxes (x0, y0, x1, y1 ..., canvas pixels) of what covers the map; read at most every 200 ms. */
export function coverBoxes(canvas: HTMLCanvasElement): number[] {
  const now = performance.now();
  if (cached && cached.canvas === canvas && now - cached.at < 200) return cached.boxes;
  const boxes: number[] = [];
  const canvasBox = canvas.getBoundingClientRect();
  for (const el of document.querySelectorAll<HTMLElement>(COVERS)) {
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    boxes.push(r.left - canvasBox.left, r.top - canvasBox.top, r.right - canvasBox.left, r.bottom - canvasBox.top);
  }
  cached = { at: now, canvas, boxes };
  return boxes;
}

/** Whether a box is clear of every box in the list. */
export function clear(boxes: number[], x0: number, y0: number, x1: number, y1: number): boolean {
  for (let i = 0; i < boxes.length; i += 4) if (x0 < boxes[i + 2] && x1 > boxes[i] && y0 < boxes[i + 3] && y1 > boxes[i + 1]) return false;
  return true;
}

/** The boxes the live buses' labels hold now. */
export let liveLabelBoxes: number[] = [];
export function setLiveLabelBoxes(boxes: number[]) {
  liveLabelBoxes = boxes;
}

/** A label's box on screen, for a bottom-centred label `px` above its anchor (12 px monospace, padded). */
export function labelBox(x: number, y: number, text: string, scale: number, px: number): [number, number, number, number] {
  const w = (text.length * 7.3 + 10) * scale;
  const y1 = y - px * scale + 2;
  return [x - w / 2 - 2, y1 - 19 * scale - 4, x + w / 2 + 2, y1];
}
