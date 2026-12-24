package com.Pocket

import android.app.ActivityManager
import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Process
import android.util.Log
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.CommonNotificationBuilder
import com.google.firebase.messaging.NotificationParams
import com.google.firebase.messaging.RemoteMessage
import io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService

/**
 * Shows a chat's notification in reading order, like WhatsApp.
 *
 * The server sends a chat's unread messages as one text, one line each, newest first
 * (backend notification_stack.py). Firebase shows that same text everywhere, but the two places
 * need different things: popping up or closed, only the first line is seen, so that has to be the
 * newest message; opened, the messages should read from top to bottom, oldest first:
 *
 *     closed:  Sadha (2 messages)        opened:  Sadha (2 messages)
 *              hello                              hi
 *                                                 hello
 *
 * Only a chat push with more than one line, arriving while Flick isn't on screen, is shown from
 * here. Everything else (one message, calls, silent pushes, Flick open) goes to Firebase as before.
 * The notification itself is still built by Firebase (channel, sound, icon, tag, what a tap opens),
 * so tapping it and removing it when the chat is read (NotificationTrayModule) work the same.
 */
class ChatMessagingService : ReactNativeFirebaseMessagingService() {

    companion object {
        private const val TAG = "ChatMessagingService"
        private const val THREAD_PREFIX = "chat_"
        // An opened notification has room for about this much; the oldest messages give way
        private const val MAX_ROWS = 10
        private const val CHARS_PER_ROW = 38
        // Tell Firebase "this push has a notification to show" (new and old name)
        private val SHOW_KEYS = listOf("gcm.n.e", "gcm.notification.e")

        /** The lines to show opened, oldest first, from the server's newest-first text. */
        fun readingOrder(newestFirst: List<String>): List<String> {
            var rows = 0
            val fitting = newestFirst.takeWhile { line ->
                rows += (line.length + CHARS_PER_ROW - 1) / CHARS_PER_ROW
                rows <= MAX_ROWS
            }
            return fitting.ifEmpty { newestFirst.take(1) }.reversed()
        }
    }

    // The chat push being handled: set around super.handleIntent, which calls onMessageReceived
    // before it returns (Firebase handles one push at a time)
    private var chatPush: Bundle? = null

    override fun handleIntent(intent: Intent) {
        val push = intent.extras
        if (push == null || !hasSeveralLines(push) || isFlickOnScreen()) {
            super.handleIntent(intent)
            return
        }
        // Without these keys Firebase does its usual checks (a push that came twice, delivery
        // reports) but leaves showing it to onMessageReceived
        val quiet = Intent(intent)
        SHOW_KEYS.forEach { quiet.removeExtra(it) }
        chatPush = Bundle(push)
        try {
            super.handleIntent(quiet)
        } finally {
            chatPush = null
        }
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        val push = chatPush
        if (push == null) super.onMessageReceived(remoteMessage) else show(push)
    }

    private fun hasSeveralLines(push: Bundle): Boolean =
        push.getString("thread").orEmpty().startsWith(THREAD_PREFIX) &&
            NotificationParams.isNotification(push) &&
            lines(NotificationParams(push)).size > 1

    private fun lines(params: NotificationParams): List<String> =
        params.getString("gcm.n.body").orEmpty().split("\n").filter { it.isNotBlank() }

    private fun show(push: Bundle) {
        val params = NotificationParams(push)
        val metadata = packageManager.getApplicationInfo(packageName, PackageManager.GET_META_DATA).metaData ?: Bundle.EMPTY
        val channel = CommonNotificationBuilder.getOrCreateChannel(this, params.notificationChannelId, metadata)
        val info = CommonNotificationBuilder.createNotificationInfo(this, this, params, channel, metadata)
        try {
            val newestFirst = lines(params)
            info.notificationBuilder
                .setContentText(newestFirst.first())
                .setStyle(NotificationCompat.BigTextStyle().bigText(readingOrder(newestFirst).joinToString("\n")))
        } catch (e: Exception) {
            Log.w(TAG, "Shown in the server's order", e) // a message is never lost over its order
        }
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(info.tag, info.id, info.notificationBuilder.build())
    }

    /** Firebase's own rule for not showing a notification: Flick is on screen and the phone unlocked. */
    private fun isFlickOnScreen(): Boolean {
        val keyguard = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
        if (keyguard.isKeyguardLocked) return false
        val activities = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        return activities.runningAppProcesses.orEmpty().any {
            it.pid == Process.myPid() && it.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
        }
    }
}
