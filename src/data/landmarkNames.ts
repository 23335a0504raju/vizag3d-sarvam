/**
 * The 14 landmarks' names in Telugu and Hindi, for plans and answers in those languages. Started from Sarvam's
 * transliteration (en-IN to te-IN / hi-IN, Dec 2026) and corrected by hand where it was wrong (it gave
 * "సింహచలమఠం" for Simhachalam and "తోళ్లకొండ" for Thotlakonda); generic words (temple, museum, beach park) are
 * translated where that is the usual local name. To be checked by a native speaker.
 */
export const LANDMARK_NAMES: Record<string, { 'te-IN': string; 'hi-IN': string }> = {
  'rk-beach': { 'te-IN': 'రామకృష్ణ బీచ్', 'hi-IN': 'रामकृष्ण बीच' },
  'ins-kursura': { 'te-IN': 'ఐఎన్ఎస్ కుర్సుర జలాంతర్గామి మ్యూజియం', 'hi-IN': 'आईएनएस कुरसुरा पनडुब्बी संग्रहालय' },
  'tu-142': { 'te-IN': 'టీయూ-142 విమాన మ్యూజియం', 'hi-IN': 'टीयू-142 विमान संग्रहालय' },
  'victory-at-sea': { 'te-IN': 'విక్టరీ ఎట్ సీ స్మారకం', 'hi-IN': 'विक्ट्री एट सी स्मारक' },
  kailasagiri: { 'te-IN': 'కైలాసగిరి', 'hi-IN': 'कैलासगिरि' },
  'tenneti-park': { 'te-IN': 'టెన్నేటి పార్క్', 'hi-IN': 'टेन्नेटी पार्क' },
  rushikonda: { 'te-IN': 'రుషికొండ బీచ్', 'hi-IN': 'ऋषिकोंडा बीच' },
  'it-sez': { 'te-IN': 'రుషికొండ ఐటీ సెజ్', 'hi-IN': 'ऋषिकोंडा आईटी सेज़' },
  'dolphins-nose': { 'te-IN': 'డాల్ఫిన్స్ నోస్ లైట్‌హౌస్', 'hi-IN': 'डॉल्फ़िन्स नोज़ लाइटहाउस' },
  'yarada-beach': { 'te-IN': 'యారాడ బీచ్', 'hi-IN': 'यारादा बीच' },
  'vizag-port': { 'te-IN': 'విశాఖపట్నం పోర్టు', 'hi-IN': 'विशाखापत्तनम बंदरगाह' },
  simhachalam: { 'te-IN': 'సింహాచలం ఆలయం', 'hi-IN': 'सिंहाचलम मंदिर' },
  thotlakonda: { 'te-IN': 'తొట్లకొండ బౌద్ధ క్షేత్రం', 'hi-IN': 'तोट्लाकोंडा बौद्ध परिसर' },
  kambalakonda: { 'te-IN': 'కంబాలకొండ వన్యప్రాణి అభయారణ్యం', 'hi-IN': 'कंबालाकोंडा वन्यजीव अभयारण्य' },
};

/** A landmark's name in the language, or undefined for English (or an unknown id). */
export function landmarkName(id: string, lang: string): string | undefined {
  return lang === 'te-IN' || lang === 'hi-IN' ? LANDMARK_NAMES[id]?.[lang] : undefined;
}
