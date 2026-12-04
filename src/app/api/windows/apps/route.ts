import { NextRequest, NextResponse } from 'next/server';
import { windowsAutomationService } from '@/server/services/WindowsAutomationService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/windows/apps
 *
 * Returns installed Windows applications discovered via StartApps + built-in
 * system utilities so the UI and voice matcher can launch any Windows app.
 */
export async function GET(req: NextRequest) {
  const refresh = req.nextUrl.searchParams.get('refresh') === '1';
  try {
    const apps = await windowsAutomationService.listInstalledApps(refresh);
    return NextResponse.json({ apps, platform: process.platform });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to list Windows apps';
    return NextResponse.json({ error: msg, apps: [] }, { status: 500 });
  }
}
