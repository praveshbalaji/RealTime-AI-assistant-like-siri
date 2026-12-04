'use client';

import { useCallback, useEffect, useState } from 'react';
import { jarvisClient } from '@/lib/jarvis-client';
import type { DeviceDto, DeviceKind, DeviceStatus } from '@/types/jarvis';

export function useDevices() {
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<DeviceKind | 'all'>('all');

  const refresh = useCallback(() => {
    jarvisClient
      .listDevices()
      .then((d) => setDevices(d))
      .catch(() => setDevices([]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    refresh();
    // Voice-driven refresh: JARVIS emits this when the operator says
    // "refresh devices" or toggles a device via voice.
    const handler = () => refresh();
    window.addEventListener('jarvis:refresh', handler);
    return () => window.removeEventListener('jarvis:refresh', handler);
  }, [refresh]);

  const filtered = filter === 'all' ? devices : devices.filter((d) => d.kind === filter);

  return { devices: filtered, all: devices, loading, filter, setFilter, refresh };
}
