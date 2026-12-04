import { NextRequest, NextResponse } from 'next/server';
import { askJarvisBrain } from '@/lib/ai-brain';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function buildFallbackSvg(prompt: string): string {
  const p = prompt.toLowerCase();

  if (/\b(?:circle|ring|orb|sphere)\b/.test(p)) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420" width="600" height="420">
      <rect width="600" height="420" fill="#060b14"/>
      <circle cx="300" cy="210" r="120" fill="none" stroke="#22d3ee" stroke-width="5"/>
      <circle cx="300" cy="210" r="78" fill="rgba(34,211,238,0.12)" stroke="#67e8f9" stroke-width="2" stroke-dasharray="10 6"/>
    </svg>`;
  }

  if (/\b(?:square|rectangle|box)\b/.test(p)) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420" width="600" height="420">
      <rect width="600" height="420" fill="#060b14"/>
      <rect x="180" y="90" width="240" height="240" rx="14" fill="rgba(34,211,238,0.1)" stroke="#22d3ee" stroke-width="4"/>
    </svg>`;
  }

  if (/\b(?:triangle|pyramid)\b/.test(p)) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420" width="600" height="420">
      <rect width="600" height="420" fill="#060b14"/>
      <polygon points="300,70 460,340 140,340" fill="rgba(34,211,238,0.12)" stroke="#22d3ee" stroke-width="4"/>
    </svg>`;
  }

  if (/\b(?:star)\b/.test(p)) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420" width="600" height="420">
      <rect width="600" height="420" fill="#060b14"/>
      <polygon points="300,55 344,155 452,165 370,236 394,342 300,286 206,342 230,236 148,165 256,155" fill="rgba(245,158,11,0.18)" stroke="#f59e0b" stroke-width="4"/>
    </svg>`;
  }

  if (/\b(?:heart)\b/.test(p)) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420" width="600" height="420">
      <rect width="600" height="420" fill="#060b14"/>
      <path d="M300 355 C160 260 110 175 155 115 C195 62 270 85 300 135 C330 85 405 62 445 115 C490 175 440 260 300 355 Z" fill="rgba(244,63,94,0.22)" stroke="#fb7185" stroke-width="4"/>
    </svg>`;
  }

  if (/\b(?:house|home)\b/.test(p)) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420" width="600" height="420">
      <rect width="600" height="420" fill="#060b14"/>
      <polygon points="300,70 460,185 140,185" fill="rgba(34,211,238,0.14)" stroke="#22d3ee" stroke-width="4"/>
      <rect x="170" y="185" width="260" height="170" fill="rgba(15,23,42,0.8)" stroke="#22d3ee" stroke-width="4"/>
      <rect x="270" y="255" width="60" height="100" fill="rgba(245,158,11,0.2)" stroke="#f59e0b" stroke-width="3"/>
      <rect x="195" y="215" width="50" height="45" fill="rgba(34,211,238,0.2)" stroke="#67e8f9" stroke-width="2"/>
      <rect x="355" y="215" width="50" height="45" fill="rgba(34,211,238,0.2)" stroke="#67e8f9" stroke-width="2"/>
    </svg>`;
  }

  if (/\b(?:flowchart|diagram|workflow|architecture)\b/.test(p)) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420" width="600" height="420">
      <rect width="600" height="420" fill="#060b14"/>
      <rect x="220" y="45" width="160" height="54" rx="10" fill="rgba(34,211,238,0.14)" stroke="#22d3ee" stroke-width="3"/>
      <text x="300" y="77" text-anchor="middle" fill="#a5f3fc" font-family="monospace" font-size="14">INPUT / VOICE</text>
      <line x1="300" y1="99" x2="300" y2="155" stroke="#22d3ee" stroke-width="3"/>
      <rect x="200" y="155" width="200" height="64" rx="10" fill="rgba(245,158,11,0.15)" stroke="#f59e0b" stroke-width="3"/>
      <text x="300" y="192" text-anchor="middle" fill="#fde68a" font-family="monospace" font-size="14">MINNIE CORE</text>
      <line x1="250" y1="219" x2="160" y2="290" stroke="#22d3ee" stroke-width="3"/>
      <line x1="350" y1="219" x2="440" y2="290" stroke="#22d3ee" stroke-width="3"/>
      <rect x="75" y="290" width="170" height="58" rx="10" fill="rgba(16,185,129,0.15)" stroke="#34d399" stroke-width="3"/>
      <text x="160" y="324" text-anchor="middle" fill="#a7f3d0" font-family="monospace" font-size="13">WINDOWS / APPS</text>
      <rect x="355" y="290" width="170" height="58" rx="10" fill="rgba(16,185,129,0.15)" stroke="#34d399" stroke-width="3"/>
      <text x="440" y="324" text-anchor="middle" fill="#a7f3d0" font-family="monospace" font-size="13">IOT / MOBILE</text>
    </svg>`;
  }

  // Default: Arc Reactor schematic
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420" width="600" height="420">
    <rect width="600" height="420" fill="#060b14"/>
    <circle cx="300" cy="210" r="145" fill="none" stroke="rgba(34,211,238,0.28)" stroke-width="2" stroke-dasharray="6 8"/>
    <circle cx="300" cy="210" r="115" fill="none" stroke="#22d3ee" stroke-width="4"/>
    <circle cx="300" cy="210" r="82" fill="rgba(34,211,238,0.08)" stroke="#67e8f9" stroke-width="2.5" stroke-dasharray="18 8"/>
    <circle cx="300" cy="210" r="36" fill="rgba(103,232,249,0.35)" stroke="#a5f3fc" stroke-width="3"/>
    <text x="300" y="392" text-anchor="middle" fill="#67e8f9" font-family="monospace" font-size="12">${prompt.slice(0, 48).replace(/[<>&]/g, '')}</text>
  </svg>`;
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { prompt?: string };
  const prompt = (body.prompt ?? '').trim() || 'glowing arc reactor';

  const brain = await askJarvisBrain([
    {
      role: 'system',
      content:
        'Generate clean standalone SVG artwork (viewBox="0 0 600 420", width="600", height="420") on a dark #060b14 background using cyan #22d3ee and amber #f59e0b accents. Output ONLY raw <svg>...</svg> markup with no markdown fences.',
    },
    { role: 'user', content: `Draw: ${prompt}` },
  ]);

  let svg = '';
  if (brain?.text) {
    const match = brain.text.match(/<svg[\s\S]*<\/svg>/i);
    if (match?.[0]) svg = match[0];
  }
  if (!svg) svg = buildFallbackSvg(prompt);

  return NextResponse.json({
    prompt,
    svg,
    model: brain?.usedModel ?? 'jarvis-vector-builtin',
  });
}
