/**
 * Frontend client for the mock-.NET JARVIS API.
 *
 * Every method here corresponds to a real endpoint contract:
 *   GET    /api/jarvis/conversations
 *   POST   /api/jarvis/conversations
 *   GET    /api/jarvis/conversations/:id/messages
 *   POST   /api/jarvis/chat            (streaming SSE)
 *   POST   /api/jarvis/vision          (VLM image description)
 *   GET    /api/jarvis/commands
 *   POST   /api/jarvis/commands
 *   GET    /api/jarvis/preferences
 *   PATCH  /api/jarvis/preferences
 *   GET    /api/devices
 *   PATCH  /api/devices/:id            (toggle status — voice-driven)
 *   GET    /api/metrics?kind=cpu&window=60
 *
 * In production these would resolve against a .NET base URL —
 * only the host changes, the path/contract stays identical.
 */

import type {
  ChatMessageDto,
  ChatStreamChunk,
  CommandDto,
  ConversationDto,
  DeviceDto,
  MetricSeriesDto,
  ModuleId,
  UserPreferencesDto,
} from '@/types/jarvis';

const BASE = ''; // relative — goes through the Caddy gateway

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`${res.status} ${res.statusText}: ${text}`);
  }
  return (await res.json()) as T;
}

export const jarvisClient = {
  // ---- Conversations ----
  async listConversations(): Promise<ConversationDto[]> {
    return json(await fetch(`${BASE}/api/jarvis/conversations`, { cache: 'no-store' }));
  },

  async createConversation(title = 'New thread'): Promise<ConversationDto> {
    return json(
      await fetch(`${BASE}/api/jarvis/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      }),
    );
  },

  async getMessages(conversationId: string): Promise<ChatMessageDto[]> {
    return json(
      await fetch(`${BASE}/api/jarvis/conversations/${conversationId}/messages`, {
        cache: 'no-store',
      }),
    );
  },

  // ---- Chat (streaming) ----
  /**
   * Stream a chat turn. Calls onChunk for every SSE event, returns the
   * finalized assistant message.
   */
  async streamChat(
    req: {
      conversationId?: string;
      message: string;
      history?: { role: 'user' | 'assistant' | 'system'; content: string }[];
      voice?: boolean;
    },
    onChunk: (chunk: ChatStreamChunk) => void,
    signal?: AbortSignal,
  ): Promise<string> {
    const res = await fetch(`${BASE}/api/jarvis/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(req),
      signal,
    });

    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`chat stream failed: ${res.status} ${text}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // SSE frames are separated by a blank line.
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        for (const line of frame.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          try {
            const chunk = JSON.parse(payload) as ChatStreamChunk;
            if (chunk.type === 'token' && chunk.delta) full += chunk.delta;
            onChunk(chunk);
          } catch {
            /* ignore malformed frame */
          }
        }
      }
    }
    return full;
  },

  // ---- Commands ----
  async listCommands(limit = 50): Promise<CommandDto[]> {
    return json(await fetch(`${BASE}/api/jarvis/commands?limit=${limit}`, { cache: 'no-store' }));
  },

  async logCommand(cmd: Omit<CommandDto, 'id' | 'createdAt'>): Promise<CommandDto> {
    return json(
      await fetch(`${BASE}/api/jarvis/commands`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cmd),
      }),
    );
  },

  // ---- Preferences ----
  async getPreferences(): Promise<UserPreferencesDto> {
    return json(await fetch(`${BASE}/api/jarvis/preferences`, { cache: 'no-store' }));
  },

  async patchPreferences(patch: Partial<UserPreferencesDto>): Promise<UserPreferencesDto> {
    return json(
      await fetch(`${BASE}/api/jarvis/preferences`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }),
    );
  },

  // ---- Devices ----
  async listDevices(): Promise<DeviceDto[]> {
    return json(await fetch(`${BASE}/api/devices`, { cache: 'no-store' }));
  },

  /** Toggle a device's status by id (voice-driven automation). */
  async toggleDevice(id: string, status: DeviceDto['status']): Promise<DeviceDto> {
    return json(
      await fetch(`${BASE}/api/devices/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      }),
    );
  },

  // ---- Vision (VLM) ----
  /**
   * Ask JARVIS to describe an image. `image` must be a data URL
   * (e.g. `data:image/jpeg;base64,...`).
   */
  async describeImage(image: string, prompt?: string): Promise<{
    description: string;
    model: string;
    elapsedMs: number;
  }> {
    return json(
      await fetch(`${BASE}/api/jarvis/vision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image, prompt }),
      }),
    );
  },

  // ---- Metrics ----
  async getMetrics(kind: string, window = 60): Promise<MetricSeriesDto> {
    return json(await fetch(`${BASE}/api/metrics?kind=${kind}&window=${window}`, { cache: 'no-store' }));
  },

  // ---- Windows OS Automation ----
  async listWindowsApps(refresh = false): Promise<{
    apps: { name: string; appId: string; source: string; keywords?: string[] }[];
    platform: string;
  }> {
    return json(
      await fetch(`${BASE}/api/windows/apps${refresh ? '?refresh=1' : ''}`, {
        cache: 'no-store',
      }),
    );
  },

  async executeWindowsCommand(
    payload: { command: string } | { descriptor: Record<string, unknown> },
  ): Promise<{
    handled: boolean;
    results: { ok: boolean; action: string; summary: string; detail?: string }[];
    summary: string;
  }> {
    return json(
      await fetch(`${BASE}/api/windows/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    );
  },

  /** Helper: fire an intent to the command log without awaiting. */
  reportIntent(transcript: string, intent: string, target?: string, status: CommandDto['status'] = 'executed') {
    void this.logCommand({
      transcript,
      intent,
      target,
      status,
      payload: null,
    });
  },

  /** Helper used by voice commands to switch modules. */
  targetToModule(target?: string): ModuleId | null {
    switch (target) {
      case 'dashboard':
        return 'dashboard';
      case 'assistant':
        return 'assistant';
      case 'systems':
        return 'systems';
      case 'devices':
        return 'devices';
      case 'logs':
        return 'logs';
      case 'settings':
        return 'settings';
      default:
        return null;
    }
  },
};
