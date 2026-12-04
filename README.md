# Minnie — Real-Time On-Screen AI Assistant Like Siri

A real-time, on-screen Siri/Alexa-class AI companion for **Windows Desktop**, **Android**, and **Web/PWA**. Minnie floats over your active applications without a circular frame, listens on demand until you say *"Thank you"*, reads what is on your screen strictly in volatile memory without storing files, and controls third-party apps via voice or typed text commands.

---

## Documentation Suite (`docs/`)

All white papers, architecture specifications, presentation slides, command guides, and setup docs live in the [`docs/`](docs/) directory:

| Document | Description |
| :--- | :--- |
| [**Technical White Paper**](docs/WHITEPAPER.md) | Problem statement, design principles, zero-disk screen vision, privacy model, and agentic planning |
| [**Architecture & Real-Time Flow**](docs/ARCHITECTURE.md) | System topology, real-time voice-to-action sequence diagrams, TTS cascade, and file mapping |
| [**Presentation Slide Deck**](docs/PRESENTATION.md) | 10-slide walkthrough presentation with Mermaid visuals and live demo script |
| [**Features & Command Catalog**](docs/FEATURES_AND_COMMANDS.md) | Complete platform matrix and supported voice/text commands |
| [**Setup & Build Guide**](docs/SETUP_GUIDE.md) | Environment config, Windows Electron packaging, and Android Release APK & permissions guide |

---

## How the Real-Time AI Works (Architecture Flow)

```mermaid
flowchart TD
    SUMMON["1. Summon On Demand\n('Minnie' / Assistant Gesture / Quick Tile / Tap / Hotkey)"] --> STT["2. Speech Recognition\nGemini Audio -> Whisper base.en / Android SpeechRecognizer"]
    STT --> ROUTER{"3. Fast Intent Router"}

    ROUTER -- "UI / Cursor / App (<5ms)" --> NATIVE["Windows UIAutomation + SetCursorPos\nOR Android AccessibilityService"]
    ROUTER -- "Screen Question (Zero-Disk RAM)" --> VISION["Electron desktopCapturer / Android UI Tree\n-> Gemini Multimodal Vision"]
    ROUTER -- "Conversation / Multi-Step" --> PLAN["Google Gemini LLM / Ollama Fallback\nEmits [WINDOWS_PLAN] or [ACTION]"]
    PLAN --> NATIVE

    NATIVE --> TTS["4. Resilient Tamil Baby-Girl TTS\nGemini Leda (RIFF WAV) -> Google Tamil MP3 -> SAPI / Android TTS"]
    VISION --> TTS
    PLAN --> TTS

    TTS --> LIP["5. WebAudio AnalyserNode RMS\nLive Syllable Lip Sync & Cloud Bubble"]
    LIP --> CONVO["6. Auto Re-Arm Mic Until 'Thank you'\nClick '✕' -> Closes UI Only & Stops Mic"]
```

---

## Core Capabilities

- **True Siri-Like Floating Presence:** Circle-free Pure Minnie draggable pet sprite & compact cloud speech bubble over every app on Windows (`Electron` always-on-top; right-click for optional full HUD) and Android (`MinnieOverlayService` + `MinnieAssistActivity` Digital Assistant gesture + `Ask Minnie` Quick Settings Tile), with paw-wave greetings, tail-wag wiggles, and live mouth lip-sync. Clicking `✕` closes only the UI and immediately stops active microphone capture.
- **Continuous Voice Conversation:** Summon once, keep issuing commands naturally after each reply, and exit cleanly when you say *"Thank you"* or *"Bye"*.
- **Full 3rd-Party App Control:**
  - **Windows:** Overwrite fields (`ui_overwrite`), pick dropdowns (`ui_select_dropdown`), click buttons/radios/toggles (`ui_click_button`), move OS cursor smoothly via UIAutomation or Gemini Vision coordinates (`cursor_action`), and select/replace editor text (`editor_cursor`).
  - **Android:** Read live screen trees, write/overwrite fields, click buttons/toggles/radios/dropdowns, scroll, launch apps, make/end calls, and prefill WhatsApp/SMS/Email via `MinnieAccessibilityService` & `MinnieActions`.
- **Antigravity-Style Scratchpad (`/scratchpad`):** Type multi-step instructions and watch an animated cursor glide to lines, highlight selections, type character-by-character, and trace Windows OS steps live.
- **Zero-Disk Screen Monitor:** Answers *"What is on my screen?"* strictly from RAM (`desktopCapturer` JPEG buffer on Windows / `AccessibilityNodeInfo` tree on Android) with zero saved screenshot files.
- **Tamil Baby-Girl Voice + Syllable Lip Sync:** Native Google Gemini TTS (with automatic 44-byte RIFF header framing for raw `audio/L16` PCM), quota-free Google Tamil neural MP3 (`tl=ta`), and offline Windows SAPI / Android TTS fallbacks synced to WebAudio `AnalyserNode` RMS levels.
- **Voice-Only Reminders:** Break and screen-time alerts activate only when requested by voice or command.

---

## Repository Structure

```text
├── docs/                           # White paper, architecture diagrams, presentation, setup & command guides
├── electron/                       # Windows Electron shell (main.cjs, preload.cjs, launch.cjs)
├── mobile-app/
│   ├── www/                        # Hybrid Android/iOS UI & Gemini live client
│   └── android/app/src/main/       # Native Kotlin services (Accessibility, Overlay, Assist, Quick Tile)
├── public/                         # Minnie pug sprite cutouts (idle, tilt, bark, wave)
├── prisma/                         # SQLite schema
├── scripts/                        # Standalone Next.js & electron-builder pack hooks
└── src/
    ├── app/
    │   ├── overlay/                # Windows Siri-like floating pet overlay
    │   ├── scratchpad/             # Antigravity-style interactive scratchpad (/scratchpad)
    │   ├── mobile/                 # Mobile web PWA view
    │   └── api/jarvis/             # Chat, TTS, STT, Vision, Sketch & Windows automation endpoints
    ├── components/assistant/       # Pet sprite lip-sync renderer & HUD components
    ├── lib/                        # Gemini client, AI brain, speech/WebAudio player, companion tracker
    └── server/services/            # WindowsAutomationService (UIA, Win32 cursor glide, Vision)
```

---

## Quick Start

### Windows
```bash
cp .env.example .env
# Add your Google AI Studio GEMINI_API_KEY in .env
npm install
npx prisma generate
npm run dev          # Browser dev server at http://localhost:3000
npm run pack:win     # Package standalone Windows app (dist/win-unpacked/Minnie.exe)
```
Or launch directly on Windows via `Start-Minnie-Admin.bat`.

### Android
See [`docs/SETUP_GUIDE.md`](docs/SETUP_GUIDE.md#4-building--installing-on-android) to build the APK and enable Floating Overlay, 3rd-Party Accessibility Control, and Assistant Gesture permissions.
