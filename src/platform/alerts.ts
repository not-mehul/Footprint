// ============================================================
// Saying what the route guide noticed, in the browser build and while
// the page is in front on the phone: a vibration pattern a walker can
// tell apart without looking, a short tone, the words spoken, and a line
// on the live screen. On Android the tracking service says the same with
// the screen off (nav/Say.kt, the same words); the page stays quiet
// there so nothing is said twice.
// ============================================================

import type { GuideEvent } from '../domain/navigation';
import { turnWords } from '../domain/navigation';
import type { AlertVoice } from '../domain/settings';
import type { Split } from '../domain/stats';
import type { Units } from '../domain/units';

/** Long-long for off the route, short-short for a turn, one long on arrival. */
const PATTERN: Record<GuideEvent['type'], number[]> = {
  joined: [80],
  'off-route': [400, 150, 400],
  'back-on-route': [80],
  turn: [120, 100, 120],
  arrived: [600],
};

/** Hz for the tone: low for trouble, higher for direction. */
const TONE: Record<GuideEvent['type'], number[]> = {
  joined: [523, 659],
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

function speak(text: string, delayMs = 0): void {
  const synth = globalThis.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
  setTimeout(() => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = navigator.language || 'en-GB';
    synth.speak(u);
  }, delayMs);
}

/** A short distance as it's said: "30 metres", "100 feet". */
export function spokenDistance(meters: number, units: Units): string {
  if (units === 'imperial') {
    const ft = Math.max(10, Math.round((meters * 3.28084) / 10) * 10);
    return `${ft} feet`;
  }
  const m = Math.max(5, Math.round(meters / 5) * 5);
  return `${m} metres`;
}

/** What the guide says out loud; the Android service says the same (nav/Say.kt). */
export function spokenGuide(e: GuideEvent, units: Units, routeName: string): string {
  switch (e.type) {
    case 'joined':
      return 'On the route';
    case 'off-route':
      return `Off the route, ${spokenDistance(e.distance, units)}`;
    case 'back-on-route':
      return 'Back on the route';
    case 'turn':
      return `${turnWords(e.turn.direction)} in ${spokenDistance(e.distance, units)}`;
    case 'arrived':
      return routeName ? `You’ve reached the end of ${routeName}` : 'You’ve reached the end of the route';
  }
}

/** "5 minutes 32", "1 hour 4 minutes": a time as it's said. */
export function spokenTime(ms: number): string {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mins = (n: number) => `${n} ${n === 1 ? 'minute' : 'minutes'}`;
  if (h) return `${h} ${h === 1 ? 'hour' : 'hours'}${m ? ` ${mins(m)}` : ''}`;
  if (m) return s ? `${mins(m)} ${s}` : mins(m);
  return `${s} seconds`;
}

/** "3 kilometres. Last kilometre 5 minutes 32." on a run; "3 kilometres, in 41 minutes." on a hike. */
export function spokenSplit(split: Split, totalMs: number, units: Units, run: boolean): string {
  const unit = units === 'imperial' ? 'mile' : 'kilometre';
  const n = split.index;
  const done = `${n} ${n === 1 ? unit : `${unit}s`}`;
  return run ? `${done}. Last ${unit} ${spokenTime(split.ms)}.` : `${done}, in ${spokenTime(totalMs)}.`;
}

export interface SayOptions {
  sound: boolean;
  voice: AlertVoice;
  haptics: boolean;
  units: Units;
  routeName: string;
}

export function sayGuideEvent(e: GuideEvent, opts: SayOptions): void {
  if (opts.haptics) navigator.vibrate?.(PATTERN[e.type]);
  if (!opts.sound) return;
  const tone = opts.voice !== 'words';
  if (tone) beep(TONE[e.type]);
  if (opts.voice !== 'tone') speak(spokenGuide(e, opts.units, opts.routeName), tone ? 500 : 0);
}

export function saySplit(text: string, opts: { sound: boolean }): void {
  if (opts.sound) speak(text);
}
