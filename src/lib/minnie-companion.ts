import type { PugSoundKind } from '@/lib/voice/pug-sounds';

export type PugAnimation =
  | 'idle'
  | 'walk'
  | 'sit'
  | 'tilt_head'
  | 'bark_soft'
  | 'bark_loud'
  | 'wave'
  | 'tail_wag'
  | 'sleep';

export interface CompanionBubble {
  cloud_text: string;
  animation: PugAnimation;
  sound: PugSoundKind;
  actions?: string[];
}

export interface CompanionReminder {
  id: string;
  text: string;
  dueAt: number;
  fired: boolean;
}

export interface CompanionTrackerState {
  lastMorningDate: string;
  breakIntervalMin: number;
  continuousSeconds: number;
  snoozeUntil: number;
  escalationCount: number;
  reminders: CompanionReminder[];
}

const STORAGE_KEY = 'minnie_companion_tracker_v1';

function todayStamp(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function loadCompanionTracker(): CompanionTrackerState {
  if (typeof window === 'undefined') {
    return {
      lastMorningDate: '',
      breakIntervalMin: 0,
      continuousSeconds: 0,
      snoozeUntil: 0,
      escalationCount: 0,
      reminders: [],
    };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CompanionTrackerState>;
      return {
        lastMorningDate: parsed.lastMorningDate ?? '',
        breakIntervalMin: parsed.breakIntervalMin ?? 0,
        continuousSeconds: parsed.continuousSeconds ?? 0,
        snoozeUntil: parsed.snoozeUntil ?? 0,
        escalationCount: parsed.escalationCount ?? 0,
        reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
      };
    }
  } catch {
    /* ignore corrupted local state */
  }
  return {
    lastMorningDate: '',
    breakIntervalMin: 0,
    continuousSeconds: 0,
    snoozeUntil: 0,
    escalationCount: 0,
    reminders: [],
  };
}

export function saveCompanionTracker(next: CompanionTrackerState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota errors */
  }
}

/**
 * Checks whether today's morning unlock greeting should fire once per day.
 */
export function checkMorningGreeting(state: CompanionTrackerState): {
  greeting: CompanionBubble | null;
  nextState: CompanionTrackerState;
} {
  const today = todayStamp();
  if (state.lastMorningDate === today) {
    return { greeting: null, nextState: state };
  }
  const nextState: CompanionTrackerState = {
    ...state,
    lastMorningDate: today,
    continuousSeconds: 0,
    escalationCount: 0,
  };
  saveCompanionTracker(nextState);
  return {
    greeting: {
      cloud_text: "Good morning PB! What break schedule and reminders should we set for today?",
      animation: 'tilt_head',
      sound: 'soft_woof',
      actions: ['Break 45m', 'Break 30m'],
    },
    nextState,
  };
}

/**
 * Parses spoken break interval or timed reminder commands like:
 * - "set breaks every 30 minutes"
 * - "remind me in 15 minutes to drink water"
 */
export function tryParseCompanionScheduleCommand(text: string): {
  handled: boolean;
  bubble?: CompanionBubble;
  updater?: (s: CompanionTrackerState) => CompanionTrackerState;
} {
  const lower = text.toLowerCase().trim();

  const breakEvery = lower.match(/\bbreak(?:s| schedule)?\s+(?:every\s+)?(\d{1,3})\s*(?:min|mins|minutes?)\b/);
  if (breakEvery) {
    const mins = Math.max(5, Math.min(180, Number(breakEvery[1])));
    return {
      handled: true,
      bubble: {
        cloud_text: `Got it PB, I'll remind you to take a break every ${mins} minutes!`,
        animation: 'sit',
        sound: 'soft_woof',
      },
      updater: (s) => ({ ...s, breakIntervalMin: mins, escalationCount: 0 }),
    };
  }

  const remindIn = text.match(/^remind\s+me\s+in\s+(\d{1,3})\s*(min|mins|minutes?|hr|hrs|hours?)\s+(?:to\s+)?(.+)$/i);
  if (remindIn) {
    const n = Number(remindIn[1]);
    const isHour = /^hr|^hour/i.test(remindIn[2]);
    const ms = n * (isHour ? 3600000 : 60000);
    const task = remindIn[3].trim();
    const rem: CompanionReminder = {
      id: `rem-${Date.now()}`,
      text: task,
      dueAt: Date.now() + ms,
      fired: false,
    };
    return {
      handled: true,
      bubble: {
        cloud_text: `On it PB! I'll bark in ${n} ${isHour ? 'hr' : 'min'} to remind you: ${task}.`,
        animation: 'tilt_head',
        sound: 'soft_woof',
      },
      updater: (s) => ({ ...s, reminders: [...s.reminders.slice(-15), rem] }),
    };
  }

  return { handled: false };
}

/**
 * Evaluates whether continuous screen time or a reminder has come due.
 */
export function evaluateBreakOrReminder(state: CompanionTrackerState): {
  alert: CompanionBubble | null;
  nextState: CompanionTrackerState;
} {
  const now = Date.now();
  const dueRem = state.reminders.find((r) => !r.fired && now >= r.dueAt);
  if (dueRem) {
    const nextState: CompanionTrackerState = {
      ...state,
      reminders: state.reminders.map((r) => (r.id === dueRem.id ? { ...r, fired: true } : r)),
    };
    saveCompanionTracker(nextState);
    return {
      alert: {
        cloud_text: `*Woof!* Reminder for PB: ${dueRem.text}.`,
        animation: 'bark_soft',
        sound: 'soft_woof',
        actions: ['Done', 'Snooze 10m'],
      },
      nextState,
    };
  }

  const thresholdSec = state.breakIntervalMin * 60;
  if (state.breakIntervalMin > 0 && state.continuousSeconds >= thresholdSec && now >= state.snoozeUntil) {
    const escalated = state.escalationCount >= 1;
    const nextState: CompanionTrackerState = {
      ...state,
      escalationCount: state.escalationCount + 1,
      snoozeUntil: now + 5 * 60 * 1000,
    };
    saveCompanionTracker(nextState);
    return {
      alert: escalated
        ? {
            cloud_text: '*BARK!* Seriously PB, step away from the screen for 5 minutes!',
            animation: 'bark_loud',
            sound: 'loud_bark',
            actions: ['Take Break', 'Snooze 10m'],
          }
        : {
            cloud_text: "Screen time's creeping up, PB—5-minute stretch?",
            animation: 'tilt_head',
            sound: 'soft_woof',
            actions: ['Take Break', 'Snooze 10m'],
          },
      nextState,
    };
  }

  return { alert: null, nextState: state };
}

/**
 * Safely keeps cloud bubble replies concise (max 2 short sentences) and strips raw JSON if present.
 */
export function formatCloudReply(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { cloud_text?: string };
      if (parsed.cloud_text) return parsed.cloud_text.trim();
    } catch {
      /* treat as normal text */
    }
  }
  return trimmed
    .replace(/[`*_#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
