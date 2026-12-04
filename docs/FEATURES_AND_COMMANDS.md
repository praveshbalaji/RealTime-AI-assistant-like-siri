# Features & Voice / Text Command Reference

## Core Features Across Platforms

| Feature | Windows Desktop | Android App | Web / PWA |
| :--- | :---: | :---: | :---: |
| Floating Draggable Pet UI (No Circle Frame) | Yes (`/overlay`) | Yes (`MinnieOverlayService`) | Yes (`/overlay`, `/mobile`) |
| Close `✕` Hides UI Only (Runs in Background) | Yes (System Tray + Hotkey/Wake) | Yes (`closeUiOnly` + Tile/Assist) | Collapse HUD |
| Continuous Chat Until `"Thank you"` | Yes | Yes | Yes |
| Tamil Baby-Girl Voice + Syllable Lip Sync | Yes (`AnalyserNode` + 3-Tier TTS) | Yes (Gemini/Google Tamil + Android TTS) | Yes |
| Antigravity-Style Scratchpad (`/scratchpad`) | Yes (Local + OS Agent) | Via Gemini AI | Yes (Local Stage) |
| Smooth Auto Mouse Cursor Glide & Click | Yes (UIA + Vision Coordinates) | Touch Gesture Dispatch | N/A |
| 3rd-Party Field Overwrite, Dropdown, Radio, Toggle | Yes (`UIAutomationClient`) | Yes (`MinnieAccessibilityService`) | N/A |
| Zero-Disk In-Memory Screen Monitor & Q&A | Yes (`desktopCapturer` RAM) | Yes (`AccessibilityNodeInfo` RAM) | N/A |
| Make Calls, Hang Up & Chat in WhatsApp/SMS/Email | Yes (`tel:`, WhatsApp Desktop/Web) | Yes (Direct Telecom/Contacts/Intents) | Intent Links |
| Voice-Only Break & Reminder Scheduling | Yes | Yes | Yes |

---

## Supported Voice & Text Commands

### 1. Screen Reading & Live Assistance (Zero Disk Storage)
- *"What is on my screen?"*
- *"Read this error and explain how to fix it"*
- *"Assist me on screen"*
- *"Check screen without saving"*

### 2. 3rd-Party App UI Control
- **Overwrite Text Fields:** *"Overwrite email field with pb@example.com"*, *"Replace my words with I will join in 5 minutes"*
- **Dropdowns:** *"Select India in country dropdown"*, *"Change status dropdown to Approved"*
- **Buttons, Radios & Toggles:** *"Click Save button"*, *"Select Express radio button"*, *"Turn on Dark Mode toggle"*, *"Uncheck remember me checkbox"*
- **Scrolling & Navigation (Android/Desktop):** *"Scroll down"*, *"Scroll up"*, *"Go back"*, *"Go home"*

### 3. Auto Cursor Movement & Editor Selection
- **Mouse Cursor:** *"Move cursor to Submit button"*, *"Double click Settings"*, *"Right click on File"*, *"Move cursor to 200, 200"*
- **Text Selection & Editing:**
  - *"Highlight Welcome and replace with Vanakkam"*
  - *"Select line 4 and replace with Good morning PB"*
  - *"Select next 3 lines"*, *"Select word"*, *"Select all"*
  - *"Go to line 42"*, *"Move cursor down 5 lines"*, *"Move cursor to start of line"*
  - *"Delete selection"*

### 4. Multi-Step Antigravity Workflows
- *"Open Notepad, write Happy Birthday PB, highlight Birthday and replace with Anniversary"*
- *"Open Chrome, search Tamil rhymes on YouTube"*
- Open `/scratchpad` to watch animated pointer movement, text highlighting, and character-by-character typing alongside an execution trace.

### 5. Calls, Messaging, Media & Reminders
- **Apps & Web:** *"Open WhatsApp"*, *"Close Notepad"*, *"Search best laptops on Google"*, *"Play Ilaiyaraaja songs on YouTube"*
- **Communication:** *"Call Mom"*, *"Call 9876543210"*, *"Hang up"* / *"End call"*, *"Send WhatsApp message to Rahul saying On my way"*
- **Voice-Only Reminders:** *"Set break every 45 minutes"*, *"Remind me in 15 minutes to drink water"*
- **End Session:** *"Thank you"* / *"Bye"*
