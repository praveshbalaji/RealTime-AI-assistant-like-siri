package com.pb.minnie

import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings

/**
 * Translucent entry activity triggered by Android's Power/Home/Swipe Assistant gesture (like Siri).
 * Summons the draggable floating Siri card on top of any app without leaving the current task.
 */
class MinnieAssistActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Settings.canDrawOverlays(this)) {
            val svc = Intent(this, MinnieOverlayService::class.java).setAction(MinnieOverlayService.ACTION_SUMMON)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc)
            } else {
                startService(svc)
            }
        } else {
            val main = Intent(this, MainActivity::class.java)
                .putExtra("summon_voice", true)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(main)
        }
        finish()
    }
}
