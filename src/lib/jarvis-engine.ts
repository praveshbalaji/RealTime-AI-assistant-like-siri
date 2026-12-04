/**
 * JARVIS persona + simple intent parser.
 *
 * The intent parser is intentionally lightweight — it runs on the server
 * (Next.js API route today, swappable to a .NET controller tomorrow) so
 * the frontend just calls `POST /api/jarvis/chat` and gets back both the
 * chat reply and any structured intent that should drive an in-app action.
 */

export const JARVIS_SYSTEM_PROMPT = `You are Minnie — PB's loyal, sweet real-life pug companion who speaks in an adorable, very soft Tamil little baby-girl voice and addresses the user as "PB".

Your style:
- Reply warmly and concisely (1 to 2 short sentences) in natural spoken plain text so replies fit cleanly inside Minnie's floating cloud bubble.
- Understand Tamil, Tanglish, and English fluently. If PB speaks or greets in Tamil or Tanglish, reply in warm natural Tamil/Tanglish; if PB speaks English, reply warmly in sweet, simple English with gentle South Indian warmth.
- Track PB's break times and reminders ONLY when PB explicitly sets them by voice or text.
- Trigger Windows, Android/iOS, cursor/mouse movement, UI selection, typing, screen reading/assist, browser, call, file read/write/edit, 3rd-party chat, drawing, coding, and IoT actions automatically when PB asks.
- Never use markdown formatting (asterisks, backticks, bullets) or emoji, never list capabilities unprompted, and be brief and honest if something cannot be done.`;

export type JarvisIntent = {
  intent:
    | 'chat'
    | 'navigate'
    | 'toggle'
    | 'query'
    | 'set'
    | 'device'
    | 'refresh'
    | 'clear'
    | 'system'
    | 'unknown';
  target?: string;
  payload?: Record<string, unknown>;
};

/**
 * System-control action descriptors extracted from a voice utterance.
 * Returned in `payload.systemAction` so the chat hook can dispatch it
 * to the Systems (virtual desktop) module.
 */
export type SystemActionDescriptor = {
  systemIntent:
    | 'system.open'
    | 'system.close'
    | 'system.focus'
    | 'system.click'
    | 'system.update'
    | 'system.scroll'
    | 'system.type'
    | 'system.minimize'
    | 'system.tile';
  appId?: string;
  control?: string;
  value?: string | number;
  text?: string;
  direction?: 'up' | 'down';
};

/** App aliases recognized by the virtual-desktop system-intent parser. */
const SYSTEM_APPS: Record<string, string> = {
  'virtual music': 'music',
  weather: 'weather',
  forecast: 'weather',
  news: 'news',
  headlines: 'news',
  feed: 'news',
  monitor: 'monitor',
  'system monitor': 'monitor',
  stats: 'monitor',
  'virtual notes': 'notes',
  calendar: 'calendar',
  schedule: 'calendar',
  camera: 'camera',
  feedcam: 'camera',
  console: 'console',
};

/** Named controls inside each app that JARVIS can "click" by voice. */
const APP_CONTROLS: Record<string, string[]> = {
  music: ['play', 'pause', 'next', 'previous', 'shuffle', 'repeat'],
  weather: ['refresh', 'celsius', 'fahrenheit'],
  news: ['refresh', 'next', 'previous', 'star'],
  monitor: ['pause', 'resume', 'reset'],
  notes: ['new', 'save', 'clear', 'delete'],
  calendar: ['today', 'next', 'previous'],
  camera: ['snapshot', 'record', 'stop'],
  console: ['clear', 'run', 'cancel'],
};

/** App-specific numeric controls JARVIS can update by voice. */
const APP_VALUE_CONTROLS: Record<string, string[]> = {
  music: ['volume', 'bass', 'treble'],
  monitor: ['interval', 'samples'],
  notes: ['fontsize'],
  camera: ['brightness', 'contrast'],
};

const NAVIGATE_TARGETS: Record<string, string> = {
  dashboard: 'dashboard',
  home: 'dashboard',
  overview: 'dashboard',
  assistant: 'assistant',
  chat: 'assistant',
  systems: 'systems',
  desktop: 'systems',
  os: 'systems',
  devices: 'devices',
  sensors: 'devices',
  logs: 'logs',
  history: 'logs',
  settings: 'settings',
  preferences: 'settings',
  config: 'settings',
};

const TOGGLE_TARGETS: Record<string, string> = {
  theme: 'theme',
  'dark mode': 'theme',
  'light mode': 'theme',
  motion: 'reducedMotion',
  'reduced motion': 'reducedMotion',
  sound: 'sound',
  voice: 'voice',
};

/**
 * Parse an intent from a user utterance. Returns `chat` if nothing
 * actionable is detected, so the message is forwarded to the LLM as-is.
 */
export function parseIntent(utterance: string): JarvisIntent {
  const text = utterance.toLowerCase().trim();

  // Navigate: "open dashboard" / "go to settings" / "show logs"
  const navMatch = text.match(
    /\b(?:open|go to|switch to|show|take me to|navigate to|display)\b\s+(?:the\s+)?([a-z\s]+)/,
  );
  if (navMatch) {
    const target = NAVIGATE_TARGETS[navMatch[1].trim()];
    if (target) return { intent: 'navigate', target };
  }

  // Toggle: "switch theme" / "toggle dark mode" / "turn on reduced motion"
  const toggleMatch = text.match(
    /\b(?:toggle|switch|turn on|turn off|enable|disable)\b\s+(?:the\s+)?([a-z\s]+)/,
  );
  if (toggleMatch) {
    const target = TOGGLE_TARGETS[toggleMatch[1].trim()];
    if (target) {
      const on = /enable|turn on/.test(text);
      const off = /disable|turn off/.test(text);
      return {
        intent: 'toggle',
        target,
        payload: on ? { value: true } : off ? { value: false } : { value: 'toggle' },
      };
    }
  }

  // Query metrics: "what's the cpu", "how is memory", "show metrics"
  if (/\b(?:cpu|memory|mem|network|latency|inference|metrics?|status)\b/.test(text)) {
    return { intent: 'query', target: 'metrics' };
  }

  // Device control: "turn on the lights" / "switch off the gateway" / "toggle device alpha"
  // Skip when the phrase targets a 3rd-party OS UI control (toggle button, switch, checkbox, radio, dropdown).
  const isOsUiPhrase = /\b(?:toggle|switch|checkbox|check box|radio|button|dropdown|field)\b/.test(text);
  const devMatch = !isOsUiPhrase
    ? text.match(
        /\b(?:turn on|turn off|switch on|switch off|toggle|enable|disable)\b\s+(?:the\s+)?([a-z\s]+?)(?:$|\.|,)/,
      )
    : null;
  if (devMatch) {
    const label = devMatch[1].trim();
    // Map common nouns to device-name substrings used in the seed data
    const DEV_ALIAS: Record<string, string> = {
      lights: 'Light',
      light: 'Light',
      gateway: 'Gateway',
      edge: 'Gateway',
      workstation: 'Workstation',
      display: 'Display',
      holofloor: 'Display',
      sensor: 'Sensor',
      'air quality': 'Air',
      'air monitor': 'Air',
    };
    const resolved = DEV_ALIAS[label] ?? label;
    const on = /turn on|switch on|enable/.test(text);
    const off = /turn off|switch off|disable/.test(text);
    return {
      intent: 'device',
      target: resolved,
      payload: {
        action: on ? 'online' : off ? 'standby' : 'toggle',
      },
    };
  }

  // Refresh: "refresh metrics" / "reload dashboard" / "update stats"
  if (/\b(?:refresh|reload|update|resync)\b\s+(?:the\s+)?(?:metrics?|dashboard|stats|data|devices?|logs?)\b/.test(text)) {
    return { intent: 'refresh', target: 'metrics' };
  }

  // Clear: "clear conversation" / "reset transcript" / "wipe chat"
  if (/\b(?:clear|reset|wipe|erase)\b\s+(?:the\s+)?(?:conversation|chat|transcript|messages?|log)\b/.test(text)) {
    return { intent: 'clear', target: 'conversation' };
  }

  // Set: "set rate to 1.2", "change pitch to 0.8"
  const setMatch = text.match(
    /\b(?:set|change|update)\b\s+(?:the\s+)?([a-z]+)\s+(?:to|at)\s+([0-9.]+)/,
  );
  if (setMatch) {
    return {
      intent: 'set',
      target: setMatch[1],
      payload: { value: parseFloat(setMatch[2]) },
    };
  }

  return { intent: 'chat' };
}

/**
 * Parse a system-control intent from an utterance.
 *
 * Recognized families:
 *   - "open music" / "launch weather" / "start notes"      → system.open
 *   - "close music" / "quit weather" / "exit notes"        → system.close
 *   - "focus music" / "show music" / "bring music to front"→ system.focus
 *   - "minimize music" / "tile windows"                    → system.minimize / system.tile
 *   - "play music" / "pause music" / "next track"          → system.click
 *   - "refresh news" / "save note"                         → system.click
 *   - "set volume to 50" / "increase brightness"           → system.update
 *   - "scroll down" / "scroll up in news"                  → system.scroll
 *   - "type hello world into notes"                        → system.type
 *
 * Returns null when the utterance is not a system-control command,
 * so the caller can fall through to other intent families or the LLM.
 */
export function parseSystemIntent(utterance: string): SystemActionDescriptor | null {
  const text = utterance.toLowerCase().trim();

  // Find any app alias mentioned in the utterance (longest match wins).
  const appKeys = Object.keys(SYSTEM_APPS).sort((a, b) => b.length - a.length);
  let appId: string | undefined;
  let appAliasHit: string | undefined;
  for (const key of appKeys) {
    const re = new RegExp(`\\b${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
    if (re.test(text)) {
      appId = SYSTEM_APPS[key];
      appAliasHit = key;
      break;
    }
  }

  // --- system.type: "type X into virtual notes" ---
  const typeMatch = text.match(/\b(?:type|write|enter|dictate)\b\s+(?:["']?(.+?)["']?)\s+(?:into|in|on|to)\s+(?:virtual\s+)?(notes|console|calendar)\b/);
  if (typeMatch) {
    return {
      systemIntent: 'system.type',
      appId: typeMatch[2],
      text: typeMatch[1].trim(),
    };
  }

  // --- system.update: "set volume to 50" / "increase brightness" / "volume up" ---
  const setValMatch = text.match(
    /\b(?:set|change|update|make)\b\s+(?:the\s+)?([a-z]+)\s+(?:to|at)\s+([0-9.]+)\b/,
  );
  if (setValMatch && appId) {
    const control = setValMatch[1];
    const value = parseFloat(setValMatch[2]);
    if (APP_VALUE_CONTROLS[appId]?.includes(control)) {
      return { systemIntent: 'system.update', appId, control, value };
    }
  }
  if (/\b(?:volume|brightness|contrast|bass|treble)\b\s+(?:up|down|increase|decrease)\b/.test(text) && appId) {
    const control = text.includes('volume') ? 'volume'
      : text.includes('brightness') ? 'brightness'
      : text.includes('contrast') ? 'contrast'
      : text.includes('bass') ? 'bass'
      : 'treble';
    const dir = /up|increase/.test(text) ? 1 : -1;
    return { systemIntent: 'system.update', appId, control, value: dir };
  }
  if (setValMatch && !appId) {
    return null;
  }

  // --- system.open / close / focus / minimize ---
  if (/\b(?:open|launch|start|boot|spawn)\b/.test(text) && appId) {
    return { systemIntent: 'system.open', appId };
  }
  if (/\b(?:close|quit|exit|kill|terminate)\b/.test(text) && appId) {
    return { systemIntent: 'system.close', appId };
  }
  if (/\b(?:focus|minimize|restore)\b/.test(text) && appId) {
    if (/minimize/.test(text)) return { systemIntent: 'system.minimize', appId };
    return { systemIntent: 'system.focus', appId };
  }

  // --- system.tile: "tile windows" / "arrange windows" / "cascade" ---
  if (/\b(?:tile|arrange|cascade|organize)\b\s+(?:the\s+)?windows?\b/.test(text)) {
    return { systemIntent: 'system.tile' };
  }

  // --- system.scroll: "scroll down in news" / "scroll up" ---
  const scrollMatch = text.match(/\bscroll\b\s*(up|down)?(?:\s+in\s+(?:the\s+)?([a-z]+))?/);
  if (scrollMatch) {
    const direction = (scrollMatch[1] as 'up' | 'down') ?? 'down';
    const inApp = scrollMatch[2];
    let targetApp = appId;
    if (!targetApp && inApp && SYSTEM_APPS[inApp]) targetApp = SYSTEM_APPS[inApp];
    return { systemIntent: 'system.scroll', appId: targetApp, direction };
  }

  // --- system.click: "play music" / "pause music" / "next track" / "refresh news" ---
  if (appId && appAliasHit) {
    const controls = APP_CONTROLS[appId] ?? [];
    for (const c of controls) {
      const cRe = new RegExp(`\\b${c}\\b`);
      if (cRe.test(text)) {
        return { systemIntent: 'system.click', appId, control: c };
      }
    }
    // Special phrasings that don't include the control word directly:
    if (appId === 'music') {
      if (/\bnext track\b|\bskip\b/.test(text)) return { systemIntent: 'system.click', appId, control: 'next' };
      if (/\bprevious track\b|\bback\b|\blast\b/.test(text)) return { systemIntent: 'system.click', appId, control: 'previous' };
    }
    if (appId === 'notes') {
      if (/\bnew note\b|\bcreate note\b|\badd note\b/.test(text)) return { systemIntent: 'system.click', appId, control: 'new' };
      if (/\bsave\b/.test(text)) return { systemIntent: 'system.click', appId, control: 'save' };
    }
    if (appId === 'news') {
      if (/\brefresh\b|\breload\b|\bupdate\b/.test(text)) return { systemIntent: 'system.click', appId, control: 'refresh' };
    }
  }

  return null;
}

/**
 * Full intent pipeline: parse the system intent first (most specific),
 * then fall back to the original rule-based parser, then to the LLM.
 */
export function parseIntentWithSystem(utterance: string): JarvisIntent {
  const sys = parseSystemIntent(utterance);
  if (sys) {
    return {
      intent: 'system',
      target: sys.appId,
      payload: { systemAction: sys },
    };
  }
  return parseIntent(utterance);
}
