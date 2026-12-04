/**
 * Shared DTO / domain types for the JARVIS assistant.
 *
 * These intentionally mirror the contract a real .NET API would expose
 * (PascalCase DTOs can be derived from these via a thin mapper), so the
 * frontend can be re-pointed to a .NET base URL with no shape changes.
 */

export type AssistantState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error';

export type MessageRole = 'user' | 'assistant' | 'system';

export interface ChatMessageDto {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  model?: string | null;
  tokens?: number;
  createdAt: string; // ISO
}

export interface ConversationDto {
  id: string;
  title: string;
  summary?: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChatRequestDto {
  conversationId?: string;
  message: string;
  history?: Pick<ChatMessageDto, 'role' | 'content'>[];
  voice?: boolean;
  model?: string;
}

export interface ClientActionHint {
  type: 'tel' | 'mailto' | 'open_url' | 'sketch';
  value: string;
  label?: string;
}

/** A streamed chat chunk — same shape as a real SSE chunk from a .NET endpoint. */
export interface ChatStreamChunk {
  type: 'token' | 'meta' | 'done' | 'error';
  delta?: string;
  conversationId?: string;
  messageId?: string;
  model?: string;
  error?: string;
  clientAction?: ClientActionHint;
}

export interface CommandDto {
  id: string;
  transcript: string;
  intent?: string | null;
  target?: string | null;
  payload?: Record<string, unknown> | null;
  status: 'executed' | 'failed' | 'pending';
  latencyMs?: number;
  createdAt: string;
}

export type DeviceKind =
  | 'sensor'
  | 'display'
  | 'gateway'
  | 'iot'
  | 'workstation';

export type DeviceStatus = 'online' | 'offline' | 'standby' | 'error';

export interface DeviceDto {
  id: string;
  name: string;
  kind: DeviceKind;
  location?: string | null;
  status: DeviceStatus;
  vendor?: string | null;
  firmware?: string | null;
  metadata?: Record<string, unknown> | null;
  lastSeenAt: string;
}

export type MetricKind = 'cpu' | 'memory' | 'network' | 'latency' | 'inference';

export interface MetricSnapshotDto {
  id: string;
  kind: MetricKind;
  value: number;
  unit: string;
  source: string;
  createdAt: string;
}

export interface MetricSeriesDto {
  kind: MetricKind;
  unit: string;
  points: { t: string; v: number }[];
}

export interface VoiceSettingsDto {
  pushToTalk: boolean;
  autoSpeak: boolean;
  rate: number; // 0.5 - 2
  pitch: number; // 0 - 2
  volume: number; // 0 - 1
  preferredVoiceURI?: string | null;
}

export interface UserPreferencesDto {
  theme: 'dark' | 'light';
  reducedMotion: boolean;
  voice: VoiceSettingsDto;
  defaultModel: string;
  persona: 'minnie' | 'jarvis' | 'friday' | 'custom';
}

export const DEFAULT_PREFERENCES: UserPreferencesDto = {
  theme: 'dark',
  reducedMotion: false,
  defaultModel: 'glm-4.6',
  persona: 'minnie',
  voice: {
    pushToTalk: true,
    autoSpeak: true,
    rate: 1,
    pitch: 1,
    volume: 1,
    preferredVoiceURI: null,
  },
};

/** Tab / module identifiers used by the page switcher. */
export type ModuleId =
  | 'dashboard'
  | 'assistant'
  | 'systems'
  | 'devices'
  | 'logs'
  | 'settings';

/* ------------------------------------------------------------------ */
/* System-control intents — the J.A.R.V.I.S. "auto-click / auto-update" */
/* contract. These let a voice command drive the virtual desktop:      */
/*   open / close / focus / click / update / scroll / type             */
/*                                                                     */
/* In production these same intents are forwarded to an Electron /     */
/* Tauri bridge that performs the equivalent native OS action.         */
/* ------------------------------------------------------------------ */

export type SystemIntent =
  | 'system.open'    // open an app window by name
  | 'system.close'   // close an app window by name
  | 'system.focus'   // bring a window to front
  | 'system.click'   // click a named control inside an app
  | 'system.update'  // set a numeric/string value on an app control
  | 'system.scroll'  // scroll a window or list
  | 'system.type'    // type text into a focused input
  | 'system.minimize'
  | 'system.tile';

/** A high-level action dispatched to the Systems (virtual desktop) module. */
export interface SystemAction {
  id: string;
  intent: SystemIntent;
  appId?: string;          // target app, e.g. "music"
  control?: string;        // target control inside the app, e.g. "play"
  value?: string | number; // for system.update / system.type
  text?: string;           // for system.type
  direction?: 'up' | 'down'; // for system.scroll
  ts: number;
}
