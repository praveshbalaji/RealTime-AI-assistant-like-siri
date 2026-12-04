# Architecture & Real-Time Flow — Real-Time On-Screen AI Assistant Like Siri ("Minnie")

This document details the technical architecture, real-time audio/inference pipelines, OS automation bridges, and cross-platform execution model powering **Minnie** across **Windows Desktop**, **Android**, and **Web/PWA**.

---

## 1. High-Level System Topology

```mermaid
flowchart TD
    subgraph User["User Interaction Layer"]
        U_WIN["Windows Desktop Overlay (/overlay)\nDraggable Pet + Expandable HUD + /scratchpad"]
        U_AND["Android Native App & Floating Overlay\nMinnieOverlayService + MinnieAssistActivity"]
        U_WEB["Web Command Center & Mobile PWA\n/ and /mobile"]
    end

    subgraph Voice["Voice & Lip-Sync Engine"]
        VAD["On-Demand Trigger / Quiet VAD\n(Assistant Gesture, Tile, Tap, or Wake Word)"]
        STT["Speech-to-Text\nGemini Audio -> Whisper base.en / Android SpeechRecognizer"]
        TTS["Resilient Tamil Baby-Girl TTS\nGemini Leda (RIFF WAV) -> Google Tamil MP3 -> SAPI/Android TTS"]
        LIP["WebAudio AnalyserNode RMS\n(Live Syllable Lip Sync -> idle/tilt/bark sprites)"]
    end

    subgraph Brain["AI Orchestration & Routing (/api/jarvis/chat)"]
        DET["Deterministic Fast-Path Parser\n(Zero-latency OS / UI / App / Cursor commands)"]
        LLM["Google Gemini LLM Chain\n(gemini-3.5-flash-lite -> flash -> flash-latest)\nEmits [WINDOWS_ACTION] / [WINDOWS_PLAN] / [ACTION]"]
        FALL["Offline Local Fallback\n(Ollama qwen2.5:3b & Local Engine)"]
    end

    subgraph Exec["Native OS Execution Layer"]
        WIN_UIA["WindowsAutomationService\nUIAutomation + Win32 Smooth Cursor Glide + SendKeys"]
        WIN_CAP["Zero-Disk RAM Screen Capture\nElectron desktopCapturer -> Gemini Vision"]
        AND_ACC["MinnieAccessibilityService\nIn-Memory UI Tree Read, Field Overwrite, Click, Scroll"]
        AND_ACT["MinnieActions\nApp Launch, Calls, Hang Up, WhatsApp/SMS/Email Intents"]
    end

    U_WIN --> VAD
    U_AND --> VAD
    U_WEB --> VAD
    VAD --> STT --> DET
    DET -- "Matched OS / UI / Cursor Command" --> Exec
    DET -- "Natural Request / Multi-Step" --> LLM
    LLM -- "Offline Fallback" --> FALL
    LLM -- "[WINDOWS_PLAN] / [ACTION]" --> Exec
    Exec --> TTS --> LIP
    LLM --> TTS
```

---

## 2. Real-Time On-Screen Voice-to-Action Sequence

```mermaid
sequenceDiagram
    actor PB as User (PB)
    participant UI as Floating Overlay (Win/Android)
    participant Mic as Voice Capture & STT
    participant Router as Intent & AI Router
    participant OS as Win32 UIA / Android Accessibility
    participant Vision as Ephemeral RAM Vision
    participant Audio as Tamil Baby-Girl TTS + Lip Sync

    PB->>UI: Summons Minnie ("Minnie" / Tap / Assistant Gesture)
    UI->>UI: Show Draggable Siri Card + Open Continuous Session
    PB->>Mic: Speaks command ("What is on my screen?" or "Click Save")
    Mic->>Router: Transcribed text (Gemini Audio / Whisper / Android STT)

    alt Ephemeral Screen Question
        Router->>Vision: Capture screen to RAM buffer ONLY (no disk file)
        Vision-->>Router: Active screen context / Gemini Vision answer
    else Deterministic UI / App / Cursor Command
        Router->>OS: Move cursor smoothly / Overwrite field / Click / Toggle / Launch App
        OS-->>Router: Action result summary
    else Multi-Step Agent Plan
        Router->>OS: Execute [WINDOWS_PLAN] steps sequentially (~220ms pace)
        OS-->>Router: Step completion summary
    end

    Router->>Audio: Synthesize response (Gemini WAV / Google Tamil MP3 / SAPI)
    Audio->>UI: Stream audio + AnalyserNode RMS drives pet mouth sprite
    Audio-->>UI: Playback complete -> re-arm mic until PB says "Thank you"
    PB->>UI: Taps "✕" or says "Thank you"
    UI->>Mic: Stop active mic immediately & close/hide UI only
```

---

## 3. Ephemeral Zero-Disk Screen Vision Pipeline

Minnie monitors and assists on screen **without ever writing screenshots to disk**:

```mermaid
flowchart LR
    REQ["User asks: 'What is on my screen?' / 'Help me click Save'"] --> ENV{"Host Environment"}
    ENV -- "Windows Electron" --> DC["Electron desktopCapturer.getSources()\nChromium DXGI RAM Bitmap -> JPEG Buffer"]
    ENV -- "Windows Fallback" --> PS["PowerShell Graphics.CopyFromScreen()\nStreamed directly via Console stdout (Zero disk)"]
    ENV -- "Android Native" --> ACC["MinnieAccessibilityService.readScreenSnapshot()\nIn-memory visible AccessibilityNodeInfo tree"]
    DC --> MEM["Volatile RAM Buffer Only\n(Zero temp files, zero Pictures/Screenshots writes)"]
    PS --> MEM
    ACC --> MEM
    MEM --> GEM["Google Gemini Multimodal API\nAnswers question OR returns {x, y} coordinates"]
    GEM --> ACT["Speak answer OR smooth Win32 SetCursorPos glide + click"]
```

---

## 4. Audio & Syllable-Synced Lip-Sync Architecture

To solve Chromium Electron's silent `window.speechSynthesis` issue and headerless Gemini `audio/L16` PCM streams, Minnie uses a 3-tier server/client audio cascade:

```mermaid
flowchart TD
    TXT["Cleaned Plain-Text Reply"] --> T1{"1. Gemini Native TTS\n(Leda + Sample Context)"}
    T1 -- "200 audio/L16 PCM" --> RIFF["wrapPcm16AsWav()\nPrepend 44-byte RIFF/WAVE header (24kHz)"]
    T1 -- "429 Quota / Error (180s cooldown)" --> T2{"2. Google Tamil Neural TTS\n(translate_tts?tl=ta MP3)"}
    T2 -- "200 audio/mpeg" --> DEC["WebAudio AudioContext.decodeAudioData()"]
    T2 -- "Offline" --> T3["3. Local OS Engine\nWindows SAPI Zira WAV Stream / Android TextToSpeech (ta-IN, 1.56x pitch)"]
    RIFF --> DEC
    T3 --> DEC
    DEC --> PITCH["Source playbackRate Pitch Lift\n(1.16x Gemini / 1.22x Tamil MP3 / 1.28x SAPI)"]
    PITCH --> ANA["AnalyserNode (fftSize = 128)\nPer-frame RMS -> 'minnie:mouth' event"]
    ANA --> SPR["MinniePetSprite\nRMS > threshold -> minnie-pet-bark.png\nSilence gap -> minnie-pet-idle.png"]
```

---

## 5. Android Service & Privacy State Machine

```mermaid
stateDiagram-v2
    [*] --> Standby: Foreground Service Ready (Mic OFF)
    Standby --> SiriCardOpen: Tap Pet / ACTION_ASSIST / Quick Tile / Optional Quiet Wake
    SiriCardOpen --> Listening: Start One-Shot SpeechRecognizer
    Listening --> Thinking: Transcript Received
    Listening --> Standby: Silence Timeout (Closes Mic Immediately)
    Thinking --> Executing: Deterministic / Accessibility / Gemini Plan
    Executing --> Speaking: Tamil Baby-Girl TTS + Mouth Animation
    Speaking --> Listening: Re-arm while inConversation = true
    Listening --> CloseUI: PB says "Thank you" or taps "✕"
    SiriCardOpen --> CloseUI: PB taps "✕"
    CloseUI --> Standby: Stop Mic & Hide UI Only
```

---

## 6. Key Source Files Mapping

| Layer | File Path | Responsibility |
| :--- | :--- | :--- |
| **Desktop Shell** | `electron/main.cjs`, `electron/preload.cjs` | Frameless transparent overlay (`alwaysOnTop`, `backgroundThrottling: false`), tray menu, global hotkeys, `desktopCapturer` loopback bridge |
| **Windows Overlay UI** | `src/app/overlay/page.tsx` | Draggable pet + expandable HUD, continuous conversation state, companion break/reminder scheduler |
| **Antigravity Scratchpad** | `src/app/scratchpad/page.tsx` | Animated pointer glide, text selection/replacement, character-by-character typing, OS agent trace |
| **Windows Automation** | `src/server/services/WindowsAutomationService.ts` | Natural parser, UIAutomation (`ui_overwrite`, `ui_select_dropdown`, `ui_click_button`), smooth `SetCursorPos` glide, `editor_cursor`, `assistOnScreen` |
| **AI Chat Router** | `src/app/api/jarvis/chat/route.ts` | Intent dispatch, `[WINDOWS_ACTION]` & multi-step `[WINDOWS_PLAN]` executor, Gemini + Ollama streaming |
| **Voice / Audio** | `src/app/api/jarvis/tts/route.ts`, `src/lib/google-ai-config.ts`, `src/lib/voice/speech.ts` | RIFF PCM wrapping, 3-tier TTS waterfall, `AnalyserNode` RMS lip sync |
| **STT Engine** | `src/app/api/jarvis/stt/route.ts` | Gemini Audio transcription with 429 cooldown + local `@huggingface/transformers` Whisper fallback |
| **Android Native** | `mobile-app/android/app/src/main/java/com/pb/minnie/` | `MainActivity`, `MinnieOverlayService`, `MinnieAccessibilityService`, `MinnieAssistActivity`, `MinnieTileService`, `MinnieActions` |
| **Mobile UI** | `mobile-app/www/index.html` | Unified Android/iOS hybrid UI, Gemini live client, WebAudio player, permission setup bar |
