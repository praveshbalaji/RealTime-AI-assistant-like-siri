'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Mic,
  MicOff,
  Radio,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Monitor,
} from 'lucide-react';
import { useAssistantStore } from '@/store/assistant-store';
import { useStreamingChat } from '@/modules/assistant/hooks/useStreamingChat';
import { useVoiceRecognition } from '@/modules/assistant/hooks/useVoice';
import { unlockAudioAndSpeech } from '@/lib/voice/speech';
import { MinniePetSprite } from '@/components/assistant/MinniePetSprite';
import { playPugSound } from '@/lib/voice/pug-sounds';
import {
  evaluateBreakOrReminder,
  loadCompanionTracker,
  saveCompanionTracker,
  type CompanionBubble,
  type PugAnimation,
} from '@/lib/minnie-companion';

/**
 * /mobile — iOS & Android PWA Realtime Voice Companion for Minnie.
 * Supports continuous hands-free conversation loop, tap-to-talk,
 * Gemini Audio STT fallback, and native phone tel:/mailto:/sketch triggers.
 */
export default function MobileMinniePage() {
  const state = useAssistantStore((s) => s.state);
  const setState = useAssistantStore((s) => s.setState);
  const messages = useAssistantStore((s) => s.messages);
  const streamingText = useAssistantStore((s) => s.streamingText);
  const setMessages = useAssistantStore((s) => s.setMessages);
  const preferences = useAssistantStore((s) => s.preferences);
  const setPreferences = useAssistantStore((s) => s.setPreferences);
  const { send, cancel, tts } = useStreamingChat();

  const [realtimeLoop, setRealtimeLoop] = useState(true);
  const [muted, setMuted] = useState(!preferences.voice.autoSpeak);
  const [input, setInput] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [googleModel, setGoogleModel] = useState<string | null>(null);
  const [cloudBubble, setCloudBubble] = useState<CompanionBubble | null>(null);
  const [petAnim, setPetAnim] = useState<PugAnimation>('idle');

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const prevStateRef = useRef(state);
  const realtimeRef = useRef(realtimeLoop);
  realtimeRef.current = realtimeLoop;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const sendRef = useRef(send);
  sendRef.current = send;

  const stt = useVoiceRecognition({
    onPartial: (t) => setLiveTranscript(t),
    onFinal: (t) => {
      setLiveTranscript(t);
      setState('thinking');
      void sendRef.current(t, { voice: !mutedRef.current });
    },
    onStateChange: (listening) => {
      if (listening) setState('listening');
    },
  });

  const sttRef = useRef(stt);
  sttRef.current = stt;

  useEffect(() => {
    void fetch('/api/jarvis/google-ai')
      .then((r) => r.json())
      .then((d: { configured?: boolean; model?: string }) => {
        if (d.configured) setGoogleModel(d.model ?? 'gemini');
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      const curr = loadCompanionTracker();
      if (curr.reminders.length === 0 && curr.breakIntervalMin <= 0) return;
      const { alert, nextState } = evaluateBreakOrReminder({
        ...curr,
        continuousSeconds: curr.continuousSeconds + 30,
      });
      saveCompanionTracker(nextState);
      if (alert) {
        setCloudBubble(alert);
        setPetAnim(alert.animation);
        if (!mutedRef.current) playPugSound(alert.sound);
      }
    }, 30000);
    return () => clearInterval(id);
  }, []);

  const handleBubbleAction = (label: string) => {
    const curr = loadCompanionTracker();
    if (label === 'Take Break') {
      saveCompanionTracker({ ...curr, continuousSeconds: 0, escalationCount: 0, snoozeUntil: 0 });
      setCloudBubble({ cloud_text: 'Stretching time, PB! Good job.', animation: 'sit', sound: 'snort' });
      setPetAnim('sit');
      return;
    }
    if (label === 'Snooze 10m') {
      saveCompanionTracker({ ...curr, snoozeUntil: Date.now() + 10 * 60 * 1000 });
      setCloudBubble(null);
      setPetAnim('idle');
      return;
    }
    if (label === 'Break 30m' || label === 'Break 45m') {
      const mins = label.includes('30') ? 30 : 45;
      saveCompanionTracker({ ...curr, breakIntervalMin: mins, escalationCount: 0 });
      setCloudBubble({ cloud_text: `Breaks set every ${mins} minutes, PB!`, animation: 'sit', sound: 'soft_woof' });
      setPetAnim('sit');
      return;
    }
    setCloudBubble(null);
    setPetAnim('idle');
  };

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingText]);

  // Continuous real-time conversation loop: resume listening cleanly after Minnie finishes speaking
  useEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = state;
    if (
      prev === 'speaking' &&
      state === 'idle' &&
      realtimeRef.current &&
      !mutedRef.current &&
      sttRef.current.supported &&
      !sttRef.current.listening
    ) {
      const t = setTimeout(() => {
        if (realtimeRef.current && useAssistantStore.getState().state === 'idle') {
          sttRef.current.start();
        }
      }, 420);
      return () => clearTimeout(t);
    }
  }, [state]);

  const handleTapMic = () => {
    unlockAudioAndSpeech();
    if (!stt.supported) return;
    if (stt.listening) {
      stt.stop();
      setState('idle');
      return;
    }
    if (state === 'speaking' || state === 'thinking') {
      cancel();
      tts.cancel();
    }
    setLiveTranscript('');
    stt.start();
  };

  const handleStopAll = () => {
    setRealtimeLoop(false);
    stt.stop();
    cancel();
    tts.cancel();
    setState('idle');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = input.trim();
    if (!cmd) return;
    unlockAudioAndSpeech();
    setInput('');
    setLiveTranscript(cmd);
    setState('thinking');
    void send(cmd, { voice: !muted });
  };

  const recentMessages = messages.slice(-14);

  return (
    <div
      className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#060b14] text-slate-100"
      style={{
        paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* Compact Top Bar */}
      <header className="flex shrink-0 items-center justify-between border-b border-cyan-500/20 px-4 py-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-cyan-400" />
          <span className="font-mono text-sm font-semibold tracking-widest text-cyan-200">
            MINNIE
          </span>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
              googleModel
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-cyan-500/15 text-cyan-300'
            }`}
          >
            {googleModel ? 'GEMINI LIVE' : state.toUpperCase()}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              unlockAudioAndSpeech();
              setRealtimeLoop((v) => !v);
            }}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[10px] transition ${
              realtimeLoop
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
            title="Auto-listen continuously in real time"
          >
            <Radio className="h-3 w-3" />
            <span>{realtimeLoop ? 'REALTIME' : 'TAP'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              unlockAudioAndSpeech();
              const next = !muted;
              setMuted(next);
              setPreferences({ voice: { ...preferences.voice, autoSpeak: !next } });
              if (next) tts.cancel();
            }}
            aria-label={muted ? 'Unmute voice' : 'Mute voice'}
            className="rounded-full border border-cyan-500/25 bg-slate-900/70 p-2 text-slate-300"
          >
            {muted ? <VolumeX className="h-4 w-4 text-rose-300" /> : <Volume2 className="h-4 w-4 text-cyan-300" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setMessages([]);
              setLiveTranscript('');
            }}
            aria-label="Clear messages"
            className="rounded-full border border-cyan-500/25 bg-slate-900/70 p-2 text-slate-300"
          >
            <Trash2 className="h-4 w-4" />
          </button>

          <Link
            href="/"
            aria-label="Desktop HUD"
            className="rounded-full border border-cyan-500/25 bg-slate-900/70 p-2 text-slate-300"
          >
            <Monitor className="h-4 w-4" />
          </Link>
        </div>
      </header>

      {/* Center Real-Life Minnie Pug (no circle frame — floating cloud bubble + pet) */}
      <div className="relative flex shrink-0 flex-col items-center justify-center pt-2 pb-1">
        {cloudBubble && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            className="mb-1 max-w-[88%] rounded-3xl border border-cyan-300/45 bg-slate-900/92 px-4 py-2 text-center shadow-lg"
          >
            <p className="text-xs leading-snug text-slate-100">{cloudBubble.cloud_text}</p>
            {cloudBubble.actions && cloudBubble.actions.length > 0 && (
              <div className="mt-1.5 flex justify-center gap-2">
                {cloudBubble.actions.map((act) => (
                  <button
                    key={act}
                    type="button"
                    onClick={() => handleBubbleAction(act)}
                    className="rounded-full border border-cyan-400/50 bg-cyan-500/20 px-2.5 py-0.5 text-[11px] font-medium text-cyan-100"
                  >
                    {act}
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}

        <button
          type="button"
          onClick={handleTapMic}
          className="relative flex h-44 w-44 items-center justify-center focus:outline-none active:scale-95"
          aria-label="Tap Minnie to speak"
        >
          <MinniePetSprite state={stt.listening ? 'listening' : state} animation={petAnim} className="h-44 w-44" />
        </button>

        <div className="mt-1 flex items-center gap-2 text-center">
          <span className="font-mono text-[11px] uppercase tracking-wider text-cyan-300/90">
            {stt.listening
              ? 'Listening to PB…'
              : state === 'thinking'
                ? 'Thinking…'
                : state === 'speaking'
                  ? 'Speaking…'
                  : realtimeLoop
                    ? 'Tap Minnie to start realtime talk'
                    : 'Tap Minnie or type below'}
          </span>
          {(stt.listening || state === 'thinking' || state === 'speaking') && (
            <button
              type="button"
              onClick={handleStopAll}
              className="rounded-full border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] text-rose-200"
            >
              STOP
            </button>
          )}
        </div>

        {(liveTranscript || stt.error) && (
          <p
            className={`mt-1 max-w-[90%] truncate rounded-lg px-3 py-1 font-mono text-[11px] ${
              stt.error
                ? 'bg-rose-500/15 text-rose-200'
                : 'bg-amber-500/15 text-amber-200'
            }`}
          >
            {stt.error || `“${liveTranscript}”`}
          </p>
        )}
      </div>

      {/* Scrollable Realtime Chat Transcript */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-2">
        {recentMessages.length === 0 && !streamingText && (
          <div className="mx-auto mt-4 max-w-sm rounded-2xl border border-cyan-500/20 bg-slate-900/60 px-4 py-3 text-center text-sm text-slate-300">
            Hi PB, tap Minnie once to talk in real time on your phone, or type below.
          </div>
        )}

        {recentMessages.map((m) => (
          <div
            key={m.id}
            className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-snug ${
                m.role === 'user'
                  ? 'border border-amber-400/35 bg-amber-500/15 text-amber-100'
                  : 'border border-cyan-500/25 bg-slate-900/85 text-slate-100'
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}

        {streamingText && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-2xl border border-cyan-400/40 bg-slate-900/90 px-3.5 py-2 text-sm leading-snug text-cyan-50">
              {streamingText}
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Thumb-friendly Bottom Input + Mic Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex shrink-0 items-center gap-2 border-t border-cyan-500/20 bg-slate-950/90 px-3 pt-2.5"
      >
        <button
          type="button"
          onClick={handleTapMic}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition ${
            stt.listening
              ? 'border-amber-400 bg-amber-500/25 text-amber-200 shadow-[0_0_20px_rgba(245,158,11,0.5)]'
              : 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200'
          }`}
          aria-label={stt.listening ? 'Stop microphone' : 'Start microphone'}
        >
          {stt.listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>

        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Minnie anything..."
          className="h-11 min-w-0 flex-1 rounded-full border border-cyan-500/30 bg-slate-900 px-4 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
        />

        {state === 'thinking' ? (
          <button
            type="button"
            onClick={handleStopAll}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-rose-400/50 bg-rose-500/20 text-rose-200"
            aria-label="Stop"
          >
            <Square className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-cyan-400/50 bg-cyan-500/20 text-cyan-100 disabled:opacity-40"
            aria-label="Send"
          >
            <Send className="h-4 w-4" />
          </button>
        )}
      </form>
    </div>
  );
}
