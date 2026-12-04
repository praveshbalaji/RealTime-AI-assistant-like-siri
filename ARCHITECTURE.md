# J.A.R.V.I.S. — Realtime AI Assistant

A Next.js 16 + TypeScript full-stack reference implementation of a J.A.R.V.I.S.-style
voice assistant with a 3D arc-reactor visualizer, a virtual desktop JARVIS can drive
by voice (auto-clicking / auto-updating apps), and a clean service-layer backend that
mirrors the contract a real .NET API would expose.

## Stack

| Layer            | Tech                                                            |
| ---------------- | --------------------------------------------------------------- |
| Framework        | Next.js 16 (App Router) + TypeScript 5                          |
| Styling          | Tailwind CSS 4 + shadcn/ui (New York)                           |
| State (client)   | Zustand (assistant + desktop stores)                            |
| State (server)   | TanStack Query for server state                                 |
| Animation        | Framer Motion                                                   |
| 3D               | three.js + @react-three/fiber + @react-three/drei               |
| Realtime         | Socket.IO (mini-service) + Server-Sent Events for chat streaming|
| Database         | Prisma ORM + SQLite (portable to PostgreSQL / SQL Server)       |
| Cache            | Redis-shaped in-memory cache (`src/lib/cache.ts`)               |
| AI               | `z-ai-web-dev-sdk` — GLM-4.6 chat + VLM image description       |
| Voice (STT)      | Web Speech API (browser-native)                                 |
| Voice (TTS)      | Browser SpeechSynthesis + optional `z-ai` TTS                   |
| Auth (available) | NextAuth.js v4                                                  |

## Project structure

```
src/
├── app/                       # Next.js App Router
│   ├── page.tsx               # The single visible route — shell + module switcher
│   ├── layout.tsx
│   ├── globals.css            # JARVIS HUD theme (cyan/steel, scanlines, glow)
│   └── api/
│       ├── jarvis/
│       │   ├── chat/route.ts          # SSE streaming chat (GLM-4.6)
│       │   ├── vision/route.ts        # VLM image description
│       │   ├── commands/route.ts      # Voice command log (thin adapter)
│       │   ├── conversations/...      # Thread list + messages
│       │   └── preferences/route.ts   # User preferences
│       ├── devices/...                # Device CRUD (thin adapter → DeviceService)
│       └── metrics/...                # Live metrics + SSE stream
│
├── components/                # Centralized component library
│   ├── ui/                    # shadcn/ui primitives (Button, Card, Dialog, …)
│   ├── hud/                   # JARVIS HUD chrome (HUDFrame, HUDPanel, HUDReticle, …)
│   ├── assistant/             # VoiceOrb3D (arc reactor) + AssistantDock
│   └── shared/                # Providers, ThemeToggle
│
├── modules/                   # One self-contained module per "page"
│   ├── dashboard/             # Overview + quick actions + live metrics
│   ├── assistant/             # Chat thread + 3D orb + vision panel
│   ├── systems/               # Virtual desktop JARVIS drives by voice
│   │   ├── SystemsModule.tsx
│   │   ├── components/        # Desktop, Window, Dock, Taskbar, VoiceCursor
│   │   ├── apps/              # Music, Weather, News, Monitor, Notes, Camera, Console
│   │   ├── hooks/useDesktop.ts # Window manager + voice action bridge
│   │   └── lib/apps.ts        # App registry
│   ├── devices/               # Endpoint inventory
│   ├── logs/                  # Command history
│   └── settings/              # Voice / theme / model calibration
│
├── server/                    # .NET-shaped service layer
│   └── services/
│       ├── DeviceService.ts   # list / patch / toggle
│       └── CommandService.ts  # listRecent / insert
│
├── lib/                       # Cross-cutting utilities
│   ├── db.ts                  # Prisma client
│   ├── cache.ts               # Redis-shaped in-memory cache (ioredis-compatible API)
│   ├── jarvis-engine.ts       # JARVIS persona prompt + intent parser (incl. system intents)
│   ├── jarvis-client.ts       # Typed frontend client for the mock-.NET API
│   ├── utils.ts               # cn(), etc.
│   └── voice/speech.ts        # Web Speech API wrappers
│
├── store/
│   └── assistant-store.ts     # Global Zustand store (state, chat, module, systemAction)
│
├── hooks/                     # Shared React hooks
└── types/jarvis.ts            # All DTOs (mirror .NET DTO shape 1:1)
```

## Routing architecture

The sandbox exposes only one user-visible route (`/`). Multi-page routing is
implemented as a **centralized module registry** driven by `useAssistantStore`:

- `ModuleId = 'dashboard' | 'assistant' | 'systems' | 'devices' | 'logs' | 'settings'`
- `src/app/page.tsx` reads `activeModule` from the store and renders the matching module.
- Each module is code-split via `next/dynamic` so the initial bundle stays lean.
- Keyboard shortcuts (`Alt+1..6`) and voice commands ("open dashboard", "go to systems")
  switch modules by calling `setModule()`.

Swapping to true multi-route App Router is a mechanical move: lift each module into
`src/app/<module>/page.tsx` and replace `setModule` with `router.push`. The module
components themselves are already route-agnostic.

## Voice → action pipeline

```
[ mic / textarea ]
        │
        ▼
useStreamingChat (modules/assistant/hooks/useStreamingChat.ts)
        │
        ├─ parseIntentWithSystem(text)   ← lib/jarvis-engine.ts
        │       │
        │       ├─ system.open / close / focus / click / update / scroll / type / minimize / tile
        │       ├─ navigate / toggle / query / set / device / refresh / clear
        │       └─ chat (fallback → LLM)
        │
        ├─ dispatchSystemAction()  ──→ assistant-store.systemAction
        │                                    │
        │                                    ▼
        │                          useSystemActionBridge (in SystemsModule)
        │                                    │
        │                                    ▼
        │                          desktopStore.applyAction(action)
        │                                    │
        │                          ┌─────────┴──────────┐
        │                          ▼                    ▼
        │                  open/close/focus        pendingAction
        │                  /minimize/tile                │
        │                                                 ▼
        │                                  useConsumePendingAction(appId, handler)
        │                                                 │
        │                                                 ▼
        │                                  App component reacts
        │                                  (e.g. music.play, news.refresh)
        │                                                 │
        │                                                 ▼
        │                                  logClick() → desktopStore.clickLog
        │                                                 │
        │                                                 ▼
        │                                  VoiceCursor animates the crosshair
        │                                  to the clicked control
        │
        └─ streamChat() → POST /api/jarvis/chat (SSE) → GLM-4.6
                                                          │
                                                          ▼
                                                  TTS reply (if voice mode)
```

## "System access / auto-clicking / auto-updating"

Browsers cannot touch the host OS — there's no DOM API to click a desktop app, type
into a native window, or change system settings. To deliver the JARVIS feel inside
this constraint, the **Systems module** is a virtual desktop that JARVIS drives by
voice using the `SystemAction` contract:

| Voice phrase                           | Dispatched action                              |
| -------------------------------------- | ---------------------------------------------- |
| "open music" / "launch weather"        | `system.open`                                  |
| "close music" / "quit weather"         | `system.close`                                 |
| "focus news" / "minimize monitor"      | `system.focus` / `system.minimize`             |
| "play music" / "pause music"           | `system.click { control: 'play' }`             |
| "next track" / "previous track"        | `system.click { control: 'next' }`             |
| "refresh news"                         | `system.click { control: 'refresh' }`          |
| "save note" / "new note"               | `system.click { control: 'save' }`             |
| "set volume to 50"                     | `system.update { control: 'volume', value: 50 }` |
| "increase brightness"                  | `system.update { control: 'brightness', value: +1 }` |
| "scroll down in news"                  | `system.scroll { direction: 'down' }`          |
| "type meeting at 3pm into notes"       | `system.type { text: 'meeting at 3pm' }`       |
| "tile windows"                         | `system.tile`                                  |

### Production bridge to a real OS

The `SystemAction` interface (`src/types/jarvis.ts`) is the contract a native bridge
would implement. To wire this to a real desktop:

1. Wrap the Next.js frontend in **Electron** or **Tauri**.
2. In the main process, expose an IPC handler that maps each `SystemIntent` to the
   equivalent native call (e.g. `system.click` → `robotjs.mouseClick(x, y)`,
   `system.type` → `robotjs.typeString(text)`, `system.update` → OS-specific slider).
3. Replace the body of `useSystemActionBridge` with an IPC call. Nothing in the UI,
   the store, or the intent parser changes.

The intent parser (`parseSystemIntent` in `lib/jarvis-engine.ts`) and the action
dispatch contract (`SystemAction`) are designed to be bridge-agnostic.

## Mock-.NET backend

The API routes follow the ASP.NET Core controller shape:

| Next.js route                          | .NET equivalent                                    |
| -------------------------------------- | -------------------------------------------------- |
| `POST /api/jarvis/chat` (SSE)          | `POST /api/jarvis/chat` (`PushStreamWriter`)       |
| `POST /api/jarvis/vision`              | `POST /api/jarvis/vision`                          |
| `GET/POST /api/jarvis/commands`        | `GET/POST /api/jarvis/commands`                    |
| `GET/PATCH /api/jarvis/conversations`  | `GET/POST /api/jarvis/conversations`              |
| `GET/PATCH /api/jarvis/preferences`    | `GET/PATCH /api/jarvis/preferences`                |
| `GET /api/devices`                     | `GET /api/devices`                                 |
| `PATCH /api/devices/:id`               | `PATCH /api/devices/{id}`                          |
| `GET /api/metrics?kind=cpu&window=60`  | `GET /api/metrics?kind=cpu&window=60`             |

The route handlers are **thin HTTP adapters** that delegate to `src/server/services/*`,
which in turn talk to Prisma and the cache — exactly mirroring a controller → service →
repository layering in .NET.

### Redis-shaped cache

`src/lib/cache.ts` exposes the ioredis / node-redis contract
(`get / set(EX) / del / incr / expire / ttl / exists / setJSON / getJSON`)
backed by an in-memory `Map`. Every call site uses the real Redis API shape, so
swapping to a real Redis instance is a one-import change:

```ts
// before
import { cache } from '@/lib/cache';
// after (production)
import Redis from 'ioredis';
const redis = new Redis(process.env.REDIS_URL!);
export const cache = {
  async get(k: string) { return redis.get(k); },
  async set(k: string, v: string, ttl?: number) {
    return ttl ? redis.set(k, v, 'EX', ttl) : redis.set(k, v);
  },
  // …one-liner per method
};
```

## Prisma schema

SQLite in the sandbox. The schema is portable to PostgreSQL / SQL Server by changing
the `datasource` provider in `prisma/schema.prisma` — every column type used has a
direct equivalent.

Models: `User`, `Session`, `Conversation`, `Message`, `Command`, `Device`,
`MetricSnapshot`, `Setting`.

## Local development

```bash
bun install
bun run db:push        # create / migrate the SQLite schema
bun run dev            # Next.js dev server on :3000 (auto-started in sandbox)
bun run lint           # ESLint
```

Mini-services (e.g. the realtime metrics service) live in `mini-services/` and are
run with `bun run dev` from their own folder. The Caddy gateway exposes them on
port 3000 via the `?XTransformPort=<port>` query parameter.
