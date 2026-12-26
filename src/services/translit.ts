/**
 * Telugu and Hindi (Devanagari) script in English letters, for place names: the guide's tools look places up in
 * English, and the model sometimes passes a name as the person said it ("కంచరపాలెం" for Kancharapalem: "Could not
 * find కంచరపాలెం"). The two scripts share their Unicode layout, so one table serves both. The result is rough
 * ("kancharapaalem"); the place search compares names by how they sound, which absorbs the long vowels.
 */

const VOWEL: Record<number, string> = { 0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ii', 0x09: 'u', 0x0a: 'uu', 0x0b: 'ri', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x12: 'o', 0x13: 'o', 0x14: 'au' };
const SIGN: Record<number, string> = { 0x3e: 'aa', 0x3f: 'i', 0x40: 'ii', 0x41: 'u', 0x42: 'uu', 0x43: 'ri', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au' };
const CONSONANT: Record<number, string> = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'n',
  0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'n',
  0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n',
  0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n',
  0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm',
  0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x35: 'v',
  0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
};
/** Devanagari's dotted letters (क़ ख़ ग़ ज़ ड़ ढ़ फ़ य़). */
const NUKTA_LETTER: Record<number, string> = { 0x58: 'q', 0x59: 'kh', 0x5a: 'gh', 0x5b: 'z', 0x5c: 'r', 0x5d: 'rh', 0x5e: 'f', 0x5f: 'y' };
const VIRAMA = 0x4d;
const ANUSVARA = 0x02;

/** Words people say for Vizag's places, as they come out of the table, and the English the search knows. */
const WORDS: Record<string, string> = {
  aartiisii: 'rtc', aarteesee: 'rtc', kaampleks: 'complex', kampleks: 'complex', kompleks: 'complex', kaamplaeks: 'complex',
  relve: 'railway', railve: 'railway', reilve: 'railway', steshan: 'station', steshn: 'station', stesan: 'station',
  biich: 'beach', biichu: 'beach', bas: 'bus', basu: 'bus', staap: 'stop', staand: 'stand', kaalanii: 'colony', kolanii: 'colony',
  relave: 'railway', aaratiisii: 'rtc', aaraTiisii: 'rtc', emviipii: 'mvp', emaviipii: 'mvp', emvipi: 'mvp', aarke: 'rk', aarake: 'rk', kalonii: 'colony', kaalonii: 'colony',
  jankshan: 'junction', jamkshan: 'junction', templ: 'temple', mandir: 'temple', haaspital: 'hospital', aaspatri: 'hospital',
};

/** Which script a code point is in: the offset inside its block, or -1. */
function offset(cp: number): { off: number; hindi: boolean } | undefined {
  if (cp >= 0x0900 && cp <= 0x097f) return { off: cp - 0x0900, hindi: true };
  if (cp >= 0x0c00 && cp <= 0x0c7f) return { off: cp - 0x0c00, hindi: false };
  return undefined;
}

export const hasIndicScript = (s: string) => /[\u0900-\u097f\u0c00-\u0c7f]/.test(s);

/** One word: consonants carry an "a" unless a vowel sign or virama follows; Hindi drops a word's last "a". */
function word(w: string): string {
  const cps = [...w].map((c) => c.codePointAt(0)!);
  let out = '';
  let hindi = false;
  for (let i = 0; i < cps.length; i++) {
    const o = offset(cps[i]);
    if (!o) {
      out += String.fromCodePoint(cps[i]);
      continue;
    }
    hindi ||= o.hindi;
    const next = i + 1 < cps.length ? offset(cps[i + 1]) : undefined;
    const c = CONSONANT[o.off] ?? (o.hindi ? NUKTA_LETTER[o.off] : undefined);
    if (c) {
      // A nukta (Devanagari ़) between the letter and what follows changes nothing here.
      let k = i + 1;
      if (next?.off === 0x3c) k++;
      const after = k < cps.length ? offset(cps[k]) : undefined;
      if (after && (SIGN[after.off] || after.off === VIRAMA)) {
        out += c + (SIGN[after.off] ?? '');
        i = k;
      } else {
        out += c + 'a';
        i = k - 1;
      }
      continue;
    }
    if (VOWEL[o.off]) out += VOWEL[o.off];
    else if (o.off === ANUSVARA || o.off === 0x01) {
      // Before p, b, m it sounds m; at a word's end m (Telugu "-am"); otherwise n.
      const n = next && CONSONANT[next.off];
      out += !n || /^[pbm]/.test(n) ? 'm' : 'n';
    } else if (o.off === 0x03) out += 'h';
  }
  if (hindi && out.length > 2 && out.endsWith('a') && !out.endsWith('aa')) out = out.slice(0, -1);
  return WORDS[out] ?? out;
}

/** Telugu or Devanagari letters in a name to English letters; other text is kept. */
export function toLatin(s: string): string {
  return s
    .split(/(\s+)/)
    .map((w) => (hasIndicScript(w) ? word(w) : w))
    .join('');
}
