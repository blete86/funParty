/**
 * Motor mejorado de Reconocimiento y Síntesis de Voz (Web Speech API + desbloqueo de canal de audio).
 *
 * Soluciona dos fallos clásicos en móviles/PWA y Chrome:
 * 1) `rec.start()` fallaba cuando se llamaba en `useEffect` (fuera del gesto táctil directo) o
 *    `onend` descartaba frases cuando el navegador emitía resultados provisionales sin marcar `isFinal` antes de cortar.
 * 2) `speechSynthesis.speak()` tardaba segundos o no sonaba hasta subir el volumen porque:
 *    - El navegador descargaba una voz en la nube por defecto en lugar de usar la voz local en español.
 *    - El canal multimedia (AudioSession / AudioContext) estaba dormido en iOS/Android o `speechSynthesis` estaba en `paused`.
 */

export interface SpeechRecognitionResultItem {
  transcript: string;
}

export interface SpeechRecognitionResultEntry extends ArrayLike<SpeechRecognitionResultItem> {
  isFinal: boolean;
}

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult: ((e: { results: ArrayLike<SpeechRecognitionResultEntry> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type Ctor = new () => SpeechRecognitionLike;

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition);
}

export function getRecognition(): SpeechRecognitionLike | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!C) return null;
  const r = new C();
  r.lang = 'es-ES';
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  return r;
}

export function translateMicError(code: string): string | null {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Permite el acceso al micrófono en el candado/ajustes del navegador.';
    case 'audio-capture':
      return 'No se detecta ningún micrófono disponible en este dispositivo.';
    case 'network':
      return 'El reconocimiento de voz del navegador necesita conexión para transcribir.';
    case 'no-speech':
      return 'No se ha detectado voz. Pulsa el micro y habla cerca del dispositivo.';
    case 'aborted':
      return null;
    default:
      return `Error de micrófono (${code}). Puedes pulsar de nuevo o escribir el comando.`;
  }
}

// ------------------------------------------------------------ Síntesis de Voz Instantánea (TTS)
let audioCtx: AudioContext | null = null;
let cachedSpanishVoice: SpeechSynthesisVoice | null = null;
let ttsKeepAliveTimer: ReturnType<typeof setInterval> | null = null;

function pickBestSpanishVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const esVoices = voices.filter((v) => /^es([-_]|$)/i.test(v.lang));
  if (!esVoices.length) return null;

  // Priorizar voces instaladas localmente (localService === true) en es-ES para latencia 0 ms
  const score = (v: SpeechSynthesisVoice) => {
    let s = 0;
    if (v.localService) s += 10;
    if (/^es[-_]ES$/i.test(v.lang)) s += 5;
    if (/monica|jorge|paulina|marisol|helena|pablo|google|microsoft|apple|siri/i.test(v.name)) s += 2;
    return s;
  };

  esVoices.sort((a, b) => score(b) - score(a));
  cachedSpanishVoice = esVoices[0];
  return cachedSpanishVoice;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  pickBestSpanishVoice();
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    pickBestSpanishVoice();
  });
}

/**
 * Despierta el canal de audio multimedia del dispositivo en el mismo instante del toque del usuario.
 * Evita que Android/iOS recorten el primer segundo o requieran tocar los botones de volumen para sonar.
 */
export function unlockAudioOutput() {
  try {
    const nav = navigator as unknown as { audioSession?: { type: string } };
    if (nav.audioSession) {
      nav.audioSession.type = 'playback';
    }
  } catch {
    // ignore
  }

  try {
    const AC =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) {
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume();
      }
      // Pulso inaudible de 15 ms para abrir el amplificador / mezclador multimedia del sistema operativo
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.015);
    }
  } catch {
    // ignore
  }

  try {
    if ('speechSynthesis' in window) {
      pickBestSpanishVoice();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    }
  } catch {
    // ignore
  }
}

export interface SpeakOptions {
  enabled?: boolean;
  rate?: number;
  volume?: number;
}

export function stopSpeaking() {
  try {
    if (ttsKeepAliveTimer) {
      clearInterval(ttsKeepAliveTimer);
      ttsKeepAliveTimer = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    }
  } catch {
    // ignore
  }
}

function splitIntoSpeechChunks(text: string, maxLen = 210): string[] {
  const sentences = text.split(/(?<=[.!?:;])\s+/);
  const chunks: string[] = [];
  let cur = '';
  for (const s of sentences) {
    const part = s.trim();
    if (!part) continue;
    if (!cur) {
      cur = part;
    } else if (cur.length + 1 + part.length <= maxLen) {
      cur += ' ' + part;
    } else {
      chunks.push(cur);
      cur = part;
    }
  }
  if (cur) chunks.push(cur);
  return chunks.length ? chunks : [text];
}

export function speak(text: string, opts: SpeakOptions = {}) {
  try {
    if (opts.enabled === false) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const clean = text
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return;

    unlockAudioOutput();

    const synth = window.speechSynthesis;
    if (ttsKeepAliveTimer) {
      clearInterval(ttsKeepAliveTimer);
      ttsKeepAliveTimer = null;
    }

    const wasBusy = synth.speaking || synth.pending;
    if (wasBusy) {
      synth.cancel();
    }
    if (synth.paused) {
      synth.resume();
    }

    const chunks = splitIntoSpeechChunks(clean);

    const launch = () => {
      const voice = cachedSpanishVoice ?? pickBestSpanishVoice();
      chunks.forEach((chunk, idx) => {
        const u = new SpeechSynthesisUtterance(chunk);
        if (voice) {
          u.voice = voice;
          u.lang = voice.lang || 'es-ES';
        } else {
          u.lang = 'es-ES';
        }
        u.volume = opts.volume ?? 1;
        u.rate = opts.rate ?? 1.04;
        u.pitch = 1;

        if (idx === 0) {
          u.onstart = () => {
            if (ttsKeepAliveTimer) clearInterval(ttsKeepAliveTimer);
            ttsKeepAliveTimer = setInterval(() => {
              if (!synth.speaking && !synth.pending) {
                if (ttsKeepAliveTimer) clearInterval(ttsKeepAliveTimer);
                ttsKeepAliveTimer = null;
              } else if (synth.paused) {
                synth.resume();
              }
            }, 3500);
          };
        }
        if (idx === chunks.length - 1) {
          u.onend = u.onerror = () => {
            if (ttsKeepAliveTimer) {
              clearInterval(ttsKeepAliveTimer);
              ttsKeepAliveTimer = null;
            }
          };
        }
        synth.speak(u);
      });
      if (synth.paused) synth.resume();
    };

    if (wasBusy) setTimeout(launch, 30);
    else launch();
  } catch {
    /* la síntesis es opcional */
  }
}

export const VOICE_EVENT = 'funparty:voice-panel';
export const emitPanel = (panel: 'summary' | 'rules') =>
  window.dispatchEvent(new CustomEvent(VOICE_EVENT, { detail: panel }));
