'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mic,
  MicOff,
  Maximize2,
  Send,
  Sparkles,
  Volume2,
  X,
  Ear,
  GripHorizontal,
  Minus,
  KeyRound,
  Check,
  FileCode2,
} from 'lucide-react';
import { MinniePetSprite } from '@/components/assistant/MinniePetSprite';
import { playPugSound } from '@/lib/voice/pug-sounds';
import {
  evaluateBreakOrReminder,
  loadCompanionTracker,
  saveCompanionTracker,
  tryParseCompanionScheduleCommand,
  type CompanionBubble,
  type PugAnimation,
} from '@/lib/minnie-companion';
import { useAssistantStore } from '@/store/assistant-store';
import { useStreamingChat } from '@/modules/assistant/hooks/useStreamingChat';
import { useVoiceRecognition } from '@/modules/assistant/hooks/useVoice';
import {
  getSpeechRecognitionCtor,
  sttSupported,
  downsampleTo16k,
  type SpeechRecognitionInstance,
} from '@/lib/voice/speech';

function playSiriChime() {
  try {
    const ctx = new AudioContext();
    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur);
    };
    playTone(587.33, 0, 0.14);
    playTone(880, 0.09, 0.18);
    setTimeout(() => void ctx.close().catch(() => {}), 500);
  } catch {
    /* audio context blocked */
  }
}

// Matches "Hi Minnie" / "Hey Minnie" / "Minnie" plus common phonetic variants (without false "me" triggers)
const WAKE_REGEX =
  /^(?:[^a-z0-9]*(?:uh|um|oh|ah|well)[,.\s]+)?(?:(?:hey|hi|hello|ok|okay|a|eh)[,.\s]+)?(?:minnie|minni|mini|minny|mimi|miney|meenie|meeny|manny|minne|jarvis|jarvus|jarvish)\b[,:\s.!?]*(.*)$/i;
const WAKE_WORD_PHONETIC =
  /^(?:[^a-z0-9]*(?:uh|um|oh|ah|well)[,.\s]+)?(?:hey|hi|hello|ok|okay)[,.\s]+(?:meaning|many|penny|vinny|winnie|benny|ginny|minnie's|money)\b[,:\s.!?]*(.*)$/i;
const GOODBYE_REGEX =
  /^(?:thank\s*you(?:\s+(?:so\s+much|very\s+much|minnie))?|thanks(?:\s+minnie)?|ok(?:ay)?\s+thank\s*you|bye(?:\s+minnie)?|goodbye|that'?s\s+all|stop\s+listening|done)\b[.!?\s]*$/i;

function stripRepeatedWakePrefix(text: string): string {
  let current = text.trim();
  for (let i = 0; i < 4; i++) {
    const m = current.match(WAKE_REGEX) ?? current.match(WAKE_WORD_PHONETIC);
    if (!m) break;
    current = (m[1] ?? '').trim();
  }
  return current;
}

/**
 * /overlay — Always-on-top Siri-style floating Windows Bot ("Minnie").
 *
 * - Non-overlapping single-line header layout.
 * - High-sensitivity always-on "Hey Minnie" wake-word listener using a single
 *   persistent hot microphone stream.
 */
export default function OverlayBotPage() {
  const state = useAssistantStore((s) => s.state);
  const setState = useAssistantStore((s) => s.setState);
  const messages = useAssistantStore((s) => s.messages);
  const streamingText = useAssistantStore((s) => s.streamingText);
  const preferences = useAssistantStore((s) => s.preferences);
  const setPreferences = useAssistantStore((s) => s.setPreferences);
  const { send, cancel, tts } = useStreamingChat();

  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [wakeWordEnabled, setWakeWordEnabled] = useState(true);
  const [muted, setMuted] = useState(!preferences.voice.autoSpeak);
  const [awaitingCommand, setAwaitingCommand] = useState(false);
  const [googleAiReady, setGoogleAiReady] = useState(false);
  const [googleAiOpen, setGoogleAiOpen] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiKeyStatus, setApiKeyStatus] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState(false);
  const [cloudBubble, setCloudBubble] = useState<CompanionBubble | null>(null);
  const [petAnim, setPetAnim] = useState<PugAnimation>('idle');

  const wakeRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const googleAiReadyRef = useRef(false);
  googleAiReadyRef.current = googleAiReady;

  const stateRef = useRef(state);
  stateRef.current = state;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const sendRef = useRef(send);
  sendRef.current = send;
  const setStateRef = useRef(setState);
  setStateRef.current = setState;
  const ttsRef = useRef(tts);
  ttsRef.current = tts;
  const awaitingUntilRef = useRef(0);
  const inConversationRef = useRef(false);
  const cooldownUntilRef = useRef(0);
  const prevStateRef = useRef(state);

  const dragState = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';
    window.jarvisDesktop?.setIgnoreMouseEvents(true, true);
    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, []);

  // Cooldown after Minnie finishes speaking + stay in continuous conversation until "Thank you"
  useEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = state;
    if (prev === 'speaking' || (prev === 'thinking' && state === 'idle')) {
      cooldownUntilRef.current = Date.now() + 900;
      if (state === 'idle' && inConversationRef.current) {
        const timer = setTimeout(() => {
          if (inConversationRef.current && stateRef.current === 'idle') {
            awaitingUntilRef.current = Date.now() + 120000;
            setAwaitingCommand(true);
            setStateRef.current('listening');
            setPetAnim('tail_wag');
            setLiveTranscript('Listening…');
            setCloudBubble({ cloud_text: 'Listening…', animation: 'tail_wag', sound: 'none' });
          }
        }, 920);
        return () => clearTimeout(timer);
      }
    }
  }, [state]);

  const stt = useVoiceRecognition({
    onPartial: (t) => setLiveTranscript(t),
    onFinal: (t) => {
      setLiveTranscript(t);
      setStateRef.current('thinking');
      void sendRef.current(t, { voice: !mutedRef.current });
    },
    onStateChange: (listening) => {
      setStateRef.current(listening ? 'listening' : 'idle');
      if (!listening) {
        setLiveTranscript((prev) => (prev === 'Transcribing voice...' ? '' : prev));
      }
    },
  });

  const startListeningRef = useRef<() => void>(() => {});
  const startListening = useCallback(() => {
    if (!stt.supported) {
      setExpanded(true);
      return;
    }
    if (stt.listening) {
      stt.stop();
      setPetAnim('idle');
      return;
    }
    inConversationRef.current = true;
    window.jarvisDesktop?.showOverlay?.();
    tts.cancel();
    playSiriChime();
    setLiveTranscript('');
    setPetAnim('wave');
    setCloudBubble({ cloud_text: 'Hi PB! Listening…', animation: 'wave', sound: 'none' });
    setTimeout(() => {
      setPetAnim((prev) => (prev === 'wave' ? 'tail_wag' : prev));
    }, 1800);
    stt.start();
  }, [stt, tts]);
  startListeningRef.current = startListening;

  useEffect(() => {
    if (expanded) {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [expanded]);

  useEffect(() => {
    const off = window.jarvisDesktop?.onActivateVoice?.(() => {
      startListeningRef.current();
    });
    return () => {
      off?.();
    };
  }, []);

  useEffect(() => {
    void fetch('/api/jarvis/google-ai')
      .then((r) => r.json())
      .then((d: { configured?: boolean }) => setGoogleAiReady(Boolean(d.configured)))
      .catch(() => {});
  }, []);

  // Continuous screen-time / reminder tracker runs quietly and only alerts for user-set breaks/reminders
  useEffect(() => {
    const interval = setInterval(() => {
      const current = loadCompanionTracker();
      if (current.reminders.length === 0 && current.breakIntervalMin <= 0) return;
      const ticked = {
        ...current,
        continuousSeconds: current.continuousSeconds + 30,
      };
      const { alert, nextState } = evaluateBreakOrReminder(ticked);
      saveCompanionTracker(nextState);
      if (alert) {
        setCloudBubble(alert);
        setPetAnim(alert.animation);
        if (!mutedRef.current) {
          playPugSound(alert.sound);
          if (ttsRef.current.supported) {
            ttsRef.current.speak(alert.cloud_text.replace(/\*[^*]+\*/g, '').trim());
          }
        }
      }
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const dispatchCommand = useCallback(
    (cmdText: string, voiceMode: boolean) => {
      const sched = tryParseCompanionScheduleCommand(cmdText);
      if (sched.handled && sched.bubble) {
        if (sched.updater) {
          saveCompanionTracker(sched.updater(loadCompanionTracker()));
        }
        setCloudBubble(sched.bubble);
        setPetAnim(sched.bubble.animation);
        if (voiceMode) {
          playPugSound(sched.bubble.sound);
          ttsRef.current.speak(sched.bubble.cloud_text);
        }
        setStateRef.current('idle');
        return;
      }
      void sendRef.current(cmdText, { voice: voiceMode });
    },
    [],
  );

  const handleBubbleAction = (label: string) => {
    const current = loadCompanionTracker();
    if (label === 'Take Break') {
      saveCompanionTracker({ ...current, continuousSeconds: 0, escalationCount: 0, snoozeUntil: 0 });
      setCloudBubble({ cloud_text: 'Good human! Enjoy your 5-minute stretch, PB.', animation: 'sit', sound: 'snort' });
      setPetAnim('sit');
      setTimeout(() => { setCloudBubble(null); setPetAnim('idle'); }, 4500);
      return;
    }
    if (label === 'Snooze 10m') {
      saveCompanionTracker({ ...current, snoozeUntil: Date.now() + 10 * 60 * 1000 });
      setCloudBubble({ cloud_text: 'Okay PB, snoozed for 10 minutes. Keep an eye on the clock!', animation: 'tilt_head', sound: 'snort' });
      setPetAnim('tilt_head');
      setTimeout(() => { setCloudBubble(null); setPetAnim('idle'); }, 3500);
      return;
    }
    if (label === 'Break 45m' || label === 'Break 30m') {
      const mins = label.includes('30') ? 30 : 45;
      saveCompanionTracker({ ...current, breakIntervalMin: mins, escalationCount: 0 });
      setCloudBubble({ cloud_text: `Break timer set to every ${mins} minutes, PB!`, animation: 'sit', sound: 'soft_woof' });
      setPetAnim('sit');
      setTimeout(() => { setCloudBubble(null); setPetAnim('idle'); }, 3500);
      return;
    }
    setCloudBubble(null);
    setPetAnim('idle');
  };

  const handleSaveGoogleKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = apiKeyInput.trim();
    if (!key || savingKey) return;
    setSavingKey(true);
    setApiKeyStatus('Connecting Google AI...');
    try {
      const res = await fetch('/api/jarvis/google-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: key }),
      });
      const data = (await res.json()) as { ok?: boolean; model?: string; error?: string };
      if (res.ok && data.ok) {
        setGoogleAiReady(true);
        setApiKeyInput('');
        setApiKeyStatus(`Connected (${data.model ?? 'gemini-2.5-flash'})`);
        setTimeout(() => {
          setGoogleAiOpen(false);
          setApiKeyStatus(null);
        }, 1200);
      } else {
        setApiKeyStatus(data.error ?? 'Failed to verify key.');
      }
    } catch {
      setApiKeyStatus('Network error verifying key.');
    } finally {
      setSavingKey(false);
    }
  };

  // Persistent, high-sensitivity "Hey Minnie" wake-word & instant command loop
  useEffect(() => {
    if (!wakeWordEnabled || !sttSupported() || stt.listening) {
      if (wakeRecRef.current) {
        try {
          wakeRecRef.current.stop();
        } catch {
          /* ignore */
        }
        wakeRecRef.current = null;
      }
      return;
    }

    const isElectron = typeof window !== 'undefined' && Boolean(window.jarvisDesktop?.isElectron);
    const Ctor = getSpeechRecognitionCtor();

    if (!Ctor || isElectron) {
      if (!navigator.mediaDevices?.getUserMedia) return;
      let cancelled = false;
      let stream: MediaStream | null = null;
      let audioCtx: AudioContext | null = null;
      let processor: ScriptProcessorNode | null = null;
      let source: MediaStreamAudioSourceNode | null = null;
      let recording = false;
      let chunks: Float32Array[] = [];
      let capturedSamples = 0;
      let preRoll: Float32Array[] = [];
      let lastSoundAt = 0;
      let busy = false;
      let noiseFloor = 0.003;
      let speechFrames = 0;
      let awaitTimer: ReturnType<typeof setTimeout> | null = null;
      const pendingQueue: Array<{ segments: Float32Array[]; rate: number }> = [];

      const scheduleAwaitTimeout = (ms: number) => {
        awaitingUntilRef.current = Date.now() + ms;
        if (awaitTimer) clearTimeout(awaitTimer);
        awaitTimer = setTimeout(() => {
          if (Date.now() >= awaitingUntilRef.current - 50) {
            awaitingUntilRef.current = 0;
            setAwaitingCommand(false);
            setLiveTranscript('');
            if (stateRef.current === 'listening') setStateRef.current('idle');
          }
        }, ms + 100);
      };

      const enterAwaitCommand = () => {
        pendingQueue.length = 0;
        cooldownUntilRef.current = Date.now() + 350;
        inConversationRef.current = true;
        window.jarvisDesktop?.showOverlay?.();
        setAwaitingCommand(true);
        setPetAnim('wave');
        setCloudBubble({ cloud_text: 'Hi PB! Listening…', animation: 'wave', sound: 'none' });
        setLiveTranscript('Listening…');
        setTimeout(() => {
          setPetAnim((prev) => (prev === 'wave' ? 'tail_wag' : prev));
        }, 1800);
        scheduleAwaitTimeout(120000);
        if (!mutedRef.current && ttsRef.current.supported) {
          setStateRef.current('speaking');
          ttsRef.current.speak('Yes PB, listening!', {
            onEnd: () => {
              cooldownUntilRef.current = Date.now() + 900;
              setStateRef.current('listening');
              setPetAnim('tail_wag');
            },
          });
        } else {
          playSiriChime();
          setStateRef.current('listening');
        }
      };

      const endConversation = () => {
        inConversationRef.current = false;
        awaitingUntilRef.current = 0;
        if (awaitTimer) clearTimeout(awaitTimer);
        pendingQueue.length = 0;
        setAwaitingCommand(false);
        setLiveTranscript('');
        setExpanded(false);
        setPetAnim('wave');
        setCloudBubble({ cloud_text: "Anytime, PB! Say 'Minnie' whenever you need me.", animation: 'wave', sound: 'none' });
        setTimeout(() => {
          setCloudBubble(null);
          setPetAnim('idle');
        }, 3000);
        if (!mutedRef.current && ttsRef.current.supported) {
          setStateRef.current('speaking');
          ttsRef.current.speak("Anytime, PB!", {
            onEnd: () => setStateRef.current('idle'),
          });
        } else {
          setStateRef.current('idle');
        }
      };

      const dispatchTranscript = (transcript: string) => {
        const clean = transcript.trim();
        if (!clean) return;

        // Ignore Minnie's own spoken echo or single ambient noise syllable ("pb")
        if (
          /^(?:hi pb|yes pb|anytime pb|you're welcome pb|i'm listening|listening|yes pb listening)\b[.!?\s]*(?:i'm listening|listening)?[.!?\s]*$/i.test(clean) ||
          /^(?:pb|p\.b\.|hi|ok|uh|um|hm+|mm+|ah|oh)[.!?\s]*$/i.test(clean)
        ) {
          return;
        }

        const isAwaiting = inConversationRef.current || Date.now() < awaitingUntilRef.current;

        // Exit continuous conversation cleanly when PB says "Thank you" / "Bye" / "Done"
        if (isAwaiting && GOODBYE_REGEX.test(clean)) {
          endConversation();
          return;
        }

        const wakeMatch = clean.match(WAKE_REGEX) ?? clean.match(WAKE_WORD_PHONETIC);

        if (wakeMatch) {
          const cmd = stripRepeatedWakePrefix(clean);
          inConversationRef.current = true;
          window.jarvisDesktop?.showOverlay?.();
          if (cmd && cmd.length >= 2) {
            if (GOODBYE_REGEX.test(cmd)) {
              endConversation();
              return;
            }
            awaitingUntilRef.current = 0;
            if (awaitTimer) clearTimeout(awaitTimer);
            pendingQueue.length = 0;
            setAwaitingCommand(false);
            playSiriChime();
            setLiveTranscript(cmd);
            setPetAnim('tilt_head');
            setCloudBubble({ cloud_text: `“${cmd}”`, animation: 'tilt_head', sound: 'none' });
            setStateRef.current('thinking');
            dispatchCommand(cmd, !mutedRef.current);
          } else if (!isAwaiting) {
            enterAwaitCommand();
          } else {
            scheduleAwaitTimeout(120000);
          }
          return;
        }

        if (isAwaiting && clean.length >= 2) {
          awaitingUntilRef.current = 0;
          if (awaitTimer) clearTimeout(awaitTimer);
          pendingQueue.length = 0;
          setAwaitingCommand(false);
          setLiveTranscript(clean);
          setPetAnim('tilt_head');
          setCloudBubble({ cloud_text: `“${clean}”`, animation: 'tilt_head', sound: 'none' });
          setStateRef.current('thinking');
          dispatchCommand(clean, !mutedRef.current);
        }
      };

      const processQueue = async () => {
        if (busy) return;
        busy = true;
        try {
          while (!cancelled && pendingQueue.length > 0) {
            const item = pendingQueue.shift();
            if (!item || item.segments.length === 0) continue;
            try {
              const pcm = downsampleTo16k(item.segments, item.rate);
              if (pcm.length < 2400) continue;
              const isAwaiting = inConversationRef.current || Date.now() < awaitingUntilRef.current;
              const res = await fetch('/api/jarvis/stt', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/octet-stream',
                  'x-stt-mode': isAwaiting ? 'command' : 'wake',
                },
                body: pcm.buffer as ArrayBuffer,
                signal: AbortSignal.timeout(5500),
              });
              const data = (await res.json()) as { text?: string; provider?: string };
              let finalTranscript = data.text?.trim() ?? '';

              // If local wake Whisper heard "Hey Minnie <command>" and Google AI is connected,
              // re-transcribe the exact clip with Gemini Audio for full accent & title accuracy.
              if (
                !cancelled &&
                finalTranscript &&
                data.provider !== 'gemini' &&
                googleAiReadyRef.current
              ) {
                const wakeHit =
                  finalTranscript.match(WAKE_REGEX) ?? finalTranscript.match(WAKE_WORD_PHONETIC);
                if (wakeHit && stripRepeatedWakePrefix(finalTranscript).length >= 2) {
                  try {
                    const hiRes = await fetch('/api/jarvis/stt', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/octet-stream',
                        'x-stt-mode': 'command',
                      },
                      body: pcm.buffer as ArrayBuffer,
                      signal: AbortSignal.timeout(5500),
                    });
                    const hiData = (await hiRes.json()) as { text?: string };
                    if (hiData.text?.trim()) {
                      finalTranscript = hiData.text.trim();
                    }
                  } catch {
                    /* keep Whisper transcript */
                  }
                }
              }

              if (!cancelled && finalTranscript) {
                dispatchTranscript(finalTranscript);
              }
            } catch {
              /* ignore transient error */
            }
          }
        } finally {
          busy = false;
        }
      };

      const enqueueWakeBuffer = (sampleRate: number) => {
        if (chunks.length === 0) return;
        const captured = chunks;
        chunks = [];
        capturedSamples = 0;
        preRoll = [];
        if (pendingQueue.length >= 2) pendingQueue.shift();
        pendingQueue.push({ segments: captured, rate: sampleRate });
        void processQueue();
      };

      void (async () => {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
            },
          });
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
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
            if (cancelled) return;
            const now = Date.now();
            if (
              stateRef.current === 'speaking' ||
              stateRef.current === 'thinking' ||
              now < cooldownUntilRef.current
            ) {
              recording = false;
              speechFrames = 0;
              chunks = [];
              capturedSamples = 0;
              preRoll = [];
              pendingQueue.length = 0;
              return;
            }

            const sr = audioCtx?.sampleRate ?? 16000;
            const inputData = e.inputBuffer.getChannelData(0);
            const copy = new Float32Array(inputData);
            let sum = 0;
            for (let i = 0; i < copy.length; i++) sum += copy[i] * copy[i];
            const rms = Math.sqrt(sum / copy.length);

            const preRollMaxFrames = Math.max(4, Math.ceil((0.35 * sr) / copy.length));
            const isInConvoNow = inConversationRef.current || now < awaitingUntilRef.current;
            const maxCaptureSamples = Math.floor((isInConvoNow ? 8.0 : 5.0) * sr);
            const endPauseMs = isInConvoNow ? 850 : 560;
            const speechThreshold = Math.max(0.0085, noiseFloor * 2.8);

            // Sustained voice activity trigger (requires >=3 active frames) with natural end-of-speech pause
            if (rms > speechThreshold) {
              if (!recording) {
                recording = true;
                speechFrames = 1;
                chunks = [...preRoll];
                capturedSamples = chunks.reduce((acc, c) => acc + c.length, 0);
              } else {
                speechFrames += 1;
              }
              lastSoundAt = now;
              chunks.push(copy);
              capturedSamples += copy.length;
              if (capturedSamples >= maxCaptureSamples) {
                recording = false;
                if (speechFrames >= 3) enqueueWakeBuffer(sr);
                else { chunks = []; capturedSamples = 0; }
                speechFrames = 0;
              }
            } else if (recording) {
              chunks.push(copy);
              capturedSamples += copy.length;
              if (now - lastSoundAt > endPauseMs) {
                recording = false;
                if (speechFrames >= 3) enqueueWakeBuffer(sr);
                else { chunks = []; capturedSamples = 0; }
                speechFrames = 0;
              }
            } else {
              noiseFloor = noiseFloor * 0.96 + rms * 0.04;
              preRoll.push(copy);
              if (preRoll.length > preRollMaxFrames) preRoll.shift();
            }
          };
          source.connect(processor);
          processor.connect(audioCtx.destination);
        } catch {
          /* mic unavailable */
        }
      })();

      return () => {
        cancelled = true;
        if (awaitTimer) clearTimeout(awaitTimer);
        try {
          processor?.disconnect();
          source?.disconnect();
        } catch {
          /* ignore */
        }
        stream?.getTracks().forEach((t) => t.stop());
        void audioCtx?.close().catch(() => {});
      };
    }

    // Browser Web Speech continuous loop
    let cancelled = false;
    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = false;

    rec.onresult = (event: {
      resultIndex: number;
      results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
    }) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (!res.isFinal) continue;
        const transcript = res[0].transcript.trim();
        const wakeMatch = transcript.match(WAKE_REGEX) ?? transcript.match(WAKE_WORD_PHONETIC);
        if (wakeMatch) {
          const cmd = stripRepeatedWakePrefix(transcript);
          if (cmd) {
            playSiriChime();
            setLiveTranscript(cmd);
            setPetAnim('tilt_head');
            setCloudBubble({ cloud_text: `“${cmd}”`, animation: 'tilt_head', sound: 'none' });
            setStateRef.current('thinking');
            void sendRef.current(cmd, { voice: !mutedRef.current });
          } else {
            try {
              rec.stop();
            } catch {
              /* ignore */
            }
            startListeningRef.current();
          }
        }
      }
    };

    rec.onend = () => {
      if (!cancelled && wakeWordEnabled && !stt.listening) {
        setTimeout(() => {
          if (!cancelled) {
            try {
              rec.start();
            } catch {
              /* ignore */
            }
          }
        }, 350);
      }
    };

    wakeRecRef.current = rec;
    try {
      rec.start();
    } catch {
      /* ignore */
    }

    return () => {
      cancelled = true;
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
      wakeRecRef.current = null;
    };
  }, [wakeWordEnabled, stt.listening]);

  const setPassThrough = (ignore: boolean) => {
    window.jarvisDesktop?.setIgnoreMouseEvents(ignore, true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = input.trim();
    if (!cmd) return;
    setInput('');
    setLiveTranscript(cmd);
    setState('thinking');
    void send(cmd, { voice: !muted });
  };

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');
  const displayReply = streamingText || lastAssistantMsg?.content || 'Say "Hey Minnie" or tap Minnie.';
  const replyFontClass =
    displayReply.length > 130 ? 'text-[11px]' : displayReply.length > 75 ? 'text-[11.5px]' : 'text-[12.5px]';

  // Keep pure-Minnie floating cloud bubble & tail/paw actions synced automatically
  useEffect(() => {
    if (expanded) return;
    if (state === 'thinking') {
      setPetAnim('tilt_head');
      const text = streamingText
        ? streamingText
        : liveTranscript && liveTranscript !== 'Transcribing voice...'
          ? `“${liveTranscript}”`
          : 'Thinking…';
      setCloudBubble({ cloud_text: text, animation: 'tilt_head', sound: 'none' });
      return;
    }
    if (state === 'speaking') {
      setPetAnim('tail_wag');
      const text = streamingText || lastAssistantMsg?.content || 'Speaking…';
      setCloudBubble({ cloud_text: text, animation: 'tail_wag', sound: 'none' });
      return;
    }
    if (state === 'listening' || awaitingCommand) {
      setPetAnim((prev) => (prev === 'wave' ? 'wave' : 'tail_wag'));
      if (liveTranscript && liveTranscript !== 'Transcribing voice...' && !liveTranscript.startsWith('Listening')) {
        setCloudBubble({ cloud_text: `“${liveTranscript}”`, animation: 'tail_wag', sound: 'none' });
      }
      return;
    }
    if (state === 'idle') {
      if (lastAssistantMsg?.content) {
        setPetAnim('tail_wag');
        setCloudBubble({ cloud_text: lastAssistantMsg.content, animation: 'tail_wag', sound: 'none' });
        const hideTimer = setTimeout(() => {
          if (stateRef.current === 'idle' && !inConversationRef.current) {
            setCloudBubble(null);
            setPetAnim('idle');
          }
        }, 5200);
        return () => clearTimeout(hideTimer);
      }
      setPetAnim('idle');
    }
  }, [state, expanded, streamingText, liveTranscript, awaitingCommand, lastAssistantMsg?.id, lastAssistantMsg?.content]);

  const beginDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    dragState.current = {
      active: true,
      moved: false,
      startX: e.screenX,
      startY: e.screenY,
      lastX: e.screenX,
      lastY: e.screenY,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: React.PointerEvent) => {
    if (!dragState.current.active) return;
    const totalDx = Math.abs(e.screenX - dragState.current.startX);
    const totalDy = Math.abs(e.screenY - dragState.current.startY);
    if (totalDx > 4 || totalDy > 4) {
      dragState.current.moved = true;
    }
    const dx = e.screenX - dragState.current.lastX;
    const dy = e.screenY - dragState.current.lastY;
    dragState.current.lastX = e.screenX;
    dragState.current.lastY = e.screenY;
    if (dragState.current.moved && (dx !== 0 || dy !== 0)) {
      window.jarvisDesktop?.moveOverlayBy(dx, dy);
    }
  };

  const endDrag = (onTap?: () => void) => {
    const wasMoved = dragState.current.moved;
    dragState.current.active = false;
    dragState.current.moved = false;
    if (!wasMoved) {
      onTap?.();
    }
  };

  const handleCloseApp = (e: React.MouseEvent) => {
    e.stopPropagation();
    // Minimize/hide to background like Siri/Alexa so "Minnie" keeps listening in background
    inConversationRef.current = false;
    awaitingUntilRef.current = 0;
    setAwaitingCommand(false);
    setLiveTranscript('');
    setExpanded(false);
    setCloudBubble(null);
    tts.cancel();
    setState('idle');
    if (window.jarvisDesktop?.hideOverlay) {
      window.jarvisDesktop.hideOverlay();
    }
  };

  const statusText = awaitingCommand ? 'LISTENING' : state.toUpperCase();

  return (
    <div className="pointer-events-none fixed inset-0 flex flex-col items-end justify-end p-3 select-none">
      {/* Expandable Siri-like HUD card */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            transition={{ duration: 0.16 }}
            onMouseEnter={() => setPassThrough(false)}
            onMouseLeave={() => setPassThrough(true)}
            className="pointer-events-auto mb-2.5 w-[404px] rounded-2xl border border-cyan-400/45 bg-slate-950/92 p-3 text-slate-100 shadow-[0_0_32px_rgba(34,211,238,0.28)] backdrop-blur-xl"
          >
            {/* Non-overlapping single-line aligned header */}
            <div className="mb-2.5 flex items-center justify-between gap-2 whitespace-nowrap">
              <div
                onPointerDown={beginDrag}
                onPointerMove={moveDrag}
                onPointerUp={() => endDrag()}
                className="flex min-w-0 flex-1 cursor-grab items-center gap-1.5 overflow-hidden active:cursor-grabbing"
                title="Drag Minnie anywhere on screen"
              >
                <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-cyan-400/75" />
                <Sparkles className="h-3 w-3 shrink-0 text-cyan-400" />
                <span className="shrink-0 font-mono text-[11px] font-semibold tracking-[0.14em] text-cyan-200">
                  MINNIE
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider ${
                    state === 'listening' || awaitingCommand
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-cyan-500/15 text-cyan-300'
                  }`}
                >
                  {statusText}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setWakeWordEnabled((v) => !v)}
                  title="Always-on 'Hey Minnie' hands-free voice mode"
                  className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[9.5px] tracking-wide transition ${
                    wakeWordEnabled
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300'
                      : 'border-cyan-500/25 bg-slate-900/60 text-slate-400 hover:text-cyan-200'
                  }`}
                >
                  <Ear className="h-2.5 w-2.5 shrink-0" />
                  <span>{wakeWordEnabled ? 'WAKE ON' : 'WAKE OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGoogleAiOpen((v) => !v);
                    setApiKeyStatus(null);
                  }}
                  title={
                    googleAiReady
                      ? 'Google Gemini AI connected (free tier)'
                      : 'Connect free Google Gemini AI key'
                  }
                  className={`shrink-0 rounded-md p-1 transition ${
                    googleAiReady
                      ? 'text-emerald-300 hover:bg-emerald-500/15'
                      : 'text-amber-300/90 hover:bg-amber-500/15'
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !muted;
                    setMuted(next);
                    setPreferences({ voice: { ...preferences.voice, autoSpeak: !next } });
                    if (next) tts.cancel();
                  }}
                  title={muted ? 'Unmute voice reply' : 'Mute voice reply'}
                  className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-cyan-500/15 hover:text-cyan-200"
                >
                  {muted ? <MicOff className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.jarvisDesktop?.openMainWindow) {
                      window.jarvisDesktop.openMainWindow('/scratchpad');
                    } else {
                      window.open('/scratchpad', '_blank');
                    }
                  }}
                  title="Open Antigravity Scratchpad"
                  className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-cyan-500/15 hover:text-cyan-200"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => window.jarvisDesktop?.openMainWindow()}
                  title="Open full Minnie dashboard"
                  className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-cyan-500/15 hover:text-cyan-200"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  title="Collapse panel"
                  className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-cyan-500/15 hover:text-cyan-200"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleCloseApp}
                  title="Close Minnie"
                  className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Optional inline Free Google AI (Gemini) Key Setup */}
            {googleAiOpen && (
              <form
                onSubmit={handleSaveGoogleKey}
                className="mb-2 rounded-lg border border-cyan-400/35 bg-slate-900/90 p-2"
              >
                <div className="mb-1 flex items-center justify-between text-[10px] text-cyan-200/90">
                  <span>Free Google AI (Gemini)</span>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="underline hover:text-cyan-100"
                  >
                    Get free key
                  </a>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      googleAiReady ? 'Connected — paste new key to replace' : 'Paste AIza... key'
                    }
                    className="h-7 min-w-0 flex-1 rounded-md border border-cyan-500/30 bg-slate-950/90 px-2 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!apiKeyInput.trim() || savingKey}
                    className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-emerald-400/50 bg-emerald-500/20 px-2 text-[10.5px] font-medium text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-40"
                  >
                    <Check className="h-3 w-3" />
                    <span>{savingKey ? 'Testing' : 'Save'}</span>
                  </button>
                </div>
                {apiKeyStatus && (
                  <p className="mt-1 font-mono text-[10px] text-amber-200">{apiKeyStatus}</p>
                )}
              </form>
            )}

            {/* Live transcript or voice error */}
            {liveTranscript && (
              <div className="mb-2 truncate rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 font-mono text-[11px] text-amber-200">
                “{liveTranscript}”
              </div>
            )}
            {stt.error && !liveTranscript && (
              <div className="mb-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 font-mono text-[10.5px] text-rose-200">
                {stt.error}
              </div>
            )}

            {/* Adaptive assistant reply */}
            <div
              className={`mb-2.5 max-h-28 overflow-y-auto rounded-lg border border-cyan-500/20 bg-slate-900/75 px-3 py-2 leading-snug text-slate-200 ${replyFontClass}`}
            >
              {displayReply}
            </div>

            {/* Command input */}
            <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={startListening}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition ${
                  stt.listening || awaitingCommand
                    ? 'border-amber-400 bg-amber-500/25 text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.5)]'
                    : 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                }`}
                title="Push to talk"
              >
                <Mic className="h-4 w-4" />
              </button>
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Say 'Hey Minnie' or type command..."
                className="h-9 min-w-0 flex-1 rounded-full border border-cyan-500/30 bg-slate-900/90 px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              {state === 'thinking' ? (
                <button
                  type="button"
                  onClick={cancel}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-rose-400/50 bg-rose-500/20 text-rose-300"
                  title="Stop"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-cyan-400/50 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40"
                  title="Run command"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              )}
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Cloud Message Bubble above Minnie (only when compact pet is visible) */}
      <AnimatePresence>
        {!expanded && cloudBubble && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.94 }}
            onMouseEnter={() => setPassThrough(false)}
            onMouseLeave={() => setPassThrough(true)}
            className="pointer-events-auto relative mb-1.5 max-w-[260px] rounded-3xl border border-cyan-300/45 bg-slate-950/92 px-3.5 py-2.5 text-slate-100 shadow-[0_8px_24px_rgba(0,0,0,0.55)] backdrop-blur-md"
          >
            <button
              type="button"
              onClick={() => {
                setCloudBubble(null);
                setPetAnim('idle');
              }}
              aria-label="Dismiss bubble"
              className="absolute right-2 top-2 rounded-full p-0.5 text-slate-400 hover:text-slate-200"
            >
              <X className="h-3 w-3" />
            </button>
            <p className="pr-4 text-[12px] leading-snug">{cloudBubble.cloud_text}</p>
            {cloudBubble.actions && cloudBubble.actions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {cloudBubble.actions.map((act) => (
                  <button
                    key={act}
                    type="button"
                    onClick={() => handleBubbleAction(act)}
                    className="rounded-full border border-cyan-400/50 bg-cyan-500/20 px-2.5 py-0.5 text-[10.5px] font-medium text-cyan-100 transition hover:bg-cyan-500/35"
                  >
                    {act}
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Always-visible Pure Pet Minnie (ZERO circle frame — only the pet) */}
      <div
        onMouseEnter={() => setPassThrough(false)}
        onMouseLeave={() => setPassThrough(true)}
        className="pointer-events-auto relative flex items-center"
      >
        <div className="group relative">
          <div
            onPointerDown={beginDrag}
            onPointerMove={moveDrag}
            onPointerUp={() => endDrag(startListening)}
            onContextMenu={(e) => {
              e.preventDefault();
              setExpanded((v) => !v);
            }}
            title="Click: Speak | Drag: Move anywhere | Right-click: Toggle panel"
            className="relative h-32 w-32 cursor-pointer transition-transform hover:scale-105"
          >
            <MinniePetSprite
              state={awaitingCommand ? 'listening' : state}
              animation={petAnim}
              className="pointer-events-none h-full w-full"
            />
          </div>

          {/* Subtle Close X button on top-right of Minnie */}
          <button
            type="button"
            onClick={handleCloseApp}
            onPointerDown={(e) => e.stopPropagation()}
            title="Close Minnie"
            aria-label="Close Minnie"
            className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-full bg-slate-950/75 text-slate-300 opacity-75 shadow transition hover:bg-rose-500/80 hover:text-white hover:opacity-100"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
