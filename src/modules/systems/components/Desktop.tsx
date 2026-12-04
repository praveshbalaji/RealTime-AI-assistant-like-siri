'use client';

import { AnimatePresence } from 'framer-motion';
import { useDesktopStore } from '../hooks/useDesktop';
import { Window } from './Window';
import { Taskbar } from './Taskbar';
import { Dock } from './Dock';
import { VoiceCursor } from './VoiceCursor';
import { getApp } from '../lib/apps';

/**
 * Desktop — the virtual OS surface.
 *
 * Renders the taskbar at the top, the dock at the bottom, and every
 * open (non-minimized) window in between. The VoiceCursor overlay
 * floats on top, animating to each control JARVIS "auto-clicks".
 */
export function Desktop() {
  const windows = useDesktopStore((s) => s.windows);
  const visible = windows.filter((w) => !w.minimized);

  return (
    <div
      id="systems-desktop"
      className="relative h-full w-full overflow-hidden hud-grid bg-background/80"
    >
      {/* Holographic radial backdrop */}
      <div className="pointer-events-none absolute inset-0 hud-radial" />

      {/* Taskbar */}
      <Taskbar />

      {/* Windows */}
      <div className="absolute inset-0 top-8 bottom-12">
        <AnimatePresence>
          {visible.map((w) => {
            const app = getApp(w.appId);
            if (!app) return null;
            const AppComponent = app.component;
            return (
              <Window key={w.id} win={w}>
                <AppComponent windowId={w.id} />
              </Window>
            );
          })}
        </AnimatePresence>

        {/* Empty state */}
        {visible.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <p className="hud-mono text-[11px] uppercase hud-tracking hud-text-dim">
              no windows open
            </p>
            <p className="max-w-xs text-xs text-muted-foreground">
              Tap an app in the dock below, or say{' '}
              <span className="hud-text">“open music”</span>,{' '}
              <span className="hud-text">“launch weather”</span>, or{' '}
              <span className="hud-text">“start monitor”</span> and Minnie will open
              and drive it for you.
            </p>
          </div>
        )}
      </div>

      {/* Voice cursor overlay */}
      <VoiceCursor />

      {/* Dock */}
      <Dock />
    </div>
  );
}
