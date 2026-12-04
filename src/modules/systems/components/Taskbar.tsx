'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { useDesktopStore } from '../hooks/useDesktop';
import { APP_REGISTRY } from '../lib/apps';

/**
 * Taskbar — strip at the top of the desktop showing every open window
 * (including minimized ones), with click-to-focus / restore.
 *
 * Also surfaces the recent JARVIS click log so the operator can see what
 * the assistant has been auto-clicking.
 */
export function Taskbar() {
  const windows = useDesktopStore((s) => s.windows);
  const restore = useDesktopStore((s) => s.restoreWindow);
  const focus = useDesktopStore((s) => s.focusWindow);
  const clickLog = useDesktopStore((s) => s.clickLog);

  return (
    <div className="absolute inset-x-0 top-0 z-[100] flex items-center gap-2 border-b hud-border bg-card/60 px-2 py-1.5 backdrop-blur-md">
      {/* Minnie brand */}
      <div className="hud-mono flex items-center gap-2 px-1 text-[10px] uppercase hud-tracking hud-text-soft">
        <span className="hud-text">MINNIE</span>
        <span className="hud-text-dim">systems</span>
      </div>

      {/* Open windows */}
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        <AnimatePresence>
          {windows.length === 0 && (
            <motion.span
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="hud-mono text-[10px] hud-text-dim"
            >
              no windows open — click an app in the dock or say “open music”
            </motion.span>
          )}
          {windows.map((w) => {
            const app = APP_REGISTRY.find((a) => a.id === w.appId);
            const Icon = app?.icon;
            return (
              <button
                key={w.id}
                onClick={() => (w.minimized ? restore(w.id) : focus(w.id))}
                className={`hud-mono flex shrink-0 items-center gap-1.5 border px-2 py-1 text-[10px] uppercase hud-tracking transition ${
                  w.focused && !w.minimized
                    ? 'hud-border hud-bg hud-text'
                    : w.minimized
                      ? 'border-transparent text-muted-foreground/60 hover:hud-text-soft'
                      : 'hud-border bg-card/40 text-muted-foreground hover:hud-text'
                }`}
                aria-label={`Focus ${w.title}`}
              >
                {Icon && <Icon className="h-3 w-3" />}
                <span className="max-w-[80px] truncate">{w.title}</span>
              </button>
            );
          })}
        </AnimatePresence>
      </div>

      {/* Recent voice clicks */}
      <div className="hidden items-center gap-1 md:flex">
        {clickLog.slice(0, 3).map((c) => (
          <motion.span
            key={c.id}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="hud-mono flex items-center gap-1 rounded-sm border hud-border bg-card/40 px-1.5 py-0.5 text-[9px] uppercase hud-tracking hud-text-soft"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--hud)]" />
            {c.appId}.{c.control}
          </motion.span>
        ))}
      </div>
    </div>
  );
}
