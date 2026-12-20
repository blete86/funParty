import { loadDisplayPrefs } from './displayPrefs';

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') {
    void ctx.resume();
  }
  return ctx;
}

export function haptic(pattern: number | number[] = 14) {
  try {
    const prefs = loadDisplayPrefs();
    if (!prefs.hapticsEnabled) return;
    navigator.vibrate?.(pattern);
  } catch {
    // ignore
  }
}

function playTone(
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'triangle',
  gainPeak = 0.18,
) {
  const c = getCtx();
  if (!c) return;
  const now = c.currentTime + startOffset;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playVictorySound() {
  const prefs = loadDisplayPrefs();
  haptic([35, 45, 70]);
  if (!prefs.soundEffectsEnabled) return;
  try {
    playTone(523.25, 0.0, 0.18, 'triangle', 0.2);
    playTone(659.25, 0.11, 0.18, 'triangle', 0.2);
    playTone(783.99, 0.22, 0.22, 'triangle', 0.22);
    playTone(1046.5, 0.34, 0.65, 'triangle', 0.25);
    playTone(659.25, 0.34, 0.6, 'sine', 0.12);
    playTone(783.99, 0.34, 0.6, 'sine', 0.12);
  } catch {
    // ignore
  }
}

export function playRouletteTick(high = false) {
  const prefs = loadDisplayPrefs();
  haptic(high ? [25, 30, 40] : 10);
  if (!prefs.soundEffectsEnabled) return;
  try {
    if (high) {
      playTone(880, 0, 0.28, 'triangle', 0.22);
      playTone(1174.66, 0.08, 0.35, 'triangle', 0.22);
    } else {
      playTone(540, 0, 0.055, 'sine', 0.12);
    }
  } catch {
    // ignore
  }
}

export function playTimerBeep(kind: 'warn' | 'urgent' | 'end') {
  try {
    if (kind === 'warn') {
      haptic(18);
      playTone(660, 0, 0.12, 'sine', 0.22);
    } else if (kind === 'urgent') {
      haptic(30);
      playTone(880, 0, 0.14, 'square', 0.18);
    } else {
      haptic([80, 60, 80, 60, 140]);
      playTone(987.77, 0.0, 0.18, 'sawtooth', 0.22);
      playTone(987.77, 0.22, 0.18, 'sawtooth', 0.22);
      playTone(1318.5, 0.44, 0.48, 'sawtooth', 0.26);
    }
  } catch {
    // ignore
  }
}
