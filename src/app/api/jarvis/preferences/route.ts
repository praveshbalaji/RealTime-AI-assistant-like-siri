import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { cache } from '@/lib/cache';
import { DEFAULT_PREFERENCES, type UserPreferencesDto } from '@/types/jarvis';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/jarvis/preferences
 * PATCH /api/jarvis/preferences  (partial merge)
 *
 * Preferences are stored in the Setting table under key 'preferences'.
 * A Redis-shaped cache key wraps the read so toggles don't thrash SQLite.
 */
export async function GET() {
  const cached = await cache.getJSON<UserPreferencesDto>('jarvis:prefs:operator');
  if (cached) return NextResponse.json(cached);

  const operator = await db.user.findFirst({
    where: { email: 'operator@jarvis.local' },
  });
  if (!operator) return NextResponse.json(DEFAULT_PREFERENCES);

  const row = await db.setting.findUnique({
    where: { userId_key: { userId: operator.id, key: 'preferences' } },
  });
  const merged: UserPreferencesDto = row
    ? { ...DEFAULT_PREFERENCES, ...safeParse(row.value) }
    : DEFAULT_PREFERENCES;

  await cache.setJSON('jarvis:prefs:operator', merged, 60);
  return NextResponse.json(merged);
}

export async function PATCH(req: NextRequest) {
  const patch = (await req.json().catch(() => ({}))) as Partial<UserPreferencesDto>;
  const operator = await db.user.findFirst({
    where: { email: 'operator@jarvis.local' },
  });
  if (!operator) {
    return NextResponse.json({ error: 'operator missing' }, { status: 500 });
  }

  const existing = await db.setting.findUnique({
    where: { userId_key: { userId: operator.id, key: 'preferences' } },
  });
  const current: UserPreferencesDto = existing
    ? { ...DEFAULT_PREFERENCES, ...safeParse(existing.value) }
    : DEFAULT_PREFERENCES;

  // Deep-merge the voice sub-object
  const next: UserPreferencesDto = {
    ...current,
    ...patch,
    voice: { ...current.voice, ...(patch.voice ?? {}) },
  };

  if (existing) {
    await db.setting.update({
      where: { id: existing.id },
      data: { value: JSON.stringify(next) },
    });
  } else {
    await db.setting.create({
      data: {
        userId: operator.id,
        key: 'preferences',
        value: JSON.stringify(next),
      },
    });
  }

  await cache.setJSON('jarvis:prefs:operator', next, 60);
  return NextResponse.json(next);
}

function safeParse(s: string): Partial<UserPreferencesDto> {
  try {
    return JSON.parse(s) as Partial<UserPreferencesDto>;
  } catch {
    return {};
  }
}
