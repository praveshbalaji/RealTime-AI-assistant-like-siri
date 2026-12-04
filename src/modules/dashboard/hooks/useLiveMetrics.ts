'use client';

import { useEffect, useState } from 'react';
import type { MetricKind, MetricSnapshotDto } from '@/types/jarvis';

const KIND_META: Record<MetricKind, { label: string; max: number }> = {
  cpu: { label: 'CPU LOAD', max: 100 },
  memory: { label: 'MEMORY', max: 100 },
  network: { label: 'NETWORK', max: 1000 },
  latency: { label: 'NET LATENCY', max: 80 },
  inference: { label: 'INFER LAT', max: 800 },
};

export interface LiveMetric {
  kind: MetricKind;
  value: number;
  unit: string;
  history: number[];
}

const EMPTY: Record<MetricKind, LiveMetric> = {
  cpu: { kind: 'cpu', value: 0, unit: '%', history: [] },
  memory: { kind: 'memory', value: 0, unit: '%', history: [] },
  network: { kind: 'network', value: 0, unit: 'Mb/s', history: [] },
  latency: { kind: 'latency', value: 0, unit: 'ms', history: [] },
  inference: { kind: 'inference', value: 0, unit: 'ms', history: [] },
};

/**
 * useLiveMetrics — subscribes to the SSE stream at /api/metrics/stream
 * and exposes the latest value + a rolling 60-point history per kind.
 *
 * Falls back gracefully: if EventSource isn't supported or the stream
 * errors, `connected` flips to false and the dials render with their
 * last-known values.
 */
export function useLiveMetrics() {
  const [metrics, setMetrics] = useState<Record<MetricKind, LiveMetric>>(EMPTY);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('EventSource' in window)) return;

    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      es = new EventSource('/api/metrics/stream');

      es.addEventListener('hello', () => setConnected(true));

      es.addEventListener('metric', (e) => {
        try {
          const m = JSON.parse((e as MessageEvent).data) as {
            kind: MetricKind;
            value: number;
            unit: string;
          };
          setMetrics((prev) => {
            const cur = prev[m.kind];
            const next: LiveMetric = {
              kind: m.kind,
              value: m.value,
              unit: m.unit,
              history: [...cur.history, m.value].slice(-60),
            };
            return { ...prev, [m.kind]: next };
          });
        } catch {
          /* ignore malformed event */
        }
      });

      es.onerror = () => {
        setConnected(false);
        es?.close();
        // Reconnect after 2s — server may have recycled the route
        reconnectTimer = setTimeout(connect, 2000);
      };
    };

    connect();

    return () => {
      es?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  }, []);

  return { metrics, connected, kindMeta: KIND_META };
}

export type MetricSnapshot = MetricSnapshotDto;
