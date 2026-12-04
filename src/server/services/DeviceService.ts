/**
 * DeviceService — business-logic layer for device operations.
 *
 * This mirrors the contract a real .NET `DeviceService` would expose:
 *
 *   public class DeviceService {
 *     public Task<IEnumerable<DeviceDto>> ListAsync(CancellationToken ct);
 *     public Task<DeviceDto> PatchAsync(string id, PatchDeviceCommand cmd, CancellationToken ct);
 *   }
 *
 * The route handler at /api/devices is a thin HTTP adapter that calls
 * into this service — exactly how an ASP.NET Core controller delegates
 * to a service. Swap this file for a real .NET backend with no changes
 * to the DTO shape or the API surface.
 */

import { db } from '@/lib/db';
import { cache } from '@/lib/cache';
import type { DeviceDto, DeviceStatus } from '@/types/jarvis';

const CACHE_KEY = 'jarvis:devices:list';

function toDto(d: {
  id: string;
  name: string;
  kind: string;
  location: string | null;
  status: string;
  vendor: string | null;
  firmware: string | null;
  metadata: string | null;
  lastSeenAt: Date;
}): DeviceDto {
  return {
    id: d.id,
    name: d.name,
    kind: d.kind as DeviceDto['kind'],
    location: d.location,
    status: d.status as DeviceStatus,
    vendor: d.vendor,
    firmware: d.firmware,
    metadata: d.metadata ? safeParse(d.metadata) : null,
    lastSeenAt: d.lastSeenAt.toISOString(),
  };
}

function safeParse(s: string): Record<string, unknown> | null {
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function dispatchIoTHook(
  metadata: Record<string, unknown> | null,
  status?: DeviceStatus,
): Promise<void> {
  if (!status || (status !== 'online' && status !== 'standby')) return;
  const turnOn = status === 'online';
  const meta = metadata ?? {};

  const webhookUrl = turnOn ? meta.webhookOn : meta.webhookOff;
  if (typeof webhookUrl === 'string' && /^https?:\/\//i.test(webhookUrl)) {
    const method = typeof meta.webhookMethod === 'string' ? meta.webhookMethod : 'GET';
    await fetch(webhookUrl, { method, signal: AbortSignal.timeout(3500) }).catch(() => {});
  }

  const haBase =
    (typeof meta.haBaseUrl === 'string' && meta.haBaseUrl) || process.env.HOME_ASSISTANT_URL;
  const haToken =
    (typeof meta.haToken === 'string' && meta.haToken) || process.env.HOME_ASSISTANT_TOKEN;
  const haEntity = typeof meta.haEntityId === 'string' ? meta.haEntityId : null;

  if (haBase && haToken && haEntity) {
    const service = turnOn ? 'turn_on' : 'turn_off';
    await fetch(`${haBase.replace(/\/$/, '')}/api/services/homeassistant/${service}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${haToken}`,
      },
      body: JSON.stringify({ entity_id: haEntity }),
      signal: AbortSignal.timeout(3500),
    }).catch(() => {});
  }
}

export const deviceService = {
  async list(): Promise<DeviceDto[]> {
    // Try cache first (Redis-shaped GET → JSON).
    const cached = await cache.getJSON<DeviceDto[]>(CACHE_KEY);
    if (cached) return cached;

    const rows = await db.device.findMany({ orderBy: { name: 'asc' } });
    const dtos = rows.map(toDto);
    // Cache for 5 seconds — same shape as a SETEX call in .NET StackExchange.Redis.
    await cache.setJSON(CACHE_KEY, dtos, 5);
    return dtos;
  },

  async create(input: {
    name: string;
    kind?: DeviceDto['kind'];
    location?: string;
    vendor?: string;
    firmware?: string;
    metadata?: Record<string, unknown>;
  }): Promise<DeviceDto> {
    const row = await db.device.create({
      data: {
        name: input.name.trim(),
        kind: input.kind ?? 'iot',
        location: input.location ?? null,
        vendor: input.vendor ?? 'Custom IoT',
        firmware: input.firmware ?? '1.0.0',
        status: 'online',
        metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      },
    });
    await cache.del(CACHE_KEY);
    return toDto(row);
  },

  async patch(id: string, patch: { status?: DeviceStatus }): Promise<DeviceDto | null> {
    const existing = await db.device.findUnique({ where: { id } });
    if (!existing) return null;

    const data: Record<string, unknown> = { lastSeenAt: new Date() };
    if (patch.status) data.status = patch.status;

    const updated = await db.device.update({
      where: { id },
      data: data as Parameters<typeof db.device.update>[0]['data'],
    });
    await dispatchIoTHook(
      existing.metadata ? safeParse(existing.metadata) : null,
      patch.status,
    );
    await cache.del(CACHE_KEY);
    return toDto(updated);
  },

  /** Toggle a device's status; uses cache-side state to pick the next value. */
  async toggle(id: string, mode: 'online' | 'standby' | 'toggle'): Promise<DeviceDto | null> {
    const current = await db.device.findUnique({ where: { id } });
    if (!current) return null;
    const nextStatus: DeviceStatus =
      mode === 'toggle'
        ? current.status === 'online'
          ? 'standby'
          : 'online'
        : mode;
    return this.patch(id, { status: nextStatus });
  },
};
