import { NextRequest } from 'next/server';
import { db } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/metrics/stream
 *
 * Server-Sent Events stream of live metric snapshots.
 *
 * Emits one event every 2 seconds:
 *   event: metric
 *   data: {"kind":"cpu","value":42.1,"unit":"%","t":"..."}
 *
 * Emits one burst of all 5 kinds at connection time so the client's
 * charts fill immediately.
 *
 * This replaces the Socket.IO mini-service approach for environments
 * where cross-service WebSockets aren't practical (single-port dev
 * server, sandboxed preview, etc.). Same payload shape, simpler stack.
 */

const KINDS = [
  { kind: 'cpu', unit: '%', base: 28, swing: 22 },
  { kind: 'memory', unit: '%', base: 46, swing: 14 },
  { kind: 'network', unit: 'Mb/s', base: 320, swing: 180 },
  { kind: 'latency', unit: 'ms', base: 18, swing: 14 },
  { kind: 'inference', unit: 'ms', base: 240, swing: 120 },
] as const;

const encoder = new TextEncoder();

function snapshot(kind: (typeof KINDS)[number], t: number) {
  const noise = (Math.sin(t / 4 + kind.kind.length) + Math.cos(t / 7)) / 2;
  const value = Math.max(
    0,
    kind.base + noise * kind.swing + (Math.random() - 0.5) * kind.swing * 0.4,
  );
  return {
    kind: kind.kind,
    value: Number(value.toFixed(2)),
    unit: kind.unit,
    t: new Date().toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        );
      };

      // Initial burst of all metrics
      const now = Date.now() / 1000;
      for (const k of KINDS) send('metric', snapshot(k, now));
      send('hello', { service: 'jarvis-metrics-sse', ts: new Date().toISOString() });

      const interval = setInterval(async () => {
        try {
          const t = Date.now() / 1000;
          for (const k of KINDS) {
            const snap = snapshot(k, t);
            send('metric', snap);
            // Persist periodically so the GET /api/metrics endpoint has
            // fresh data for the dashboard sparklines.
            if (Math.random() < 0.3) {
              await db.metricSnapshot
                .create({
                  data: {
                    kind: snap.kind,
                    unit: snap.unit,
                    value: snap.value,
                    source: 'jarvis-edge',
                  },
                })
                .catch(() => {});
            }
          }
        } catch {
          /* swallow — keep streaming */
        }
      }, 2000);

      // Heartbeat every 25s to keep proxies from closing the connection
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`:heartbeat\n\n`));
        } catch {
          /* closed */
        }
      }, 25000);

      // Clean up on abort
      req.signal.addEventListener('abort', () => {
        clearInterval(interval);
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
