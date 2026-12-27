/**
 * The fonts of the names on the map. Those are drawn once into pictures, so a name drawn before its font arrived kept
 * the fallback font for good. The page itself does not wait for fonts (index.html), so the map does, `ms` at most.
 */
export function mapFonts(ms = 4000): Promise<void> {
  const late = new Promise<void>((r) => setTimeout(r, ms));
  const link = document.querySelector<HTMLLinkElement>('link[href*="fonts.googleapis.com/css2"]');
  // The sheet switches from media="print" once it is in.
  const sheet = !link || link.media !== 'print' ? Promise.resolve() : new Promise<void>((r) => link.addEventListener('load', () => r(), { once: true }));
  const loaded = sheet
    .then(() => Promise.all(['600 12px Manrope', '700 12px Manrope', '500 12px "JetBrains Mono"'].map((f) => document.fonts.load(f))))
    .then(() => undefined, () => undefined);
  return Promise.race([loaded, late]);
}
