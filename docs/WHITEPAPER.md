# Technical White Paper: Minnie — Real-Time On-Screen Cross-Platform AI Assistant

**Version:** 1.0  
**Project Name:** Real-Time On-Screen AI Assistant Like Siri (*Minnie*)  
**Platforms:** Windows 10/11 Desktop (Electron + Next.js), Android 7–15 Native (Kotlin), Web/PWA (iOS & Browser)

---

## Abstract

Modern operating systems isolate conversational assistants from real-time, visual, multi-application workflows. Users frequently must copy text into chat boxes, switch windows manually, grant broad background microphone access that drains battery or compromises privacy, or rely on rigid pre-programmed shortcuts. **Minnie** introduces an architecture for a **real-time, on-screen, Siri-like companion** that lives above third-party applications, reads live on-screen context strictly in volatile memory without storing images, manipulates native UI controls (text fields, dropdowns, radio buttons, toggles, buttons, cursor positions, and text selections), and speaks with a custom character-aligned voice and real-time syllable lip synchronization.

---

## 1. Problem Statement

Conventional desktop chatbots and mobile voice helpers suffer from five structural gaps:

1. **Modal Disruption:** Traditional AI tools occupy a full browser tab or dedicated app window, forcing constant context-switching away from active work.
2. **Passive Awareness:** Chatbots cannot see errors, forms, or UI states currently displayed on screen unless the user manually captures, saves, and uploads screenshot files.
3. **Lack of Fine-Grained UI Control:** While assistants can launch apps, most cannot overwrite specific text inputs, pick dropdown options, toggle switches, select radio buttons, or move/select text via cursor commands inside arbitrary third-party applications.
4. **Always-Hot Microphone Privacy Fatigue:** Keeping Google `SpeechRecognizer` or continuous hotword streams active drains power and triggers persistent OS microphone indicators even when the user is idle.
5. **Robotic Feedback & Broken Desktop TTS:** Fixed-interval sprite animations drift out of sync with spoken audio, and Chromium-based desktop wrappers (Electron) often suffer silent `window.speechSynthesis` failures or unframed raw PCM responses.

---

## 2. Design Philosophy & Core Innovations

### 2.1 Zero-Chrome Companion UI
Minnie removes heavy floating circular frames in favor of a transparent pet sprite paired with an optional compact cloud bubble and an expandable glass command HUD. Clicking close (`✕`) hides **only the UI**, leaving the assistant ready to re-appear on demand without losing session context.

### 2.2 Ephemeral Zero-Disk Screen Intelligence
When asked *"What is on my screen?"* or *"Help me click Save"*:
- **Windows:** Electron's Chromium `desktopCapturer` (with raw stdout GDI fallback) captures the display directly into a volatile memory buffer and sends the JPEG payload directly to Gemini Vision. Zero files are ever written to `Pictures/Screenshots` or temporary directories.
- **Android:** `MinnieAccessibilityService` traverses the live `AccessibilityNodeInfo` window tree in RAM, giving the assistant structured visibility into labels, editable fields, buttons, and switch states across third-party apps with zero screen recording storage.

### 2.3 Hybrid Deterministic + Agentic Planning (`[WINDOWS_PLAN]`)
Latency matters for conversational UI control. Simple and common utterances (*"open Chrome"*, *"select India in country dropdown"*, *"highlight Hello and replace with Vanakkam"*, *"move cursor to line 12"*) hit deterministic regex/OS parsers in **<5 ms**, while multi-step tasks leverage Google Gemini to emit sequential `[WINDOWS_PLAN:[...]]` JSON arrays executed step-by-step with smooth visual cursor feedback.

### 2.4 On-Demand Siri-Style Privacy on Android
Instead of looping `SpeechRecognizer` in the background (which causes repeated system beeps and continuous mic access), `MinnieOverlayService` keeps the microphone **completely off** on standby. Minnie summons cleanly via Android's **Assistant Gesture (`ACTION_ASSIST`)**, a **Quick Settings Tile (`MinnieTileService`)**, a **floating pet tap**, or an **opt-in quiet energy-gated `AudioRecord` monitor**. Once summoned, continuous conversation stays active until the user says *"Thank you"* or taps `✕`.

### 2.5 Resilient Multi-Tier Voice & Real-Time Lip Sync
Raw `audio/L16;codec=pcm;rate=24000` streams returned by Gemini TTS preview models are wrapped in a 44-byte RIFF/WAVE header in server memory so Chromium `AudioContext.decodeAudioData()` always succeeds. If free-tier Gemini TTS returns HTTP `429`, a timed cooldown automatically routes requests to quota-free Google Tamil neural MP3 synthesis (`tl=ta` with child-pitch `playbackRate`) and offline Windows SAPI WAV / Android `TextToSpeech`. An `AnalyserNode` computes live per-frame RMS energy (`minnie:mouth`) so mouth movement matches spoken syllables precisely.

---

## 3. System Security & Trust Boundaries

| Capability | Guardrail Implemented |
| :--- | :--- |
| **Screen Monitoring** | Volatile memory only (`desktopCapturer` Buffer / `AccessibilityNodeInfo`); zero persistent screenshot storage. |
| **3rd-Party App Editing** | Explicit user opt-in via Windows UAC/Desktop launch and Android Accessibility + Overlay system settings. |
| **Process Protection** | Protected Windows kernel/shell processes (`system`, `csrss`, `lsass`, `dwm`, `explorer`, `electron`) cannot be terminated by voice. |
| **Microphone Access** | Android standby defaults to zero mic capture; active listening terminates immediately on `"Thank you"` or `✕`. |
| **API Credential Handling** | Keys stored in runtime `.env` / SQLite / `SharedPreferences` (`MODE_PRIVATE`); excluded from repository tracking via `.gitignore`. |

---

## 4. Antigravity-Style Scratchpad Execution Model

The `/scratchpad` module extends desktop automation into an interactive text and code workspace:
1. **Local Live Cursor Stage:** Parses cursor positioning (`go to line N`, `move cursor to top/end`), phrase highlighting (`highlight X and replace with Y`), and AI generation prompts (`write a React form`), visually gliding a pointer badge to the target line before selecting text and typing character-by-character.
2. **Global Windows OS Mode:** Switches seamlessly to execute `[WINDOWS_PLAN]` / `editor_cursor` / `cursor_action` across Notepad, VS Code, Chrome, Word, or other third-party apps with a real-time step trace sidebar.

---

## 5. Conclusion

Minnie demonstrates that a lightweight local shell combined with multimodal LLMs, native accessibility/UIAutomation trees, and WebAudio signal processing can bridge the gap between passive chat assistants and true operating-system agents — delivering a responsive, private, cross-platform Siri-like experience on both Windows and Android.
