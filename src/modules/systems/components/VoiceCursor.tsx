'use client';

import { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useDesktopStore } from '../hooks/useDesktop';

/**
 * VoiceCursor — a floating crosshair that animates over the control
 * JARVIS most recently "auto-clicked".
 *
 * It derives its target purely from the desktop store's `clickLog` and
 * the matching window's bounds — no setState-in-effect, no cascading
 * renders. The crosshair stays parked at the last clicked control and
 * animates to the next one when a new voice click is logged.
 *
 * This is purely cosmetic — it makes voice-driven automation feel like
 * a real cursor is moving and clicking, JARVIS-style.
 */

interface CursorTarget {
  x: number;
  y: number;
  id: string;
  label: string;
}

export function VoiceCursor() {
  const clickLog = useDesktopStore((s) => s.clickLog);
  const windows = useDesktopStore((s) => s.windows);

  // Derive the target purely from the latest click log entry + window list.
  const target = useMemo<CursorTarget | null>(() => {
    if (clickLog.length === 0) return null;
    const latest = clickLog[0];
    const win = windows.find((w) => w.id === latest.windowId);
    if (!win) return null;
    const hash = Array.from(latest.control).reduce((a, c) => a + c.charCodeAt(0), 0);
    const tx = win.x + win.w * (0.3 + ((hash % 5) / 10));
    const ty = win.y + 40 + (win.h - 60) * (0.3 + ((hash % 7) / 14));
    return { x: tx, y: ty, id: latest.id, label: `${latest.appId}.${latest.control}` };
  }, [clickLog, windows]);

  return (
    <AnimatePresence>
      {target && (
        <motion.div
          key={target.id}
          className="pointer-events-none absolute z-[200]"
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1, x: target.x, y: target.y }}
          exit={{ opacity: 0, scale: 0.8 }}
          transition={{ type: 'spring', stiffness: 140, damping: 16 }}
          style={{ left: 0, top: 0 }}
        >
          {/* Crosshair */}
          <div className="relative h-10 w-10 -translate-x-1/2 -translate-y-1/2">
            <div className="absolute inset-0 rounded-full border-2 border-[var(--hud)] hud-glow-strong" />
            <div className="absolute inset-2 rounded-full border border-[var(--hud)]/60" />
            <div className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--hud)]" />
            <div className="absolute left-1/2 top-0 h-2 w-px -translate-x-1/2 bg-[var(--hud)]" />
            <div className="absolute left-1/2 bottom-0 h-2 w-px -translate-x-1/2 bg-[var(--hud)]" />
            <div className="absolute top-1/2 left-0 h-px w-2 -translate-y-1/2 bg-[var(--hud)]" />
            <div className="absolute top-1/2 right-0 h-px w-2 -translate-y-1/2 bg-[var(--hud)]" />
          </div>
          {/* Click ripple — plays once on mount via initial→animate */}
          <motion.span
            className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--hud)]"
            initial={{ scale: 0, opacity: 0.8 }}
            animate={{ scale: 1.6, opacity: 0 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
          />
          {/* Label */}
          <div className="hud-mono absolute left-6 top-4 whitespace-nowrap border hud-border bg-card/90 px-1.5 py-0.5 text-[9px] uppercase hud-tracking hud-text hud-glow">
            {target.label}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}



