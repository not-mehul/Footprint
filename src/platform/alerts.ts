// ============================================================
// Saying what the route guide noticed, in the browser build and while
// the page is in front on the phone: a vibration pattern a walker can
// tell apart without looking, a short tone, and a line on the live
// screen. On Android the tracking service says the same with the screen
// off; the page stays quiet there so nothing is said twice.
// ============================================================

import type { GuideEvent } from '../domain/navigation';

/** Long-long for off the route, short-short for a turn, one long on arrival. */
const PATTERN: Record<GuideEvent['type'], number[]> = {
  'off-route': [400, 150, 400],
  'back-on-route': [80],
  turn: [120, 100, 120],
  arrived: [600],
};

/** Hz for the tone: low for trouble, higher for direction. */
const TONE: Record<GuideEvent['type'], number[]> = {
  'off-route': [392, 330],
  'back-on-route': [523],
  turn: [659, 659],
  arrived: [523, 659, 784],
};

let audio: AudioContext | null = null;

function beep(freqs: number[]): void {
  try {
    audio ??= new AudioContext();
    const t0 = audio.currentTime;
    freqs.forEach((f, i) => {
      const osc = audio!.createOscillator();
      const gain = audio!.createGain();
      osc.frequency.value = f;
      osc.type = 'sine';
      const start = t0 + i * 0.22;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
      osc.connect(gain).connect(audio!.destination);
      osc.start(start);
      osc.stop(start + 0.2);
    });
  } catch {
    // No audio: the vibration and the banner still say it.
  }
}

export function sayGuideEvent(e: GuideEvent, opts: { sound: boolean; haptics: boolean }): void {
  if (opts.haptics) navigator.vibrate?.(PATTERN[e.type]);
  if (opts.sound) beep(TONE[e.type]);
}
