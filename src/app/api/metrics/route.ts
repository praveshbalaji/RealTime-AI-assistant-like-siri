import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { cache } from '@/lib/cache';
import type { MetricKind, MetricSeriesDto } from '@/types/jarvis';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/metrics?kind=cpu&window=60
 *
 * Returns the last N minutes of a single metric kind as a series.
 * On a fresh DB, generates synthetic backfill so charts always render.
 */
const VALID_KINDS: MetricKind[] = ['cpu', 'memory', 'network', 'latency', 'inference'];

const KIND_UNIT: Record<MetricKind, string> = {
  cpu: '%',
  memory: '%',
  network: 'Mb/s',
  latency: 'ms',
  inference: 'ms',
};

const KIND_BASE: Record<MetricKind, { base: number; swing: number }> = {
  cpu: { base: 28, swing: 22 },
  memory: { base: 46, swing: 14 },
  network: { base: 320, swing: 180 },
  latency: { base: 18, swing: 14 },
  inference: { base: 240, swing: 120 },
};

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const kindParam = (url.searchParams.get('kind') ?? 'cpu') as MetricKind;
  const windowMin = Math.min(120, Math.max(5, Number(url.searchParams.get('window') ?? '60')));
  if (!VALID_KINDS.includes(kindParam)) {
    return NextResponse.json({ error: 'invalid kind' }, { status: 400 });
  }

  const cacheKey = `jarvis:metrics:${kindParam}:${windowMin}`;
  const cached = await cache.getJSON<MetricSeriesDto>(cacheKey);
  if (cached && cached.points.length > 0) {
    return NextResponse.json(cached);
  }

  const since = new Date(Date.now() - windowMin * 60_000);
  let rows = await db.metricSnapshot.findMany({
    where: { kind: kindParam, createdAt: { gte: since } },
    orderBy: { createdAt: 'asc' },
  });

  // Backfill if empty
  if (rows.length === 0) {
    await backfill(kindParam, windowMin);
    rows = await db.metricSnapshot.findMany({
      where: { kind: kindParam, createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
    });
  }

  const series: MetricSeriesDto = {
    kind: kindParam,
    unit: KIND_UNIT[kindParam],
    points: rows.map((r) => ({ t: r.createdAt.toISOString(), v: r.value })),
  };

  // Cache 5s — short so the live metric service can keep it fresh
  await cache.setJSON(cacheKey, series, 5);
  return NextResponse.json(series);
}

async function backfill(kind: MetricKind, windowMin: number) {
  const { base, swing } = KIND_BASE[kind];
  const now = Date.now();
  for (let i = windowMin; i >= 0; i--) {
    const t = new Date(now - i * 60_000);
    const noise = (Math.sin(i / 4) + Math.cos(i / 7)) / 2;
    const value = Math.max(
      0,
      base + noise * swing + (Math.random() - 0.5) * swing * 0.3,
    );
    await db.metricSnapshot.create({
      data: {
        kind,
        unit: KIND_UNIT[kind],
        value: Number(value.toFixed(2)),
        source: 'jarvis-edge',
        createdAt: t,
      },
    });
  }
}
