package com.Pocket

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps the video call going while the movie's app is in front of Flick: without this, Android turns
 * the microphone and the camera off as soon as Flick leaves the screen. It has to start while Flick
 * is still open. Its notification says what is shared, and with whom, and has the Stop button.
 */
@SuppressLint("StaticFieldLeak") // let go in onDestroy
class ScreenShareService : Service() {
    companion object {
        private const val TAG = "ScreenShareService"
        private const val CHANNEL = "flick_screen_sharing"
        // Made by the WebRTC library for its own "screen is captured" notification
        private const val LIBRARY_CHANNEL = "OngoingConferenceChannel"
        private const val ID = 7401
        private const val ACTION_STOP = "com.Pocket.STOP_SCREEN_SHARING"
        private const val EXTRA_NAME = "name"

        private var running: ScreenShareService? = null
        private var onStarted: ((Boolean) -> Unit)? = null

        /** The Stop button, or Flick was swiped away. */
        var onStop: (() -> Unit)? = null

        /** `done` hears whether the microphone and camera may stay on. Call on the main thread. */
        fun start(context: Context, name: String, done: (Boolean) -> Unit) {
            createChannels(context)
            onStarted = done
            try {
                ContextCompat.startForegroundService(context, Intent(context, ScreenShareService::class.java).putExtra(EXTRA_NAME, name))
            } catch (e: RuntimeException) {
                Log.w(TAG, "Not started: ${e.message}")
                started(false)
            }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, ScreenShareService::class.java))
        }

        /** The screen is being shared now: say so, in one notification instead of two. */
        fun showSharing() {
            running?.showSharing(attempts = 10)
        }

        private fun started(ok: Boolean) {
            onStarted?.invoke(ok)
            onStarted = null
        }

        private fun createChannels(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            val name = context.getString(R.string.ongoing_notification_channel_name)
            for (id in listOf(CHANNEL, LIBRARY_CHANNEL)) {
                // Low: no sound and no pop-up over the movie
                manager.createNotificationChannel(NotificationChannel(id, name, NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
            }
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private var name = ""

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            onStop?.invoke()
            return START_NOT_STICKY
        }
        running = this
        name = intent?.getStringExtra(EXTRA_NAME).orEmpty()
        started(goForeground(ID, sharing = false))
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Flick was swiped away: the call ends with it, so nothing may keep listening
        onStop?.invoke()
        stopSelf()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        if (running === this) running = null
        super.onDestroy()
    }

    private fun goForeground(id: Int, sharing: Boolean): Boolean {
        val types = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
        } else {
            0
        }
        return try {
            ServiceCompat.startForeground(this, id, notification(sharing), types)
            true
        } catch (e: RuntimeException) {
            Log.w(TAG, "Not allowed in the foreground: ${e.message}")
            if (!sharing) stopSelf()
            false
        }
    }

    /**
     * The WebRTC library shows a notification of its own, without a Stop button. Taking over its
     * number puts ours in its place; it can appear a moment after the sharing starts.
     */
    private fun showSharing(attempts: Int) {
        val manager = getSystemService(NotificationManager::class.java)
        val library = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // (Android may add a summary of its own to the same channel: that one isn't a service's)
            manager.activeNotifications.firstOrNull {
                it.notification.channelId == LIBRARY_CHANNEL && it.notification.flags and Notification.FLAG_FOREGROUND_SERVICE != 0
            }?.id
        } else {
            null
        }
        if (library != null && goForeground(library, sharing = true)) return
        manager.notify(ID, notification(sharing = true))
        if (library == null && attempts > 0) handler.postDelayed({ showSharing(attempts - 1) }, 300)
    }

    private fun notification(sharing: Boolean): Notification {
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(getString(if (sharing) R.string.screen_share_title else R.string.screen_share_call_title, name))
            .setContentText(getString(R.string.screen_share_text))
            .setContentIntent(open)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setOngoing(true)
            .setSilent(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        if (sharing) {
            val stop = PendingIntent.getService(
                this, 1, Intent(this, ScreenShareService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE,
            )
            builder.addAction(0, getString(R.string.screen_share_stop), stop)
        }
        return builder.build()
    }
}
