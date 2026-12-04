package com.pb.minnie

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.text.TextUtils
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.util.Locale

class MainActivity : Activity(), TextToSpeech.OnInitListener {

    private lateinit var webView: WebView
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var speechRecognizer: SpeechRecognizer? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#060b14")
        window.navigationBarColor = Color.parseColor("#020617")

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#060b14"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = true
            settings.allowContentAccess = true
            @Suppress("DEPRECATION")
            settings.allowFileAccessFromFileURLs = true
            @Suppress("DEPRECATION")
            settings.allowUniversalAccessFromFileURLs = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
        }

        webView.webViewClient = object : WebViewClient() {}
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread { request.grant(request.resources) }
            }
        }

        webView.addJavascriptInterface(MinnieBridge(), "MinnieNative")
        setContentView(webView)

        tts = TextToSpeech(this, this)
        requestRuntimePermissions()

        webView.loadUrl("file:///android_asset/www/index.html")
    }

    override fun onResume() {
        super.onResume()
        ensureBackgroundServiceStarted()
        if (intent?.getBooleanExtra("summon_voice", false) == true) {
            intent.removeExtra("summon_voice")
            evalJs("window.__minnieSummonVoice && window.__minnieSummonVoice();")
        }
        evalJs("window.__minnieRefreshPerms && window.__minnieRefreshPerms();")
    }

    override fun onNewIntent(newIntent: Intent?) {
        super.onNewIntent(newIntent)
        setIntent(newIntent)
        if (newIntent?.getBooleanExtra("summon_voice", false) == true) {
            newIntent.removeExtra("summon_voice")
            evalJs("window.__minnieSummonVoice && window.__minnieSummonVoice();")
        }
    }

    private fun ensureBackgroundServiceStarted() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return
        try {
            val svc = Intent(this, MinnieOverlayService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc)
            } else {
                startService(svc)
            }
        } catch (_: Throwable) {}
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        ensureBackgroundServiceStarted()
        evalJs("window.__minnieRefreshPerms && window.__minnieRefreshPerms();")
    }

    private fun requestRuntimePermissions() {
        val perms = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.CALL_PHONE,
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.CAMERA,
            Manifest.permission.ACCESS_FINE_LOCATION
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            perms.add(Manifest.permission.ANSWER_PHONE_CALLS)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val needed = perms.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (needed.isNotEmpty()) {
            requestPermissions(needed.toTypedArray(), 101)
        }
    }

    private fun isAccessibilityEnabled(): Boolean {
        val expected = ComponentName(this, MinnieAccessibilityService::class.java).flattenToString()
        val enabled = Settings.Secure.getInt(contentResolver, Settings.Secure.ACCESSIBILITY_ENABLED, 0)
        if (enabled != 1) return false
        val setting = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        val splitter = TextUtils.SimpleStringSplitter(':').apply { setString(setting) }
        while (splitter.hasNext()) {
            if (splitter.next().equals(expected, ignoreCase = true)) return true
        }
        return false
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            ttsReady = true
            val taLocale = Locale("ta", "IN")
            val hasTamil = try {
                (tts?.isLanguageAvailable(taLocale) ?: TextToSpeech.LANG_NOT_SUPPORTED) >= TextToSpeech.LANG_AVAILABLE
            } catch (_: Throwable) { false }
            tts?.language = if (hasTamil) taLocale else Locale("en", "IN")
            tts?.setPitch(1.56f)
            tts?.setSpeechRate(0.97f)
            try {
                val voices = tts?.voices
                val preferred = voices?.firstOrNull { v ->
                    (v.locale.language == "ta" || (v.locale.language == "en" && v.locale.country == "IN")) && (
                        v.name.contains("female", ignoreCase = true) ||
                        v.name.contains("ta-in", ignoreCase = true) ||
                        v.name.contains("in-x", ignoreCase = true) ||
                        v.name.contains("sfg", ignoreCase = true)
                    )
                }
                if (preferred != null) tts?.voice = preferred
            } catch (_: Throwable) {}

            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) {
                    evalJs("window.__minnieSpeechDone && window.__minnieSpeechDone();")
                }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    evalJs("window.__minnieSpeechDone && window.__minnieSpeechDone();")
                }
            })
        }
    }

    private fun evalJs(script: String) {
        runOnUiThread { webView.evaluateJavascript(script, null) }
    }

    private fun emitSpeechPartial(text: String) {
        evalJs("window.__minnieSpeechPartial && window.__minnieSpeechPartial(${JSONObject.quote(text)});")
    }

    private fun emitSpeechResult(text: String) {
        evalJs("window.__minnieSpeechResult && window.__minnieSpeechResult(${JSONObject.quote(text)});")
    }

    private fun emitSpeechError(msg: String) {
        evalJs("window.__minnieSpeechError && window.__minnieSpeechError(${JSONObject.quote(msg)});")
    }

    override fun onDestroy() {
        speechRecognizer?.destroy()
        tts?.shutdown()
        super.onDestroy()
    }

    inner class MinnieBridge {

        @JavascriptInterface
        fun getApiKey(): String = MinnieActions.getApiKey(this@MainActivity)

        @JavascriptInterface
        fun askAi(prompt: String): String {
            return MinnieActions.askGemini(this@MainActivity, prompt) ?: ""
        }

        @JavascriptInterface
        fun setApiKey(key: String) {
            MinnieActions.setApiKey(this@MainActivity, key)
        }

        @JavascriptInterface
        fun hasOverlayPermission(): Boolean = Settings.canDrawOverlays(this@MainActivity)

        @JavascriptInterface
        fun requestOverlayPermission() {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(intent)
        }

        @JavascriptInterface
        fun hasAccessibilityPermission(): Boolean = isAccessibilityEnabled() || MinnieAccessibilityService.instance != null

        @JavascriptInterface
        fun requestAccessibilityPermission() {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }

        @JavascriptInterface
        fun isBackgroundRunning(): Boolean = MinnieOverlayService.isRunning

        @JavascriptInterface
        fun startBackgroundMode(): Boolean {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                requestRuntimePermissions()
                return false
            }
            ensureBackgroundServiceStarted()
            return true
        }

        @JavascriptInterface
        fun stopBackgroundMode() {
            stopService(Intent(this@MainActivity, MinnieOverlayService::class.java))
        }

        @JavascriptInterface
        fun summonOverlay() {
            val svc = Intent(this@MainActivity, MinnieOverlayService::class.java).setAction(MinnieOverlayService.ACTION_SUMMON)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(svc) else startService(svc)
        }

        @JavascriptInterface
        fun isHandsFreeWakeEnabled(): Boolean = MinnieOverlayService.isWakeEnabled(this@MainActivity)

        @JavascriptInterface
        fun setHandsFreeWake(enabled: Boolean) {
            MinnieOverlayService.setWakeEnabled(this@MainActivity, enabled)
            val svc = Intent(this@MainActivity, MinnieOverlayService::class.java).setAction(MinnieOverlayService.ACTION_TOGGLE_WAKE)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(svc) else startService(svc)
        }

        @JavascriptInterface
        fun isFloatingPetEnabled(): Boolean = MinnieOverlayService.isFloatPetEnabled(this@MainActivity)

        @JavascriptInterface
        fun setFloatingPetEnabled(enabled: Boolean) {
            MinnieOverlayService.setFloatPetEnabled(this@MainActivity, enabled)
            val svc = Intent(this@MainActivity, MinnieOverlayService::class.java).setAction(MinnieOverlayService.ACTION_TOGGLE_PET)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(svc) else startService(svc)
        }

        @JavascriptInterface
        fun openAssistantSettings() {
            try {
                startActivity(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (_: Throwable) {
                startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }

        @JavascriptInterface
        fun runCommand(text: String): String {
            return MinnieActions.tryRunDeterministicCommand(this@MainActivity, text) ?: ""
        }

        @JavascriptInterface
        fun readScreen(): String {
            return MinnieAccessibilityService.instance?.readScreenSnapshot() ?: ""
        }

        @JavascriptInterface
        fun writeInApp(fieldHint: String, text: String): Boolean {
            return MinnieAccessibilityService.instance?.writeOrOverwriteText(fieldHint.ifBlank { null }, text) ?: false
        }

        @JavascriptInterface
        fun clickControl(label: String, kind: String, state: String): String {
            return MinnieAccessibilityService.instance?.clickOrToggleControl(
                label,
                kind.ifBlank { "button" },
                state.ifBlank { "toggle" }
            ) ?: ""
        }

        @JavascriptInterface
        fun selectDropdown(dropdown: String, option: String): Boolean {
            return MinnieAccessibilityService.instance?.selectDropdownOption(dropdown.ifBlank { null }, option) ?: false
        }

        @JavascriptInterface
        fun scrollScreen(direction: String): Boolean {
            return MinnieAccessibilityService.instance?.scrollScreen(direction) ?: false
        }

        @JavascriptInterface
        fun globalAction(name: String): Boolean {
            return MinnieAccessibilityService.instance?.performNav(name) ?: false
        }

        @JavascriptInterface
        fun speak(text: String) {
            if (!ttsReady) {
                evalJs("window.__minnieSpeechDone && window.__minnieSpeechDone();")
                return
            }
            runOnUiThread {
                tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "minnie-${System.currentTimeMillis()}")
            }
        }

        @JavascriptInterface
        fun startSpeech() {
            runOnUiThread {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    requestRuntimePermissions()
                    emitSpeechError("Please allow Microphone permission")
                    return@runOnUiThread
                }
                if (!SpeechRecognizer.isRecognitionAvailable(this@MainActivity)) {
                    emitSpeechError("Speech service unavailable on this device")
                    return@runOnUiThread
                }
                speechRecognizer?.destroy()
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this@MainActivity).apply {
                    setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) {}
                        override fun onBeginningOfSpeech() {}
                        override fun onRmsChanged(rmsdB: Float) {}
                        override fun onBufferReceived(buffer: ByteArray?) {}
                        override fun onEndOfSpeech() {}
                        override fun onError(error: Int) {
                            emitSpeechError("")
                        }
                        override fun onResults(results: Bundle?) {
                            val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            emitSpeechResult(list?.firstOrNull() ?: "")
                        }
                        override fun onPartialResults(partialResults: Bundle?) {
                            val list = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            val p = list?.firstOrNull() ?: ""
                            if (p.isNotEmpty()) emitSpeechPartial(p)
                        }
                        override fun onEvent(eventType: Int, params: Bundle?) {}
                    })
                }
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN")
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                }
                speechRecognizer?.startListening(intent)
            }
        }

        @JavascriptInterface
        fun stopAll() {
            runOnUiThread {
                speechRecognizer?.stopListening()
                speechRecognizer?.cancel()
                tts?.stop()
            }
        }

        @JavascriptInterface
        fun openApp(appName: String): String = MinnieActions.openApp(this@MainActivity, appName)

        @JavascriptInterface
        fun makeCall(target: String): String = MinnieActions.makeCall(this@MainActivity, target)

        @JavascriptInterface
        fun sendSms(to: String, body: String): String = MinnieActions.sendSms(this@MainActivity, to, body)

        @JavascriptInterface
        fun sendEmail(to: String, subject: String, body: String): String = MinnieActions.sendEmail(this@MainActivity, to, subject, body)

        @JavascriptInterface
        fun openUrl(url: String): String = MinnieActions.openUrl(this@MainActivity, url)

        @JavascriptInterface
        fun endCall(): String = MinnieActions.endCall(this@MainActivity)

        @JavascriptInterface
        fun chatInApp(appName: String, contact: String, message: String): String = MinnieActions.chatInApp(this@MainActivity, appName, contact, message)
    }
}
