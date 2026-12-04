import { NextRequest, NextResponse } from 'next/server';
import {
  GEMINI_CHAT_MODELS,
  callGeminiGenerateContent,
  getGeminiApiKey,
  saveGeminiApiKey,
} from '@/lib/google-ai-config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 10) return '****';
  return `${key.slice(0, 6)}...${key.slice(-4)}`;
}

/**
 * GET /api/jarvis/google-ai
 * Reports whether a free Google AI Studio (Gemini) API key is configured.
 */
export async function GET() {
  const { apiKey, source } = await getGeminiApiKey();
  return NextResponse.json({
    configured: Boolean(apiKey),
    source,
    maskedKey: maskKey(apiKey),
    model: process.env.GEMINI_MODEL || GEMINI_CHAT_MODELS[0],
  });
}

/**
 * POST /api/jarvis/google-ai
 * Validates and saves the user's free Google AI Studio API key.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { apiKey?: string };
  const apiKey = (body.apiKey ?? '').trim();

  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: 'Please paste your Google AI Studio API key.' },
      { status: 400 },
    );
  }

  // Lightweight live verification against active Gemini free-tier models before saving
  const probe = await callGeminiGenerateContent({
    apiKey,
    models: [
      process.env.GEMINI_MODEL || GEMINI_CHAT_MODELS[0],
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-flash-lite-latest',
    ],
    contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
    maxOutputTokens: 16,
    timeoutMs: 10000,
  });

  if ('error' in probe) {
    return NextResponse.json(
      { ok: false, error: probe.error },
      { status: probe.status === 400 || probe.status === 401 || probe.status === 403 ? 400 : 502 },
    );
  }

  await saveGeminiApiKey(apiKey);
  return NextResponse.json({
    ok: true,
    configured: true,
    maskedKey: maskKey(apiKey),
    model: probe.usedModel,
  });
}

/**
 * DELETE /api/jarvis/google-ai
 * Removes the stored Google AI Studio API key.
 */
export async function DELETE() {
  await saveGeminiApiKey('');
  return NextResponse.json({ ok: true, configured: false });
}
