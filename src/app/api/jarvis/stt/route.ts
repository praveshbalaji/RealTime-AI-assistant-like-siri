import { NextRequest, NextResponse } from 'next/server';
import path from 'node:path';
import {
  GEMINI_AUDIO_MODELS,
  callGeminiGenerateContent,
  getGeminiApiKey,
} from '@/lib/google-ai-config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type TranscribeResult = { text?: string } | Array<{ text?: string }>;
type AsrPipeline = (
  audio: Float32Array,
  opts?: Record<string, unknown>,
) => Promise<TranscribeResult>;

const globalForStt = globalThis as unknown as {
  asrPromise?: Promise<AsrPipeline>;
};

let geminiAudioCooldownUntil = 0;

// Ambient noise bursts Whisper hallucinates in wake-word standby (NEVER drop real command words like "thank you" / "bye")
const WAKE_HALLUCINATIONS = new Set([
  'you',
  'you.',
  'thank you',
  'thank you.',
  'thanks for watching',
  'thanks for watching.',
  'bye',
  'bye.',
  'okay',
  'okay.',
  'pb',
  'pb.',
  'p.b.',
]);

const NOISE_ONLY = new Set(['you', 'you.', 'thanks for watching', 'thanks for watching.', 'pb', 'pb.', 'p.b.']);

function encodePcmFloat32ToWav(samples: Float32Array, sampleRate = 16000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const dataSize = samples.length * 2;
  const buf = Buffer.allocUnsafe(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  buf.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), 44 + i * 2);
  }
  return buf;
}

async function transcribeWithGemini(samples: Float32Array, apiKey: string): Promise<string | null> {
  if (Date.now() < geminiAudioCooldownUntil) return null;
  const wavBase64 = encodePcmFloat32ToWav(samples, 16000).toString('base64');
  const res = await callGeminiGenerateContent({
    apiKey,
    models: ['gemini-3.5-flash'],
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'audio/wav', data: wavBase64 } },
          {
            text:
              'Listen carefully and transcribe ONLY the exact spoken words verbatim (supports English, Tamil, and Tanglish). ' +
              'Pay special attention to "Hi Minnie", "Hey Minnie", "Minnie", "Thank you", app names, and commands. ' +
              'If there is only background noise, clicks, or silence with no speech, return EMPTY.',
          },
        ],
      },
    ],
    temperature: 0,
    maxOutputTokens: 120,
    timeoutMs: 4200,
  });

  if ('error' in res) {
    if (res.status === 429 || res.status === 503 || res.status === 504) {
      geminiAudioCooldownUntil = Date.now() + 120_000;
    }
    return null;
  }
  const cleaned = res.text.replace(/^["']|["']$/g, '').trim();
  if (!cleaned || /^empty$/i.test(cleaned)) return '';
  return cleaned;
}

async function getAsrPipeline(): Promise<AsrPipeline> {
  if (!globalForStt.asrPromise) {
    globalForStt.asrPromise = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.cacheDir = path.join(process.cwd(), '.cache', 'transformers');
      env.allowLocalModels = true;
      const transcriber = await pipeline(
        'automatic-speech-recognition',
        'Xenova/whisper-base.en',
        { dtype: 'q8' },
      );
      return transcriber as unknown as AsrPipeline;
    })();
  }
  return globalForStt.asrPromise;
}

/**
 * GET /api/jarvis/stt
 * Warms up / verifies the local offline Whisper speech recognition pipeline.
 */
export async function GET() {
  try {
    const { apiKey } = await getGeminiApiKey();
    await getAsrPipeline();
    return NextResponse.json({
      ok: true,
      model: apiKey ? GEMINI_AUDIO_MODELS[0] : 'Xenova/whisper-base.en',
      geminiConfigured: Boolean(apiKey),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'STT initialization failed';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/**
 * POST /api/jarvis/stt
 * Accepts raw 16kHz mono Float32Array PCM audio (application/octet-stream)
 * and returns the transcribed command text.
 */
export async function POST(req: NextRequest) {
  try {
    const buf = await req.arrayBuffer();
    if (!buf || buf.byteLength < 640) {
      return NextResponse.json({ text: '', empty: true });
    }

    const samples = new Float32Array(buf);

    // Reject pure dead silence before invoking Whisper
    let sumSq = 0;
    let maxAbs = 0;
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i];
      sumSq += v * v;
      const a = Math.abs(v);
      if (a > maxAbs) maxAbs = a;
    }
    const rms = Math.sqrt(sumSq / samples.length);
    if (rms < 0.0028) {
      return NextResponse.json({ text: '', empty: true });
    }

    // Softly normalize quiet microphone input toward ~0.4 peak (capped at 8x) so STT hears consonants cleanly
    if (maxAbs > 0.005 && maxAbs < 0.25) {
      const gain = Math.min(8, 0.4 / maxAbs);
      for (let i = 0; i < samples.length; i++) {
        samples[i] *= gain;
      }
    }

    const sttMode = req.headers.get('x-stt-mode') === 'command' ? 'command' : 'wake';
    const hallucinationSet = sttMode === 'command' ? NOISE_ONLY : WAKE_HALLUCINATIONS;
    const { apiKey: geminiKey } = await getGeminiApiKey();

    // Use ultra-fast local Whisper for wake detection (<300ms); use Gemini Audio for rich command/Tamil transcription
    if (sttMode === 'command' && geminiKey) {
      const geminiTranscript = await transcribeWithGemini(samples, geminiKey);
      if (geminiTranscript !== null) {
        const cleanGemini = geminiTranscript.replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim();
        if (!cleanGemini || hallucinationSet.has(cleanGemini.toLowerCase())) {
          return NextResponse.json({ text: '', empty: true, provider: 'gemini' });
        }
        return NextResponse.json({ text: cleanGemini, provider: 'gemini' });
      }
    }

    const transcriber = await getAsrPipeline();
    const out = await transcriber(samples, {
      chunk_length_s: 15,
      stride_length_s: 3,
    });

    const rawText = Array.isArray(out) ? out.map((o) => o.text ?? '').join(' ') : (out?.text ?? '');
    const text = rawText
      .replace(/\[[^\]]*\]|\([^)]*\)/g, '')
      .trim();

    if (!text || hallucinationSet.has(text.toLowerCase())) {
      return NextResponse.json({ text: '', empty: true, provider: 'whisper' });
    }

    return NextResponse.json({ text, provider: 'whisper' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Transcription failed';
    return NextResponse.json({ error: message, text: '' }, { status: 500 });
  }
}
