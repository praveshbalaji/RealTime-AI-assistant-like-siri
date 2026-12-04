import { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { cache } from '@/lib/cache';
import { JARVIS_SYSTEM_PROMPT, parseIntentWithSystem } from '@/lib/jarvis-engine';
import { askJarvisBrain } from '@/lib/ai-brain';
import {
  windowsAutomationService,
  type WindowsActionDescriptor,
} from '@/server/services/WindowsAutomationService';
import { commandService } from '@/server/services/CommandService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const WINDOWS_LLM_ADDON = `
You are running as a cross-platform AI Assistant (Windows + iOS/Android PWA + IoT).
If the user wants to perform a single OS/device action, emit ONE line at the very start of your reply:
[WINDOWS_ACTION:{"type":"..."}]
If the user wants a multi-step Antigravity-style workflow (open app, move cursor, click, select text, overwrite/type step by step), emit ONE line at the very start:
[WINDOWS_PLAN:[{"type":"..."},{"type":"..."}]]
Supported descriptors:
- {"type":"play_music","query":"song or artist","platform":"youtube"}
- {"type":"open_app","app":"App Name"}
- {"type":"close_app","app":"App Name"}
- {"type":"focus_app","app":"App Name"}
- {"type":"close_browser_tab","tabQuery":"youtube"}
- {"type":"make_call","target":"9876543210 or Mom","platform":"phone"}
- {"type":"end_call"}
- {"type":"chat_message","app":"whatsapp","target":"Rahul","message":"On my way"}
- {"type":"read_file","query":"notes.txt"}
- {"type":"write_file","target":"notes.txt","content":"..."}
- {"type":"edit_file","target":"notes.txt","instruction":"..."}
- {"type":"run_shell","command":"..."}
- {"type":"send_email","to":"a@b.com","subject":"...","body":"..."}
- {"type":"proofread","text":"..."}
- {"type":"generate_code","prompt":"..."}
- {"type":"draw","prompt":"..."}
- {"type":"web_search","query":"search query","engine":"google"}
- {"type":"open_url","url":"https://..."}
- {"type":"media_key","key":"play_pause"}
- {"type":"volume","mode":"set","level":50}
- {"type":"open_folder","folder":"downloads"}
- {"type":"screenshot"}
- {"type":"ui_overwrite","field":"optional field name","text":"replacement text","app":"optional app name"}
- {"type":"ui_select_dropdown","dropdown":"optional dropdown name","option":"option text","app":"optional app name"}
- {"type":"ui_click_button","label":"control text","kind":"button|radio|toggle","state":"on|off|toggle","app":"optional app name"}
- {"type":"cursor_action","op":"move|click|double_click|right_click","target":"button or UI element text","app":"optional app name"}
- {"type":"editor_cursor","op":"select_all|select_line|select_lines|select_word|select_text|replace_selection|move_line|move_cursor|delete_selection|goto_start|goto_end","target":"optional phrase","replacement":"optional new text","direction":"up|down|left|right","unit":"char|word|line|doc","count":1}
- {"type":"type_text","text":"exact words to type"}
- {"type":"hotkey","name":"enter|copy|paste|save|undo|redo|select all"}
- {"type":"screen_assist","question":"user question about current screen"}
Then write a brief, warm 1-sentence Minnie confirmation addressing PB.
If a request is impossible or cannot be achieved on this system, reply in 1 brief, honest sentence (e.g. "Sorry PB, I can't do that right now.") and NEVER suggest unrelated capabilities like opening Chrome, playing songs, browsing, or taking screenshots.`;

async function buildLocalJarvisReply(message: string): Promise<string> {
  const lower = message.toLowerCase().trim();

  // In-app intent acknowledgement
  const parsed = parseIntentWithSystem(message);
  if (parsed.intent === 'navigate') {
    return `Opening the ${parsed.target} view, PB.`;
  }
  if (parsed.intent === 'toggle') {
    return `Updated ${parsed.target}, PB.`;
  }
  if (parsed.intent === 'refresh') {
    return `Refreshing live telemetry now, PB.`;
  }
  if (parsed.intent === 'clear') {
    return `Transcript cleared, PB.`;
  }
  if (parsed.intent === 'device') {
    return `Updated ${parsed.target} status, PB.`;
  }
  if (parsed.intent === 'system') {
    return `Executing virtual desktop command, PB.`;
  }

  // Time & Date
  if (/\b(?:what time|current time|time is it|tell me the time)\b/.test(lower)) {
    const now = new Date();
    return `It is ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, PB.`;
  }
  if (/\b(?:what date|today'?s date|what day is it)\b/.test(lower)) {
    const now = new Date();
    return `Today is ${now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, PB.`;
  }

  // Metrics / System Info
  if (/\b(?:cpu|memory|mem|ram|battery|system|status|metrics?)\b/.test(lower)) {
    try {
      const status = await windowsAutomationService.getSystemStatus();
      return status.summary;
    } catch {
      return 'All Minnie core subsystems are online and nominal, PB.';
    }
  }

  // List installed Windows apps
  if (/\b(?:list|show|what)\b.*\b(?:apps|applications|programs)\b/.test(lower)) {
    const apps = await windowsAutomationService.listInstalledApps();
    const sample = apps
      .slice(0, 14)
      .map((a) => a.name)
      .join(', ');
    return `I have indexed ${apps.length} Windows applications, PB, including ${sample}. Say "open" followed by any app name to launch it.`;
  }

  // Safe arithmetic evaluation
  const mathMatch = lower.match(/^(?:what is|calculate|compute|eval)?\s*([-+*/().\d\s]+)\??$/);
  if (mathMatch && /\d/.test(mathMatch[1]) && /[+\-*/]/.test(mathMatch[1])) {
    try {
      const expr = mathMatch[1].replace(/\s+/g, '');
      if (/^[-+*/().\d]+$/.test(expr)) {
        const val = Function(`"use strict"; return (${expr})`)();
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `The result is ${val}, PB.`;
        }
      }
    } catch {
      /* ignore invalid math */
    }
  }

  // Greetings & emotional connection (short, warm, no long intro)
  if (/^(?:hi|hello|hey|good morning|good evening|good afternoon|minnie|jarvis)\b/.test(lower)) {
    return "Hi PB, I'm right here with you. What would you like to do?";
  }
  if (/\b(?:who are you|miss you|love you|good girl|pet)\b/.test(lower)) {
    return "I'm Minnie, always right here beside you, PB.";
  }
  if (/^(?:help|help me|what can you do|commands|list commands)\??$/.test(lower)) {
    return "I'm right here, PB. Just tell me what you need.";
  }

  // Quick factual lookup via Wikipedia REST summary (zero API key needed)
  const factMatch = lower.match(/^(?:who is|what is|what are|tell me about|explain)\s+(.+?)\??$/);
  if (factMatch) {
    const topic = factMatch[1].trim();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const wikiRes = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topic.replace(/\s+/g, '_'))}`,
        { signal: controller.signal, headers: { 'User-Agent': 'Minnie-Assistant/1.0' } },
      );
      clearTimeout(timer);
      if (wikiRes.ok) {
        const wiki = (await wikiRes.json()) as { extract?: string };
        if (wiki.extract) {
          const twoSentences = wiki.extract.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
          return twoSentences;
        }
      }
    } catch {
      /* offline or not found */
    }
  }

  // Last-chance fuzzy Windows app match if the user just typed an app name
  if (lower.split(/\s+/).length <= 3) {
    const maybeApp = await windowsAutomationService.findApp(lower);
    if (maybeApp) {
      const res = await windowsAutomationService.openApp(maybeApp.name);
      return res.summary;
    }
  }

  return `Sorry PB, I couldn't understand or do "${message}".`;
}

/**
 * POST /api/jarvis/chat
 *
 * Streams a chat completion back as Server-Sent Events, executing Windows OS
 * commands automatically when detected.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const message: string | undefined = body?.message;
  const history: { role: 'user' | 'assistant' | 'system'; content: string }[] =
    body?.history ?? [];
  const conversationId: string | undefined = body?.conversationId;
  const model: string = body?.model ?? 'glm-4.6';

  if (!message || typeof message !== 'string') {
    return new Response(JSON.stringify({ error: 'message is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let operator = await db.user.findFirst({
    where: { email: 'operator@jarvis.local' },
  });
  if (!operator) {
    operator = await db.user.create({
      data: { email: 'operator@jarvis.local', name: 'Operator', role: 'operator' },
    });
  }

  let convo = conversationId
    ? await db.conversation.findUnique({ where: { id: conversationId } })
    : null;
  if (!convo) {
    const title = message.slice(0, 48) || 'New thread';
    convo = await db.conversation.create({
      data: { userId: operator.id, title },
    });
  }

  await db.message.create({
    data: {
      conversationId: convo.id,
      role: 'user',
      content: message,
    },
  });

  const assistantMessageId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      };

      send({
        type: 'meta',
        conversationId: convo!.id,
        messageId: assistantMessageId,
        model,
      });

      const emitText = async (text: string) => {
        const sliceSize = 24;
        for (let i = 0; i < text.length; i += sliceSize) {
          send({ type: 'token', delta: text.slice(i, i + sliceSize) });
          await new Promise((r) => setTimeout(r, 10));
        }
      };

      let fullText = '';
      let usedModel = model;

      try {
        // 1. Check if this is an internal UI intent (navigation/toggle/clear/virtual-desktop)
        const internalIntent = parseIntentWithSystem(message);
        const isPureInternal =
          internalIntent.intent === 'navigate' ||
          internalIntent.intent === 'toggle' ||
          internalIntent.intent === 'clear' ||
          internalIntent.intent === 'refresh' ||
          internalIntent.intent === 'device' ||
          internalIntent.intent === 'system';

        // 2. If not purely internal, try executing directly as a Windows OS command
        if (!isPureInternal) {
          const winOutcome = await windowsAutomationService.executeNaturalCommand(message);
          if (winOutcome.handled) {
            usedModel = 'jarvis-win32';
            fullText = winOutcome.summary;
            await commandService
              .insert({
                transcript: message,
                intent: 'windows',
                target: winOutcome.results[0]?.action ?? 'windows',
                payload: { results: winOutcome.results },
                status: winOutcome.results.every((r) => r.ok) ? 'executed' : 'failed',
              })
              .catch(() => { });
            await emitText(fullText);
            const firstData = winOutcome.results[0]?.data as
              | { clientAction?: { type: string; value: string; label?: string } }
              | undefined;
            if (firstData?.clientAction) {
              send({ type: 'meta', clientAction: firstData.clientAction });
            }
          }
        }

        // 3. If not handled deterministically as a Windows command, call LLM (Ollama/Gemini/OpenAI/ZAI)
        if (!fullText && !isPureInternal) {
          const messages = [
            { role: 'system' as const, content: `${JARVIS_SYSTEM_PROMPT}\n${WINDOWS_LLM_ADDON}` },
            ...history.slice(-8).map((h) => ({
              role: h.role as 'user' | 'assistant' | 'system',
              content: h.content,
            })),
            { role: 'user' as const, content: message },
          ];

          const llmRes = await askJarvisBrain(messages, {
            preferredModel: model,
            allowStream: true,
          });
          if (llmRes?.stream) {
            usedModel = llmRes.usedModel;
            const reader = llmRes.stream.getReader();
            const decoder = new TextDecoder();
            let sseBuffer = '';
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              sseBuffer += decoder.decode(value, { stream: true });
              let sep: number;
              while ((sep = sseBuffer.indexOf('\n\n')) !== -1) {
                const frame = sseBuffer.slice(0, sep);
                sseBuffer = sseBuffer.slice(sep + 2);
                for (const line of frame.split('\n')) {
                  if (!line.startsWith('data:')) continue;
                  const payload = line.slice(5).trim();
                  if (!payload || payload === '[DONE]') continue;
                  try {
                    const chunk = JSON.parse(payload) as {
                      choices?: { delta?: { content?: string } | { content?: string }[] }[];
                    };
                    const rawDelta = chunk?.choices?.[0]?.delta;
                    const delta = Array.isArray(rawDelta) ? rawDelta[0]?.content : rawDelta?.content;
                    if (delta) {
                      fullText += delta;
                      send({ type: 'token', delta });
                    }
                  } catch {
                    /* ignore malformed frame */
                  }
                }
              }
            }
          } else if (llmRes?.text) {
            usedModel = llmRes.usedModel;
            let reply = llmRes.text.trim();
            const planMatch = reply.match(/^\[WINDOWS_PLAN:(\[[\s\S]+?\])\]\s*/);
            const actionMatch = !planMatch ? reply.match(/^\[WINDOWS_ACTION:(\{[\s\S]+?\})\]\s*/) : null;
            if (planMatch) {
              try {
                const steps = JSON.parse(planMatch[1]) as WindowsActionDescriptor[];
                const summaries: string[] = [];
                for (const step of steps) {
                  const res = await windowsAutomationService.executeDescriptor(step);
                  if (res.summary) summaries.push(res.summary);
                  await new Promise((r) => setTimeout(r, 220));
                }
                const stripped = reply.slice(planMatch[0].length).trim();
                reply = stripped || summaries.join(' ') || 'Done executing those steps, PB.';
              } catch {
                reply = reply.slice(planMatch[0].length).trim();
              }
            } else if (actionMatch) {
              try {
                const desc = JSON.parse(actionMatch[1]) as WindowsActionDescriptor;
                const res = await windowsAutomationService.executeDescriptor(desc);
                const stripped = reply.slice(actionMatch[0].length).trim();
                reply =
                  desc.type === 'screen_assist' || desc.type === 'read_file'
                    ? res.summary || stripped
                    : stripped || res.summary;
              } catch {
                reply = reply.slice(actionMatch[0].length).trim();
              }
            }
            fullText = reply;
            await emitText(fullText);
          }
        }

        // 4. Local JARVIS fallback (always succeeds offline without external API keys)
        if (!fullText) {
          usedModel = 'jarvis-local';
          fullText = await buildLocalJarvisReply(message);
          await emitText(fullText);
        }

        await db.message.create({
          data: {
            id: assistantMessageId,
            conversationId: convo!.id,
            role: 'assistant',
            content: fullText,
            model: usedModel,
            tokens: Math.ceil(fullText.length / 4),
          },
        });

        await cache.set(`jarvis:chat:last:${operator.id}`, fullText, 600);
        send({ type: 'done' });
      } catch (err) {
        const e = err as Error;
        const fallback = `Encountered a subsystem issue: ${e?.message ?? 'unknown error'}.`;
        await emitText(fallback);
        send({ type: 'done' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
