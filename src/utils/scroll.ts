import { reducedMotion } from './motion';

export const scrollBehavior = (): ScrollBehavior => (reducedMotion() ? 'auto' : 'smooth');

/** Sent when a section under the map is asked for before it has been loaded (App.tsx mounts them). */
export const NEED_SECTIONS = 'vizag:sections';

export function scrollToSection(id: string, wait = 5000): void {
  const el = document.getElementById(id);
  if (el) return el.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
  if (wait === 5000) window.dispatchEvent(new Event(NEED_SECTIONS));
  if (wait > 0) window.setTimeout(() => scrollToSection(id, wait - 100), 100);
}
