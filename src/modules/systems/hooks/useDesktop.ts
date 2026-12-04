'use client';

import { create } from 'zustand';
import { useEffect, useRef } from 'react';
import type { SystemAction } from '@/types/jarvis';

/**
 * useDesktop — the virtual desktop window manager.
 *
 * State machine for the "Systems" module. Each open window is an instance
 * of a registered app (music / weather / news / monitor / notes / camera).
 * Windows can be opened, closed, focused, minimized, moved, and resized.
 *
 * Voice-driven actions from the assistant store land here via the
 * `applyAction()` method — that's the "auto-click / auto-update" pipeline.
 */

export interface DesktopWindow {
  id: string;            // unique window instance id
  appId: string;         // registered app id, e.g. "music"
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized: boolean;
  focused: boolean;
  // Per-window state scratchpad — apps read & write their own slice.
  state: Record<string, unknown>;
}

export interface ClickLogEntry {
  id: string;
  windowId: string;
  appId: string;
  control: string;
  label: string;
  ts: number;
}

interface DesktopStore {
  windows: DesktopWindow[];
  zTop: number;
  clickLog: ClickLogEntry[];
  pendingAction: SystemAction | null;   // consumed by individual apps

  openApp: (appId: string, title?: string) => string;
  closeWindow: (id: string) => void;
  focusWindow: (id: string) => void;
  minimizeWindow: (id: string) => void;
  restoreWindow: (id: string) => void;
  moveWindow: (id: string, x: number, y: number) => void;
  resizeWindow: (id: string, w: number, h: number) => void;
  tileAllWindows: () => void;
  setWindowState: (id: string, patch: Record<string, unknown>) => void;
  logClick: (entry: Omit<ClickLogEntry, 'id' | 'ts'>) => void;
  applyAction: (action: SystemAction) => void;
}

const DEFAULT_SIZE: Record<string, { w: number; h: number; title: string }> = {
  music:    { w: 360, h: 420, title: 'Music Player' },
  weather:  { w: 360, h: 380, title: 'Weather Forecast' },
  news:     { w: 420, h: 420, title: 'News Feed' },
  monitor:  { w: 480, h: 360, title: 'System Monitor' },
  notes:    { w: 380, h: 420, title: 'Notes' },
  calendar: { w: 420, h: 380, title: 'Calendar' },
  camera:   { w: 380, h: 340, title: 'Camera Feed' },
  console:  { w: 480, h: 320, title: 'Terminal' },
};

let idCounter = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now()}-${idCounter++}`;

export const useDesktopStore = create<DesktopStore>((set, get) => ({
  windows: [],
  zTop: 10,
  clickLog: [],
  pendingAction: null,

  openApp: (appId, title) => {
    const state = get();
    // If an instance already exists, just focus it.
    const existing = state.windows.find((w) => w.appId === appId);
    if (existing) {
      get().focusWindow(existing.id);
      return existing.id;
    }
    const def = DEFAULT_SIZE[appId] ?? { w: 360, h: 360, title: appId };
    const offset = state.windows.length * 28;
    const z = state.zTop + 1;
    const id = nextId('win');
    const win: DesktopWindow = {
      id,
      appId,
      title: title ?? def.title,
      x: 40 + offset,
      y: 24 + offset,
      w: def.w,
      h: def.h,
      z,
      minimized: false,
      focused: true,
      state: {},
    };
    set((s) => ({
      windows: s.windows.map((w) => ({ ...w, focused: false })).concat(win),
      zTop: z,
    }));
    return id;
  },

  closeWindow: (id) =>
    set((s) => ({ windows: s.windows.filter((w) => w.id !== id) })),

  focusWindow: (id) =>
    set((s) => {
      const z = s.zTop + 1;
      return {
        zTop: z,
        windows: s.windows.map((w) =>
          w.id === id
            ? { ...w, focused: true, z, minimized: false }
            : { ...w, focused: false },
        ),
      };
    }),

  minimizeWindow: (id) =>
    set((s) => ({
      windows: s.windows.map((w) =>
        w.id === id ? { ...w, minimized: true, focused: false } : w,
      ),
    })),

  restoreWindow: (id) => {
    const z = get().zTop + 1;
    set((s) => ({
      zTop: z,
      windows: s.windows.map((w) =>
        w.id === id
          ? { ...w, minimized: false, focused: true, z }
          : { ...w, focused: false },
      ),
    }));
  },

  moveWindow: (id, x, y) =>
    set((s) => ({
      windows: s.windows.map((w) => (w.id === id ? { ...w, x, y } : w)),
    })),

  resizeWindow: (id, w, h) =>
    set((s) => ({
      windows: s.windows.map((win) => (win.id === id ? { ...win, w, h } : win)),
    })),

  tileAllWindows: () =>
    set((s) => {
      const open = s.windows.filter((w) => !w.minimized);
      if (open.length === 0) return {};
      const cols = Math.ceil(Math.sqrt(open.length));
      const rows = Math.ceil(open.length / cols);
      const baseW = Math.floor(900 / cols);
      const baseH = Math.floor(520 / rows);
      let i = 0;
      const tiled = s.windows.map((w) => {
        if (w.minimized) return w;
        const col = i % cols;
        const row = Math.floor(i / cols);
        i++;
        return {
          ...w,
          x: 16 + col * baseW,
          y: 16 + row * baseH,
          w: baseW - 8,
          h: baseH - 8,
        };
      });
      return { windows: tiled };
    }),

  setWindowState: (id, patch) =>
    set((s) => ({
      windows: s.windows.map((w) =>
        w.id === id ? { ...w, state: { ...w.state, ...patch } } : w,
      ),
    })),

  logClick: (entry) =>
    set((s) => ({
      clickLog: [
        { ...entry, id: nextId('clk'), ts: Date.now() },
        ...s.clickLog,
      ].slice(0, 30),
    })),

  /**
   * Voice action dispatcher — called from the assistant store's
   * `systemAction` subscription. Resolves the target window (or opens
   * one for system.open), then publishes the action as `pendingAction`
   * so the matching app component can react to system.click / system.update /
   * system.type / system.scroll.
   */
  applyAction: (action) => {
    const state = get();

    if (action.intent === 'system.tile') {
      get().tileAllWindows();
      return;
    }

    const appId = action.appId;
    if (!appId) return;

    if (action.intent === 'system.open') {
      get().openApp(appId);
      return;
    }

    // Find the window for this app (open it lazily for close/focus/etc.
    // so JARVIS can recover from "close music" when nothing is open).
    let win = state.windows.find((w) => w.appId === appId);
    if (!win && action.intent !== 'system.close') {
      const newId = get().openApp(appId);
      win = get().windows.find((w) => w.id === newId);
    }
    if (!win) return;

    switch (action.intent) {
      case 'system.close':
        get().closeWindow(win.id);
        return;
      case 'system.focus':
        get().focusWindow(win.id);
        return;
      case 'system.minimize':
        get().minimizeWindow(win.id);
        return;
      default:
        // click / update / type / scroll — focus the window, then publish
        // the action so the app component can react.
        get().focusWindow(win.id);
        set({ pendingAction: { ...action, appId } });
        return;
    }
  },
}));

/**
 * Subscribe a window's app component to actions targeted at it.
 * Pass a handler that runs inside a useEffect (so it's safe to call
 * side-effectful code, setState, etc.). The pending action is consumed
 * (cleared from the store) the first time this app handles it.
 */
export function useConsumePendingAction(
  appId: string,
  handler: (action: SystemAction) => void,
): void {
  const pending = useDesktopStore((s) => s.pendingAction);
  const handlerRef = useRef(handler);
  const consumedRef = useRef<string | null>(null);

  // Keep the latest handler in the ref without reading/writing it during render.
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!pending) return;
    if (pending.appId !== appId) return;
    if (pending.id === consumedRef.current) return;
    consumedRef.current = pending.id;
    // Clear the pending action so other apps don't see it.
    useDesktopStore.setState((s) =>
      s.pendingAction?.id === pending.id ? { pendingAction: null } : {},
    );
    handlerRef.current(pending);
  }, [pending, appId]);
}

/**
 * Bridge the assistant store's `systemAction` into the desktop store.
 * Mount this once in the Systems module root.
 */
export function useSystemActionBridge() {
  useEffect(() => {
    let unsub: (() => void) | undefined;
    let mounted = true;
    let lastTs = 0;
    (async () => {
      const mod = await import('@/store/assistant-store');
      if (!mounted) return;
      const store = mod.useAssistantStore;
      // Subscribe to the whole state and diff the systemAction slice
      // (avoids needing the subscribeWithSelector middleware).
      unsub = store.subscribe((s) => {
        const action = s.systemAction;
        if (action && action.ts !== lastTs) {
          lastTs = action.ts;
          useDesktopStore.getState().applyAction(action);
        }
      });
    })();
    return () => {
      mounted = false;
      unsub?.();
    };
  }, []);
}
