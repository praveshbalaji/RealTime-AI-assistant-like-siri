'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MessageSquare, Eye } from 'lucide-react';
import { jarvisClient } from '@/lib/jarvis-client';
import { useAssistantStore } from '@/store/assistant-store';
import { useStreamingChat } from './hooks/useStreamingChat';
import { HUDPanel } from '@/components/hud';
import { ChatThread, ChatControls, ChatHeader } from './components/ChatThread';
import { OrbStage, VoiceControls } from './components/OrbStage';
import { VisionPanel } from './components/VisionPanel';

type Tab = 'chat' | 'vision';

export function AssistantModule() {
  const messages = useAssistantStore((s) => s.messages);
  const setMessages = useAssistantStore((s) => s.setMessages);
  const conversationId = useAssistantStore((s) => s.conversationId);
  const state = useAssistantStore((s) => s.state);
  const preferences = useAssistantStore((s) => s.preferences);
  const hydratePreferences = useAssistantStore((s) => s.hydratePreferences);
  const [tab, setTab] = useState<Tab>('chat');

  const { send, tts } = useStreamingChat();

  // Hydrate preferences + the active conversation from the server on first mount
  useEffect(() => {
    jarvisClient
      .getPreferences()
      .then((p) => hydratePreferences(p))
      .catch(() => {});
    if (conversationId) {
      jarvisClient.getMessages(conversationId).then((m) => setMessages(m)).catch(() => {});
    } else {
      // No active conversation: load the most recent one
      jarvisClient
        .listConversations()
        .then((convos) => {
          if (convos.length === 0) return jarvisClient.createConversation('Welcome aboard');
          return convos[0];
        })
        .then((c) => {
          useAssistantStore.getState().setConversation(c.id);
          return jarvisClient.getMessages(c.id);
        })
        .then((m) => setMessages(m))
        .catch(() => {});
    }
  }, []);

  return (
    <div className="grid gap-4 p-4 md:grid-cols-[1fr_1.1fr] md:p-6">
      {/* Left: Orb stage */}
      <HUDPanel
        title="Core Matrix"
        subtitle="assistant core · 3D reactor"
        scanlines
        bodyClassName="p-0"
        className="min-h-[420px]"
      >
        <OrbStage />
        <div className="border-t hud-border p-4">
          <VoiceControls />
        </div>
      </HUDPanel>

      {/* Right: tabbed chat / vision */}
      <div className="flex min-h-[420px] flex-col gap-4">
        {/* Tab switcher */}
        <div className="flex gap-1">
          <TabButton active={tab === 'chat'} onClick={() => setTab('chat')} icon={MessageSquare} label="Conversation" />
          <TabButton active={tab === 'vision'} onClick={() => setTab('vision')} icon={Eye} label="Vision" />
        </div>

        <AnimatePresence mode="wait">
          {tab === 'chat' ? (
            <motion.div
              key="chat"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="contents"
            >
              <HUDPanel
                title="Conversation"
                subtitle="PB ↔ minnie"
                right={<span className="hud-mono text-[10px] hud-text-dim">{messages.length} msgs</span>}
                className="flex flex-1 flex-col"
                bodyClassName="flex flex-1 flex-col"
              >
                <ChatHeader state={state} conversationId={conversationId} />
                <ChatThread />
                <div className="mt-auto pt-3">
                  <ChatControls
                    thinking={state === 'thinking'}
                    ttsMuted={!preferences.voice.autoSpeak}
                    onToggleMute={() => {
                      const next = !preferences.voice.autoSpeak;
                      useAssistantStore.getState().setPreferences({
                        voice: { ...preferences.voice, autoSpeak: next },
                      });
                      if (!next) tts.cancel();
                    }}
                    onClear={() => setMessages([])}
                    onSubmit={(text) => {
                      void send(text, { voice: preferences.voice.autoSpeak });
                    }}
                  />
                </div>
              </HUDPanel>
            </motion.div>
          ) : (
            <motion.div
              key="vision"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <VisionPanel />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon: Icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof MessageSquare;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`hud-mono hud-clip-sm relative flex items-center gap-2 border px-3 py-2 text-[11px] uppercase hud-tracking transition ${
        active
          ? 'hud-border hud-bg hud-text hud-glow'
          : 'hud-border bg-card/30 text-muted-foreground hover:hud-text-soft hover:bg-card/40'
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}
