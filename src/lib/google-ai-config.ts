import fs from 'node:fs';
import path from 'node:path';
import { db } from '@/lib/db';
import { cache } from '@/lib/cache';

const CACHE_KEY = 'jarvis:gemini:api_key';
const SETTING_KEY = 'gemini_api_key';

export const GEMINI_CHAT_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-3.5-flash',
  'gemini-flash-latest',
] as const;

export const GEMINI_AUDIO_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-3.5-flash',
  'gemini-flash-latest',
] as const;

export const GEMINI_TTS_MODELS = [
  'gemini-2.5-flash-preview-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
] as const;

function resolveProjectEnvPaths(): string[] {
  const cwd = process.cwd();
  const candidates = [
    path.join(cwd, '.env'),
    path.resolve(cwd, '..', '..', '.env'),
  ];
  return Array.from(new Set(candidates));
}

function readEnvFileKey(): string {
  for (const envPath of resolveProjectEnvPaths()) {
    try {
      if (!fs.existsSync(envPath)) continue;
      const raw = fs.readFileSync(envPath, 'utf8');
      const match = raw.match(/^\s*GEMINI_API_KEY\s*=\s*["']?([^"'\r\n#]+)["']?/m);
      if (match?.[1]?.trim()) {
        return match[1].trim();
      }
    } catch {
      /* ignore unreadable .env */
    }
  }
  return '';
}

function writeEnvFileKey(apiKey: string): void {
  const envPaths = resolveProjectEnvPaths();
  const target = envPaths.find((p) => fs.existsSync(p)) ?? envPaths[0];
  try {
    const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
    const lines = existing
      .split(/\r?\n/)
      .filter((line) => !/^\s*GEMINI_API_KEY\s*=/.test(line));
    if (apiKey) {
      lines.push(`GEMINI_API_KEY="${apiKey}"`);
    }
    const content = lines.filter((l, idx) => idx < lines.length - 1 || l !== '').join('\n') + '\n';
    fs.writeFileSync(target, content, 'utf8');
  } catch {
    /* non-fatal if filesystem is read-only */
  }
}

/**
 * Resolves the active Google AI Studio (Gemini) API key from:
 *   1. In-process env (`GEMINI_API_KEY`)
 *   2. SQLite `Setting` table (`gemini_api_key`)
 *   3. `.env` file in project root
 */
export async function getGeminiApiKey(): Promise<{
  apiKey: string;
  source: 'env' | 'settings' | 'none';
}> {
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey) {
    return { apiKey: envKey, source: 'env' };
  }

  const cached = await cache.get(CACHE_KEY);
  if (cached) {
    return { apiKey: cached, source: 'settings' };
  }

  try {
    const operator = await db.user.findFirst({
      where: { email: 'operator@jarvis.local' },
      select: { id: true },
    });
    if (operator) {
      const row = await db.setting.findUnique({
        where: { userId_key: { userId: operator.id, key: SETTING_KEY } },
      });
      const dbKey = row?.value?.trim() ?? '';
      if (dbKey) {
        await cache.set(CACHE_KEY, dbKey, 300);
        process.env.GEMINI_API_KEY = dbKey;
        return { apiKey: dbKey, source: 'settings' };
      }
    }
  } catch {
    /* DB not ready yet */
  }

  const fileKey = readEnvFileKey();
  if (fileKey) {
    process.env.GEMINI_API_KEY = fileKey;
    return { apiKey: fileKey, source: 'env' };
  }

  return { apiKey: '', source: 'none' };
}

/**
 * Persists (or clears when empty) the Google AI Studio API key in SQLite,
 * runtime env, cache, and `.env` so both Electron & dev/standalone pick it up.
 */
export async function saveGeminiApiKey(rawKey: string): Promise<void> {
  const clean = rawKey.trim();

  if (clean) {
    process.env.GEMINI_API_KEY = clean;
    await cache.set(CACHE_KEY, clean, 300);
  } else {
    delete process.env.GEMINI_API_KEY;
    await cache.del(CACHE_KEY);
  }

  try {
    const operator = await db.user.findFirst({
      where: { email: 'operator@jarvis.local' },
      select: { id: true },
    });
    if (operator) {
      if (clean) {
        await db.setting.upsert({
          where: { userId_key: { userId: operator.id, key: SETTING_KEY } },
          update: { value: clean },
          create: { userId: operator.id, key: SETTING_KEY, value: clean },
        });
      } else {
        await db.setting
          .delete({
            where: { userId_key: { userId: operator.id, key: SETTING_KEY } },
          })
          .catch(() => {});
      }
    }
  } catch {
    /* ignore DB error if not initialized */
  }

  writeEnvFileKey(clean);
}

export interface GeminiRequestOptions {
  apiKey: string;
  models: readonly string[];
  contents: unknown[];
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

const modelCooldownUntil = new Map<string, number>();

/**
 * Calls Google Gemini REST (`v1beta/generateContent`) across a prioritized
 * free-tier model fallback chain, skipping rate-limited/overloaded models immediately.
 */
export async function callGeminiGenerateContent(
  opts: GeminiRequestOptions,
): Promise<{ text: string; usedModel: string } | { error: string; status: number }> {
  const {
    apiKey,
    models,
    contents,
    systemInstruction,
    temperature = 0.35,
    maxOutputTokens = 320,
    timeoutMs = 8500,
  } = opts;

  let lastError = 'Gemini request failed';
  let lastStatus = 502;
  const now = Date.now();
  const activeModels = models.filter((m) => now >= (modelCooldownUntil.get(m) ?? 0));
  const chain = activeModels.length > 0 ? activeModels : models;

  for (const model of chain) {
    const generationConfig: Record<string, unknown> = {
      temperature,
      maxOutputTokens,
    };
    if (model.includes('2.5')) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
            contents,
            generationConfig,
          }),
          signal: controller.signal,
        },
      );
      clearTimeout(timer);

      if (!res.ok) {
        lastStatus = res.status;
        const errBody = await res.text().catch(() => '');
        lastError = `Gemini ${model} (${res.status}): ${errBody.slice(0, 180)}`;
        if (res.status === 429 || res.status === 503 || res.status === 404) {
          modelCooldownUntil.set(model, Date.now() + 90_000);
        }
        // Invalid API key won't succeed on another model
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          if (errBody.toLowerCase().includes('api key')) {
            return { error: 'Invalid Google AI Studio API key.', status: res.status };
          }
        }
        continue;
      }

      const json = (await res.json()) as {
        candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
      };
      const candidate = json.candidates?.[0];
      const text = (candidate?.content?.parts ?? [])
        .map((p) => p.text ?? '')
        .join('')
        .trim();
      if (text) {
        return { text, usedModel: model };
      }
      if (candidate?.finishReason === 'STOP') {
        return { text: '', usedModel: model };
      }
      lastError = `Gemini ${model} returned an empty response.`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error calling Gemini';
      lastStatus = 504;
    }
  }

  return { error: lastError, status: lastStatus };
}

/** Wraps raw 16-bit mono PCM bytes from Gemini TTS (`audio/L16`) in a standard 44-byte RIFF/WAVE header. */
function wrapPcm16AsWav(pcm: Buffer, sampleRate = 24000): Buffer {
  if (pcm.length >= 4 && pcm.subarray(0, 4).toString('ascii') === 'RIFF') {
    return pcm;
  }
  const header = Buffer.allocUnsafe(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/**
 * Generates natural spoken audio (`audio/wav`) via Google Gemini native TTS models.
 * Defaults to "Leda" (warm, youthful soft female voice).
 */
export async function callGeminiTts(opts: {
  apiKey: string;
  text: string;
  voiceName?: string;
  timeoutMs?: number;
}): Promise<{ audio: Buffer; mimeType: string; usedModel: string } | { error: string; status: number }> {
  const { apiKey, text, voiceName = 'Leda', timeoutMs = 15000 } = opts;
  const framedPrompt =
    '#### SAMPLE CONTEXT\n' +
    'A very sweet, soft, cheerful 5-year-old Tamil baby girl speaking gently in a quiet warm room, with an affectionate South Indian Tamil little girl accent, high airy childlike sweetness, and clear gentle articulation.\n\n' +
    '#### TRANSCRIPT\n' +
    text;
  let lastError = 'Gemini TTS failed';
  let lastStatus = 502;

  for (const model of GEMINI_TTS_MODELS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: framedPrompt }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          }),
          signal: controller.signal,
        },
      );
      clearTimeout(timer);

      if (!res.ok) {
        lastStatus = res.status;
        const errBody = await res.text().catch(() => '');
        lastError = `Gemini TTS ${model} (${res.status}): ${errBody.slice(0, 140)}`;
        continue;
      }

      const json = (await res.json()) as {
        candidates?: {
          content?: {
            parts?: { inlineData?: { mimeType?: string; data?: string } }[];
          };
        }[];
      };

      const inline = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
      if (inline?.data) {
        const rawAudio = Buffer.from(inline.data, 'base64');
        const rawMime = inline.mimeType || 'audio/wav';
        const rateMatch = rawMime.match(/rate=(\d+)/i);
        const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
        const wavAudio =
          /L16|pcm/i.test(rawMime) || !(rawAudio.length >= 4 && rawAudio.subarray(0, 4).toString('ascii') === 'RIFF')
            ? wrapPcm16AsWav(rawAudio, sampleRate)
            : rawAudio;
        return {
          audio: wavAudio,
          mimeType: 'audio/wav',
          usedModel: model,
        };
      }
      lastError = `Gemini TTS ${model} returned no audio data.`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error calling Gemini TTS';
      lastStatus = 504;
    }
  }

  return { error: lastError, status: lastStatus };
}
