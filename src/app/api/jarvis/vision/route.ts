import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { cache } from '@/lib/cache';
import ZAI from 'z-ai-web-dev-sdk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/jarvis/vision
 *
 * Sends an image (base64 data URL) + a prompt to the VLM and returns
 * JARVIS's description. Mirrors the contract a .NET `/api/jarvis/vision`
 * endpoint would expose (the body shape is identical — only the host
 * changes when migrating to ASP.NET Core).
 *
 * Body:
 *   { image: string (data URL), prompt?: string }
 *
 * Response:
 *   { description: string, model: string, elapsedMs: number }
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const image: string | undefined = body?.image;
  const prompt: string =
    body?.prompt ?? 'Describe what you see in this image. Be precise, technical, and concise.';

  if (!image || typeof image !== 'string') {
    return NextResponse.json({ error: 'image (data URL) is required' }, { status: 400 });
  }

  // Resolve operator so we can log the vision query against their record
  const operator = await db.user.findFirst({
    where: { email: 'operator@jarvis.local' },
  });

  const started = Date.now();
  try {
    const zai = await ZAI.create();
    const result = await zai.chat.completions.createVision({
      model: 'glm-4v',
      thinking: { type: 'disabled' },
      messages: [
        {
          role: 'system',
          content:
            'You are Minnie, PB\'s loyal virtual companion. PB has just shared an image with you. Describe what you see warmly and clearly, addressing PB directly. Keep it under 200 words.',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: image } },
          ],
        },
      ],
    });

    const description: string =
      (result as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message
        ?.content ?? 'I could not resolve the visual data, PB. Please try another frame.';

    const elapsedMs = Date.now() - started;

    // Cache the most recent vision result (Redis-shaped SETEX 120s)
    if (operator) {
      await cache.setJSON(`jarvis:vision:last:${operator.id}`, {
        description,
        prompt,
        elapsedMs,
        ts: Date.now(),
      }, 120);
    }

    return NextResponse.json({ description, model: 'glm-4v', elapsedMs });
  } catch (err) {
    const e = err as Error;
    return NextResponse.json(
      { error: e?.message ?? 'vision inference failure' },
      { status: 500 },
    );
  }
}
