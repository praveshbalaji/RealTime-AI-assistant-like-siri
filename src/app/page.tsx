'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useTheme } from 'next-themes';
import { motion, AnimatePresence } from 'framer-motion';
import { LayoutDashboard, MessageSquare, MonitorSmartphone, Network, History, Settings } from 'lucide-react';
import { HUDFrame } from '@/components/hud/HUDFrame';
import { HUDTag, HUDStatusDot } from '@/components/hud/HUDPanel';
import { HUDSweep } from '@/components/hud/HUDPanel';
import { AssistantDock } from '@/components/assistant/AssistantDock';
import { useAssistantStore } from '@/store/assistant-store';
import type { ModuleId } from '@/types/jarvis';
import dynamic from 'next/dynamic';

// Module code-split so the initial bundle stays lean.
const DashboardModule = dynamic(() => import('@/modules/dashboard/DashboardModule').then((m) => m.DashboardModule));
const AssistantModule = dynamic(() => import('@/modules/assistant/AssistantModule').then((m) => m.AssistantModule));
const SystemsModule = dynamic(() => import('@/modules/systems/SystemsModule').then((m) => m.SystemsModule));
const DevicesModule = dynamic(() => import('@/modules/devices/DevicesModule').then((m) => m.DevicesModule));
const LogsModule = dynamic(() => import('@/modules/logs/LogsModule').then((m) => m.LogsModule));
const SettingsModule = dynamic(() => import('@/modules/settings/SettingsModule').then((m) => m.SettingsModule));

const MODULES: Array<{
  id: ModuleId;
  label: string;
  icon: typeof LayoutDashboard;
  hint: string;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, hint: 'overview' },
  { id: 'assistant', label: 'Assistant', icon: MessageSquare, hint: 'voice + chat' },
  { id: 'systems',   label: 'Systems',   icon: MonitorSmartphone, hint: 'auto-control' },
  { id: 'devices', label: 'Devices', icon: Network, hint: 'endpoints' },
  { id: 'logs', label: 'Logs', icon: History, hint: 'command history' },
  { id: 'settings', label: 'Settings', icon: Settings, hint: 'config' },
];

const MODULE_NAMES: Record<ModuleId, string> = {
  dashboard: 'DASHBOARD',
  assistant: 'ASSISTANT',
  systems: 'SYSTEMS',
  devices: 'DEVICES',
  logs: 'LOGS',
  settings: 'SETTINGS',
};

export default function Home() {
  const activeModule = useAssistantStore((s) => s.module);
  const setModule = useAssistantStore((s) => s.setModule);
  const lastCommand = useAssistantStore((s) => s.lastCommand);
  const setPreferences = useAssistantStore((s) => s.setPreferences);
  const preferences = useAssistantStore((s) => s.preferences);
  const { setTheme, theme } = useTheme();

  // Track the last applied command id so we don't re-apply the same one.
  const appliedCmdRef = useRef<string | null>(null);

  // Apply side-effects from voice/text commands — toggle intents that
  // aren't routed through a module dispatcher land here.
  useEffect(() => {
    if (!lastCommand || lastCommand.id === appliedCmdRef.current) return;
    appliedCmdRef.current = lastCommand.id;

    if (lastCommand.intent === 'toggle' && lastCommand.target === 'theme') {
      const next = theme === 'dark' ? 'light' : 'dark';
      setTheme(next);
      setPreferences({ theme: next });
    }
    if (lastCommand.intent === 'toggle' && lastCommand.target === 'reducedMotion') {
      const v = lastCommand.payload?.value;
      const next = v === 'toggle' ? !preferences.reducedMotion : Boolean(v);
      setPreferences({ reducedMotion: next });
    }
    if (lastCommand.intent === 'toggle' && lastCommand.target === 'voice') {
      const v = lastCommand.payload?.value;
      const next = v === 'toggle' ? !preferences.voice.autoSpeak : Boolean(v);
      setPreferences({ voice: { ...preferences.voice, autoSpeak: next } });
    }
  }, [lastCommand, theme, preferences, setTheme, setPreferences]);

  // Keyboard shortcuts: Alt+1..6 to switch modules, V for push-to-talk is handled in the dock.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.altKey && /^[1-6]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (MODULES[idx]) setModule(MODULES[idx].id);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [setModule]);

  const moduleName = useMemo(() => MODULE_NAMES[activeModule], [activeModule]);

  return (
    <HUDFrame operator="PB" moduleName={moduleName} status="ONLINE">
      <div className="min-h-screen flex flex-col">
        {/* Module tab bar */}
        <nav
          aria-label="Module navigation"
          className="sticky top-0 z-30 border-b hud-border bg-card/50 backdrop-blur-md"
        >
          <div className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-2 py-1 md:px-4">
            {MODULES.map((m, i) => {
              const active = activeModule === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => setModule(m.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`hud-mono hud-clip-sm relative flex shrink-0 items-center gap-2 border px-3 py-2 text-[11px] uppercase hud-tracking transition ${
                    active
                      ? 'hud-border hud-bg hud-text hud-glow'
                      : 'border-transparent text-muted-foreground hover:hud-text-soft hover:bg-card/40'
                  }`}
                >
                  <m.icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{m.label}</span>
                  <span className="hud-text-dim text-[9px]">[{i + 1}]</span>
                  {active && (
                    <motion.span
                      layoutId="tab-underline"
                      className="absolute inset-x-1 bottom-0 h-px bg-[var(--hud)]"
                    />
                  )}
                </button>
              );
            })}
            <div className="ml-auto flex items-center gap-2 px-2">
              <HUDStatusDot tone="hud" />
              <HUDTag>STABLE</HUDTag>
            </div>
          </div>
        </nav>

        {/* Module body */}
        <div className="flex-1 pb-32">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeModule}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              {activeModule === 'dashboard' && <DashboardModule onPick={(m) => setModule(m)} />}
              {activeModule === 'assistant' && <AssistantModule />}
              {activeModule === 'systems' && <SystemsModule />}
              {activeModule === 'devices' && <DevicesModule />}
              {activeModule === 'logs' && <LogsModule />}
              {activeModule === 'settings' && <SettingsModule />}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Footer — sticky to bottom per layout spec */}
        <footer className="mt-auto border-t hud-border bg-card/40 backdrop-blur-sm">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 text-[10px] md:flex-row md:items-center md:justify-between">
            <div className="hud-mono flex items-center gap-2 uppercase hud-text-dim">
              <span>MINNIE</span>
              <span>·</span>
              <span>realtime assistant</span>
              <span>·</span>
              <span className="hidden md:inline">mock .net · sqlite · in-memory cache</span>
            </div>
            <div className="hud-mono flex items-center gap-3 uppercase hud-text-dim">
              <span className="hud-text-soft">⌥+1..6</span> switch
              <span className="hud-text-soft">V</span> voice
              <HUDSweep className="w-16" />
            </div>
          </div>
        </footer>
      </div>

      {/* Global voice dock */}
      <AssistantDock />
    </HUDFrame>
  );
}
