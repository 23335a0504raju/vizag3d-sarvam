/**
 * The guide may only state numbers that came from somewhere: a tool's result, the user's own words or the system
 * prompt (the current time). After a map-service failure the model once answered in Telugu "15 km, 20 minutes"
 * with no tool having returned either; this finds such numbers so the guide can refuse them.
 *
 * Numbers written as digits are checked in Latin, Telugu and Devanagari digits. Spelled-out numbers are a backstop
 * (the guide is told to write digits): English three to ninety, Telugu three to a hundred (tens and units as
 * separate words, "తొంభై రెండు" = 92), Hindi three to twenty and the tens. Inflected forms ("ఐదింటికి") and Hindi
 * 21-99 other than the tens ("बयालीस") are not read, so they pass unchecked rather than being refused.
 */

const DIGITS: [number, number][] = [
  [0x0c66, 0x0c6f], // Telugu ౦-౯
  [0x0966, 0x096f], // Devanagari ०-९
];

/** Telugu and Devanagari digits as 0-9. */
export function latinDigits(text: string): string {
  return text.replace(/[\u0c66-\u0c6f\u0966-\u096f]/g, (ch) => {
    const c = ch.charCodeAt(0);
    const range = DIGITS.find(([a, b]) => c >= a && c <= b)!;
    return String(c - range[0]);
  });
}

const WORDS: Record<string, number> = {
  three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const TE_UNITS: Record<string, number> = {
  ఒకటి: 1, రెండు: 2, మూడు: 3, నాలుగు: 4, ఐదు: 5, ఆరు: 6, ఏడు: 7, ఎనిమిది: 8, తొమ్మిది: 9,
};
const TE_WORDS: Record<string, number> = {
  ...TE_UNITS, పది: 10, పదకొండు: 11, పన్నెండు: 12, పదమూడు: 13, పద్నాలుగు: 14, పదిహేను: 15, పదహారు: 16,
  పదిహేడు: 17, పద్దెనిమిది: 18, పంతొమ్మిది: 19, పందొమ్మిది: 19, వంద: 100,
};
const TE_TENS: Record<string, number> = { ఇరవై: 20, ముప్పై: 30, నలభై: 40, యాభై: 50, అరవై: 60, డెబ్బై: 70, ఎనభై: 80, తొంభై: 90 };
const HI_WORDS: Record<string, number> = {
  तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, छः: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12, तेरह: 13,
  चौदह: 14, पंद्रह: 15, पन्द्रह: 15, सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19, बीस: 20, तीस: 30, चालीस: 40,
  पचास: 50, साठ: 60, सत्तर: 70, अस्सी: 80, नब्बे: 90, सौ: 100,
};

/** Numbers stated in an answer, as written ("3.7", "1,200", "fifteen", "తొంభై రెండు"). */
function stated(answer: string): { text: string; value: number }[] {
  const t = latinDigits(answer).replace(/(\d),(?=\d{2,3}\b)/g, '$1'); // 1,200 and 1,20,000
  const out = [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => ({ text: m[0], value: Number(m[0]) }));
  for (const m of t.toLowerCase().matchAll(/\b[a-z]+\b/g)) if (WORDS[m[0]] !== undefined) out.push({ text: m[0], value: WORDS[m[0]] });
  const words = t.split(/[\s.,!?;:()"'“”‘’।|-]+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (TE_TENS[w] !== undefined) {
      const unit = TE_UNITS[words[i + 1]];
      out.push(unit ? { text: `${w} ${words[++i]}`, value: TE_TENS[w] + unit } : { text: w, value: TE_TENS[w] });
    } else if (TE_WORDS[w] !== undefined && TE_WORDS[w] > 2) out.push({ text: w, value: TE_WORDS[w] });
    else if (HI_WORDS[w] !== undefined) out.push({ text: w, value: HI_WORDS[w] });
  }
  return out;
}

/**
 * Every number the sources support, with the forms a fair retelling produces: rounded ("about 4 km" for 3.7),
 * 12-hour clock ("6:30" for 18:30), hours and minutes (75 min as 1 h 15), metres as km and km as metres.
 */
function supported(sources: string[]): Set<number> {
  const ok = new Set<number>([0, 1, 2]); // "one change", "two buses", "the second stop": not claims to check
  const add = (n: number) => Number.isFinite(n) && ok.add(Math.round(n * 100) / 100);
  for (const src of sources) {
    const s = latinDigits(src);
    for (const m of s.matchAll(/(\d{1,2}):(\d{2})/g)) {
      const h = Number(m[1]);
      add(h % 12 || 12);
    }
    for (const m of s.matchAll(/\d+(?:\.\d+)?/g)) {
      const n = Number(m[0]);
      add(n);
      add(Math.round(n));
      add(Math.floor(n));
      add(Math.ceil(n));
      add(Math.round(n * 2) / 2);
      if (n < 100 && !Number.isInteger(n)) add(Math.round(n * 1000)); // km as metres
      if (n >= 100) {
        add(n / 1000); // metres as km
        add(Math.round(n / 100) / 10);
        add(Math.round(n / 1000));
      }
      if (n >= 60 && Number.isInteger(n)) {
        add(Math.floor(n / 60)); // minutes as hours and minutes
        add(n % 60);
        add(Math.round(n / 6) / 10);
        add(Math.round(n / 30) / 2);
      }
    }
  }
  return ok;
}

/** The numbers in `answer` that none of `sources` support, as written. Empty when the answer is grounded. */
export function unbackedNumbers(answer: string, sources: string[]): string[] {
  const ok = supported(sources);
  return [...new Set(stated(answer).filter((n) => !ok.has(Math.round(n.value * 100) / 100)).map((n) => n.text))];
}
