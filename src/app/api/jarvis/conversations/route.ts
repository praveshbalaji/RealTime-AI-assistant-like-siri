import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/jarvis/conversations
 * POST /api/jarvis/conversations  { title }
 */
export async function GET() {
  const operator = await db.user.findFirst({
    where: { email: 'operator@jarvis.local' },
  });
  if (!operator) return NextResponse.json([]);

  const convos = await db.conversation.findMany({
    where: { userId: operator.id },
    orderBy: { updatedAt: 'desc' },
    take: 50,
  });

  return NextResponse.json(
    convos.map((c) => ({
      id: c.id,
      title: c.title,
      summary: c.summary,
      pinned: c.pinned,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })),
  );
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const title: string = body?.title ?? 'New thread';

  const operator = await db.user.findFirst({
    where: { email: 'operator@jarvis.local' },
  });
  if (!operator) {
    return NextResponse.json({ error: 'operator missing' }, { status: 500 });
  }

  const convo = await db.conversation.create({
    data: { userId: operator.id, title },
  });

  return NextResponse.json({
    id: convo.id,
    title: convo.title,
    summary: convo.summary,
    pinned: convo.pinned,
    createdAt: convo.createdAt.toISOString(),
    updatedAt: convo.updatedAt.toISOString(),
  });
}
