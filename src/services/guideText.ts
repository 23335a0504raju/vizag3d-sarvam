/** Small text rules for the guide: which language a question is in, and stray letters in an answer. */
export type GuideLang = 'te-IN' | 'hi-IN' | 'en-IN';

/** Everyday words of Telugu and Hindi typed in English letters; a strong one settles it, two weak ones do. */
const ROMAN: { lang: GuideLang; strong: RegExp; weak: RegExp }[] = [
  {
    lang: 'te-IN',
    strong: /\b(nundi|nunchi|nunci|undha|unda|undhi|undi|vundi|unnayi|unnaya|ekkada|cheppu|cheppandi|vellali|vellali|velladaniki|veltundi|kavali|kaavali|chupinchu|chupinchandi|chupiyi|entha|daggara|daggarlo|gurinchi|vinipinchu|vinipinchandi)\b/g,
    weak: /\b(ela|emi|enti|ki|ku|lo|bassu|oka|naaku|naku|ippudu)\b/g,
  },
  {
    lang: 'hi-IN',
    strong: /\b(kaise|kahan|kahaan|batao|bataiye|bataao|dikhao|dikhaiye|kitna|kitni|kitne|chahiye|sunao|sunaiye|jaaye|jaye|jaana|jaun|jaaun)\b/g,
    weak: /\b(se|hai|hain|mein|ke|ka|ki|ko|kya|paas|jana|kaun|konsi|kaunsi|mujhe|aur|tak)\b/g,
  },
];

/** The language of a question, from its script or, in English letters, from its words ("gajuwaka nundi bus unda?"). */
export function askedLanguage(text: string): GuideLang {
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te-IN';
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  const t = text.toLowerCase();
  const count = (re: RegExp) => new Set(t.match(re) ?? []).size;
  const scored = ROMAN.map((r) => ({ lang: r.lang, n: count(r.strong) * 2 + count(r.weak) })).sort((a, b) => b.n - a.n)[0];
  return scored.n >= 2 ? scored.lang : 'en-IN';
}

/** A word begun in Telugu or Hindi letters and ended in English ones ("జిetha"); bus numbers with an ending ("28Aకి") are fine. */
export const halfWritten = (answer: string): string | undefined => answer.match(/[\u0900-\u0d7f]+[a-z]{3,}|[a-z]{3,}[\u0900-\u0d7f]+/)?.[0];

/** Whole English words in a Telugu or Hindi answer ("New Gajuwaka", "bus"): capitals alone (RTC, GPS, 28A) are read out fine. */
export const englishWords = (answer: string): string | undefined => answer.match(/(?<![A-Za-z0-9])[A-Za-z][a-z]{2,}(?:[ .]+[A-Za-z][a-z]+)*/)?.[0];

/**
 * Letters of another Indian script inside a Telugu or Hindi answer, put in the answer's own: a Hindi reply came back
 * with Bengali letters in a place name. India's scripts share one layout in Unicode (128 places apart), so each stray
 * letter has its twin. The danda (।) belongs to all of them.
 */
export function ownScript(answer: string, lang: GuideLang): string {
  if (lang === 'en-IN') return answer;
  const base = lang === 'te-IN' ? 0x0c00 : 0x0900;
  return answer.replace(/[\u0900-\u0963\u0966-\u0d7f]/g, (ch) => String.fromCharCode(base + (ch.charCodeAt(0) & 0x7f)));
}

/**
 * Slips that would be heard in a spoken answer: a remark on the answer itself ("I am saying this in a short sentence",
 * our own instruction read back, 2026-12-28), dropped when something is left without it; and Gajuwaka misspelt in
 * Telugu ("గజువక", "గజవాక": about one answer in five).
 */
export function tidyAnswer(answer: string): string {
  const said = answer.split(/(?<=[.!?।])\s+/).filter((s) => !/(చిన్న|ఒక|ఒకే)\s+వాక్య|(छोटे|एक|संक्षिप्त)\s+वाक्य|\b(one|short) sentence/i.test(s));
  return (said.length ? said.join(' ') : answer).replace(/గా?జ[ుూ]?వా?కా?/g, 'గాజువాక');
}
