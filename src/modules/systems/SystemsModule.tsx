'use client';

import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { HUDPanel, HUDTag, HUDReticle } from '@/components/hud';
import { Desktop } from './components/Desktop';
import { useSystemActionBridge, useDesktopStore } from './hooks/useDesktop';
import { APP_REGISTRY } from './lib/apps';
import { WindowsAppsLauncher } from '@/components/windows/WindowsAppsLauncher';

/**
 * SystemsModule — the J.A.R.V.I.S. virtual desktop.
 *
 * This is the place where JARVIS "accesses all over the system and does
 * over-screen auto-clicking and auto-updating by voice assistance":
 *
 *   - Open / close / focus app windows   (system.open / close / focus)
 *   - Click named controls inside apps   (system.click)
 *   - Update numeric values              (system.update)
 *   - Type text into inputs              (system.type)
 *   - Scroll a window                    (system.scroll)
 *   - Tile / minimize windows            (system.tile / minimize)
 *
 * In this browser sandbox the desktop is virtual. In production the same
 * `SystemAction` contract is forwarded to an Electron / Tauri bridge that
 * performs the equivalent native OS action — no UI changes required.
 */
export function SystemsModule() {
  // Subscribe the desktop store to assistant voice actions.
  useSystemActionBridge();

  const windows = useDesktopStore((s) => s.windows);
  const clickLog = useDesktopStore((s) => s.clickLog);

  const examples = useMemo(
    () =>
      APP_REGISTRY.flatMap((a) =>
        a.voiceExamples.slice(0, 2).map((e) => ({ app: a.short, text: e })),
      ).slice(0, 8),
    [],
  );

  return (
    <div className="space-y-3 p-3 md:p-4">
      {/* Intro / status strip */}
      <HUDPanel
        title="Minnie Systems"
        subtitle={`${windows.length} windows · ${clickLog.length} recent voice clicks`}
        right={<HUDTag tone="hud">AUTO-CONTROL READY</HUDTag>}
        scanlines
        className="relative overflow-hidden"
      >
        <div className="pointer-events-none absolute -right-6 -top-6 opacity-30">
          <HUDReticle size={120} speed={20} />
        </div>
        <div className="relative grid gap-3 md:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="text-sm text-muted-foreground">
              This is the surface Minnie drives by voice. Open apps, click their
              controls, and update sliders — Minnie will animate the
              cursor and log every action she takes for PB.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {APP_REGISTRY.map((a) => (
                <span key={a.id} className="hud-mono hud-clip-sm border hud-border bg-card/30 px-1.5 py-0.5 text-[9px] uppercase hud-tracking hud-text-dim">
                  {a.short}
                </span>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {examples.map((e) => (
              <div
                key={`${e.app}-${e.text}`}
                className="hud-mono hud-clip-sm border hud-border bg-card/30 px-2 py-1 text-[9px] uppercase hud-tracking hud-text-soft"
              >
                <span className="hud-text-dim">{e.app}</span> · “{e.text}”
              </div>
            ))}
          </div>
        </div>
      </HUDPanel>

      {/* Real Windows OS App Launcher & Quick Commands */}
      <WindowsAppsLauncher />

      {/* The actual virtual desktop surface */}
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="hud-clip relative h-[640px] overflow-hidden border hud-border bg-card/30 hud-glow"
      >
        <Desktop />
      </motion.div>
    </div>
  );
}
