import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { deviceService } from '@/server/services/DeviceService';
import type { DeviceKind } from '@/types/jarvis';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/devices — list all devices.
 *
 * Thin HTTP adapter that delegates to `deviceService.list()`.
 * On first hit, if no devices exist, seed a handful so the dashboard
 * isn't empty on a fresh database. The service layer handles caching
 * and DTO mapping — exactly how an ASP.NET Core controller delegates
 * to a service.
 */
export async function GET() {
  let items = await deviceService.list();
  if (items.length === 0) {
    await seedDevices();
    items = await deviceService.list();
  }
  return NextResponse.json(items);
}

/**
 * POST /api/devices — register a real or simulated IoT endpoint
 * (supports metadata.webhookOn / webhookOff / haEntityId).
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    kind?: DeviceKind;
    location?: string;
    vendor?: string;
    metadata?: Record<string, unknown>;
  };
  if (!body.name || typeof body.name !== 'string') {
    return NextResponse.json({ error: 'name is required' }, { status: 400 });
  }
  const created = await deviceService.create({
    name: body.name,
    kind: body.kind,
    location: body.location,
    vendor: body.vendor,
    metadata: body.metadata,
  });
  return NextResponse.json(created, { status: 201 });
}

async function seedDevices() {
  const seeds = [
    { name: 'Edge Gateway 01', kind: 'gateway', location: 'Server Room', vendor: 'Cisco', firmware: '4.12.0', status: 'online' },
    { name: 'Workstation Alpha', kind: 'workstation', location: 'Office', vendor: 'Custom', firmware: '1.0.0', status: 'online' },
    { name: 'Ambient Sensor Suite', kind: 'sensor', location: 'Lab', vendor: 'Bosch', firmware: '2.3.1', status: 'online' },
    { name: 'Holofloor Display', kind: 'display', location: 'Briefing Room', vendor: 'LG', firmware: '8.4.0', status: 'standby' },
    { name: 'Smart Light Strip', kind: 'iot', location: 'Office', vendor: 'Philips', firmware: '1.9.2', status: 'online' },
    { name: 'Air Quality Monitor', kind: 'iot', location: 'Lab', vendor: 'Aranet', firmware: '3.0.4', status: 'online' },
  ] as const;

  for (const s of seeds) {
    await db.device.create({
      data: {
        ...s,
        metadata: JSON.stringify({ ip: `10.0.0.${Math.floor(Math.random() * 200) + 2}` }),
      },
    });
  }
}
