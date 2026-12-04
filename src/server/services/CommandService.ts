/**
 * CommandService — business-logic layer for voice command logging + retrieval.
 *
 * Mirrors a real .NET `CommandService` / `ICommandRepository` pair:
 *
 *   public interface ICommandRepository {
 *     Task<IEnumerable<CommandDto>> ListRecentAsync(int limit, CancellationToken ct);
 *     Task<CommandDto> InsertAsync(Command cmd, CancellationToken ct);
 *   }
 *
 * The route handler at /api/jarvis/commands is a thin HTTP adapter.
 */

import { db } from '@/lib/db';
import { cache } from '@/lib/cache';
import type { CommandDto } from '@/types/jarvis';

const CACHE_KEY = 'jarvis:commands:recent';

function toDto(c: {
  id: string;
  transcript: string;
  intent: string | null;
  target: string | null;
  payload: string | null;
  status: string;
  latencyMs: number;
  createdAt: Date;
}): CommandDto {
  return {
    id: c.id,
    transcript: c.transcript,
    intent: c.intent,
    target: c.target,
    payload: c.payload ? safeParse(c.payload) : null,
    status: c.status as CommandDto['status'],
    latencyMs: c.latencyMs,
    createdAt: c.createdAt.toISOString(),
  };
}

function safeParse(s: string): Record<string, unknown> | null {
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export const commandService = {
  async listRecent(limit = 50): Promise<CommandDto[]> {
    const cached = await cache.getJSON<{ items: CommandDto[]; ts: number }>(CACHE_KEY);
    if (cached && Date.now() - cached.ts < 1500) {
      return cached.items.slice(0, limit);
    }
    const rows = await db.command.findMany({
      orderBy: { createdAt: 'desc' },
      take: Math.min(200, limit),
    });
    const items = rows.map(toDto);
    await cache.setJSON(CACHE_KEY, { items, ts: Date.now() }, 5);
    return items;
  },

  async insert(input: {
    transcript: string;
    intent?: string | null;
    target?: string | null;
    payload?: Record<string, unknown> | null;
    status?: string;
    latencyMs?: number;
  }): Promise<CommandDto> {
    const row = await db.command.create({
      data: {
        transcript: input.transcript,
        intent: input.intent ?? null,
        target: input.target ?? null,
        payload: input.payload ? JSON.stringify(input.payload) : null,
        status: input.status ?? 'executed',
        latencyMs: input.latencyMs ?? 0,
      },
    });
    await cache.del(CACHE_KEY);
    return toDto(row);
  },
};
