'use client';

import { motion } from 'framer-motion';
import { LayoutGrid } from 'lucide-react';
import { APP_REGISTRY } from '../lib/apps';
import { useDesktopStore } from '../hooks/useDesktop';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * Dock — the app launcher pinned to the bottom of the Systems desktop.
 * Each icon opens (or focuses) the matching window.
 */
export function Dock() {
  const openApp = useDesktopStore((s) => s.openApp);
  const windows = useDesktopStore((s) => s.windows);
  const tile = useDesktopStore((s) => s.tileAllWindows);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[100] flex justify-center pb-2">
      <div className="pointer-events-auto hud-clip flex items-end gap-1 border hud-border bg-card/70 px-2 py-1.5 backdrop-blur-md hud-glow">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-label="Tile all open windows"
              onClick={tile}
              className="flex h-9 w-9 items-center justify-center rounded-md border hud-border bg-card/40 text-[var(--hud)] transition hover:hud-glow"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">Tile windows</TooltipContent>
        </Tooltip>

        <div className="mx-1 h-6 w-px self-center bg-[color-mix(in_oklab,var(--hud)_25%,transparent)]" />

        {APP_REGISTRY.map((app) => {
          const isOpen = windows.some((w) => w.appId === app.id);
          const isFocused = windows.find((w) => w.appId === app.id)?.focused;
          return (
            <Tooltip key={app.id}>
              <TooltipTrigger asChild>
                <button
                  aria-label={`Open ${app.label}`}
                  onClick={() => openApp(app.id)}
                  className={`group relative flex h-9 w-9 items-center justify-center rounded-md border transition ${
                    isFocused
                      ? 'hud-border hud-bg hud-glow'
                      : isOpen
                        ? 'hud-border bg-card/50 text-[var(--hud)]'
                        : 'border-transparent text-muted-foreground hover:hud-text hover:bg-card/40'
                  }`}
                >
                  <app.icon className="h-4 w-4" />
                  {isOpen && (
                    <motion.span
                      layoutId={`dock-dot-${app.id}`}
                      className="absolute -bottom-0.5 h-1 w-1 rounded-full bg-[var(--hud)]"
                    />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-[200px]">
                <div className="space-y-1">
                  <div className="hud-mono text-[10px] uppercase hud-tracking hud-text">
                    {app.label}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Try: “{app.voiceExamples[0]}”
                  </div>
                </div>
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}
