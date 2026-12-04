'use client';

import { useCallback, useRef } from 'react';
import { jarvisClient } from '@/lib/jarvis-client';
import { useAssistantStore } from '@/store/assistant-store';
import { useSpeechSynthesis } from './useVoice';
import { parseIntentWithSystem, type SystemActionDescriptor } from '@/lib/jarvis-engine';
import type { SystemAction, AssistantState, ChatMessageDto, CommandDto } from '@/types/jarvis';

/**
 * useStreamingChat — orchestrates a single chat turn:
 *
 *  1. Append the user message to the store.
 *  2. Parse intent (with system-intent support) and drive in-app action immediately.
 *  3. Set state to 'thinking'.
 *  4. Stream tokens from /api/jarvis/chat.
 *  5. On done, finalize the assistant message.
 *  6. If voice mode, set state to 'speaking' and TTS the reply.
 */
export function useStreamingChat() {
  const {
    conversationId,
    messages,
    setConversation,
    appendMessage,
    appendDelta,
    finalizeStreaming,
    setState: setAssistantState,
    setModule,
    setLastCommand,
    dispatchSystemAction,
    preferences,
  } = useAssistantStore();
  const tts = useSpeechSynthesis();
  const abortRef = useRef<AbortController | null>(null);

  const send = useCallback(
    async (
      text: string,
      opts: { voice?: boolean } = {},
    ): Promise<void> => {
      const trimmed = text.trim();
      if (!trimmed) return;

      // 1. Append the user message locally
      const userMsg: ChatMessageDto = {
        id: `local-${Date.now()}`,
        conversationId: conversationId ?? 'pending',
        role: 'user',
        content: trimmed,
        createdAt: new Date().toISOString(),
      };
      appendMessage(userMsg);

      // 2. Parse intent & drive in-app action immediately
      const intent = parseIntentWithSystem(trimmed);
      const cmd: CommandDto = {
        id: `cmd-${Date.now()}`,
        transcript: trimmed,
        intent: intent.intent,
        target: intent.target,
        payload: intent.payload ?? null,
        status: 'executed',
        createdAt: new Date().toISOString(),
      };
      setLastCommand(cmd);
      if (intent.intent !== 'chat') {
        void jarvisClient.logCommand(cmd).catch(() => {});
      }

      // System intent: dispatch to the virtual desktop, and switch to the
      // Systems module so the operator can see JARVIS "auto-clicking".
      if (intent.intent === 'system' && intent.payload?.systemAction) {
        const sys = intent.payload.systemAction as SystemActionDescriptor;
        const action: SystemAction = {
          id: `sa-${Date.now()}`,
          intent: sys.systemIntent,
          appId: sys.appId,
          control: sys.control,
          value: sys.value,
          text: sys.text,
          direction: sys.direction,
          ts: Date.now(),
        };
        dispatchSystemAction(action);
        // Bring the operator to the Systems module so they see the action land.
        setModule('systems');
      }

      if (intent.intent === 'navigate' && intent.target) {
        const target = jarvisClient.targetToModule(intent.target);
        if (target) setModule(target);
      }

      // Device control: find the matching device and toggle it server-side.
      if (intent.intent === 'device' && intent.target) {
        try {
          const devices = await jarvisClient.listDevices();
          const match = devices.find((d) =>
            d.name.toLowerCase().includes(intent.target!.toLowerCase()),
          );
          if (match) {
            const action = (intent.payload?.action as string) ?? 'toggle';
            const nextStatus =
              action === 'online'
                ? 'online'
                : action === 'standby'
                  ? 'standby'
                  : match.status === 'online'
                    ? 'standby'
                    : 'online';
            await jarvisClient.toggleDevice(match.id, nextStatus);
            // Broadcast so the Devices module refetches immediately.
            window.dispatchEvent(new CustomEvent('jarvis:refresh'));
          }
        } catch {
          /* non-fatal — the chat reply still flows */
        }
      }

      // Refresh: tell every listening hook to refetch.
      if (intent.intent === 'refresh') {
        window.dispatchEvent(new CustomEvent('jarvis:refresh'));
      }

      // Clear conversation transcript locally.
      if (intent.intent === 'clear') {
        useAssistantStore.getState().setMessages([]);
      }

      // 3. Set state to thinking
      const voice = opts.voice ?? preferences.voice.autoSpeak;
      const nextState: AssistantState = 'thinking';
      setAssistantState(nextState);

      // 4. Stream from the API
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const finalText = await jarvisClient.streamChat(
          {
            conversationId: conversationId ?? undefined,
            message: trimmed,
            history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
            voice,
          },
          (chunk) => {
            if (chunk.type === 'meta' && chunk.conversationId && !conversationId) {
              setConversation(chunk.conversationId);
            } else if (chunk.type === 'token' && chunk.delta) {
              appendDelta(chunk.delta);
            }
            if (chunk.clientAction && typeof window !== 'undefined' && !window.jarvisDesktop?.isElectron) {
              const act = chunk.clientAction;
              if (act.type === 'tel' || act.type === 'mailto') {
                window.location.href = act.value;
              } else if (act.type === 'open_url' || act.type === 'sketch') {
                window.open(act.value, '_blank', 'noopener');
              }
            }
          },
          controller.signal,
        );

        // 5. Finalize the assistant message
        finalizeStreaming(`srv-${Date.now()}`);

        // 6. TTS the reply if voice mode
        if (voice && finalText && tts.supported) {
          setAssistantState('speaking');
          tts.speak(finalText, {
            rate: preferences.voice.rate,
            pitch: preferences.voice.pitch,
            volume: preferences.voice.volume,
            voiceURI: preferences.voice.preferredVoiceURI,
            onEnd: () => setAssistantState('idle'),
          });
        } else {
          setAssistantState('idle');
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : 'unknown error';
        appendMessage({
          id: `err-${Date.now()}`,
          conversationId: conversationId ?? 'pending',
          role: 'system',
          content: `Link to Minnie core lost: ${message}. Re-establishing.`,
          createdAt: new Date().toISOString(),
        });
        setAssistantState('error');
        setTimeout(() => setAssistantState('idle'), 1800);
      } finally {
        abortRef.current = null;
      }
    },
    [
      conversationId,
      messages,
      appendMessage,
      appendDelta,
      finalizeStreaming,
      setConversation,
      setAssistantState,
      setModule,
      setLastCommand,
      dispatchSystemAction,
      preferences.voice,
      tts,
    ],
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    finalizeStreaming(`cancelled-${Date.now()}`);
    useAssistantStore.getState().setState('idle');
  }, [finalizeStreaming]);

  return { send, cancel, tts };
}
