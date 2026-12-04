'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mic, MicOff, Radio, Square, ChevronUp, ChevronDown } from 'lucide-react';
import { useAssistantStore } from '@/store/assistant-store';
import { useStreamingChat } from '@/modules/assistant/hooks/useStreamingChat';
import { useVoiceRecognition, useSpeechSynthesis } from '@/modules/assistant/hooks/useVoice';
import { HUDTag, HUDSweep } from '@/components/hud';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useMounted } from '@/hooks/use-mounted-client';

/**
 * AssistantDock — the global voice dock pinned to the bottom of the viewport.
 *
 * Visible on every module tab so the operator can issue a voice command
 * from anywhere. Recognized intents drive in-app actions:
 *   - "open dashboard" → switches to the dashboard module
 *   - "show devices" → switches to devices
 *   - etc.
 *
 * The dock also surfaces the live partial transcript and the current
 * assistant state as a compact chip.
 */
export function AssistantDock() {
  const state = useAssistantStore((s) => s.state);
  const setState = useAssistantStore((s) => s.setState);
  const partial = useAssistantStore((s) => s.partialTranscript);
  const setModule = useAssistantStore((s) => s.setModule);
  const preferences = useAssistantStore((s) => s.preferences);
  const setPreferences = useAssistantStore((s) => s.setPreferences);
  const messages = useAssistantStore((s) => s.messages);
  const { send, cancel, tts } = useStreamingChat();

  const [expanded, setExpanded] = useState(false);
  const [muted, setMuted] = useState(!preferences.voice.autoSpeak);
  const [text, setText] = useState('');

  const stt = useVoiceRecognition({
    onFinal: (t) => {
      setState('thinking');
      void send(t, { voice: !muted });
    },
    onStateChange: (listening) => setState(listening ? 'listening' : 'idle'),
  });

  const handleMic = () => {
    if (!stt.supported) return;
    if (stt.listening) stt.stop();
    else {
      tts.cancel();
      stt.start();
    }
  };

  const handleStop = () => {
    stt.stop();
    cancel();
    tts.cancel();
    setState('idle');
  };

  const handleMute = () => {
    const next = !muted;
    setMuted(next);
    setPreferences({ voice: { ...preferences.voice, autoSpeak: !next } });
    if (next) tts.cancel();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText('');
    setState('thinking');
    void send(t, { voice: !muted });
  };

  const mounted = useMounted();
  const lastMsg = messages[messages.length - 1];

  // Render only after client mount to avoid SSR hydration mismatch with
  // Radix TooltipProvider's generated IDs / popper attributes.
  if (!mounted) return null;

  return (
    <TooltipProvider delayDuration={300}>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-2 pb-2 md:px-4 md:pb-3">
        <motion.div
          layout
          className="pointer-events-auto hud-clip relative w-full max-w-4xl border hud-border bg-card/70 backdrop-blur-md hud-glow"
        >
          {/* Top sweep line */}
          <HUDSweep className="absolute inset-x-0 top-0" />

          {/* Collapsed bar */}
          <div className="flex items-center gap-2 px-3 py-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={stt.listening ? 'Stop listening' : 'Push to talk'}
                  onClick={handleMic}
                  disabled={!stt.supported || state === 'thinking'}
                  className={`relative h-10 w-10 rounded-full border hud-border ${
                    stt.listening
                      ? 'border-[var(--hud-amber)] bg-[color-mix(in_oklab,var(--hud-amber)_18%,transparent)] hud-glow-strong'
                      : 'text-[var(--hud)] hover:hud-glow'
                  }`}
                >
                  {stt.listening && (
                    <>
                      <motion.span
                        className="absolute inset-0 rounded-full border-2 border-[var(--hud-amber)]"
                        animate={{ scale: [1, 1.4], opacity: [0.6, 0] }}
                        transition={{ duration: 1.2, repeat: Infinity, ease: 'easeOut' }}
                      />
                      <motion.span
                        className="absolute inset-0 rounded-full border-2 border-[var(--hud-amber)]"
                        animate={{ scale: [1, 1.7], opacity: [0.4, 0] }}
                        transition={{ duration: 1.2, repeat: Infinity, ease: 'easeOut', delay: 0.3 }}
                      />
                    </>
                  )}
                  <Radio className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">
                {stt.supported ? 'Push to talk (V)' : 'Voice not supported in this browser'}
              </TooltipContent>
            </Tooltip>

            {/* Status / transcript */}
            <button
              onClick={() => setExpanded((v) => !v)}
              className="flex min-w-0 flex-1 items-center gap-2 px-1 text-left"
              aria-expanded={expanded}
              aria-label="Toggle dock"
            >
              <HUDTag tone={state === 'error' ? 'danger' : state === 'idle' ? 'muted' : 'hud'}>
                {state}
              </HUDTag>
              <div className="min-w-0 flex-1">
                {partial ? (
                  <motion.p
                    key={partial}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="hud-mono truncate text-[11px] text-[var(--hud-amber)]"
                  >
                    “{partial}”
                  </motion.p>
                ) : lastMsg ? (
                  <p className="truncate text-xs text-muted-foreground">
                    <span className="hud-text-dim">{lastMsg.role}:</span>{' '}
                    {lastMsg.content.slice(0, 80)}
                  </p>
                ) : (
                  <p className="hud-mono truncate text-[11px] text-muted-foreground">
                    awaiting command — say “open dashboard”
                  </p>
                )}
              </div>
              {expanded ? <ChevronDown className="h-4 w-4 hud-text-dim" /> : <ChevronUp className="h-4 w-4 hud-text-dim" />}
            </button>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={muted ? 'Unmute assistant voice' : 'Mute assistant voice'}
                  onClick={handleMute}
                  className="h-9 w-9 text-[var(--hud)] hover:bg-[color-mix(in_oklab,var(--hud)_15%,transparent)]"
                >
                  {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">{muted ? 'Voice muted' : 'Voice on'}</TooltipContent>
            </Tooltip>

            {(state === 'thinking' || state === 'speaking' || stt.listening) && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Stop"
                onClick={handleStop}
                className="h-9 w-9 text-[var(--hud-danger)] hover:bg-[color-mix(in_oklab,var(--hud-danger)_15%,transparent)]"
              >
                <Square className="h-3 w-3" />
              </Button>
            )}
          </div>

          {/* Expanded panel */}
          <AnimatePresence initial={false}>
            {expanded && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden border-t hud-border"
              >
                <div className="px-3 py-3">
                  {/* Quick links */}
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {(['dashboard', 'assistant', 'systems', 'devices', 'logs', 'settings'] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => {
                          setModule(m);
                          setExpanded(false);
                        }}
                        className="hud-mono hud-clip-sm border hud-border bg-card/30 px-2 py-1 text-[10px] uppercase hud-tracking text-muted-foreground transition hover:hud-text hover:hud-bg"
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  {/* Text input */}
                  <form onSubmit={handleSubmit} className="flex items-center gap-2">
                    <input
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      placeholder={state === 'thinking' ? 'Minnie is thinking…' : 'Type a command or question'}
                      disabled={state === 'thinking'}
                      className="hud-mono h-9 flex-1 rounded-sm border hud-border bg-card/40 px-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:hud-glow"
                    />
                    <Button
                      type="submit"
                      disabled={state === 'thinking' || !text.trim()}
                      className="hud-clip-sm hud-mono hud-tracking border hud-border hud-bg text-[var(--hud)] hover:hud-glow"
                    >
                      SEND
                    </Button>
                  </form>
                  <p className="hud-mono mt-2 text-[10px] hud-text-dim">
                    Voice commands work from anywhere — try <span className="hud-text">“switch theme”</span>,{' '}
                    <span className="hud-text">“show devices”</span>,{' '}
                    <span className="hud-text">“open music”</span>, or{' '}
                    <span className="hud-text">“set volume to 50”</span>.
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    </TooltipProvider>
  );
}
