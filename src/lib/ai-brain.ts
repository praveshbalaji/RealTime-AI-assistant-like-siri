/**
 * Shared AI Brain helper for J.A.R.V.I.S.
 *
 * Provider priority:
 *   1. GEMINI_API_KEY
 *   2. OPENAI_API_KEY
 *   3. .z-ai-config (ZAI SDK)
 *   4. Local Ollama (OLLAMA_BASE_URL or http://127.0.0.1:11434)
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ZAI from 'z-ai-web-dev-sdk';
import {
  GEMINI_CHAT_MODELS,
  callGeminiGenerateContent,
  getGeminiApiKey,
} from '@/lib/google-ai-config';

export interface BrainMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface BrainResult {
  text?: string;
  stream?: ReadableStream<Uint8Array>;
  usedModel: string;
}

export function hasZaiConfig(): boolean {
  const candidates = [
    path.join(process.cwd(), '.z-ai-config'),
    path.join(os.homedir(), '.z-ai-config'),
    '/etc/.z-ai-config',
  ];
  return candidates.some((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
}

let ollamaCooldownUntil = 0;

export async function getOllamaStatus(): Promise<{
  available: boolean;
  baseUrl: string;
  models: string[];
}> {
  const baseUrl = (process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/$/, '');
  if (Date.now() < ollamaCooldownUntil) {
    return { available: false, baseUrl, models: [] };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 700);
    const res = await fetch(`${baseUrl}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as { models?: { name: string }[] };
      const models = (json.models ?? []).map((m) => m.name).filter(Boolean);
      return { available: models.length > 0, baseUrl, models };
    }
  } catch {
    /* Ollama not running */
  }
  ollamaCooldownUntil = Date.now() + 60_000;
  return { available: false, baseUrl, models: [] };
}

export async function askJarvisBrain(
  messages: BrainMessage[],
  opts: { preferredModel?: string; allowStream?: boolean; timeoutMs?: number } = {},
): Promise<BrainResult | null> {
  const { preferredModel = 'glm-4.6', allowStream = false, timeoutMs = 45000 } = opts;

  // 1. Free Google AI Studio (Gemini) API key
  const { apiKey: geminiKey } = await getGeminiApiKey();
  if (geminiKey) {
    const sysText = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n');
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
    const envModel = process.env.GEMINI_MODEL?.trim();
    const modelChain = envModel
      ? Array.from(new Set([envModel, ...GEMINI_CHAT_MODELS]))
      : [...GEMINI_CHAT_MODELS];
    const geminiRes = await callGeminiGenerateContent({
      apiKey: geminiKey,
      models: modelChain,
      contents,
      systemInstruction: sysText || undefined,
      temperature: 0.4,
      maxOutputTokens: 600,
      timeoutMs: Math.min(timeoutMs, 20000),
    });
    if (!('error' in geminiRes) && geminiRes.text) {
      return { text: geminiRes.text, usedModel: geminiRes.usedModel };
    }
  }

  // 2. OpenAI-compatible API key
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    try {
      const base = (process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
      const openaiModel = process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({ model: openaiModel, messages }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const text = json.choices?.[0]?.message?.content ?? '';
        if (text) return { text, usedModel: openaiModel };
      }
    } catch {
      /* fall through */
    }
  }

  // 3. ZAI SDK (when .z-ai-config is present)
  if (hasZaiConfig()) {
    try {
      const zai = await ZAI.create();
      const result: unknown = await zai.chat.completions.create({
        model: preferredModel,
        messages,
        stream: allowStream,
        thinking: { type: 'disabled' },
      });
      if (allowStream && result instanceof ReadableStream) {
        return { stream: result, usedModel: preferredModel };
      }
      const json = result as { choices?: { message?: { content?: string } }[] };
      const text = json?.choices?.[0]?.message?.content ?? '';
      if (text) return { text, usedModel: preferredModel };
    } catch {
      /* fall through to Ollama */
    }
  }

  // 4. Local Ollama
  const ollama = await getOllamaStatus();
  if (ollama.available) {
    const picked =
      process.env.OLLAMA_MODEL && ollama.models.includes(process.env.OLLAMA_MODEL)
        ? process.env.OLLAMA_MODEL
        : ollama.models[0];
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(`${ollama.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: picked,
          messages,
          stream: false,
          keep_alive: '15m',
          options: { temperature: 0.4 },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const chatJson = (await res.json()) as { message?: { content?: string } };
        if (chatJson.message?.content) {
          return { text: chatJson.message.content, usedModel: `ollama:${picked}` };
        }
      }
    } catch {
      /* Ollama request failed */
    }
  }

  return null;
}
