/**
 * Proxy for Sarvam AI as a Vercel Function, also run by the Vite dev server (see vite.config.ts). It keeps the Sarvam
 * key off the browser and forwards only the three calls Vizag 3D makes:
 *
 *   POST /api/sarvam/tts        JSON { text, lang, fast? }   -> audio/mpeg   (Bulbul v3; fast: v4 Flash)
 *   GET  /api/sarvam?path=say&text=…&lang=te-IN  -> audio/mpeg, streamed (Bulbul v4 Flash: the guide's replies;
 *                               the first sound arrives in ~0.3 s, not after the whole clip; an <audio src> plays it)
 *   POST /api/sarvam/translate  JSON { text, to }            -> { text }     (Sarvam Translate, from English)
 *   POST /api/sarvam/stt        raw audio body (webm/mp4/…)  -> { transcript, english, language }
 *                               ?keyterms=["Simhachalam",…]     (Saaras speech-to-text: as spoken, and in English;
 *                               &only=transcribe: as spoken only, one Saaras call instead of two)
 *   POST /api/sarvam/chat       JSON { messages, tools }     -> { message, usage }
 *   POST /api/sarvam/translit   JSON { text }                -> { text, language } (Indic script -> Roman, for search)
 *                               (Sarvam 105B chat with tool calling: the "Ask Vizag" guide; the app runs the tools)
 *
 * vercel.json rewrites /api/sarvam/<path> to /api/sarvam?path=<path>.
 *
 * Environment (server-side only, no VITE_ prefix):
 *   SARVAM_API_KEY      from https://dashboard.sarvam.ai (required)
 *   SARVAM_SPEAKER      optional Bulbul v3 voice, e.g. kavya, shubh (default: Sarvam's default voice)
 *   SARVAM_SPEAKER_V4   optional Bulbul v4 Flash voice for the guide's replies, for every language (default: a
 *                       conversational voice per language, V4_VOICES below)
 *   ALLOWED_ORIGIN      optional, e.g. https://vizag-city.vercel.app (default: same host only)
 *   SARVAM_DAILY_LIMIT_TTS / _TRANSLATE / _STT / _CHAT   optional caps per instance (default 400 / 400 / 300 / 1500)
 *
 * The caps are counted per function instance, so they are approximate: a courtesy that stops a bug or a busy demo
 * from spending the whole credit, not a billing guarantee.
 */
const UPSTREAM = 'https://api.sarvam.ai';
const LANGS = new Set(['te-IN', 'hi-IN', 'en-IN', 'ta-IN', 'kn-IN', 'ml-IN', 'bn-IN', 'mr-IN', 'gu-IN', 'od-IN', 'pa-IN']);
const MAX_TTS_CHARS = 2500; // Bulbul's own limit per request
const MAX_TRANSLATE_CHARS = 2000; // sarvam-translate:v1's limit
const MAX_AUDIO_BYTES = 2_000_000; // ~30 s of browser opus is well under 1 MB; Saaras REST takes 30 s at most
const DEFAULT_LIMITS = { tts: 400, translate: 400, stt: 300, chat: 1500, translit: 3000 };
const used = { day: '', tts: 0, translate: 0, stt: 0, chat: 0, translit: 0 };
// The guide's model: no reasoning pass, so it answers in well under a second (measured 126 ms for a tool call).
const CHAT_MODEL = 'sarvam-105b-conversations';
const MAX_CHAT_BYTES = 64_000;
const ROLES = new Set(['system', 'user', 'assistant', 'tool']);

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function originAllowed(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const allowed = (process.env.ALLOWED_ORIGIN || '').trim();
  if (allowed) return origin === allowed;
  return new URL(origin).host === new URL(request.url).host;
}

function spend(kind) {
  const day = new Date().toISOString().slice(0, 10);
  if (used.day !== day) Object.assign(used, { day, tts: 0, translate: 0, stt: 0, chat: 0, translit: 0 });
  const limit = Number(process.env[`SARVAM_DAILY_LIMIT_${kind.toUpperCase()}`]) || DEFAULT_LIMITS[kind];
  if (used[kind] >= limit) return false;
  used[kind] += 1;
  return true;
}

/** Sarvam's error body is { error: { code, message } }; pass its message on, never the key. */
async function upstreamError(res, what) {
  let message = `${what} failed (${res.status}).`;
  try {
    const body = await res.json();
    if (body?.error?.message) message = `${what}: ${body.error.message}`;
  } catch {
    /* not JSON */
  }
  return json(res.status === 429 ? 429 : 502, { error: message });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function tts(request, key) {
  const body = await readJson(request);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  const lang = body?.lang;
  if (!text || text.length > MAX_TTS_CHARS) return json(400, { error: `Text must be 1-${MAX_TTS_CHARS} characters.` });
  if (!LANGS.has(lang)) return json(400, { error: 'Unsupported language.' });
  if (!spend('tts')) return json(429, { error: 'Daily narration cap of this server reached.' });

  // fast: the guide's spoken replies on Bulbul v4 Flash (measured 1.7-2.3 s against v3's 3.4-4.8 s for a 212-character
  // Telugu reply, and Rs 20 against Rs 30 per 10,000 characters). Narration stays on v3, the voice it was made in.
  const fast = body?.fast === true;
  const synth = (model) => {
    const v3Speaker = (process.env.SARVAM_SPEAKER || '').trim();
    const voice = model === 'bulbul:v3' ? (v3Speaker ? { speaker: v3Speaker } : {}) : v4Voice(lang);
    return fetch(`${UPSTREAM}/text-to-speech`, {
      method: 'POST',
      headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        language_code: lang,
        model,
        ...voice,
        pace: 0.95,
        speech_sample_rate: 24000,
        output_audio_codec: 'mp3',
      }),
    });
  };
  let res = await synth(fast ? 'bulbul:v4-flash' : 'bulbul:v3');
  // If v4 Flash refuses (a speaker it lacks, an outage), the reply is still spoken, in v3.
  if (fast && !res.ok && res.status !== 429) res = await synth('bulbul:v3');
  if (!res.ok) return upstreamError(res, 'Text-to-speech');
  const data = await res.json();
  const audio = data?.audios?.[0];
  if (!audio) return json(502, { error: 'Text-to-speech returned no audio.' });
  return new Response(Buffer.from(audio, 'base64'), { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
}

const MAX_SAY_CHARS = 900;

// The guide's v4 Flash voice per language: male voices (the user's choice over the female conversational personas
// Kavitha, Kavya and Roopa). Sarvam gives no gender; measured median pitch of a sample: charan 120 Hz, rahul 141 Hz,
// shubh 102 Hz, against 255-270 Hz for the female ones. Languages not listed keep Sarvam's default (shubh_enhi_ads).
const V4_VOICES = { 'te-IN': 'charan_te_companion', 'hi-IN': 'rahul_hi_conversational', 'en-IN': 'shubh_en_narration' };
// Temperature below Sarvam's 0.6: steadier, less sing-song delivery.
const V4_TEMPERATURE = 0.5;
function v4Voice(lang) {
  const speaker = (process.env.SARVAM_SPEAKER_V4 || '').trim() || V4_VOICES[lang];
  return { ...(speaker ? { speaker } : {}), temperature: V4_TEMPERATURE };
}

/**
 * The guide's reply as a stream. It is a GET so that an <audio> element can take it as its src and play while it
 * downloads, in every browser (iPhone Safari has no MediaSource for a POST body). Measured straight to Sarvam, a
 * 212-character Telugu reply: first audio after 0.26-0.47 s, all of it after 1.6-1.9 s.
 */
async function say(request, key, url) {
  // Media requests carry no Origin header; Sec-Fetch-Site still tells another site's page from ours.
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return json(403, { error: 'Origin not allowed.' });
  const text = (url.searchParams.get('text') || '').trim();
  const lang = url.searchParams.get('lang');
  if (!text || text.length > MAX_SAY_CHARS) return json(400, { error: `Text must be 1-${MAX_SAY_CHARS} characters.` });
  if (!LANGS.has(lang)) return json(400, { error: 'Unsupported language.' });
  if (!spend('tts')) return json(429, { error: 'Daily narration cap of this server reached.' });
  const res = await fetch(`${UPSTREAM}/text-to-speech/stream`, {
    method: 'POST',
    headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      language_code: lang,
      model: 'bulbul:v4-flash',
      ...v4Voice(lang),
      pace: 0.95,
      speech_sample_rate: 24000,
      output_audio_codec: 'mp3',
      output_audio_bitrate: '64k',
    }),
  });
  if (!res.ok || !res.body) return upstreamError(res, 'Text-to-speech');
  return new Response(res.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
}

async function translate(request, key) {
  const body = await readJson(request);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  const to = body?.to;
  if (!text || text.length > MAX_TRANSLATE_CHARS) return json(400, { error: `Text must be 1-${MAX_TRANSLATE_CHARS} characters.` });
  if (!LANGS.has(to) || to === 'en-IN') return json(400, { error: 'Unsupported target language.' });
  if (!spend('translate')) return json(429, { error: 'Daily translation cap of this server reached.' });

  const res = await fetch(`${UPSTREAM}/translate`, {
    method: 'POST',
    headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: text, source_language_code: 'en-IN', target_language_code: to, model: 'sarvam-translate:v1' }),
  });
  if (!res.ok) return upstreamError(res, 'Translation');
  const data = await res.json();
  return json(200, { text: data?.translated_text ?? '' });
}

/** Keyterms bias Saaras towards local names ("Simhachalam", "Rushikonda"); at most 50, 64 characters each. */
function parseKeyterms(raw) {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((t) => typeof t === 'string' && t.trim() && t.length <= 64).slice(0, 50);
  } catch {
    return [];
  }
}

async function saaras(key, audio, type, mode, keyterms) {
  const call = async (withTerms) => {
    const form = new FormData();
    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : type.includes('wav') ? 'wav' : 'webm';
    form.append('file', new Blob([audio], { type }), `speech.${ext}`);
    form.append('model', 'saaras:v4');
    form.append('mode', mode);
    form.append('language_code', 'unknown');
    if (withTerms && keyterms.length) form.append('keyterms', JSON.stringify(keyterms));
    return fetch(`${UPSTREAM}/speech-to-text`, { method: 'POST', headers: { 'api-subscription-key': key }, body: form });
  };
  let res = await call(true);
  // If a mode does not take keyterms, ask again without them rather than fail the search.
  if (res.status === 400 && keyterms.length) res = await call(false);
  return res;
}

async function stt(request, key, url) {
  const type = (request.headers.get('content-type') || '').split(';')[0].trim();
  if (!type.startsWith('audio/') && type !== 'video/webm') return json(415, { error: 'Send the recording as an audio/* body.' });
  const audio = await request.arrayBuffer();
  if (!audio.byteLength) return json(400, { error: 'Empty recording.' });
  if (audio.byteLength > MAX_AUDIO_BYTES) return json(413, { error: 'Recording too long.' });
  if (!spend('stt')) return json(429, { error: 'Daily voice search cap of this server reached.' });

  const keyterms = parseKeyterms(url.searchParams.get('keyterms'));
  // ?only=transcribe: the words as spoken and nothing else (the guide's model reads Telugu and Hindi itself, so an
  // English pass would be paid for and thrown away).
  if (url.searchParams.get('only') === 'transcribe') {
    const spoken = await saaras(key, audio, type, 'transcribe', keyterms);
    if (!spoken.ok) return upstreamError(spoken, 'Speech-to-text');
    const native = await spoken.json();
    return json(200, { transcript: native?.transcript ?? '', english: '', language: native?.language_code ?? null });
  }
  // Two passes at once: the words as spoken (shown back to the user) and an English version (what the map searches).
  const [spoken, english] = await Promise.all([
    saaras(key, audio, type, 'transcribe', keyterms),
    saaras(key, audio, type, 'translate', keyterms),
  ]);
  if (!english.ok) return upstreamError(english, 'Speech-to-text');
  const en = await english.json();
  const native = spoken.ok ? await spoken.json() : null;
  return json(200, {
    transcript: native?.transcript ?? en?.transcript ?? '',
    english: en?.transcript ?? '',
    language: native?.language_code ?? en?.language_code ?? null,
  });
}

/**
 * One turn of the guide. The model, token cap and temperature are fixed here; the app sends the conversation and its
 * tool list (function names and JSON schemas), runs any tool the model asks for itself, and calls again with the result.
 */
async function chat(request, key) {
  const raw = await request.text();
  if (raw.length > MAX_CHAT_BYTES) return json(413, { error: 'Conversation too long; start a new one.' });
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: 'Invalid JSON.' });
  }
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const tools = Array.isArray(body?.tools) ? body.tools : [];
  if (!messages.length || messages.length > 60 || tools.length > 12) return json(400, { error: 'Bad conversation.' });
  if (!messages.every((m) => m && ROLES.has(m.role))) return json(400, { error: 'Bad message role.' });
  if (!tools.every((t) => t?.type === 'function' && typeof t.function?.name === 'string')) return json(400, { error: 'Bad tool.' });
  if (!spend('chat')) return json(429, { error: 'Daily guide cap of this server reached.' });

  const res = await fetch(`${UPSTREAM}/v2/chat/completions`, {
    method: 'POST',
    headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: CHAT_MODEL,
      messages,
      // 'required' on a question's first round: the guide must look things up, not answer from memory.
      ...(tools.length ? { tools, tool_choice: body.tool_choice === 'required' ? 'required' : 'auto' } : {}),
      // 700 for a spoken answer; the trip planner asks for up to 2000 (a multi-day plan as JSON).
      max_tokens: Math.min(2000, Math.max(64, Number(body.max_tokens) || 700)),
      temperature: 0.3,
    }),
  });
  if (!res.ok) return upstreamError(res, 'Guide');
  const data = await res.json();
  const message = data?.choices?.[0]?.message;
  if (!message) return json(502, { error: 'Guide returned no answer.' });
  return json(200, { message: { role: 'assistant', content: message.content ?? null, tool_calls: message.tool_calls ?? undefined }, finish: data.choices[0].finish_reason, usage: data.usage ?? null });
}

/** "సింహాచలం" -> "Simhachalam": search terms typed in an Indic script, spelled in Roman letters for the place index. */
async function translit(request, key) {
  const body = await readJson(request);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > 120) return json(400, { error: 'Text must be 1-120 characters.' });
  if (!spend('translit')) return json(429, { error: 'Daily transliteration cap of this server reached.' });
  const res = await fetch(`${UPSTREAM}/transliterate`, {
    method: 'POST',
    headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: text, source_language_code: 'auto', target_language_code: 'en-IN' }),
  });
  if (!res.ok) return upstreamError(res, 'Transliteration');
  const data = await res.json();
  return json(200, { text: data?.transliterated_text ?? '', language: data?.source_language_code ?? null });
}

async function handle(request) {
  const key = (process.env.SARVAM_API_KEY || '').trim();
  if (!key) return json(503, { error: 'Voice features are not configured on this server (SARVAM_API_KEY is missing).' });
  if (!originAllowed(request)) return json(403, { error: 'Origin not allowed.' });

  const url = new URL(request.url);
  // Vercel passes the sub-path as ?path= (see vercel.json); the Vite dev server passes the real path.
  const path = (url.searchParams.get('path') || url.pathname.replace(/^\/api\/sarvam\/?/, '')).replace(/^\/+|\/+$/g, '');
  if (request.method === 'GET' && path === 'say') {
    try {
      return await say(request, key, url);
    } catch (e) {
      return json(502, { error: `Sarvam unreachable: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  if (request.method !== 'POST') return json(405, { error: 'POST only.' });
  try {
    if (path === 'tts') return await tts(request, key);
    if (path === 'translate') return await translate(request, key);
    if (path === 'stt') return await stt(request, key, url);
    if (path === 'chat') return await chat(request, key);
    if (path === 'translit') return await translit(request, key);
    return json(404, { error: 'Not an allowed Sarvam call.' });
  } catch (e) {
    return json(502, { error: `Sarvam unreachable: ${e instanceof Error ? e.message : String(e)}` });
  }
}

export const POST = handle;
export const GET = handle;
