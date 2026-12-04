import { NextRequest, NextResponse } from 'next/server';
import { commandService } from '@/server/services/CommandService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/jarvis/commands?limit=50
 * POST /api/jarvis/commands  { transcript, intent, target, payload, status }
 *
 * Thin HTTP adapters that delegate to `commandService` — exactly how an
 * ASP.NET Core `[ApiController]` delegates to an `ICommandService`.
 * Caching and DTO mapping live in the service layer.
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const limit = Math.min(200, Number(url.searchParams.get('limit') ?? '50'));
  const items = await commandService.listRecent(limit);
  return NextResponse.json(items);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const transcript: string | undefined = body?.transcript;
  if (!transcript) {
    return NextResponse.json({ error: 'transcript is required' }, { status: 400 });
  }
  const cmd = await commandService.insert({
    transcript,
    intent: body?.intent ?? null,
    target: body?.target ?? null,
    payload: body?.payload ?? null,
    status: body?.status,
    latencyMs: body?.latencyMs,
  });
  return NextResponse.json(cmd);
}
