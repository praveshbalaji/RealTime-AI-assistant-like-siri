# Presentation Deck: Real-Time On-Screen AI Assistant Like Siri ("Minnie")

> Use this Markdown slide deck for project demos, stakeholder walkthroughs, or technical reviews.

---

## Slide 1 — Title & Vision
**Minnie: Real-Time On-Screen AI Assistant Like Siri**
- **Core Idea:** A friendly, always-accessible floating AI pet that sits above any app, listens on demand, sees your screen in memory without saving files, and controls real desktop & mobile apps for you.
- **Platforms:** Windows 10/11 (Electron + Next.js), Android 7–15 (Native Kotlin APK), iOS/Browser PWA.

---

## Slide 2 — Why Existing Assistants Fall Short
- **Context Switching:** Must open a separate browser tab or app to ask a question.
- **Blind to Active Work:** Cannot read what is currently open on screen without manual screenshot uploads.
- **Limited Action Scope:** Can launch an app, but cannot overwrite fields, pick dropdowns, toggle switches, or move/select cursor text inside third-party apps.
- **Always-On Mic Noise:** Naive continuous recognizers beep constantly and keep mic privacy indicators permanently lit.

---

## Slide 3 — The Solution: Minnie's Four Pillars
1. **Siri-Like Floating Presence:** Transparent, draggable pet & glass HUD over all windows (`alwaysOnTop` on Windows, `TYPE_APPLICATION_OVERLAY` on Android).
2. **On-Demand Mic + Continuous Chat:** Wakes on summon/call, stays in continuous hands-free conversation automatically after replies until you say *"Thank you"*, and closes UI only (`✕`) while shutting off the mic.
3. **Full 3rd-Party App Control:** UIAutomation + Smooth Win32 Cursor Glide on Windows; `AccessibilityService` on Android.
4. **Zero-Disk Screen Vision:** Reads screen in volatile RAM only — answers questions and locates UI targets without writing a single file to disk.

---

## Slide 4 — End-to-End Real-Time AI Flow

```mermaid
flowchart LR
    S["1. Summon\n('Minnie' / Gesture / Tile / Tap)"] --> L["2. Listen & Transcribe\n(Gemini Audio / Whisper / Android STT)"]
    L --> P{"3. Fast Router"}
    P -- "Direct Match (<5ms)" --> E["4A. Native OS Execution\n(UIA / Accessibility / Cursor)"]
    P -- "Complex / Screen" --> G["4B. Gemini Multimodal\n(+ RAM Screen Vision & WINDOWS_PLAN)"]
    G --> E
    E --> V["5. Tamil Baby-Girl Voice\n(RIFF WAV / Google Tamil MP3 / SAPI)"]
    V --> M["6. Live RMS Lip Sync\n(WebAudio AnalyserNode -> Pet Sprite)"]
```

---

## Slide 5 — Windows Desktop Capabilities
- **Overlay HUD (`/overlay`):** Draggable circle-free pet, `✕` minimize-to-background, global shortcut (`Ctrl+Shift+J` / `Alt+J`), system tray controls.
- **3rd-Party UI Control (`WindowsAutomationService`):**
  - Overwrite text fields (`ui_overwrite`)
  - Select dropdown items (`ui_select_dropdown`)
  - Click buttons, select radio buttons, toggle switches (`ui_click_button`)
  - Smooth Win32 `SetCursorPos` cursor glide + Gemini Vision coordinate click (`cursor_action`)
  - Editor navigation & selection (`editor_cursor`: select lines, highlight & replace, go to line)
- **Antigravity-Style Scratchpad (`/scratchpad`):** Type natural instructions and watch the cursor glide, select text, stream characters, and execute desktop steps.

---

## Slide 6 — Android Native Capabilities (Like Siri on Phone)
- **`MinnieAssistActivity`:** Integrates with Android's Power/Home hold or corner swipe Digital Assistant gesture (`ACTION_ASSIST`).
- **`MinnieTileService`:** Adds **"Ask Minnie"** directly to Android Quick Settings.
- **`MinnieOverlayService`:** Draggable Siri glass card + Minnie pet floating over WhatsApp, Chrome, YouTube, or Settings, with `✕` close-UI-only and zero standby mic polling.
- **`MinnieAccessibilityService`:** Opens apps, reads visible screen text in memory, writes/overwrites input fields, clicks buttons/toggles/dropdowns, and scrolls third-party apps.

---

## Slide 7 — Audio & Lip-Sync Engineering
- **Problem Solved 1:** Gemini `gemini-2.5-flash-preview-tts` outputs headerless `audio/L16` PCM -> solved via real-time 44-byte `RIFF/WAVE` wrapping so WebAudio plays cleanly every time.
- **Problem Solved 2:** Electron `window.speechSynthesis` is silent on Windows & free-tier TTS APIs enforce rate limits -> solved with a 3-tier waterfall (`Gemini Leda` -> `Google Tamil MP3` + child pitch `1.22x` -> `Windows SAPI Zira WAV`).
- **Voice Persona:** Sweet Tamil baby-girl voice fluent in **English, Tamil, and Tanglish**.
- **Lip Sync:** `AnalyserNode` (`fftSize = 128`) samples live RMS amplitude and drives `minnie-pet-idle.png`, `minnie-pet-tilt.png`, and `minnie-pet-bark.png`.

---

## Slide 8 — Privacy & Zero-Disk Screen Guarantee
- **No Saved Screenshots:** Windows uses Electron `desktopCapturer` RAM thumbnails; Android uses live `AccessibilityNodeInfo` text trees.
- **No Unwanted Startup Popups:** Break timers and reminders trigger **only** when PB explicitly sets them by voice or command.
- **Mic Off on Standby (Android):** Default Siri behavior ensures zero idle microphone access until summoned.

---

## Slide 9 — Technology Stack
| Category | Technologies |
| :--- | :--- |
| **Desktop & Web** | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Framer Motion, Electron 45 |
| **AI & Speech** | Google Gemini (`gemini-3.5-flash-lite`, `gemini-2.5-flash-preview-tts`), Ollama (`qwen2.5:3b`), HuggingFace Whisper (`base.en`), WebAudio API |
| **Windows Native** | Win32 `user32.dll` (`SetCursorPos`, `mouse_event`), `UIAutomationClient`, `System.Speech`, `SendKeys` |
| **Android Native** | Kotlin, Android SDK 34 (`AccessibilityService`, `ForegroundService`, `TileService`, `SpeechRecognizer`, `TextToSpeech`) |
| **Data Layer** | Prisma ORM + SQLite (`db/custom.db`) |

---

## Slide 10 — Live Demo Flow
1. Say **"Minnie"** (or press Assistant Gesture / `Ctrl+Shift+J`).
2. Say **"Open Notepad, write Vanakkam PB, highlight Vanakkam and replace with Hello"**.
3. Switch to any browser or form and ask **"What is on my screen?"** -> hear immediate spoken guidance with zero files saved.
4. Say **"Select India in country dropdown"** or **"Turn on Dark Mode toggle"**.
5. Say **"Thank you"** or click **`✕`** -> Minnie closes cleanly into background standby.
