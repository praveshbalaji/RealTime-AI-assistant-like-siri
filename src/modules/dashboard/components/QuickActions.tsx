'use client';

import { useEffect, useState } from 'react';
import { jarvisClient } from '@/lib/jarvis-client';
import { Compass, Mic, Activity, Cpu, Network, MonitorSmartphone } from 'lucide-react';
import { HUDPanel, HUDTag, HUDStatusDot } from '@/components/hud';
import { useAssistantStore } from '@/store/assistant-store';
import type { ModuleId } from '@/types/jarvis';

const QUICK_ACTIONS: { label: string; module: ModuleId; icon: typeof Compass; hint: string }[] = [
  { label: 'Open Assistant', module: 'assistant', icon: Mic, hint: 'Voice chat' },
  { label: 'Drive Systems',  module: 'systems',   icon: MonitorSmartphone, hint: 'Auto-control' },
  { label: 'Inspect Devices', module: 'devices', icon: Network, hint: '6 endpoints' },
  { label: 'Review Logs', module: 'logs', icon: Activity, hint: 'Recent commands' },
  { label: 'Calibrate Voice', module: 'settings', icon: Cpu, hint: 'Rate / pitch' },
];

export function QuickActionsCard({ onPick }: { onPick: (m: ModuleId) => void }) {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    jarvisClient.listCommands(200).then((c) => setCount(c.length)).catch(() => setCount(0));
  }, []);

  return (
    <HUDPanel title="Quick Actions" subtitle="operator shortcuts" right={<HUDTag>{count ?? '—'} cmds</HUDTag>}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {QUICK_ACTIONS.map((q) => (
          <button
            key={q.module}
            onClick={() => onPick(q.module)}
            className="hud-clip-sm group relative flex flex-col items-start gap-1 border hud-border bg-card/30 p-3 text-left transition hover:bg-[color-mix(in_oklab,var(--hud)_12%,transparent)] hover:hud-glow focus-visible:outline-none focus-visible:hud-glow-strong"
          >
            <div className="flex w-full items-center justify-between">
              <q.icon className="h-4 w-4 hud-text" />
              <HUDStatusDot tone="hud" pulse={false} />
            </div>
            <div className="hud-mono text-[11px] uppercase hud-text-soft">{q.label}</div>
            <div className="hud-mono text-[10px] hud-text-dim">{q.hint}</div>
            <span className="hud-mono absolute right-2 top-2 text-[9px] uppercase hud-text-dim opacity-0 transition group-hover:opacity-100">
              open ›
            </span>
          </button>
        ))}
      </div>
    </HUDPanel>
  );
}

export function VoiceCommandsCard() {
  const lastCommand = useAssistantStore((s) => s.lastCommand);
  return (
    <HUDPanel title="Recent Voice Command" subtitle="transcript" right={<HUDTag tone={lastCommand ? 'hud' : 'muted'}>{lastCommand ? lastCommand.intent : 'idle'}</HUDTag>}>
      {lastCommand ? (
        <div className="space-y-2">
          <p className="text-sm text-foreground">“{lastCommand.transcript}”</p>
          <div className="hud-mono flex flex-wrap items-center gap-2 text-[10px] uppercase">
            <span className="hud-text-dim">intent</span>
            <span className="hud-text-soft">{lastCommand.intent}</span>
            {lastCommand.target && (
              <>
                <span className="hud-text-dim">target</span>
                <span className="hud-text-soft">{lastCommand.target}</span>
              </>
            )}
            <span className="hud-text-dim">status</span>
            <span className="hud-text">{lastCommand.status}</span>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No voice commands yet. Tap the mic and say <span className="hud-text">“open assistant”</span>.
        </p>
      )}
    </HUDPanel>
  );
}

export function PersonaCard() {
  return (
    <HUDPanel title="Active Persona" subtitle="LLM profile">
      <div className="flex items-center gap-3">
        <div className="hud-clip-sm flex h-10 w-10 items-center justify-center border hud-border hud-bg">
          <Compass className="h-5 w-5 hud-text" />
        </div>
        <div>
          <div className="hud-mono text-[12px] uppercase hud-text-soft">Minnie</div>
          <div className="hud-mono text-[10px] hud-text-dim">virtual companion · persona: minnie</div>
        </div>
      </div>
    </HUDPanel>
  );
}
