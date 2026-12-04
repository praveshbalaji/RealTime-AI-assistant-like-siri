'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Mic, MicOff, Square, Radio } from 'lucide-react';
import { useAssistantStore } from '@/store/assistant-store';
import { useStreamingChat } from '../hooks/useStreamingChat';
import { useVoiceRecognition, useSpeechSynthesis } from '../hooks/useVoice';
import { HUDReticle, HUDTag } from '@/components/hud';
import { Button } from '@/components/ui/button';
import type { AssistantState } from '@/types/jarvis';

import { MinniePetSprite } from '@/components/assistant/MinniePetSprite';

const STATE_LABEL: Record<AssistantState, string> = {
  idle: 'STANDBY',
  listening: 'LISTENING',
  thinking: 'PROCESSING',
  speaking: 'SPEAKING',
  error: 'ERROR',
};

export function OrbStage() {
  const state = useAssistantStore((s) => s.state);
  const partial = useAssistantStore((s) => s.partialTranscript);

  return (
    <div className="relative flex h-full min-h-[280px] flex-col items-center justify-center">
      {/* Background reticles */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <HUDReticle size={260} speed={40} />
      </div>
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <HUDReticle size={180} speed={26} reverse />
      </div>

      {/* Real-life floating Minnie pet companion (no circular frame) */}
      <MinniePetSprite state={state} className="relative h-[250px] w-[250px] md:h-[300px] md:w-[300px]" />

      {/* State label */}
      <div className="mt-4 flex flex-col items-center gap-1">
        <HUDTag tone={state === 'error' ? 'danger' : state === 'idle' ? 'muted' : 'hud'}>
          {STATE_LABEL[state]}
        </HUDTag>
        {partial && (
          <motion.p
            key={partial}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="hud-mono mt-1 max-w-xs text-center text-[11px] text-[var(--hud-amber)]"
          >
            “{partial}”
          </motion.p>
        )}
      </div>
    </div>
  );
}

export function VoiceControls() {
  const state = useAssistantStore((s) => s.state);
  const setState = useAssistantStore((s) => s.setState);
  const preferences = useAssistantStore((s) => s.preferences);
  const setPreferences = useAssistantStore((s) => s.setPreferences);
  const { send, cancel, tts } = useStreamingChat();
  const stt = useVoiceRecognition({
    onFinal: (text) => {
      setState('thinking');
      void send(text, { voice: preferences.voice.autoSpeak });
    },
    onStateChange: (listening) => {
      setState(listening ? 'listening' : 'idle');
    },
  });

  const [muted, setMuted] = useState(false);

  const handleMic = () => {
    if (!stt.supported) return;
    if (stt.listening) {
      stt.stop();
    } else {
      tts.cancel();
      stt.start();
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setPreferences({
      voice: { ...preferences.voice, autoSpeak: !next },
    });
    if (next) tts.cancel();
  };

  const stop = () => {
    stt.stop();
    cancel();
    tts.cancel();
    setState('idle');
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={muted ? 'Unmute assistant voice' : 'Mute assistant voice'}
          onClick={toggleMute}
          className="h-10 w-10 rounded-full border hud-border text-[var(--hud)] hover:hud-glow"
        >
          {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </Button>

        <PushToTalkButton
          active={stt.listening}
          disabled={!stt.supported || state === 'thinking'}
          onClick={handleMic}
        />

        {(state === 'thinking' || state === 'speaking' || state === 'listening') && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Stop"
            onClick={stop}
            className="h-10 w-10 rounded-full border hud-border text-[var(--hud-danger)] hover:bg-[color-mix(in_oklab,var(--hud-danger)_15%,transparent)]"
          >
            <Square className="h-3 w-3" />
          </Button>
        )}
      </div>

      <div className="hud-mono text-center text-[10px] uppercase hud-text-dim">
        {stt.supported
          ? stt.listening
            ? 'listening… release to send'
            : muted
              ? 'voice muted — text only'
              : 'press to talk'
          : 'voice not supported in this browser — use text'}
      </div>
      {stt.error && (
        <div className="hud-mono text-center text-[10px] uppercase text-[var(--hud-danger)]">
          {stt.error}
        </div>
      )}
    </div>
  );
}

function PushToTalkButton({
  active,
  disabled,
  onClick,
}: {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={active ? 'Stop listening' : 'Push to talk'}
      whileTap={{ scale: 0.96 }}
      className={`relative h-16 w-16 rounded-full border-2 transition disabled:cursor-not-allowed disabled:opacity-50 ${
        active
          ? 'border-[var(--hud-amber)] bg-[color-mix(in_oklab,var(--hud-amber)_25%,transparent)] hud-glow-strong'
          : 'border-[var(--hud)] bg-[color-mix(in_oklab,var(--hud)_15%,transparent)] hover:hud-glow'
      }`}
    >
      {active && (
        <>
          <motion.span
            className="absolute inset-0 rounded-full border-2 border-[var(--hud-amber)]"
            animate={{ scale: [1, 1.5], opacity: [0.6, 0] }}
            transition={{ duration: 1.4, repeat: Infinity, ease: 'easeOut' }}
          />
          <motion.span
            className="absolute inset-0 rounded-full border-2 border-[var(--hud-amber)]"
            animate={{ scale: [1, 1.8], opacity: [0.4, 0] }}
            transition={{ duration: 1.4, repeat: Infinity, ease: 'easeOut', delay: 0.35 }}
          />
        </>
      )}
      <Radio
        className={`absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 ${
          active ? 'text-[var(--hud-amber)]' : 'text-[var(--hud)]'
        }`}
      />
    </motion.button>
  );
}
