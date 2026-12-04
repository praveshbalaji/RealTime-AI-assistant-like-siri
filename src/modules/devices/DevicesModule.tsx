'use client';

import { useMemo } from 'react';
import { HUDPanel, HUDTag } from '@/components/hud';
import { Skeleton } from '@/components/ui/skeleton';
import { useDevices } from './hooks/useDevices';
import { DeviceCard } from './components/DeviceCard';
import type { DeviceKind } from '@/types/jarvis';

const KIND_FILTERS: Array<DeviceKind | 'all'> = ['all', 'gateway', 'workstation', 'sensor', 'display', 'iot'];

export function DevicesModule() {
  const { devices, all, loading, filter, setFilter } = useDevices();

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: all.length };
    for (const d of all) map[d.kind] = (map[d.kind] ?? 0) + 1;
    return map;
  }, [all]);

  const online = all.filter((d) => d.status === 'online').length;

  return (
    <div className="space-y-4 p-4 md:p-6">
      <HUDPanel
        title="Connected Devices"
        subtitle="edge endpoints"
        right={<HUDTag tone={online === all.length ? 'hud' : 'amber'}>{online}/{all.length} ONLINE</HUDTag>}
      >
        <div className="flex flex-wrap gap-2">
          {KIND_FILTERS.map((k) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`hud-mono hud-clip-sm border px-3 py-1 text-[10px] uppercase hud-tracking transition ${
                filter === k
                  ? 'hud-border hud-bg hud-text hud-glow'
                  : 'hud-border bg-card/30 text-muted-foreground hover:hud-text-soft'
              }`}
            >
              {k} <span className="hud-text-dim">({counts[k] ?? 0})</span>
            </button>
          ))}
        </div>
      </HUDPanel>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {loading
          ? Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-40 hud-clip-sm border hud-border" />
            ))
          : devices.map((d, i) => <DeviceCard key={d.id} device={d} index={i} />)}
      </div>

      {!loading && devices.length === 0 && (
        <div className="hud-mono flex flex-col items-center justify-center py-12 text-center">
          <div className="hud-text-dim text-[11px] uppercase">no devices match this filter</div>
        </div>
      )}
    </div>
  );
}
