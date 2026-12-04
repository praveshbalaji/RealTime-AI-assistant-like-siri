'use client';

import { useMemo } from 'react';
import { HUDReticle, HUDScanner, HUDTag } from '@/components/hud';
import { HUDPanel } from '@/components/hud';
import { useLiveMetrics } from './hooks/useLiveMetrics';
import { SystemMetricsCard, SystemStatusCard } from './components/SystemMetrics';
import { QuickActionsCard, VoiceCommandsCard, PersonaCard } from './components/QuickActions';
import type { ModuleId } from '@/types/jarvis';

export function DashboardModule({ onPick }: { onPick: (m: ModuleId) => void }) {
  const { metrics, connected } = useLiveMetrics();

  const cpuAvg = useMemo(
    () => (metrics.cpu.history.length ? metrics.cpu.history.reduce((a, b) => a + b, 0) / metrics.cpu.history.length : 0),
    [metrics.cpu.history],
  );

  return (
    <div className="relative space-y-4 p-4 md:p-6">
      {/* Hero banner */}
      <HUDPanel
        title="System Overview"
        subtitle="realtime · 5 metrics · 6 devices"
        right={<HUDTag tone={connected ? 'hud' : 'danger'}>{connected ? 'STREAM OK' : 'STREAM DOWN'}</HUDTag>}
        scanlines
        className="relative overflow-hidden"
      >
        <div className="pointer-events-none absolute -right-10 -top-10 opacity-40">
          <HUDReticle size={180} speed={28} />
        </div>
        <div className="relative grid gap-4 md:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="hud-mono text-[11px] uppercase hud-text-dim">welcome back, operator</p>
            <h1 className="mt-1 text-2xl font-semibold text-foreground md:text-3xl">
              J.A.R.V.I.S. <span className="hud-text-soft">{'// online'}</span>
            </h1>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">
              All subsystems nominal. The assistant is listening on the voice channel —
              tap the mic dock below or say <span className="hud-text">“open assistant”</span> to start a session.
              Average CPU over the last minute is <span className="hud-text">{cpuAvg.toFixed(1)}%</span>.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <HUDTag>CPU {metrics.cpu.value.toFixed(0)}%</HUDTag>
              <HUDTag>MEM {metrics.memory.value.toFixed(0)}%</HUDTag>
              <HUDTag tone="amber">INFER {metrics.inference.value.toFixed(0)}ms</HUDTag>
              <HUDTag>NET {metrics.network.value.toFixed(0)}Mb/s</HUDTag>
            </div>
          </div>
          <div className="relative hidden items-center justify-center md:flex">
            <HUDScanner />
            <HUDReticle size={140} />
            <HUDReticle size={200} reverse />
          </div>
        </div>
      </HUDPanel>

      <SystemMetricsCard metrics={metrics} />

      <div className="grid gap-4 md:grid-cols-3">
        <SystemStatusCard connected={connected} />
        <VoiceCommandsCard />
        <PersonaCard />
      </div>

      <QuickActionsCard onPick={onPick} />
    </div>
  );
}
