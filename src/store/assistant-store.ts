'use client';

import { create } from 'zustand';
import type {
  AssistantState,
  ChatMessageDto,
  CommandDto,
  ModuleId,
  SystemAction,
} from '@/types/jarvis';
import { DEFAULT_PREFERENCES, type UserPreferencesDto } from '@/types/jarvis';

/**
 * Central assistant store — voice state, chat state, current module,
 * the last command (used to drive in-app automation from voice),
 * and the dispatched system action (drives the virtual desktop).
 *
 * Persisted to localStorage so a refresh doesn't lose the transcript.
 */

interface AssistantStore {
  // Voice / orb state
  state: AssistantState;
  partialTranscript: string; // live STT text while listening

  // Chat
  conversationId: string | null;
  messages: ChatMessageDto[];
  streamingText: string; // in-flight assistant token accumulator

  // Module routing
  module: ModuleId;

  // Last command (so any component can react — e.g. toggle theme)
  lastCommand: CommandDto | null;

  // Last dispatched system action (drives the Systems / virtual desktop module)
  systemAction: SystemAction | null;

  // Preferences (hydrated from /api/jarvis/preferences)
  preferences: UserPreferencesDto;
  preferencesHydrated: boolean;

  // Actions
  setState: (s: AssistantState) => void;
  setPartialTranscript: (t: string) => void;
  setConversation: (id: string | null) => void;
  appendMessage: (m: ChatMessageDto) => void;
  setMessages: (m: ChatMessageDto[]) => void;
  appendDelta: (d: string) => void;
  finalizeStreaming: (id: string, model?: string) => void;
  resetStreaming: () => void;
  setModule: (m: ModuleId) => void;
  setLastCommand: (c: CommandDto | null) => void;
  dispatchSystemAction: (a: SystemAction) => void;
  setPreferences: (p: Partial<UserPreferencesDto>) => void;
  hydratePreferences: (p: UserPreferencesDto) => void;
}

const STORAGE_KEY = 'jarvis-assistant-v1';

function loadInitial(): Partial<AssistantStore> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return {
      conversationId: parsed.conversationId ?? null,
      messages: parsed.messages ?? [],
      module: parsed.module ?? 'dashboard',
      preferences: { ...DEFAULT_PREFERENCES, ...(parsed.preferences ?? {}) },
    };
  } catch {
    return {};
  }
}

export const useAssistantStore = create<AssistantStore>((set, get) => {
  const initial = loadInitial();
  return {
    state: 'idle',
    partialTranscript: '',
    conversationId: initial.conversationId ?? null,
    messages: initial.messages ?? [],
    streamingText: '',
    module: initial.module ?? 'dashboard',
    lastCommand: null,
    systemAction: null,
    preferences: initial.preferences ?? DEFAULT_PREFERENCES,
    preferencesHydrated: false,

    setState: (s) => set({ state: s }),
    setPartialTranscript: (t) => set({ partialTranscript: t }),
    setConversation: (id) => {
      set({ conversationId: id });
      void persist(get());
    },
    appendMessage: (m) => {
      const next = [...get().messages, m];
      set({ messages: next });
      void persist(get());
    },
    setMessages: (m) => {
      set({ messages: m });
      void persist(get());
    },
    appendDelta: (d) => set({ streamingText: get().streamingText + d }),
    finalizeStreaming: (id, model) => {
      const text = get().streamingText;
      if (!text) {
        set({ streamingText: '' });
        return;
      }
      const msg: ChatMessageDto = {
        id,
        conversationId: get().conversationId ?? 'pending',
        role: 'assistant',
        content: text,
        model: model ?? null,
        createdAt: new Date().toISOString(),
      };
      const next = [...get().messages, msg];
      set({ messages: next, streamingText: '' });
      void persist(get());
    },
    resetStreaming: () => set({ streamingText: '' }),
    setModule: (m) => {
      set({ module: m });
      void persist(get());
    },
    setLastCommand: (c) => set({ lastCommand: c }),
    dispatchSystemAction: (a) => set({ systemAction: a }),
    setPreferences: (p) => {
      const next = { ...get().preferences, ...p };
      set({ preferences: next });
      void persist(get());
    },
    hydratePreferences: (p) => {
      const merged = { ...get().preferences, ...p };
      set({ preferences: merged, preferencesHydrated: true });
      void persist(get());
    },
  };
});

function persist(s: AssistantStore) {
  if (typeof window === 'undefined') return;
  try {
    const slice = {
      conversationId: s.conversationId,
      messages: s.messages.slice(-50),
      module: s.module,
      preferences: s.preferences,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slice));
  } catch {
    /* quota / private mode */
  }
}
