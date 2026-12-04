'use client';

import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Activity, Cpu, MemoryStick, Network } from 'lucide-react';
import { useConsumePendingAction, useDesktopStore } from '../hooks/useDesktop';
import { HUDTag } from '@/components/hud';

/**
 * MonitorApp — a live system monitor with sparkline charts.
 * Voice controls: pause, resume, reset.
 */

const MAX_POINTS = 40;

function rand(seed: number) {
  // simple deterministic-ish PRNG, refreshed each tick
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

export function MonitorApp({ windowId }: { windowId: string }) {
  const logClick = useDesktopStore((s) => s.logClick);
  const setWindowState = useDesktopStore((s) => s.setWindowState);
  const win = useDesktopStore((s) => s.windows.find((w) => w.id === windowId));
  const state = win?.state ?? {};

  const paused = (state.paused as boolean) ?? false;
  const cpu = (state.cpu as number[]) ?? Array(MAX_POINTS).fill(20);
  const mem = (state.mem as number[]) ?? Array(MAX_POINTS).fill(40);
  const net = (state.net as number[]) ?? Array(MAX_POINTS).fill(30);

  const seedRef = useRef(Date.now());

  // Tick the metrics
  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => {
      seedRef.current += 1;
      const s = seedRef.current;
      const nextCpu = Math.max(2, Math.min(98, cpu[cpu.length - 1] + (rand(s) - 0.5) * 20));
      const nextMem = Math.max(20, Math.min(95, mem[mem.length - 1] + (rand(s + 1) - 0.5) * 8));
      const nextNet = Math.max(0, Math.min(100, net[net.length - 1] + (rand(s + 2) - 0.5) * 30));
      setWindowState(windowId, {
        cpu: [...cpu.slice(1), nextCpu],
        mem: [...mem.slice(1), nextMem],
        net: [...net.slice(1), nextNet],
      });
    }, 700);
    return () => clearInterval(t);
  }, [paused, cpu, mem, net, windowId, setWindowState]);

  useConsumePendingAction('monitor', (action) => {
    if (action.intent !== 'system.click' || !action.control) return;
    switch (action.control) {
      case 'pause':
        setWindowState(windowId, { paused: true });
        logClick({ windowId, appId: 'monitor', control: 'pause', label: 'paused' });
        break;
      case 'resume':
        setWindowState(windowId, { paused: false });
        logClick({ windowId, appId: 'monitor', control: 'resume', label: 'resumed' });
        break;
      case 'reset':
        setWindowState(windowId, {
          cpu: Array(MAX_POINTS).fill(20),
          mem: Array(MAX_POINTS).fill(40),
          net: Array(MAX_POINTS).fill(30),
        });
        logClick({ windowId, appId: 'monitor', control: 'reset', label: 'reset' });
        break;
    }
  });

  const last = (arr: number[]) => arr[arr.length - 1] ?? 0;

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <div className="hud-mono flex items-center gap-1.5 text-[10px] uppercase hud-tracking hud-text-soft">
          <Activity className="h-3.5 w-3.5" />
          {paused ? 'paused' : 'live'} · {MAX_POINTS}pt
        </div>
        <div className="flex gap-1">
          <button
            data-control={paused ? 'resume' : 'pause'}
            onClick={() => {
              setWindowState(windowId, { paused: !paused });
              logClick({ windowId, appId: 'monitor', control: paused ? 'resume' : 'pause', label: paused ? 'resumed' : 'paused' });
            }}
            className="flex h-6 w-6 items-center justify-center rounded-sm border hud-border bg-card/40 text-[var(--hud)] transition hover:hud-bg"
            aria-label={paused ? 'Resume' : 'Pause'}
          >
            {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
          </button>
          <button
            data-control="reset"
            onClick={() => {
              setWindowState(windowId, {
                cpu: Array(MAX_POINTS).fill(20),
                mem: Array(MAX_POINTS).fill(40),
                net: Array(MAX_POINTS).fill(30),
              });
              logClick({ windowId, appId: 'monitor', control: 'reset', label: 'reset' });
            }}
            className="flex h-6 w-6 items-center justify-center rounded-sm border hud-border bg-card/40 text-[var(--hud)] transition hover:hud-bg"
            aria-label="Reset"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>

      <MetricRow icon={Cpu} label="CPU" value={last(cpu)} unit="%" series={cpu} />
      <MetricRow icon={MemoryStick} label="MEM" value={last(mem)} unit="%" series={mem} />
      <MetricRow icon={Network} label="NET" value={last(net)} unit="Mb/s" series={net} />

      <div className="mt-auto flex items-center justify-between">
        <HUDTag tone={paused ? 'muted' : 'hud'}>{paused ? 'PAUSED' : 'STREAMING'}</HUDTag>
        <span className="hud-mono text-[9px] hud-text-dim">minnie-edge · 700ms</span>
      </div>
    </div>
  );
}

function MetricRow({
  icon: Icon,
  label,
  value,
  unit,
  series,
}: {
  icon: typeof Activity;
  label: string;
  value: number;
  unit: string;
  series: number[];
}) {
  const w = 160;
  const h = 28;
  const max = Math.max(...series, 100);
  const min = Math.min(...series, 0);
  const range = max - min || 1;
  const pts = series
    .map((v, i) => {
      const x = (i / (series.length - 1)) * w;
      const y = h - ((v - min) / range) * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="rounded-md border hud-border bg-card/30 p-2">
      <div className="mb-1 flex items-center justify-between">
        <span className="hud-mono flex items-center gap-1 text-[10px] uppercase hud-tracking hud-text-soft">
          <Icon className="h-3 w-3" /> {label}
        </span>
        <span className="hud-mono text-xs hud-text">
          {value.toFixed(0)}
          <span className="hud-text-dim ml-0.5 text-[9px]">{unit}</span>
        </span>
      </div>
      <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        <polyline
          points={pts}
          fill="none"
          stroke="var(--hud)"
          strokeWidth={1.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points={`0,${h} ${pts} ${w},${h}`}
          fill="var(--hud)"
          opacity={0.12}
          stroke="none"
        />
      </svg>
    </div>
  );
}
