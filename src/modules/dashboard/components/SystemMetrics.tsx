'use client';

import { motion } from 'framer-motion';
import { Activity, Cpu, MemoryStick, Network, Zap, Gauge } from 'lucide-react';
import { HUDDial, HUDPanel, HUDStatusDot, HUDTag, HUDSweep } from '@/components/hud';
import type { LiveMetric } from '../hooks/useLiveMetrics';

const KIND_ICON = {
  cpu: Cpu,
  memory: MemoryStick,
  network: Network,
  latency: Activity,
  inference: Zap,
} as const;

const KIND_TONE = {
  cpu: 'hud',
  memory: 'hud',
  network: 'hud',
  latency: 'hud',
  inference: 'amber',
} as const;

export function MetricDial({ metric, max, label }: { metric: LiveMetric; max: number; label: string }) {
  const Icon = KIND_ICON[metric.kind];
  const tone = KIND_TONE[metric.kind];
  return (
    <div className="flex flex-col items-center gap-1">
      <HUDDial
        value={metric.value}
        max={max}
        size={128}
        label={label}
        unit={metric.unit}
        tone={tone}
      />
      <div className="hud-mono flex items-center gap-1 text-[10px] hud-text-dim">
        <Icon className="h-3 w-3" />
        <span>{label}</span>
      </div>
    </div>
  );
}

export function MetricSparkline({ metric, max }: { metric: LiveMetric; max: number }) {
  const w = 100;
  const h = 28;
  const hist = metric.history.length > 1 ? metric.history : [0, 0];
  const points = hist
    .map((v, i) => {
      const x = (i / (hist.length - 1)) * w;
      const y = h - (Math.min(v, max) / max) * h;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" preserveAspectRatio="none">
      <polyline
        points={points}
        fill="none"
        stroke="var(--hud)"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      <polyline
        points={`0,${h} ${points} ${w},${h}`}
        fill="url(#spark-fill)"
        opacity="0.18"
      />
      <defs>
        <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--hud)" />
          <stop offset="100%" stopColor="var(--hud)" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function SystemMetricsCard({ metrics }: { metrics: Record<string, LiveMetric> }) {
  return (
    <HUDPanel
      title="System Telemetry"
      subtitle="edge gateway"
      right={<HUDTag tone={metrics.cpu ? 'hud' : 'muted'}>LIVE</HUDTag>}
      scanlines
    >
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <MetricDial metric={metrics.cpu} max={100} label="CPU" />
        <MetricDial metric={metrics.memory} max={100} label="MEM" />
        <MetricDial metric={metrics.network} max={1000} label="NET" />
        <MetricDial metric={metrics.latency} max={80} label="LAT" />
        <MetricDial metric={metrics.inference} max={800} label="INFER" />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {(Object.keys(metrics) as Array<keyof typeof metrics>).map((k) => (
          <div key={k} className="hud-clip-sm border hud-border bg-card/30 p-2">
            <div className="hud-mono mb-1 flex items-center justify-between text-[10px]">
              <span className="hud-text-dim uppercase">{k}</span>
              <span className="hud-text-soft tabular-nums">
                {metrics[k].value.toFixed(metrics[k].unit === 'Mb/s' || metrics[k].unit === 'ms' ? 0 : 1)}
                <span className="hud-text-dim ml-1">{metrics[k].unit}</span>
              </span>
            </div>
            <MetricSparkline metric={metrics[k]} max={k === 'network' ? 1000 : k === 'inference' ? 800 : k === 'latency' ? 80 : 100} />
          </div>
        ))}
      </div>
      <HUDSweep className="mt-4" />
    </HUDPanel>
  );
}

export function SystemStatusCard({ connected }: { connected: boolean }) {
  const items = [
    { label: 'Inference Core', status: 'online', tone: 'hud' as const },
    { label: 'Edge Gateway', status: 'online', tone: 'hud' as const },
    { label: 'Voice Pipeline', status: 'standby', tone: 'amber' as const },
    { label: 'Metrics Stream', status: connected ? 'online' : 'offline', tone: (connected ? 'hud' : 'danger') as 'hud' | 'danger' },
  ];
  return (
    <HUDPanel title="Subsystems" subtitle="core status" right={<HUDTag>{connected ? 'OK' : 'DEGRADED'}</HUDTag>}>
      <ul className="space-y-2">
        {items.map((s) => (
          <li key={s.label} className="flex items-center justify-between border-b hud-border pb-2 last:border-0 last:pb-0">
            <div className="flex items-center gap-2">
              <Gauge className="h-3.5 w-3.5 hud-text-dim" />
              <span className="hud-mono text-[11px] uppercase hud-text-soft">{s.label}</span>
            </div>
            <div className="flex items-center gap-2">
              <HUDStatusDot tone={s.tone} />
              <span className="hud-mono text-[10px] uppercase hud-text-dim">{s.status}</span>
            </div>
          </li>
        ))}
      </ul>
    </HUDPanel>
  );
}

export function AssistantPreviewCard({ state, lastText }: { state: string; lastText?: string }) {
  return (
    <HUDPanel title="Assistant" subtitle="last interaction">
      <div className="flex items-start gap-3">
        <motion.div
          className="mt-1 h-2 w-2 rounded-full bg-[var(--hud)]"
          animate={{ opacity: [0.3, 1, 0.3], scale: [0.8, 1.2, 0.8] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
        />
        <div className="min-w-0 flex-1">
          <div className="hud-mono mb-1 text-[10px] uppercase hud-text-dim">{state}</div>
          <p className="text-sm text-muted-foreground line-clamp-3">
            {lastText ?? 'Awaiting your command, PB.'}
          </p>
        </div>
      </div>
    </HUDPanel>
  );
}
