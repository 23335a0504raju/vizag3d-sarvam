import type { Landmark } from '../types';
import { narration, NARRATION_LANGS, type NarrationLang } from './sarvam';

/**
 * The cinematic tour's narrator: at each landmark it plays the landmark's story (Bulbul, pre-made where possible) in
 * the language picked in the landmark panel, and the camera keeps circling until the story ends.
 */
let run = 0;
let current: HTMLAudioElement | null = null;

export const tourLang = (): NarrationLang => {
  const v = localStorage.getItem('vizag.narrationLang');
  return NARRATION_LANGS.some((l) => l.id === v) ? (v as NarrationLang) : 'te-IN';
};

export function stopTourVoice() {
  run++;
  current?.pause();
  current = null;
}

/** Plays the story; resolves when it ends, is stopped, or fails (a tour never waits on a broken download). */
export async function narrateStop(l: Landmark): Promise<void> {
  stopTourVoice();
  const mine = run;
  try {
    const n = await narration(l, tourLang());
    for (const url of n.urls) {
      if (mine !== run) return;
      const audio = new Audio(url);
      current = audio;
      await new Promise<void>((done) => {
        audio.onended = audio.onerror = audio.onpause = () => done();
        audio.play().catch(() => done());
      });
    }
  } catch {
    /* no voice: the tour carries on silently */
  } finally {
    if (mine === run) current = null;
  }
}
