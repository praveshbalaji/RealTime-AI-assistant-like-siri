import { NextRequest, NextResponse } from 'next/server';
import { deviceService } from '@/server/services/DeviceService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * PATCH /api/devices/:id
 *
 * Voice-driven device control. Toggles (or sets) the status of a single
 * device — mirrors the .NET contract `PATCH /api/devices/{id}`.
 *
 * Body:
 *   { status?: 'online' | 'standby' | 'offline' | 'error', action?: 'toggle' }
 *
 * If `action === 'toggle'`, flips between online ↔ standby.
 * Otherwise sets the explicit status.
 *
 * Thin HTTP adapter — business logic lives in `deviceService.toggle()`.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));

  let mode: 'toggle' | 'online' | 'standby';
  if (body?.action === 'toggle') {
    mode = 'toggle';
  } else if (
    body?.status &&
    ['online', 'standby', 'offline', 'error'].includes(body.status)
  ) {
    // Map explicit statuses onto the two supported modes; the service
    // supports online/standby/toggle for voice-driven UX, mirroring the
    // .NET service's `ToggleAsync(id, mode)` contract.
    mode = body.status === 'standby' ? 'standby' : 'online';
  } else {
    return NextResponse.json(
      { error: "provide { status } or { action: 'toggle' }" },
      { status: 400 },
    );
  }

  const updated = await deviceService.toggle(id, mode);
  if (!updated) {
    return NextResponse.json({ error: 'device not found' }, { status: 404 });
  }
  return NextResponse.json(updated);
}
