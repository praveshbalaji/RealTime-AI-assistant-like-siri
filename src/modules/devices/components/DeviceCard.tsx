'use client';

import { motion } from 'framer-motion';
import { Cpu, Gauge, MapPin, Radio, Server, Wifi } from 'lucide-react';
import { HUDStatusDot, HUDTag } from '@/components/hud';
import { Card } from '@/components/ui/card';
import type { DeviceDto, DeviceKind, DeviceStatus } from '@/types/jarvis';

const KIND_ICON: Record<DeviceKind, typeof Cpu> = {
  sensor: Gauge,
  display: Cpu,
  gateway: Server,
  iot: Radio,
  workstation: Wifi,
};

const STATUS_TONE: Record<DeviceStatus, 'hud' | 'amber' | 'danger' | 'muted'> = {
  online: 'hud',
  standby: 'amber',
  offline: 'muted',
  error: 'danger',
};

export function DeviceCard({ device, index }: { device: DeviceDto; index: number }) {
  const Icon = KIND_ICON[device.kind];
  const tone = STATUS_TONE[device.status];
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay: Math.min(index * 0.03, 0.3) }}
    >
      <Card className="hud-clip-sm relative border hud-border bg-card/30 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="hud-clip-sm flex h-9 w-9 items-center justify-center border hud-border hud-bg">
              <Icon className="h-4 w-4 hud-text" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-foreground">{device.name}</div>
              <div className="hud-mono text-[10px] uppercase hud-text-dim">
                {device.kind} · {device.vendor ?? 'unknown'}
              </div>
            </div>
          </div>
          <HUDTag tone={tone}>{device.status}</HUDTag>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 hud-mono text-[10px] uppercase">
          <div>
            <div className="hud-text-dim">location</div>
            <div className="hud-text-soft flex items-center gap-1">
              <MapPin className="h-3 w-3" />
              {device.location ?? '—'}
            </div>
          </div>
          <div>
            <div className="hud-text-dim">firmware</div>
            <div className="hud-text-soft">{device.firmware ?? '—'}</div>
          </div>
          <div className="col-span-2 flex items-center justify-between">
            <div className="hud-text-dim">last seen</div>
            <div className="hud-text-soft">
              {new Date(device.lastSeenAt).toLocaleString()}
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between border-t hud-border pt-2">
          <HUDStatusDot tone={tone} pulse={device.status === 'online'} />
          <span className="hud-mono text-[10px] hud-text-dim">
            {device.metadata?.ip ? `ip ${device.metadata.ip}` : 'no metadata'}
          </span>
        </div>
      </Card>
    </motion.div>
  );
}
