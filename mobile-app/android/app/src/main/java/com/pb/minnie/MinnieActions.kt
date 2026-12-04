package com.pb.minnie

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.provider.Settings
import android.telecom.TelecomManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

object MinnieActions {

    const val PREFS_NAME = "minnie_prefs"
    const val KEY_API = "gemini_api_key"
    val DEFAULT_GEMINI_KEY: String get() = BuildConfig.DEFAULT_GEMINI_KEY
    @Volatile var lastAiError: String = ""
    private val modelCooldownUntil = ConcurrentHashMap<String, Long>()

    private val APP_PACKAGE_ALIASES = mapOf(
        "whatsapp" to listOf("com.whatsapp", "com.whatsapp.w4b"),
        "youtube" to listOf("com.google.android.youtube"),
        "yt" to listOf("com.google.android.youtube"),
        "youtube music" to listOf("com.google.android.apps.youtube.music"),
        "chrome" to listOf("com.android.chrome"),
        "browser" to listOf("com.android.chrome"),
        "gmail" to listOf("com.google.android.gm"),
        "mail" to listOf("com.google.android.gm"),
        "maps" to listOf("com.google.android.apps.maps"),
        "google maps" to listOf("com.google.android.apps.maps"),
        "instagram" to listOf("com.instagram.android"),
        "spotify" to listOf("com.spotify.music"),
        "telegram" to listOf("org.telegram.messenger", "org.thunderdog.challegram"),
        "play store" to listOf("com.android.vending"),
        "calculator" to listOf("com.google.android.calculator", "com.android.calculator2", "com.sec.android.app.popupcalculator"),
        "clock" to listOf("com.google.android.deskclock", "com.android.deskclock"),
        "calendar" to listOf("com.google.android.calendar", "com.android.calendar"),
        "messages" to listOf("com.google.android.apps.messaging", "com.android.mms"),
        "camera" to listOf("com.android.camera2", "com.sec.android.app.camera", "com.android.camera"),
        "phone" to listOf("com.google.android.dialer", "com.android.dialer", "com.samsung.android.dialer"),
        "dialer" to listOf("com.google.android.dialer", "com.android.dialer", "com.samsung.android.dialer"),
        "contacts" to listOf("com.google.android.contacts", "com.android.contacts"),
        "files" to listOf("com.google.android.documentsui", "com.android.documentsui"),
    )

    fun getApiKey(ctx: Context): String {
        val sp = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return sp.getString(KEY_API, null)?.takeIf { it.isNotBlank() } ?: DEFAULT_GEMINI_KEY
    }

    fun setApiKey(ctx: Context, key: String) {
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_API, key.trim())
            .apply()
    }

    fun openApp(ctx: Context, rawName: String): String {
        val query = rawName.trim().lowercase(Locale.getDefault())
            .removeSuffix(" app").removeSuffix(" application").trim()
        if (query.isEmpty()) return ""

        if (query == "settings" || query == "system settings") {
            val sIntent = Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(sIntent)
            return "Settings"
        }
        if (query.contains("wifi") || query.contains("wi-fi")) {
            ctx.startActivity(Intent(Settings.ACTION_WIFI_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return "Wi-Fi Settings"
        }
        if (query.contains("bluetooth")) {
            ctx.startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return "Bluetooth Settings"
        }
        if (query == "camera") {
            try {
                ctx.startActivity(Intent(android.provider.MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return "Camera"
            } catch (_: Throwable) {}
        }

        val pm = ctx.packageManager
        APP_PACKAGE_ALIASES[query]?.forEach { pkg ->
            pm.getLaunchIntentForPackage(pkg)?.let { launch ->
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                ctx.startActivity(launch)
                return rawName.trim()
            }
        }

        val mainIntent = Intent(Intent.ACTION_MAIN, null).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val apps = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(mainIntent, PackageManager.ResolveInfoFlags.of(0L))
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(mainIntent, 0)
        }

        val exact = apps.firstOrNull {
            it.loadLabel(pm).toString().lowercase(Locale.getDefault()) == query
        } ?: apps.firstOrNull {
            val label = it.loadLabel(pm).toString().lowercase(Locale.getDefault())
            val pkg = it.activityInfo.packageName.lowercase(Locale.getDefault())
            label.contains(query) || pkg.contains(query.replace(" ", ""))
        } ?: return ""

        val launchIntent = pm.getLaunchIntentForPackage(exact.activityInfo.packageName) ?: return ""
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(launchIntent)
        return exact.loadLabel(pm).toString()
    }

    fun makeCall(ctx: Context, target: String): String {
        val cleaned = target.trim()
        var phone = cleaned.filter { it.isDigit() || it == '+' }

        if (phone.length < 3 && ctx.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
            val cursor = ctx.contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(ContactsContract.CommonDataKinds.Phone.NUMBER),
                "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ?",
                arrayOf("%$cleaned%"),
                null
            )
            cursor?.use {
                if (it.moveToFirst()) phone = it.getString(0) ?: ""
            }
        }

        if (phone.isEmpty()) return ""
        val intent = if (ctx.checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED) {
            Intent(Intent.ACTION_CALL, Uri.parse("tel:${Uri.encode(phone)}"))
        } else {
            Intent(Intent.ACTION_DIAL, Uri.parse("tel:${Uri.encode(phone)}"))
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(intent)
        return phone
    }

    fun endCall(ctx: Context): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
            ctx.checkSelfPermission(Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED
        ) {
            return try {
                val tm = ctx.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                @Suppress("DEPRECATION")
                if (tm?.endCall() == true) "ended" else ""
            } catch (_: Throwable) { "" }
        }
        return ""
    }

    fun sendSms(ctx: Context, to: String, body: String): String {
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:${Uri.encode(to)}")).apply {
            putExtra("sms_body", body)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(intent)
        return "ok"
    }

    fun sendEmail(ctx: Context, to: String, subject: String, body: String): String {
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:${Uri.encode(to)}")).apply {
            putExtra(Intent.EXTRA_SUBJECT, subject)
            putExtra(Intent.EXTRA_TEXT, body)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(intent)
        return "ok"
    }

    fun openUrl(ctx: Context, url: String): String {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(intent)
        return "ok"
    }

    fun chatInApp(ctx: Context, appName: String, contact: String, message: String): String {
        val appLower = appName.trim().lowercase(Locale.getDefault())
        val msg = message.trim()
        val digits = contact.filter { it.isDigit() || it == '+' }.trimStart('+')

        if (appLower.contains("whatsapp") || appLower.isEmpty()) {
            val uri = if (digits.length >= 7) {
                "https://wa.me/$digits?text=${Uri.encode(msg)}"
            } else {
                "whatsapp://send?text=${Uri.encode(if (contact.isNotBlank()) "$contact: $msg" else msg)}"
            }
            return try { openUrl(ctx, uri) } catch (_: Throwable) {
                openApp(ctx, if (appLower.isNotEmpty()) appName else "WhatsApp")
            }
        }
        if (appLower.contains("telegram")) {
            return try { openUrl(ctx, "tg://msg?text=${Uri.encode(msg)}") } catch (_: Throwable) {
                openApp(ctx, "Telegram")
            }
        }
        if (appLower.contains("sms") || appLower.contains("message")) {
            return sendSms(ctx, contact, msg)
        }
        val launched = openApp(ctx, appName)
        if (launched.isNotEmpty()) return launched
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, msg)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(Intent.createChooser(shareIntent, "Send via $appName").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return "ok"
    }

    /** Executes natural Android commands deterministically before calling LLM. Returns response text or null. */
    fun tryRunDeterministicCommand(ctx: Context, rawText: String): String? {
        val clean = rawText.trim()
        val lower = clean.lowercase(Locale.getDefault())
        val acc = MinnieAccessibilityService.instance

        // Navigation
        if (Regex("^(?:go\\s+back|back|press\\s+back)$").matches(lower)) {
            if (acc == null) return "Please turn on Minnie 3rd-Party App Control in Accessibility settings first, PB."
            acc.performNav("back")
            return "Went back, PB."
        }
        if (Regex("^(?:go\\s+home|home\\s+screen|show\\s+home)$").matches(lower)) {
            if (acc == null) return "Please turn on Minnie 3rd-Party App Control in Accessibility settings first, PB."
            acc.performNav("home")
            return "Back on your home screen, PB."
        }
        if (Regex("^scroll\\s+(up|down)$").matches(lower)) {
            if (acc == null) return "Please enable Minnie Accessibility control so I can scroll apps, PB."
            val dir = if (lower.contains("up")) "up" else "down"
            acc.scrollScreen(dir)
            return "Scrolled $dir, PB."
        }

        // Open 3rd-party app
        Regex("^(?:open|launch|start)\\s+(?:the\\s+)?(.+?)(?:\\s+app)?$", RegexOption.IGNORE_CASE).find(clean)?.let { m ->
            val target = m.groupValues[1].trim()
            val opened = openApp(ctx, target)
            if (opened.isNotEmpty()) return "Opening $opened, PB."
            // Try clicking icon/button on active screen if it's an in-app item
            val clicked = acc?.clickOrToggleControl(target, "button", "toggle")
            if (clicked != null) return "Opened $clicked, PB."
            return "I couldn't find the $target app installed on your phone, PB."
        }

        // Calls & hang-up
        if (Regex("^(?:end\\s+call|hang\\s*up|cut\\s+(?:the\\s+)?call|disconnect\\s+call)$").matches(lower)) {
            val res = endCall(ctx)
            return if (res == "ended") "Call ended, PB." else "Could not end an active call right now, PB."
        }
        Regex("^(?:call|dial|phone|ring)(?:\\s+to)?\\s+(.+)$", RegexOption.IGNORE_CASE).find(clean)?.let { m ->
            val res = makeCall(ctx, m.groupValues[1].trim())
            return if (res.isNotEmpty()) "Calling $res now, PB." else "Couldn't find that contact or number, PB."
        }

        // Overwrite / Write text inside 3rd-party app
        Regex("^(?:overwrite|replace)\\s+(?:(?:my\\s+|the\\s+)?(.+?)\\s+(?:field|box|input|words|text)\\s+)?(?:with|to)\\s+[\"']?(.+?)[\"']?$", RegexOption.IGNORE_CASE).find(clean)?.let { m ->
            if (acc == null) return "Please enable Minnie Accessibility control so I can overwrite fields in apps, PB."
            val field = m.groupValues[1].trim().ifEmpty { null }
            val value = m.groupValues[2].trim()
            return if (acc.writeOrOverwriteText(field, value)) "Overwrote with your text, PB." else "Tap an editable text box first, PB."
        }
        Regex("^(?:type|write|dictate|enter)\\s+[\"']?(.+?)[\"']?$", RegexOption.IGNORE_CASE).find(clean)?.let { m ->
            if (acc == null) return "Please enable Minnie Accessibility control so I can type into other apps, PB."
            val value = m.groupValues[1].trim()
            return if (acc.writeOrOverwriteText(null, value)) "Typed that for you, PB." else "Couldn't find a text input box on screen, PB."
        }

        // Dropdown selection
        Regex("^(?:select|choose|pick)\\s+[\"']?(.+?)[\"']?\\s+(?:in|from)\\s+(?:the\\s+)?(?:(.+?)\\s+)?dropdown$", RegexOption.IGNORE_CASE).find(clean)?.let { m ->
            if (acc == null) return "Please enable Minnie Accessibility control so I can select dropdown options, PB."
            val opt = m.groupValues[1].trim()
            val drop = m.groupValues[2].trim().ifEmpty { null }
            return if (acc.selectDropdownOption(drop, opt)) "Selected $opt, PB." else "Couldn't find $opt in that dropdown, PB."
        }

        // Radio / Toggle / Button click
        Regex("^(?:choose|select|pick|click)\\s+(?:the\\s+)?[\"']?(.+?)[\"']?\\s+radio(?:\\s+button)?$", RegexOption.IGNORE_CASE).find(clean)?.let { m ->
            if (acc == null) return "Please enable Minnie Accessibility control first, PB."
            val hit = acc.clickOrToggleControl(m.groupValues[1].trim(), "radio", "toggle")
            return if (hit != null) "Selected $hit radio button, PB." else "Couldn't find that radio button, PB."
        }
        Regex("^(turn\\s+on|turn\\s+off|toggle|check|uncheck|enable|disable)\\s+(?:the\\s+)?[\"']?(.+?)[\"']?(?:\\s+(?:toggle|switch|checkbox))?$", RegexOption.IGNORE_CASE).find(clean)?.let { m ->
            if (acc == null) return "Please enable Minnie Accessibility control first, PB."
            val verb = m.groupValues[1].lowercase()
            val state = if (verb.contains("on") || verb == "enable" || verb == "check") "on"
            else if (verb.contains("off") || verb == "disable" || verb == "uncheck") "off" else "toggle"
            val hit = acc.clickOrToggleControl(m.groupValues[2].trim(), "toggle", state)
            return if (hit != null) "Updated $hit, PB." else "Couldn't find that toggle on screen, PB."
        }
        Regex("^(?:click|tap|press)\\s+(?:on\\s+)?(?:the\\s+)?[\"']?(.+?)[\"']?(?:\\s+(?:button|tab|link))?$", RegexOption.IGNORE_CASE).find(clean)?.let { m ->
            if (acc == null) return "Please enable Minnie Accessibility control first, PB."
            val hit = acc.clickOrToggleControl(m.groupValues[1].trim(), "button", "toggle")
            return if (hit != null) "Clicked $hit, PB." else "Couldn't find that button on screen, PB."
        }

        // Screen Reading & On-Screen Assist (in-memory only, zero files saved)
        if (Regex("\\b(?:what(?:'s| is)\\s+(?:on\\s+)?(?:my\\s+)?screen|read\\s+(?:my\\s+|the\\s+)?screen|explain\\s+(?:this|my)\\s+screen|assist\\s+(?:me\\s+)?on\\s+screen)\\b", RegexOption.IGNORE_CASE).containsMatchIn(clean)) {
            if (acc == null) return "Please turn on Minnie Accessibility control in Settings so I can read your screen, PB."
            val snapshot = acc.readScreenSnapshot()
            if (snapshot.isBlank()) return "I don't see readable text on the current screen, PB."
            val visionAnswer = askGemini(
                ctx,
                "Live in-memory screen UI tree (never saved anywhere):\n$snapshot\n\nPB's question: $clean",
                "You are Minnie, PB's sweet Tamil baby-girl AI companion reading PB's active Android screen in memory. Answer PB clearly in 1 to 2 short spoken sentences with zero markdown."
            )
            return visionAnswer ?: "On your screen right now, PB: ${snapshot.lines().take(5).joinToString(", ")}"
        }

        return null
    }

    fun askGemini(ctx: Context, userText: String, systemOverride: String? = null): String? {
        val key = getApiKey(ctx)
        if (key.isBlank()) {
            lastAiError = "Missing Gemini API key — paste your key in Settings"
            return null
        }
        val sys = systemOverride ?: (
            "You are Minnie, PB's loyal AI companion speaking in a soft, sweet Tamil baby-girl voice. Address the user as PB. " +
            "Understand English, Tamil, and Tanglish fluently. Reply in 1 to 2 concise plain spoken sentences without markdown or emoji. " +
            "If PB needs an Android phone action, emit ONE line first as [ACTION:{...}] using: " +
            "{\"type\":\"open_app\",\"app\":\"...\"}, {\"type\":\"make_call\",\"target\":\"...\"}, {\"type\":\"end_call\"}, " +
            "{\"type\":\"chat_message\",\"app\":\"whatsapp\",\"target\":\"...\",\"message\":\"...\"}, " +
            "{\"type\":\"web_search\",\"query\":\"...\"}, {\"type\":\"play_music\",\"query\":\"...\"}."
        )

        val models = listOf("gemini-3.1-flash-lite", "gemini-3.1-flash-lite-preview", "gemini-flash-latest", "gemini-3.5-flash")
        val now = System.currentTimeMillis()
        val activeModels = models.filter { now >= (modelCooldownUntil[it] ?: 0L) }
        val chain = activeModels.ifEmpty { models }
        lastAiError = ""
        for (model in chain) {
            var conn: HttpURLConnection? = null
            try {
                val url = URL("https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 4500
                    readTimeout = 7000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("X-goog-api-key", key)
                }
                val body = JSONObject().apply {
                    put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", sys))))
                    put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", JSONArray().put(JSONObject().put("text", userText)))))
                    put("generationConfig", JSONObject().put("temperature", 0.35).put("maxOutputTokens", 260))
                }
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(body.toString()) }
                val code = conn.responseCode
                if (code in 200..299) {
                    val raw = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).readText()
                    val parsed = JSONObject(raw)
                    val parts = parsed.optJSONArray("candidates")?.optJSONObject(0)
                        ?.optJSONObject("content")?.optJSONArray("parts")
                    val sb = StringBuilder()
                    if (parts != null) {
                        for (i in 0 until parts.length()) sb.append(parts.optJSONObject(i)?.optString("text", "") ?: "")
                    }
                    val out = sb.toString().trim()
                    if (out.isNotEmpty()) return out
                } else {
                    lastAiError = "$model HTTP $code"
                    if (code == 429 || code == 404 || code == 503) {
                        modelCooldownUntil[model] = System.currentTimeMillis() + 120_000L
                    }
                }
            } catch (t: Throwable) {
                lastAiError = t.message ?: "Network error"
            } finally {
                conn?.disconnect()
            }
        }
        return null
    }
}
