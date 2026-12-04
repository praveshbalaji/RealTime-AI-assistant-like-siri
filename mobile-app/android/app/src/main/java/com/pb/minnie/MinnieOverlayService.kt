package com.pb.minnie

import android.Manifest
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.sqrt

class MinnieOverlayService : Service(), TextToSpeech.OnInitListener {

    companion object {
        private const val CHANNEL_ID = "minnie_bg_channel"
        private const val NOTIF_ID = 1001
        const val ACTION_SUMMON = "com.pb.minnie.SUMMON"
        const val ACTION_CLOSE_UI = "com.pb.minnie.CLOSE_UI"
        const val ACTION_TOGGLE_WAKE = "com.pb.minnie.TOGGLE_WAKE"
        const val ACTION_TOGGLE_PET = "com.pb.minnie.TOGGLE_PET"
        const val ACTION_STOP = "com.pb.minnie.STOP_BG"
        const val KEY_WAKE_ENABLED = "hands_free_wake"
        const val KEY_FLOAT_PET = "show_floating_pet"

        @Volatile
        var isRunning = false
            private set

        fun isWakeEnabled(ctx: Context): Boolean =
            ctx.getSharedPreferences(MinnieActions.PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(KEY_WAKE_ENABLED, false)

        fun setWakeEnabled(ctx: Context, enabled: Boolean) {
            ctx.getSharedPreferences(MinnieActions.PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_WAKE_ENABLED, enabled).apply()
        }

        fun isFloatPetEnabled(ctx: Context): Boolean =
            ctx.getSharedPreferences(MinnieActions.PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(KEY_FLOAT_PET, true)

        fun setFloatPetEnabled(ctx: Context, enabled: Boolean) {
            ctx.getSharedPreferences(MinnieActions.PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_FLOAT_PET, enabled).apply()
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val bgExecutor = Executors.newSingleThreadExecutor()
    private var wm: WindowManager? = null
    private var wmParams: WindowManager.LayoutParams? = null
    private var overlayRoot: LinearLayout? = null
    private var cloudBubbleTv: TextView? = null
    private var petView: ImageView? = null
    private var petAnimator: ObjectAnimator? = null
    private var lipSyncActive = false
    private var lipMouthOpen = false

    private var idleBmp: Bitmap? = null
    private var barkBmp: Bitmap? = null
    private var tiltBmp: Bitmap? = null
    private var waveBmp: Bitmap? = null

    private val lipSyncRunnable = object : Runnable {
        override fun run() {
            if (!lipSyncActive || !isSpeaking) {
                lipMouthOpen = false
                petView?.setImageBitmap(idleBmp)
                return
            }
            lipMouthOpen = !lipMouthOpen
            petView?.setImageBitmap(if (lipMouthOpen) (barkBmp ?: idleBmp) else idleBmp)
            petView?.scaleY = if (lipMouthOpen) 1.04f else 1.0f
            mainHandler.postDelayed(this, 120L)
        }
    }

    private val hideBubbleRunnable = Runnable {
        if (!inConversation && !isSpeaking && !isThinking && !isMicActive) {
            cloudBubbleTv?.visibility = View.GONE
            applyPetMotion("idle")
        }
    }

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var mediaPlayer: MediaPlayer? = null
    private var speechRecognizer: SpeechRecognizer? = null

    @Volatile private var activeDestroying = false
    @Volatile private var isSpeaking = false
    @Volatile private var isThinking = false
    @Volatile private var isMicActive = false
    @Volatile private var inConversation = false
    @Volatile private var uiExpanded = false
    @Volatile private var wakeThreadRunning = false
    private var wakeThread: Thread? = null

    private val wakeRegex = Regex(
        "^(?:[^a-z0-9]*(?:uh|um|oh|ah)[,.\\s]+)?(?:(?:hey|hi|hello|ok|okay)[,.\\s]+)?(?:minnie|minni|mini|minny|mimi|meenie|meeny)\\b[,:\\s.!?]*(.*)$",
        RegexOption.IGNORE_CASE
    )
    private val goodbyeRegex = Regex(
        "^(?:thank\\s*you(?:\\s+minnie)?|thanks(?:\\s+minnie)?|bye(?:\\s+minnie)?|goodbye|done|stop\\s+listening|close)\\b[.!?\\s]*$",
        RegexOption.IGNORE_CASE
    )

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        isRunning = true
        createNotificationChannel()
        val notif = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        } else {
            startForeground(NOTIF_ID, notif)
        }

        tts = TextToSpeech(this, this)
        loadBitmaps()
        setupFloatingOverlay()
        // Wait passively with ZERO mic access until summoned or Hands-Free Wake is explicitly turned ON
        if (isWakeEnabled(this)) {
            startQuietWakeMonitor()
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopQuietWakeMonitor()
                stopActiveSpeechAndMic()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_CLOSE_UI -> {
                closeUiOnly()
            }
            ACTION_SUMMON -> {
                if (overlayRoot == null && Settings.canDrawOverlays(this)) {
                    setupFloatingOverlay()
                }
                summonSiriUiAndListen()
            }
            ACTION_TOGGLE_WAKE -> {
                if (isWakeEnabled(this)) startQuietWakeMonitor() else stopQuietWakeMonitor()
            }
            ACTION_TOGGLE_PET -> {
                if (overlayRoot == null && Settings.canDrawOverlays(this)) {
                    setupFloatingOverlay()
                }
                refreshOverlayVisibility()
            }
            else -> {
                if (overlayRoot == null && Settings.canDrawOverlays(this)) {
                    setupFloatingOverlay()
                }
                refreshOverlayVisibility()
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        activeDestroying = true
        isRunning = false
        stopQuietWakeMonitor()
        mainHandler.removeCallbacksAndMessages(null)
        stopActiveSpeechAndMic()
        try { tts?.shutdown() } catch (_: Throwable) {}
        overlayRoot?.let { try { wm?.removeView(it) } catch (_: Throwable) {} }
        overlayRoot = null
        bgExecutor.shutdownNow()
        super.onDestroy()
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            ttsReady = true
            val ta = Locale("ta", "IN")
            val hasTa = try { (tts?.isLanguageAvailable(ta) ?: -1) >= TextToSpeech.LANG_AVAILABLE } catch (_: Throwable) { false }
            tts?.language = if (hasTa) ta else Locale("en", "IN")
            tts?.setPitch(1.56f)
            tts?.setSpeechRate(0.97f)
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) { onSpeechEnded() }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) { onSpeechEnded() }
            })
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(CHANNEL_ID, "Minnie Siri Companion", NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java)?.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(): Notification {
        val summonPi = PendingIntent.getService(
            this, 0,
            Intent(this, MinnieOverlayService::class.java).setAction(ACTION_SUMMON),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val openPi = PendingIntent.getActivity(
            this, 1,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopPi = PendingIntent.getService(
            this, 2,
            Intent(this, MinnieOverlayService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL_ID)
        else @Suppress("DEPRECATION") Notification.Builder(this)
        return b.setContentTitle("Minnie Assistant Ready")
            .setContentText("Tap here or use Assistant gesture to summon Minnie")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentIntent(summonPi)
            .addAction(Notification.Action.Builder(null, "Open App", openPi).build())
            .addAction(Notification.Action.Builder(null, "Stop", stopPi).build())
            .build()
    }

    private fun loadBitmaps() {
        fun loadAsset(name: String): Bitmap? = try {
            assets.open("www/$name").use { BitmapFactory.decodeStream(it) }
        } catch (_: Throwable) { null }
        idleBmp = loadAsset("minnie-pet-idle.png")
        barkBmp = loadAsset("minnie-pet-bark.png")
        tiltBmp = loadAsset("minnie-pet-tilt.png")
        waveBmp = loadAsset("minnie-pet-wave.png")
    }

    private fun startLipSync() {
        mainHandler.removeCallbacks(lipSyncRunnable)
        lipSyncActive = true
        lipMouthOpen = true
        mainHandler.post(lipSyncRunnable)
    }

    private fun stopLipSync() {
        lipSyncActive = false
        mainHandler.removeCallbacks(lipSyncRunnable)
        mainHandler.post {
            petView?.scaleY = 1.0f
            petView?.setImageBitmap(idleBmp)
        }
    }

    private fun applyPetMotion(pose: String) {
        val pv = petView ?: return
        petAnimator?.cancel()
        pv.rotation = 0f
        pv.translationY = 0f
        when (pose) {
            "wave" -> {
                petAnimator = ObjectAnimator.ofFloat(pv, "rotation", 0f, -7f, 6f, -5f, 0f).apply {
                    duration = 720L
                    repeatCount = 2
                    start()
                }
            }
            "tail_wag" -> {
                petAnimator = ObjectAnimator.ofFloat(pv, "rotation", -5f, 5f).apply {
                    duration = 210L
                    repeatMode = ValueAnimator.REVERSE
                    repeatCount = ValueAnimator.INFINITE
                    start()
                }
            }
            "tilt" -> {
                pv.rotation = -4f
            }
        }
    }

    private fun dp(v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    private fun attachDragListener(target: View, onClick: (() -> Unit)? = null) {
        var sx = 0; var sy = 0; var tx = 0f; var ty = 0f; var moved = false
        target.setOnTouchListener { _, ev ->
            val p = wmParams ?: return@setOnTouchListener false
            val root = overlayRoot ?: return@setOnTouchListener false
            when (ev.action) {
                MotionEvent.ACTION_DOWN -> {
                    sx = p.x; sy = p.y; tx = ev.rawX; ty = ev.rawY; moved = false; true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (ev.rawX - tx).toInt(); val dy = (ev.rawY - ty).toInt()
                    if (abs(dx) > 8 || abs(dy) > 8) {
                        moved = true
                        p.x = sx + dx
                        p.y = sy + dy
                        try { wm?.updateViewLayout(root, p) } catch (_: Throwable) {}
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!moved) onClick?.invoke()
                    true
                }
                else -> false
            }
        }
    }

    private fun setupFloatingOverlay() {
        if (!Settings.canDrawOverlays(this) || overlayRoot != null) return
        wm = getSystemService(WINDOW_SERVICE) as WindowManager

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END
            setBackgroundColor(Color.TRANSPARENT)
        }

        // Pure Minnie UI: ONLY floating compact cloud speech bubble + Minnie pug sprite + tiny close X
        val cloudTv = TextView(this).apply {
            text = ""
            setTextColor(Color.parseColor("#F8FAFC"))
            textSize = 12f
            gravity = Gravity.CENTER
            maxWidth = dp(235)
            setPadding(dp(13), dp(8), dp(13), dp(8))
            background = GradientDrawable().apply {
                setColor(Color.argb(235, 8, 17, 32))
                cornerRadius = dp(20).toFloat()
                setStroke(dp(1), Color.argb(175, 103, 232, 249))
            }
            visibility = View.GONE
        }
        val cloudLp = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(4) }

        val petFrame = FrameLayout(this)
        val pet = ImageView(this).apply {
            setImageBitmap(idleBmp)
            scaleType = ImageView.ScaleType.FIT_CENTER
            setBackgroundColor(Color.TRANSPARENT)
        }
        val petLp = FrameLayout.LayoutParams(dp(96), dp(96))

        val closeBtn = TextView(this).apply {
            text = "✕"
            setTextColor(Color.parseColor("#E2E8F0"))
            textSize = 10.5f
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                setColor(Color.argb(190, 15, 23, 42))
                shape = GradientDrawable.OVAL
                setStroke(dp(1), Color.argb(120, 148, 163, 184))
            }
            setOnClickListener { closeUiOnly() }
        }
        val closeLp = FrameLayout.LayoutParams(dp(22), dp(22)).apply {
            gravity = Gravity.TOP or Gravity.END
        }

        petFrame.addView(pet, petLp)
        petFrame.addView(closeBtn, closeLp)

        root.addView(cloudTv, cloudLp)
        root.addView(petFrame)

        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            val dm = resources.displayMetrics
            x = dm.widthPixels - dp(255)
            y = (dm.heightPixels * 0.45f).toInt()
        }

        attachDragListener(cloudTv) { summonSiriUiAndListen() }
        attachDragListener(pet) { summonSiriUiAndListen() }

        wmParams = params
        wm?.addView(root, params)
        overlayRoot = root
        cloudBubbleTv = cloudTv
        petView = pet
        refreshOverlayVisibility()
    }

    private fun refreshOverlayVisibility() {
        mainHandler.post {
            val root = overlayRoot ?: return@post
            val showFloating = isFloatPetEnabled(this)
            root.visibility = if (uiExpanded || showFloating) View.VISIBLE else View.GONE
        }
    }

    private fun updateSiriUi(status: String, transcript: String? = null, reply: String? = null, pose: String = "idle") {
        mainHandler.post {
            mainHandler.removeCallbacks(hideBubbleRunnable)
            if (!lipSyncActive) {
                petView?.setImageBitmap(when (pose) {
                    "bark" -> barkBmp ?: idleBmp
                    "wave" -> waveBmp ?: idleBmp
                    "tilt" -> tiltBmp ?: idleBmp
                    else -> idleBmp
                })
            }
            applyPetMotion(pose)
            val bubbleText = when {
                !reply.isNullOrBlank() -> reply
                !transcript.isNullOrBlank() -> transcript
                status == "LISTENING" -> "Listening…"
                status == "THINKING" -> "Thinking…"
                else -> ""
            }
            if (bubbleText.isNotEmpty()) {
                cloudBubbleTv?.text = bubbleText
                cloudBubbleTv?.visibility = View.VISIBLE
                if (status == "STANDBY" && !inConversation) {
                    mainHandler.postDelayed(hideBubbleRunnable, 4600L)
                }
            } else if (status == "STANDBY" && !inConversation) {
                cloudBubbleTv?.visibility = View.GONE
            }
            refreshOverlayVisibility()
        }
    }

    private fun stopActiveSpeechAndMic() {
        isMicActive = false
        isSpeaking = false
        isThinking = false
        stopLipSync()
        mainHandler.post {
            try { speechRecognizer?.stopListening() } catch (_: Throwable) {}
            try { speechRecognizer?.cancel() } catch (_: Throwable) {}
            try { speechRecognizer?.destroy() } catch (_: Throwable) {}
            speechRecognizer = null
        }
        try { mediaPlayer?.stop() } catch (_: Throwable) {}
        try { mediaPlayer?.release() } catch (_: Throwable) {}
        mediaPlayer = null
        try { tts?.stop() } catch (_: Throwable) {}
    }

    /** Closes ONLY the floating Minnie UI & shuts off active mic immediately (leaves Minnie ready in background). */
    private fun closeUiOnly() {
        inConversation = false
        uiExpanded = false
        stopActiveSpeechAndMic()
        mainHandler.post {
            mainHandler.removeCallbacks(hideBubbleRunnable)
            cloudBubbleTv?.visibility = View.GONE
            applyPetMotion("idle")
            petView?.setImageBitmap(idleBmp)
            overlayRoot?.visibility = View.GONE
        }
    }

    private fun summonSiriUiAndListen() {
        stopQuietWakeMonitor()
        inConversation = true
        uiExpanded = true
        stopActiveSpeechAndMic()
        updateSiriUi("LISTENING", "Hi PB! Listening…", "", "wave")
        startOneShotCommandRecognition()
    }

    private fun startOneShotCommandRecognition() {
        if (activeDestroying || !inConversation || isSpeaking || isThinking) return
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            updateSiriUi("UNAVAILABLE", "Google Speech service unavailable on this device", "", "idle")
            return
        }

        mainHandler.post {
            try { speechRecognizer?.destroy() } catch (_: Throwable) {}
            isMicActive = true
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
                setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        updateSiriUi("LISTENING", "Hi PB! Listening…", null, "wave")
                    }
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onPartialResults(partialResults: Bundle?) {
                        val p = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
                        if (p.isNotEmpty()) updateSiriUi("LISTENING", "“$p”", null, "tilt")
                    }
                    override fun onError(error: Int) {
                        isMicActive = false
                        // End listening cleanly on silence/timeout instead of endlessly looping mic
                        if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                            inConversation = false
                            updateSiriUi("STANDBY", "Tap Minnie or Speak when ready", null, "idle")
                            if (isWakeEnabled(this@MinnieOverlayService)) startQuietWakeMonitor()
                        } else if (!activeDestroying && inConversation && !isSpeaking && !isThinking) {
                            inConversation = false
                            updateSiriUi("STANDBY", "Tap Minnie to speak again", null, "idle")
                            if (isWakeEnabled(this@MinnieOverlayService)) startQuietWakeMonitor()
                        }
                    }
                    override fun onResults(results: Bundle?) {
                        isMicActive = false
                        val heard = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
                        handleCommandTranscript(heard)
                    }
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
            }
            val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 950L)
            }
            try { speechRecognizer?.startListening(i) } catch (_: Throwable) {
                isMicActive = false
                inConversation = false
                updateSiriUi("STANDBY", "Tap Minnie to speak", null, "idle")
            }
        }
    }

    /** Optional low-power AudioRecord energy detector (only active when user explicitly enables Hands-Free Wake). */
    private fun startQuietWakeMonitor() {
        if (wakeThreadRunning || activeDestroying || inConversation) return
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return

        wakeThreadRunning = true
        wakeThread = Thread {
            val sr = 16000
            val minBuf = AudioRecord.getMinBufferSize(sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT).coerceAtLeast(3200)
            var rec: AudioRecord? = null
            try {
                rec = AudioRecord(MediaRecorder.AudioSource.MIC, sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, minBuf)
                if (rec.state != AudioRecord.STATE_INITIALIZED) {
                    wakeThreadRunning = false
                    return@Thread
                }
                rec.startRecording()
                val frame = ShortArray(1600) // 100ms
                val ring = ArrayList<ShortArray>()
                var activeFrames = 0
                var silenceFrames = 0
                var capturing = false

                while (wakeThreadRunning && !activeDestroying && !inConversation && isWakeEnabled(this)) {
                    val read = rec.read(frame, 0, frame.size)
                    if (read <= 0) continue
                    var sq = 0.0
                    for (k in 0 until read) {
                        val v = frame[k].toDouble() / 32768.0
                        sq += v * v
                    }
                    val rms = sqrt(sq / read)
                    if (rms > 0.022) {
                        if (!capturing) {
                            capturing = true
                            activeFrames = 1
                            ring.clear()
                        } else {
                            activeFrames++
                        }
                        silenceFrames = 0
                        ring.add(frame.copyOf(read))
                        if (ring.size >= 22) {
                            capturing = false
                            if (activeFrames >= 3 && containsMinnieWakeWord(ring)) {
                                mainHandler.post { summonSiriUiAndListen() }
                                break
                            }
                            ring.clear()
                        }
                    } else if (capturing) {
                        ring.add(frame.copyOf(read))
                        silenceFrames++
                        if (silenceFrames >= 6) {
                            capturing = false
                            if (activeFrames >= 3 && ring.size >= 4 && containsMinnieWakeWord(ring)) {
                                mainHandler.post { summonSiriUiAndListen() }
                                break
                            }
                            ring.clear()
                        }
                    }
                }
            } catch (_: Throwable) {
            } finally {
                try { rec?.stop() } catch (_: Throwable) {}
                try { rec?.release() } catch (_: Throwable) {}
                wakeThreadRunning = false
            }
        }.apply { isDaemon = true; start() }
    }

    private fun stopQuietWakeMonitor() {
        wakeThreadRunning = false
        try { wakeThread?.interrupt() } catch (_: Throwable) {}
        wakeThread = null
    }

    private fun containsMinnieWakeWord(frames: List<ShortArray>): Boolean {
        val totalSamples = frames.sumOf { it.size }
        if (totalSamples < 4800) return false
        val dataSize = totalSamples * 2
        val baos = ByteArrayOutputStream(44 + dataSize)
        fun writeIntLE(v: Int) {
            baos.write(v and 0xff); baos.write((v shr 8) and 0xff)
            baos.write((v shr 16) and 0xff); baos.write((v shr 24) and 0xff)
        }
        fun writeShortLE(v: Int) {
            baos.write(v and 0xff); baos.write((v shr 8) and 0xff)
        }
        baos.write("RIFF".toByteArray(Charsets.US_ASCII)); writeIntLE(36 + dataSize)
        baos.write("WAVEfmt ".toByteArray(Charsets.US_ASCII)); writeIntLE(16)
        writeShortLE(1); writeShortLE(1); writeIntLE(16000); writeIntLE(32000); writeShortLE(2); writeShortLE(16)
        baos.write("data".toByteArray(Charsets.US_ASCII)); writeIntLE(dataSize)
        for (arr in frames) {
            for (s in arr) writeShortLE(s.toInt())
        }
        val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
        val key = MinnieActions.getApiKey(this)
        for (m in listOf("gemini-3.1-flash-lite", "gemini-3.1-flash-lite-preview", "gemini-flash-latest")) {
            var conn: HttpURLConnection? = null
            try {
                val url = URL("https://generativelanguage.googleapis.com/v1beta/models/$m:generateContent")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"; connectTimeout = 3500; readTimeout = 4500; doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("X-goog-api-key", key)
                }
                val partAudio = JSONObject().put("inlineData", JSONObject().put("mimeType", "audio/wav").put("data", b64))
                val partPrompt = JSONObject().put("text", "Reply ONLY YES if the speaker says 'Minnie', 'Hi Minnie', or 'Hey Minnie'. Otherwise reply NO.")
                val body = JSONObject().put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", JSONArray().put(partAudio).put(partPrompt))))
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                if (conn.responseCode in 200..299) {
                    val res = conn.inputStream.bufferedReader().readText()
                    return res.contains("YES", ignoreCase = true)
                }
            } catch (_: Throwable) {
            } finally {
                conn?.disconnect()
            }
        }
        return false
    }

    private fun handleCommandTranscript(heard: String) {
        if (heard.isEmpty()) {
            inConversation = false
            updateSiriUi("STANDBY", "Tap Minnie when ready", null, "idle")
            if (isWakeEnabled(this)) startQuietWakeMonitor()
            return
        }

        if (goodbyeRegex.matches(heard)) {
            inConversation = false
            updateSiriUi("STANDBY", null, "Anytime, PB!", "wave")
            speakResponse("Anytime, PB!") {
                closeUiOnly()
                if (isWakeEnabled(this)) startQuietWakeMonitor()
            }
            return
        }

        val wmMatch = wakeRegex.find(heard)
        val cmdText = if (wmMatch != null) wmMatch.groupValues[1].trim() else heard

        if (cmdText.isEmpty()) {
            updateSiriUi("SPEAKING", null, "Yes PB, listening!", "wave")
            speakResponse("Yes PB, listening!")
            return
        }

        isThinking = true
        updateSiriUi("THINKING", "“$cmdText”", "", "tilt")
        bgExecutor.execute {
            var reply = MinnieActions.tryRunDeterministicCommand(this, cmdText)
            if (reply == null) {
                val ai = MinnieActions.askGemini(this, cmdText) ?: "Sorry PB, I couldn't reach Google AI right now."
                val m = Regex("^\\[ACTION:(\\{.+?\\})]\\s*").find(ai)
                if (m != null) {
                    var clean = ai.removeRange(m.range).trim()
                    try {
                        val act = JSONObject(m.groupValues[1])
                        when (act.optString("type")) {
                            "open_app" -> MinnieActions.openApp(this, act.optString("app"))
                            "make_call" -> MinnieActions.makeCall(this, act.optString("target"))
                            "end_call" -> MinnieActions.endCall(this)
                            "chat_message" -> MinnieActions.chatInApp(this, act.optString("app"), act.optString("target"), act.optString("message"))
                            "web_search" -> MinnieActions.openUrl(this, "https://www.google.com/search?q=${URLEncoder.encode(act.optString("query"), "UTF-8")}")
                            "play_music" -> MinnieActions.openUrl(this, "https://www.youtube.com/results?search_query=${URLEncoder.encode(act.optString("query"), "UTF-8")}")
                        }
                        if (clean.isEmpty()) clean = "Done, PB."
                    } catch (_: Throwable) {}
                    reply = clean
                } else {
                    reply = ai
                }
            }
            isThinking = false
            speakResponse(reply)
        }
    }

    private var onSpeechCompleteCallback: (() -> Unit)? = null

    private fun speakResponse(rawText: String, onDone: (() -> Unit)? = null) {
        val text = rawText.replace(Regex("[`*_#>~]"), " ").replace(Regex("\\s+"), " ").trim()
        onSpeechCompleteCallback = onDone
        if (text.isEmpty()) { onSpeechEnded(); return }
        isSpeaking = true
        updateSiriUi("SPEAKING", null, text, "tail_wag")
        startLipSync()

        bgExecutor.execute {
            try {
                val u = URL("https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=ta&q=${URLEncoder.encode(text.take(180), "UTF-8")}")
                val conn = (u.openConnection() as HttpURLConnection).apply {
                    setRequestProperty("User-Agent", "Mozilla/5.0")
                    connectTimeout = 2400
                    readTimeout = 3400
                }
                if (conn.responseCode == 200) {
                    val bytes = conn.inputStream.use { it.readBytes() }
                    conn.disconnect()
                    if (bytes.size > 128) {
                        val tmp = File.createTempFile("minnie_v", ".mp3", cacheDir)
                        FileOutputStream(tmp).use { it.write(bytes) }
                        mainHandler.post {
                            try {
                                mediaPlayer?.release()
                                mediaPlayer = MediaPlayer().apply {
                                    setDataSource(tmp.absolutePath)
                                    prepare()
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                                        playbackParams = playbackParams.setPitch(1.22f).setSpeed(1.03f)
                                    }
                                    setOnCompletionListener {
                                        tmp.delete()
                                        onSpeechEnded()
                                    }
                                    setOnErrorListener { _, _, _ ->
                                        tmp.delete()
                                        onSpeechEnded()
                                        true
                                    }
                                    start()
                                }
                            } catch (_: Throwable) {
                                tmp.delete()
                                fallbackNativeTts(text)
                            }
                        }
                        return@execute
                    }
                }
                conn.disconnect()
            } catch (_: Throwable) {}
            fallbackNativeTts(text)
        }
    }

    private fun fallbackNativeTts(text: String) {
        mainHandler.post {
            if (ttsReady) {
                tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "bg-${System.currentTimeMillis()}")
            } else {
                onSpeechEnded()
            }
        }
    }

    private fun onSpeechEnded() {
        isSpeaking = false
        stopLipSync()
        val cb = onSpeechCompleteCallback
        onSpeechCompleteCallback = null
        if (cb != null) {
            cb.invoke()
            return
        }
        updateSiriUi(if (inConversation) "LISTENING" else "STANDBY", null, null, if (inConversation) "tail_wag" else "idle")
        if (!activeDestroying && inConversation) {
            mainHandler.postDelayed({ startOneShotCommandRecognition() }, 360L)
        }
    }
}
