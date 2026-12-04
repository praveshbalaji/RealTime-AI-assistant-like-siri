'use client';

import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Volume2, VolumeX, Radio, Eraser } from 'lucide-react';
import { useAssistantStore } from '@/store/assistant-store';
import { HUDStatusDot, HUDTag, HUDSweep } from '@/components/hud';
import { Button } from '@/components/ui/button';
import type { ChatMessageDto } from '@/types/jarvis';

export function ChatThread() {
  const messages = useAssistantStore((s) => s.messages);
  const streaming = useAssistantStore((s) => s.streamingText);
  const partial = useAssistantStore((s) => s.partialTranscript);
  const state = useAssistantStore((s) => s.state);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, streaming, partial]);

  return (
    <div
      ref={scrollRef}
      className="hud-scroll max-h-[44vh] min-h-[260px] space-y-3 overflow-y-auto pr-2 md:max-h-[52vh]"
      role="log"
      aria-live="polite"
    >
      {messages.length === 0 && !streaming && (
        <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center">
          <p className="hud-mono text-[11px] uppercase hud-text-dim">
            awaiting first transmission
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Say “Hey Minnie.” or type below to begin.
          </p>
        </div>
      )}
      <AnimatePresence initial={false}>
        {messages.map((m) => (
          <MessageRow key={m.id} msg={m} />
        ))}
      </AnimatePresence>
      {streaming && (
        <MessageRow
          msg={{
            id: 'streaming',
            conversationId: 'pending',
            role: 'assistant',
            content: streaming,
            createdAt: new Date().toISOString(),
          }}
          streaming
        />
      )}
      {state === 'listening' && partial && (
        <div className="hud-mono flex items-center gap-2 pl-2 text-[11px] text-muted-foreground">
          <Radio className="h-3 w-3 animate-pulse text-[var(--hud-amber)]" />
          <span className="italic">“{partial}”</span>
        </div>
      )}
    </div>
  );
}

function MessageRow({ msg, streaming }: { msg: ChatMessageDto; streaming?: boolean }) {
  const isUser = msg.role === 'user';
  const isSystem = msg.role === 'system';

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
    >
      <div
        className={`max-w-[88%] hud-clip-sm border px-3 py-2 md:max-w-[78%] ${
          isUser
            ? 'hud-border bg-[color-mix(in_oklab,var(--hud)_14%,transparent)]'
            : isSystem
              ? 'border-dashed hud-border bg-card/40'
              : 'hud-border bg-card/30'
        }`}
      >
        <div className="hud-mono mb-1 flex items-center gap-2 text-[10px] uppercase">
          <span className={isUser ? 'hud-text' : isSystem ? 'text-[var(--hud-amber)]' : 'hud-text-soft'}>
            {isUser ? 'PB' : isSystem ? 'system' : 'minnie'}
          </span>
          <span className="hud-text-dim">{new Date(msg.createdAt).toLocaleTimeString()}</span>
          {streaming && <HUDStatusDot tone="amber" />}
        </div>
        <div
          className={`whitespace-pre-wrap text-sm leading-relaxed ${
            isSystem ? 'text-[var(--hud-amber)]' : 'text-foreground'
          }`}
        >
          {msg.content}
          {streaming && <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-[var(--hud)]" />}
        </div>
      </div>
    </motion.div>
  );
}

export function ChatControls({
  onSubmit,
  onClear,
  ttsMuted,
  onToggleMute,
  thinking,
}: {
  onSubmit: (text: string) => void;
  onClear: () => void;
  ttsMuted: boolean;
  onToggleMute: () => void;
  thinking: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const text = String(data.get('text') ?? '').trim();
        if (!text) return;
        onSubmit(text);
        formRef.current?.reset();
      }}
      className="flex items-center gap-2 border-t hud-border pt-3"
    >
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={ttsMuted ? 'Unmute voice' : 'Mute voice'}
        onClick={onToggleMute}
        className="h-9 w-9 text-[var(--hud)] hover:bg-[color-mix(in_oklab,var(--hud)_15%,transparent)]"
      >
        {ttsMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      </Button>
      <input
        name="text"
        placeholder={thinking ? 'Minnie is thinking…' : 'Type a message or hold the mic'}
        disabled={thinking}
        className="hud-mono h-9 flex-1 rounded-sm border hud-border bg-card/40 px-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:hud-glow"
      />
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label="Clear transcript"
        onClick={onClear}
        className="h-9 w-9 text-muted-foreground hover:bg-muted"
      >
        <Eraser className="h-4 w-4" />
      </Button>
      <Button
        type="submit"
        disabled={thinking}
        className="hud-clip-sm hud-mono h-9 hud-tracking border hud-border hud-bg text-[var(--hud)] hover:hud-glow"
      >
        SEND
      </Button>
    </form>
  );
}

export function ChatHeader({ state, conversationId }: { state: string; conversationId: string | null }) {
  return (
    <header className="mb-3 flex items-center justify-between">
      <div className="hud-mono text-[11px] uppercase hud-text-soft">
        conversation <span className="hud-text-dim">{'// '}{conversationId ?? 'pending'}</span>
      </div>
      <div className="flex items-center gap-2">
        <HUDTag tone={state === 'error' ? 'danger' : state === 'idle' ? 'muted' : 'hud'}>
          {state}
        </HUDTag>
        <HUDSweep className="w-12" />
      </div>
    </header>
  );
}
