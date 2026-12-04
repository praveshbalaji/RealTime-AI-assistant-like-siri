# Setup, Build & Deployment Guide

## 1. Prerequisites
- **Windows:** Node.js 20+, npm, Windows 10/11 (for PowerShell UIAutomation & Electron).
- **Android Build (Optional if using prebuilt APK):** JDK 17 (`JAVA_HOME`), Android SDK Platform 34 & Build-Tools 34.0.0 (`ANDROID_HOME`), Gradle 8.7+.
- **AI Key:** Free [Google AI Studio (Gemini) API Key](https://aistudio.google.com/apikey) (`GEMINI_API_KEY`). Optional local Ollama (`qwen2.5:3b`) for offline chat.

---

## 2. Environment Configuration
Copy `.env.example` to `.env` in the project root:
```env
DATABASE_URL="file:./db/custom.db"
GEMINI_API_KEY="YOUR_GOOGLE_AI_STUDIO_API_KEY"
GEMINI_MODEL="gemini-3.5-flash-lite"
OLLAMA_BASE_URL="http://127.0.0.1:11434"
OLLAMA_MODEL="qwen2.5:3b"
```

---

## 3. Running & Packaging on Windows

### Development Mode
```bash
npm install
npx prisma generate
npm run dev
```

### Electron Desktop Mode
- Run `Start-Minnie-Admin.bat` (recommended: grants UIAutomation write/click control over elevated third-party apps) or `Start-Minnie-Desktop.bat`.
- Global hotkeys: `Ctrl + Shift + J` or `Alt + J`.
- Clicking `✕` hides only the overlay UI; Minnie stays running in the system tray (`Quit Minnie` exits completely).

### Build Standalone Windows Package
```bash
npm run pack:win
```
Outputs the unpacked Electron standalone app in `dist/win-unpacked/Minnie.exe`.

---

## 4. Building & Installing on Android

### Install Prebuilt Signed Release APK
Install `dist/Minnie-Android.apk` (if built locally) or build from source:
```bash
# Sync web assets
Copy-Item -Path "mobile-app/www/*" -Destination "mobile-app/android/app/src/main/assets/www/" -Recurse -Force

# Build signed release APK (provide your own keystore in mobile-app/android/app/build.gradle.kts)
gradle -p mobile-app/android assembleRelease --no-daemon
```

### Android First-Time Setup (For Full Siri + 3rd-Party App Control)
1. **Runtime Permissions:** Allow Microphone, Contacts, Phone, and Notifications on launch.
2. **Floating UI Over Other Apps:** Tap **Enable Floating Pet** in the bottom bar and allow *"Display over other apps"* for **Minnie**.
3. **3rd-Party App Read/Write/Click:** Tap **Enable 3rd-Party Control** -> *Accessibility* -> enable **Minnie 3rd-Party App Control**.
   - *Android 13/14+ Note:* If Accessibility is grayed out for a sideloaded APK, open *Settings -> Apps -> Minnie -> ⋮ (top-right) -> Allow restricted settings*, then enable Accessibility.
4. **Siri Power/Home Gesture (Optional):** Tap **Set Siri Gesture** and select **Minnie** as the Default Digital Assistant app.
5. **Voice Wake Toggle:** Leave **Voice Wake: OFF** for zero idle microphone usage (summon via Gesture, Quick Settings *"Ask Minnie"* tile, Floating Pet tap, or Notification), or toggle **Voice Wake: ON** for quiet speech-gated `"Minnie"` detection.
