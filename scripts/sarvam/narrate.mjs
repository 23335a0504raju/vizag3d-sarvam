/**
 * Makes the landmark narration once, ahead of time, so "Listen" plays at once and costs nothing per visit:
 * for every landmark and language (Telugu, Hindi, English), Sarvam Translate turns the verified English story into
 * Telugu or Hindi, Bulbul v3 reads each piece, and ffmpeg re-encodes it to 40 kbps mono MP3 (a third of Bulbul's
 * 128 kbps, still clear for speech).
 *
 * Output: public/data/narration/<landmark>.<lang>.<n>.mp3 and index.json. Each entry records a fingerprint of the
 * story it was made from; the app uses the files only while the story is unchanged (src/services/sarvam.ts), so an
 * edited landmark falls back to live narration until this script is run again. Re-runs skip what is up to date.
 *
 *   node scripts/sarvam/narrate.mjs --ffmpeg C:/path/to/ffmpeg.exe [--only kailasagiri,rk-beach] [--langs te-IN,hi-IN]
 *
 * Needs SARVAM_API_KEY (from .env.local or the environment) and ffmpeg (PATH, --ffmpeg or FFMPEG).
 * Cost (Dec 2026 prices): about Rs 140 for all 14 landmarks in three languages.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');
const OUT = join(ROOT, 'public/data/narration');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const ffmpeg = arg('ffmpeg') || process.env.FFMPEG || 'ffmpeg';
const only = arg('only')?.split(',');
const langs = arg('langs')?.split(',') ?? ['te-IN', 'hi-IN', 'en-IN'];

const envFile = join(ROOT, '.env.local');
const key = (process.env.SARVAM_API_KEY || (existsSync(envFile) ? readFileSync(envFile, 'utf8').match(/^SARVAM_API_KEY=(.*)$/m)?.[1] : '') || '').trim();
if (!key) throw new Error('SARVAM_API_KEY is not set (.env.local or environment).');
const speaker = (process.env.SARVAM_SPEAKER || (existsSync(envFile) ? readFileSync(envFile, 'utf8').match(/^SARVAM_SPEAKER=(.*)$/m)?.[1] : '') || '').trim();

async function sarvam(path, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://api.sarvam.ai/${path}`, {
      method: 'POST',
      headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) return res.json();
    const text = await res.text();
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    throw new Error(`${path} ${res.status}: ${text.slice(0, 300)}`);
  }
}

// The app's own modules, so the text and its pieces are exactly what the browser would narrate.
const vite = await createServer({ root: ROOT, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const { LANDMARKS } = await vite.ssrLoadModule('/src/data/landmarks.ts');
const { narrationScript, chunkText, textKey } = await vite.ssrLoadModule('/src/services/sarvam.ts');
await vite.close();

mkdirSync(OUT, { recursive: true });
const indexFile = join(OUT, 'index.json');
const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : { items: {} };
index.note = 'Made by scripts/sarvam/narrate.mjs: Sarvam Translate (sarvam-translate:v1) + Bulbul v3, re-encoded to 40 kbps MP3.';
index.voice = speaker || 'Bulbul v3 default';

let chars = { translate: 0, tts: 0 };
for (const l of LANDMARKS) {
  if (only && !only.includes(l.id)) continue;
  const script = narrationScript(l);
  const fp = textKey(script);
  for (const lang of langs) {
    const done = index.items[l.id]?.[lang];
    if (done?.key === fp && done.files.every((f) => existsSync(join(OUT, f)))) {
      console.log(`  up to date  ${l.id} ${lang}`);
      continue;
    }
    const english = chunkText(script, 900);
    const parts = [];
    for (const piece of english) {
      if (lang === 'en-IN') parts.push(piece);
      else {
        chars.translate += piece.length;
        const t = await sarvam('translate', { input: piece, source_language_code: 'en-IN', target_language_code: lang, model: 'sarvam-translate:v1' });
        parts.push(t.translated_text);
      }
    }
    const files = [];
    for (const [n, text] of parts.entries()) {
      chars.tts += text.length;
      const t = await sarvam('text-to-speech', {
        text,
        language_code: lang,
        model: 'bulbul:v3',
        ...(speaker ? { speaker } : {}),
        pace: 0.95,
        speech_sample_rate: 24000,
        output_audio_codec: 'mp3',
      });
      const raw = join(OUT, `.raw-${l.id}-${lang}-${n}.mp3`);
      const file = `${l.id}.${lang}.${n}.mp3`;
      writeFileSync(raw, Buffer.from(t.audios[0], 'base64'));
      execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '40k', join(OUT, file)]);
      rmSync(raw);
      files.push(file);
    }
    (index.items[l.id] ??= {})[lang] = { key: fp, parts, files };
    writeFileSync(indexFile, JSON.stringify(index, null, 1));
    console.log(`  made        ${l.id} ${lang}: ${files.length} clip(s)`);
  }
}
console.log(`Done. Characters sent: translate ${chars.translate}, text-to-speech ${chars.tts} (about Rs ${((chars.translate * 2 + chars.tts * 3) / 1000).toFixed(0)}).`);
