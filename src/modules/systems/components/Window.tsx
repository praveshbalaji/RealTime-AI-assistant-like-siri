'use client';

import { useCallback, useRef, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { X, Minus, Square } from 'lucide-react';
import type { DesktopWindow } from '../hooks/useDesktop';
import { useDesktopStore } from '../hooks/useDesktop';

/**
 * Window — a single draggable window chrome for the virtual desktop.
 *
 * Voice clicks land inside the window's content (apps subscribe to
 * `useConsumePendingAction`), but the window chrome itself handles
 * focus, drag, minimize, and close.
 */
export function Window({
  win,
  children,
}: {
  win: DesktopWindow;
  children: ReactNode;
}) {
  const focus = useDesktopStore((s) => s.focusWindow);
  const close = useDesktopStore((s) => s.closeWindow);
  const minimize = useDesktopStore((s) => s.minimizeWindow);
  const move = useDesktopStore((s) => s.moveWindow);

  const dragRef = useRef<{ ox: number; oy: number; sx: number; sy: number } | null>(null);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      // Only start drag from the title bar (left 80% — leave the buttons alone).
      if ((e.target as HTMLElement).closest('[data-window-control]')) return;
      focus(win.id);
      dragRef.current = {
        ox: win.x,
        oy: win.y,
        sx: e.clientX,
        sy: e.clientY,
      };
      const onMove = (ev: PointerEvent) => {
        if (!dragRef.current) return;
        const nx = dragRef.current.ox + (ev.clientX - dragRef.current.sx);
        const ny = dragRef.current.oy + (ev.clientY - dragRef.current.sy);
        // Keep within the desktop area (clamped roughly).
        move(win.id, Math.max(0, nx), Math.max(0, Math.min(420, ny)));
      };
      const onUp = () => {
        dragRef.current = null;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [win.id, win.x, win.y, focus, move],
  );

  if (win.minimized) return null;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.16 }}
      onPointerDown={() => focus(win.id)}
      className={`hud-clip absolute flex flex-col border bg-card/90 backdrop-blur-md ${
        win.focused ? 'hud-border hud-glow' : 'border-border/60'
      }`}
      style={{
        left: win.x,
        top: win.y,
        width: win.w,
        height: win.h,
        zIndex: win.z,
      }}
    >
      {/* Title bar */}
      <div
        onPointerDown={onPointerDown}
        className="flex h-8 cursor-grab items-center gap-2 border-b hud-border bg-card/60 px-2 active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5">
          <button
            data-window-control
            aria-label="Close window"
            onClick={() => close(win.id)}
            className="flex h-3 w-3 items-center justify-center rounded-full bg-[var(--hud-danger)]/80 text-[8px] text-transparent hover:text-white"
          >
            <X className="h-2 w-2" />
          </button>
          <button
            data-window-control
            aria-label="Minimize window"
            onClick={() => minimize(win.id)}
            className="flex h-3 w-3 items-center justify-center rounded-full bg-[var(--hud-amber)]/80 text-[8px] text-transparent hover:text-white"
          >
            <Minus className="h-2 w-2" />
          </button>
          <span className="h-3 w-3 rounded-full bg-[var(--hud)]/70" aria-hidden />
        </div>
        <span className="hud-mono flex-1 truncate text-[10px] uppercase hud-tracking hud-text-soft">
          {win.title}
        </span>
        <span className="hud-mono hud-text-dim text-[9px]">{win.appId}</span>
      </div>

      {/* Content */}
      <div className="relative flex-1 overflow-hidden">{children}</div>
    </motion.div>
  );
}
