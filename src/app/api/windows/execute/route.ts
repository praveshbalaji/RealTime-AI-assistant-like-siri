import { NextRequest, NextResponse } from 'next/server';
import {
  windowsAutomationService,
  type WindowsActionDescriptor,
} from '@/server/services/WindowsAutomationService';
import { commandService } from '@/server/services/CommandService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/windows/execute
 *
 * Executes a Windows OS automation command (either a structured descriptor
 * or a natural-language utterance like "play music" or "open chrome").
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    command?: string;
    descriptor?: WindowsActionDescriptor;
  };

  const startedAt = Date.now();

  try {
    if (body.descriptor) {
      const result = await windowsAutomationService.executeDescriptor(body.descriptor);
      await commandService
        .insert({
          transcript: `${body.descriptor.type}`,
          intent: 'windows',
          target: result.action,
          payload: { descriptor: body.descriptor, result },
          status: result.ok ? 'executed' : 'failed',
          latencyMs: Date.now() - startedAt,
        })
        .catch(() => {});

      return NextResponse.json({
        handled: true,
        results: [result],
        summary: result.summary,
      });
    }

    if (body.command && typeof body.command === 'string') {
      const outcome = await windowsAutomationService.executeNaturalCommand(body.command);
      if (outcome.handled) {
        const allOk = outcome.results.every((r) => r.ok);
        await commandService
          .insert({
            transcript: body.command,
            intent: 'windows',
            target: outcome.results[0]?.action ?? 'windows',
            payload: { results: outcome.results },
            status: allOk ? 'executed' : 'failed',
            latencyMs: Date.now() - startedAt,
          })
          .catch(() => {});
      }
      return NextResponse.json(outcome);
    }

    return NextResponse.json(
      { error: 'Either command or descriptor is required' },
      { status: 400 },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Windows execution failed';
    return NextResponse.json(
      { handled: false, results: [], summary: msg, error: msg },
      { status: 500 },
    );
  }
}
