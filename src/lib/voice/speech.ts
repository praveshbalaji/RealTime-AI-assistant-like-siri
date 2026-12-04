/**
 * Browser-side Web Speech API wrappers.
 *
 * - SpeechRecognition (STT) — push-to-talk + continuous mode helpers.
 * - SpeechSynthesis (TTS) — speak() with rate/pitch/volume, cancel().
 *
 * These gracefully degrade when the APIs are unavailable (Firefox has no
 * SpeechRecognition; some Chromium builds hide SpeechSynthesis behind a
 * user gesture). Each helper exposes `supported` so callers can render
 * the right UI affordance.
 */

export interface SpeechRecognitionResultEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

export const sttSupported = (): boolean =>
  getSpeechRecognitionCtor() !== null ||
  (typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia));

export const ttsSupported = (): boolean =>
  typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Merge Float32 PCM chunks and linearly resample down to 16 kHz mono for Whisper. */
export function downsampleTo16k(chunks: Float32Array[], inputRate: number): Float32Array {
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  if (inputRate === 16000) return merged;

  // Anti-aliased box-averaging across each 16 kHz sample window to preserve consonant clarity
  const ratio = inputRate / 16000;
  const outLen = Math.max(1, Math.floor(merged.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(merged.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) {
      sum += merged[j];
    }
    out[i] = sum / (end - start);
  }
  return out;
}

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  volume?: number;
  voiceURI?: string | null;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (e: SpeechSynthesisErrorEvent) => void;
}

/** Wait for `getVoices()` to populate (Chrome loads them lazily). */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (!ttsSupported()) return resolve([]);
    const existing = window.speechSynthesis.getVoices();
    if (existing.length) return resolve(existing);
    const handler = () => {
      resolve(window.speechSynthesis.getVoices());
      window.speechSynthesis.removeEventListener('voiceschanged', handler);
    };
    window.speechSynthesis.addEventListener('voiceschanged', handler);
    // Safety timeout — some browsers never fire the event.
    setTimeout(() => resolve(window.speechSynthesis.getVoices()), 500);
  });
}

let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioCtx: AudioContext | null = null;
let activeAudioSource: AudioBufferSourceNode | null = null;
let activeAudioUrl: string | null = null;
let activeMouthRaf: number | null = null;
let speakWatchdog: ReturnType<typeof setTimeout> | null = null;
let speakGeneration = 0;

/** Broadcasts live spoken waveform amplitude (0..1) so Minnie's mouth lip-syncs to every syllable. */
export function emitMouthLevel(level: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<number>('minnie:mouth', { detail: Math.max(0, Math.min(1, level)) }));
}

/** Clean markdown/symbols so spoken replies sound natural instead of reading punctuation aloud. */
function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[`*_#>~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stopActiveAudioPlayback(): void {
  if (activeMouthRaf !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(activeMouthRaf);
    activeMouthRaf = null;
  }
  emitMouthLevel(0);
  if (activeAudioSource) {
    try {
      activeAudioSource.onended = null;
      activeAudioSource.stop();
      activeAudioSource.disconnect();
    } catch {
      /* ignore */
    }
    activeAudioSource = null;
  }
  if (activeAudioCtx) {
    try {
      void activeAudioCtx.close().catch(() => {});
    } catch {
      /* ignore */
    }
    activeAudioCtx = null;
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch {
      /* ignore */
    }
    activeAudioEl = null;
  }
  if (activeAudioUrl) {
    try {
      URL.revokeObjectURL(activeAudioUrl);
    } catch {
      /* ignore */
    }
    activeAudioUrl = null;
  }
}

/** Play WAV/MP3 audio via WebAudio with configurable child-pitch brightness, falling back to Audio tag. */
async function playGeminiWav(
  buf: ArrayBuffer,
  volume: number,
  gen: number,
  onStart: () => void,
  onDone: () => void,
  pitchRate = 1.18,
): Promise<boolean> {
  if (gen !== speakGeneration) return false;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      activeAudioCtx = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const decoded = await ctx.decodeAudioData(buf.slice(0));
      if (gen !== speakGeneration) {
        void ctx.close().catch(() => {});
        return false;
      }
      const src = ctx.createBufferSource();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      const timeDomain = new Float32Array(analyser.fftSize);
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1, volume));
      src.buffer = decoded;
      // Gentle pitch brightness so Minnie sounds like a sweet little Tamil baby girl
      src.playbackRate.value = pitchRate;
      src.connect(analyser);
      analyser.connect(gain);
      gain.connect(ctx.destination);
      activeAudioSource = src;

      const pumpMouth = () => {
        if (gen !== speakGeneration || activeAudioSource !== src) {
          emitMouthLevel(0);
          return;
        }
        analyser.getFloatTimeDomainData(timeDomain);
        let sum = 0;
        for (let i = 0; i < timeDomain.length; i++) sum += timeDomain[i] * timeDomain[i];
        const rms = Math.sqrt(sum / timeDomain.length);
        // Gate silence pauses (<0.015) cleanly so mouth closes between words
        const level = rms < 0.015 ? 0 : Math.min(1, (rms - 0.015) * 8.5);
        emitMouthLevel(level);
        activeMouthRaf = requestAnimationFrame(pumpMouth);
      };

      src.onended = () => {
        if (activeMouthRaf !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(activeMouthRaf);
          activeMouthRaf = null;
        }
        emitMouthLevel(0);
        if (activeAudioSource === src) activeAudioSource = null;
        if (activeAudioCtx === ctx) {
          activeAudioCtx = null;
          void ctx.close().catch(() => {});
        }
        onDone();
      };
      onStart();
      src.start(0);
      activeMouthRaf = requestAnimationFrame(pumpMouth);
      return true;
    }
  } catch {
    stopActiveAudioPlayback();
  }

  try {
    const blob = new Blob([buf]);
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    activeAudioUrl = url;
    activeAudioEl = audio;
    audio.volume = Math.max(0, Math.min(1, volume));
    audio.playbackRate = pitchRate;
    audio.onplaying = () => onStart();
    audio.onended = () => {
      stopActiveAudioPlayback();
      onDone();
    };
    audio.onerror = () => {
      stopActiveAudioPlayback();
      onDone();
    };
    await audio.play();
    return true;
  } catch {
    stopActiveAudioPlayback();
    return false;
  }
}

/** Split longer replies into <=160 char chunks so Chromium TTS never silently drops speech mid-sentence. */
function chunkSpeechText(text: string, maxLen = 160): string[] {
  if (text.length <= maxLen) return [text];
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (!buf) {
      buf = s;
    } else if (buf.length + 1 + s.length <= maxLen) {
      buf += ' ' + s;
    } else {
      chunks.push(buf);
      buf = s;
    }
  }
  if (buf) chunks.push(buf);
  return chunks.length > 0 ? chunks : [text];
}

/** Pick a natural Tamil/Indian or soft young female voice when no explicit voiceURI is configured. */
function pickFemaleVoice(voices: SpeechSynthesisVoice[], textHint = ''): SpeechSynthesisVoice | undefined {
  const hasTamil = /[\u0B80-\u0BFF]/.test(textHint);
  const preferredNames = [
    'pallavi',
    'tamil',
    'lekha',
    'aditi',
    'neerja',
    'heera',
    'raveena',
    'jenny',
    'aria',
    'zira',
    'sonia',
    'libby',
    'samantha',
    'google us english',
    'google uk english female',
    'female',
  ];
  const tamilVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('ta'));
  const indianVoices = voices.filter((v) => v.lang.toLowerCase().includes('-in'));
  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool =
    hasTamil && tamilVoices.length > 0
      ? tamilVoices
      : indianVoices.length > 0
        ? [...tamilVoices, ...indianVoices, ...englishVoices]
        : englishVoices.length > 0
          ? englishVoices
          : voices;
  for (const hint of preferredNames) {
    const match = pool.find((v) => v.name.toLowerCase().includes(hint));
    if (match) return match;
  }
  return pool[0];
}

export function speak(text: string, opts: SpeakOptions = {}): void {
  const spoken = cleanTextForSpeech(text);
  if (!spoken) {
    opts.onEnd?.();
    return;
  }

  const synth = ttsSupported() ? window.speechSynthesis : null;
  const gen = ++speakGeneration;
  if (speakWatchdog) {
    clearTimeout(speakWatchdog);
    speakWatchdog = null;
  }
  stopActiveAudioPlayback();
  if (synth && (synth.speaking || synth.pending)) {
    synth.cancel();
  }
  synth?.resume();

  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    if (speakWatchdog) {
      clearTimeout(speakWatchdog);
      speakWatchdog = null;
    }
    stopActiveAudioPlayback();
    activeUtterance = null;
    opts.onEnd?.();
  };

  // Watchdog guarantees assistant state never hangs in 'speaking'
  speakWatchdog = setTimeout(finish, Math.max(8500, spoken.length * 140));

  const fallbackBrowserSpeak = () => {
    if (!synth || settled || gen !== speakGeneration) {
      finish();
      return;
    }
    void loadVoices().then((allVoices) => {
      if (settled || gen !== speakGeneration) return;
      const chunks = chunkSpeechText(spoken);
      let idx = 0;

      const chosenVoice = opts.voiceURI
        ? allVoices.find((voice) => voice.voiceURI === opts.voiceURI)
        : pickFemaleVoice(allVoices, spoken);

      const speakNext = () => {
        if (settled || gen !== speakGeneration) return;
        if (idx >= chunks.length) {
          finish();
          return;
        }

        const utter = new SpeechSynthesisUtterance(chunks[idx]);
        activeUtterance = utter;
        utter.rate = opts.rate ?? 0.96;
        utter.pitch = opts.pitch ?? 1.58;
        utter.volume = opts.volume ?? 1;
        if (/[\u0B80-\u0BFF]/.test(chunks[idx])) {
          utter.lang = 'ta-IN';
        }
        if (chosenVoice) utter.voice = chosenVoice;

        utter.onstart = () => {
          if (idx === 0) opts.onStart?.();
        };
        utter.onboundary = () => {
          emitMouthLevel(0.85);
          setTimeout(() => {
            if (gen === speakGeneration) emitMouthLevel(0.05);
          }, 95);
        };
        utter.onend = () => {
          emitMouthLevel(0);
          idx += 1;
          speakNext();
        };
        utter.onerror = (e) => {
          if (settled || gen !== speakGeneration) return;
          settled = true;
          if (speakWatchdog) {
            clearTimeout(speakWatchdog);
            speakWatchdog = null;
          }
          activeUtterance = null;
          opts.onError?.(e);
        };

        synth.speak(utter);
      };

      setTimeout(speakNext, 25);
    });
  };

  // Primary: /api/jarvis/tts (Gemini Tamil baby girl -> Google Tamil girl MP3 -> Windows SAPI WAV)
  void fetch('/api/jarvis/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: spoken, voiceName: 'Leda' }),
  })
    .then(async (res) => {
      if (!res.ok || settled || gen !== speakGeneration) return false;
      const pitchHeader = Number(res.headers.get('X-Minnie-Pitch-Rate') || '1.18');
      const pitchRate = Number.isFinite(pitchHeader) && pitchHeader > 0.8 && pitchHeader < 1.6 ? pitchHeader : 1.18;
      const buf = await res.arrayBuffer();
      if (!buf || buf.byteLength < 128) return false;
      return playGeminiWav(
        buf,
        opts.volume ?? 1,
        gen,
        () => opts.onStart?.(),
        finish,
        pitchRate,
      );
    })
    .then((played) => {
      if (!played && !settled && gen === speakGeneration) {
        fallbackBrowserSpeak();
      }
    })
    .catch(() => {
      if (!settled && gen === speakGeneration) {
        fallbackBrowserSpeak();
      }
    });
}

export function stopSpeaking(): void {
  speakGeneration += 1;
  if (speakWatchdog) {
    clearTimeout(speakWatchdog);
    speakWatchdog = null;
  }
  stopActiveAudioPlayback();
  activeUtterance = null;
  if (ttsSupported()) window.speechSynthesis.cancel();
}

/**
 * Unlocks Web Speech synthesis & WebAudio playback inside a user tap/click.
 * Essential on iOS Safari and Android Chrome so async TTS replies after network calls play aloud.
 */
export function unlockAudioAndSpeech(): void {
  if (typeof window === 'undefined') return;
  try {
    if (ttsSupported()) {
      const synth = window.speechSynthesis;
      synth.resume();
      const primer = new SpeechSynthesisUtterance(' ');
      primer.volume = 0;
      primer.rate = 2;
      synth.speak(primer);
      void loadVoices();
    }
  } catch {
    /* ignore */
  }
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().then(() => ctx.close().catch(() => {})).catch(() => {});
      } else {
        void ctx.close().catch(() => {});
      }
    }
  } catch {
    /* ignore */
  }
}
