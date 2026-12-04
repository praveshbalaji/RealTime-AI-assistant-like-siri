'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getSpeechRecognitionCtor,
  sttSupported,
  downsampleTo16k,
  type SpeakOptions,
  type SpeechRecognitionResultEventLike,
  type SpeechRecognitionErrorEventLike,
  type SpeechRecognitionInstance,
  loadVoices,
  speak as speakUtil,
  stopSpeaking,
  unlockAudioAndSpeech,
} from '@/lib/voice/speech';

/**
 * useVoiceRecognition — push-to-talk wrapper around Web Speech API with
 * automatic offline Whisper (/api/jarvis/stt) fallback for Electron / desktop.
 */
export function useVoiceRecognition({
  onFinal,
  onPartial,
  onStateChange,
}: {
  onFinal?: (text: string) => void;
  onPartial?: (text: string) => void;
  onStateChange?: (listening: boolean) => void;
} = {}) {
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const finalRef = useRef('');
  const offlineCleanupRef = useRef<((submit?: boolean) => void) | null>(null);
  const preferOfflineRef = useRef(false);
  const supported = sttSupported();

  const onFinalRef = useRef(onFinal);
  const onPartialRef = useRef(onPartial);
  const onStateRef = useRef(onStateChange);
  useEffect(() => {
    onFinalRef.current = onFinal;
    onPartialRef.current = onPartial;
    onStateRef.current = onStateChange;
  });

  // In Electron desktop mode, default to offline Whisper STT and pre-warm model
  useEffect(() => {
    if (typeof window !== 'undefined' && window.jarvisDesktop?.isElectron) {
      preferOfflineRef.current = true;
      void fetch('/api/jarvis/stt').catch(() => {});
    }
  }, []);

  const stop = useCallback(() => {
    if (offlineCleanupRef.current) {
      offlineCleanupRef.current(true);
      offlineCleanupRef.current = null;
    }
    const rec = recRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
    }
    setListening(false);
    onStateRef.current?.(false);
  }, []);

  const startOfflineCapture = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      const insecureMobile =
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1';
      setError(
        insecureMobile
          ? 'Phone mic needs HTTPS (or localhost). Use HTTPS or type below.'
          : 'Microphone access is unavailable.',
      );
      return;
    }

    setError(null);
    setPartial('Listening (offline voice)…');
    onPartialRef.current?.('Listening (offline voice)…');

    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let processor: ScriptProcessorNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;
    let finished = false;
    const chunks: Float32Array[] = [];
    let heardSpeech = false;
    let lastSoundAt = Date.now();

    const finish = (submit = true) => {
      if (finished) return;
      finished = true;
      offlineCleanupRef.current = null;
      if (maxTimer) clearTimeout(maxTimer);

      try {
        processor?.disconnect();
        source?.disconnect();
      } catch {
        /* ignore */
      }
      stream?.getTracks().forEach((t) => t.stop());
      const sampleRate = audioCtx?.sampleRate ?? 48000;
      void audioCtx?.close().catch(() => {});

      setListening(false);
      onStateRef.current?.(false);

      if (!submit || chunks.length === 0) {
        setPartial('');
        return;
      }

      setPartial('Transcribing voice…');
      onPartialRef.current?.('Transcribing voice…');

      const pcm16k = downsampleTo16k(chunks, sampleRate);
      void (async () => {
        const ctrl = new AbortController();
        const sttTimeout = setTimeout(() => ctrl.abort(), 6500);
        try {
          const res = await fetch('/api/jarvis/stt', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-stt-mode': 'command',
            },
            body: pcm16k.buffer as ArrayBuffer,
            signal: ctrl.signal,
          });
          const data = (await res.json()) as { text?: string; error?: string };
          const text = data.text?.trim() ?? '';
          setPartial('');
          onPartialRef.current?.('');
          if (text) {
            onPartialRef.current?.(text);
            onFinalRef.current?.(text);
          } else if (data.error) {
            setError(data.error);
          } else {
            setError('No speech detected.');
          }
        } catch (err) {
          setPartial('');
          onPartialRef.current?.('');
          setError(err instanceof Error ? err.message : 'Offline voice transcription failed.');
        } finally {
          clearTimeout(sttTimeout);
        }
      })();
    };

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      try {
        audioCtx = new AudioContext({ sampleRate: 16000 });
      } catch {
        audioCtx = new AudioContext();
      }
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      source = audioCtx.createMediaStreamSource(stream);
      processor = audioCtx.createScriptProcessor(1024, 1, 1);

      processor.onaudioprocess = (e) => {
        if (finished) return;
        const input = e.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(input));

        // High-sensitivity RMS voice activity detection
        let sum = 0;
        for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
        const rms = Math.sqrt(sum / input.length);
        const now = Date.now();
        if (rms > 0.006) {
          heardSpeech = true;
          lastSoundAt = now;
        } else if (heardSpeech && now - lastSoundAt > 680) {
          finish(true);
        }
      };

      source.connect(processor);
      processor.connect(audioCtx.destination);
      offlineCleanupRef.current = finish;
      setListening(true);
      onStateRef.current?.(true);

      // Safety cap at 7 seconds per utterance
      maxTimer = setTimeout(() => finish(true), 7000);
    } catch (err) {
      finish(false);
      const msg = err instanceof Error ? err.message : 'Microphone permission denied.';
      setError(msg);
    }
  }, []);

  const start = useCallback(() => {
    unlockAudioAndSpeech();
    if (!supported) {
      setError('Speech recognition is not supported in this browser.');
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || preferOfflineRef.current) {
      void startOfflineCapture();
      return;
    }

    setError(null);
    finalRef.current = '';
    setPartial('');

    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    let fellBackToOffline = false;

    rec.onresult = (event: SpeechRecognitionResultEventLike) => {
      let interim = '';
      let final = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) final += r[0].transcript;
        else interim += r[0].transcript;
      }
      if (interim) {
        setPartial(interim);
        onPartialRef.current?.(interim);
      }
      if (final) {
        finalRef.current += final;
        setPartial(finalRef.current);
        onPartialRef.current?.(finalRef.current);
      }
    };

    rec.onerror = (e: SpeechRecognitionErrorEventLike) => {
      if (e.error === 'network' || e.error === 'service-not-allowed') {
        preferOfflineRef.current = true;
        fellBackToOffline = true;
        setListening(false);
        void startOfflineCapture();
        return;
      }
      const message =
        e.error === 'not-allowed'
          ? 'Microphone permission denied.'
          : e.error === 'no-speech'
            ? 'No speech detected.'
            : `Recognition error: ${e.error}`;
      setError(message);
      setListening(false);
      onStateRef.current?.(false);
    };

    rec.onend = () => {
      if (fellBackToOffline) return;
      setListening(false);
      onStateRef.current?.(false);
      if (finalRef.current.trim()) {
        onFinalRef.current?.(finalRef.current.trim());
      }
    };

    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
      onStateRef.current?.(true);
    } catch {
      preferOfflineRef.current = true;
      void startOfflineCapture();
    }
  }, [supported, startOfflineCapture]);

  useEffect(() => () => stop(), [stop]);

  return useMemo(
    () => ({
      supported,
      listening,
      partial,
      error,
      start,
      stop,
    }),
    [supported, listening, partial, error, start, stop],
  );
}

/**
 * useSpeechSynthesis — TTS helper bound to the assistant preferences.
 */
export function useSpeechSynthesis() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    if (!supported) return;
    let active = true;
    loadVoices().then((v) => {
      if (active) setVoices(v);
    });
    return () => {
      active = false;
    };
  }, [supported]);

  const speak = useCallback(
    (text: string, opts: SpeakOptions = {}) => {
      if (!supported || !text) {
        opts.onEnd?.();
        return;
      }
      setSpeaking(true);
      speakUtil(text, {
        ...opts,
        onStart: () => setSpeaking(true),
        onEnd: () => {
          setSpeaking(false);
          opts.onEnd?.();
        },
        onError: (e) => {
          setSpeaking(false);
          opts.onError?.(e);
        },
      });
    },
    [supported],
  );

  const cancel = useCallback(() => {
    if (supported) stopSpeaking();
    setSpeaking(false);
  }, [supported]);

  return { supported, voices, speaking, speak, cancel };
}
