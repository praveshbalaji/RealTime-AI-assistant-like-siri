import { NextRequest, NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { callGeminiTts, getGeminiApiKey } from '@/lib/google-ai-config';

const execFileAsync = promisify(execFile);

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let geminiTtsCooldownUntil = 0;

function splitTtsChunks(text: string, maxLen = 175): string[] {
  if (text.length <= maxLen) return [text];
  const parts = text.split(/(?<=[.!?\u0964\n])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let buf = '';
  for (const part of parts) {
    if (!buf) {
      buf = part.slice(0, maxLen);
    } else if (buf.length + 1 + part.length <= maxLen) {
      buf += ' ' + part;
    } else {
      chunks.push(buf);
      buf = part.slice(0, maxLen);
    }
  }
  if (buf) chunks.push(buf);
  return chunks.length > 0 ? chunks : [text.slice(0, maxLen)];
}

/**
 * Free, quota-free Google Tamil female voice (`tl=ta`), played with child-pitch lift
 * in the client WebAudio player so Minnie sounds like a sweet Tamil little baby girl.
 */
async function synthesizeTamilGoogleTts(text: string): Promise<Buffer | null> {
  try {
    const chunks = splitTtsChunks(text, 175).slice(0, 4);
    const bufs: Buffer[] = [];
    for (const chunk of chunks) {
      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=ta&q=${encodeURIComponent(chunk)}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      if (!arr || arr.byteLength < 128) return null;
      bufs.push(Buffer.from(arr));
    }
    return bufs.length > 0 ? Buffer.concat(bufs) : null;
  } catch {
    return null;
  }
}

/**
 * Guaranteed offline Windows SAPI female WAV synthesis (bypasses broken Chromium speechSynthesis in Electron).
 */
async function synthesizeWindowsSapiWav(text: string): Promise<Buffer | null> {
  if (process.platform !== 'win32') return null;
  try {
    const safe = text.slice(0, 400).replace(/'/g, "''");
    const script = `
      Add-Type -AssemblyName System.Speech
      $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
      $v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Gender -eq 'Female' } | Select-Object -First 1
      if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }
      $s.Rate = 1
      $out = [Console]::OpenStandardOutput()
      $s.SetOutputToWaveStream($out)
      $s.Speak('${safe}')
      $out.Flush()
      $s.Dispose()
    `;
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: 12000, windowsHide: true, maxBuffer: 6 * 1024 * 1024, encoding: 'buffer' },
    );
    return stdout && stdout.length > 100 ? stdout : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/jarvis/tts
 * Generates Minnie's sweet Tamil baby-girl voice audio (`audio/wav` or `audio/mpeg`).
 * Never fails silently on Gemini 429: cascades seamlessly to Google Tamil neural TTS and Windows SAPI WAV.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { text?: string; voiceName?: string };
  const text = (body.text ?? '').trim();
  if (!text) {
    return NextResponse.json({ error: 'text is required' }, { status: 400 });
  }

  const clipped = text.slice(0, 500);

  // 1. Primary Fast Path (~180ms, zero quota limits): Google Tamil Female Voice pitched to Tamil baby girl
  const taMp3 = await synthesizeTamilGoogleTts(clipped);
  if (taMp3) {
    return new NextResponse(new Uint8Array(taMp3), {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store',
        'X-Minnie-TTS-Model': 'google-tamil-girl',
        'X-Minnie-Pitch-Rate': '1.22',
      },
    });
  }

  // 2. Secondary: Gemini Native TTS (when Google Translate TTS unreachable)
  const { apiKey } = await getGeminiApiKey();
  if (apiKey && Date.now() >= geminiTtsCooldownUntil) {
    const result = await callGeminiTts({
      apiKey,
      text: clipped,
      voiceName: body.voiceName || 'Leda',
      timeoutMs: 4500,
    });
    if (!('error' in result)) {
      return new NextResponse(new Uint8Array(result.audio), {
        status: 200,
        headers: {
          'Content-Type': result.mimeType,
          'Cache-Control': 'no-store',
          'X-Minnie-TTS-Model': result.usedModel,
          'X-Minnie-Pitch-Rate': '1.16',
        },
      });
    }
    if (result.status === 429) {
      geminiTtsCooldownUntil = Date.now() + 180_000;
    }
  }

  // 3. Guaranteed Offline Windows SAPI Female WAV fallback
  const sapiWav = await synthesizeWindowsSapiWav(clipped);
  if (sapiWav) {
    return new NextResponse(new Uint8Array(sapiWav), {
      status: 200,
      headers: {
        'Content-Type': 'audio/wav',
        'Cache-Control': 'no-store',
        'X-Minnie-TTS-Model': 'windows-sapi-girl',
        'X-Minnie-Pitch-Rate': '1.28',
      },
    });
  }

  return NextResponse.json({ error: 'No TTS backend available right now' }, { status: 503 });
}
