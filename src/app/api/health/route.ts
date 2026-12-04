import os from 'node:os';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const port = process.env.PORT || '3002';
  const lanIps: string[] = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const addr of list ?? []) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('169.254.')) {
        lanIps.push(addr.address);
      }
    }
  }
  return NextResponse.json({
    ok: true,
    app: 'jarvis',
    lanUrls: lanIps.map((ip) => `http://${ip}:${port}/mobile`),
  });
}
