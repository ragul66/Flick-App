package com.Pocket

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray

/**
 * Removes chat notifications from the notification shade (JS: src/services/notificationTray.js),
 * and shows Flick's own alerts (e.g. "Chat backup paused") that open a flick:// link when tapped.
 *
 * The server tags every push of a chat with the same key ("chat_<id>", see the backend's
 * notifications.chat_thread_key), and Firebase shows it with that tag, so one chat has one
 * notification. When the chat is read (here or on Flick Web) its notification is removed by tag.
 */
class NotificationTrayModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "NotificationTray"

    companion object {
        // Problems that need the person (a chat backup that stopped…): not chats, not calls
        private const val ALERTS_CHANNEL = "flick_alerts"
    }

    private fun manager(): NotificationManager =
        reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    @ReactMethod
    fun clearChats(tags: ReadableArray, promise: Promise) {
        try {
            val wanted = (0 until tags.size()).mapNotNull { tags.getString(it) }.toSet()
            val nm = manager()
            var removed = 0
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                // Any notification shown under one of these tags, whatever its id
                for (sbn in nm.activeNotifications) {
                    if (sbn.tag != null && sbn.tag in wanted) {
                        nm.cancel(sbn.tag, sbn.id)
                        removed++
                    }
                }
            } else {
                for (tag in wanted) nm.cancel(tag, 0) // Firebase shows tagged pushes with id 0
            }
            promise.resolve(removed)
        } catch (e: Exception) {
            promise.reject("clear_failed", e)
        }
    }

    /**
     * Shows one alert under `tag` (a newer one with the same tag replaces it). Tapping it opens
     * the app with `url` (e.g. flick://chat-backup), which App.tsx turns into a screen. Resolves
     * false when the person has turned Flick's notifications off.
     */
    @ReactMethod
    fun showAlert(tag: String, title: String, body: String, url: String, promise: Promise) {
        try {
            val nm = manager()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(ALERTS_CHANNEL) == null) {
                nm.createNotificationChannel(
                    NotificationChannel(ALERTS_CHANNEL, "Chat backup", NotificationManager.IMPORTANCE_DEFAULT).apply {
                        description = "When your chat backup stops and needs you"
                    }
                )
            }
            if (!NotificationManagerCompat.from(reactContext).areNotificationsEnabled()) {
                promise.resolve(false)
                return
            }
            val open = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                setClass(reactContext, MainActivity::class.java)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            val tap = PendingIntent.getActivity(
                reactContext,
                tag.hashCode(),
                open,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val notification = NotificationCompat.Builder(reactContext, ALERTS_CHANNEL)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .build()
            nm.notify(tag, 1, notification)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("notify_failed", e)
        }
    }

    @ReactMethod
    fun clearAll(promise: Promise) {
        try {
            manager().cancelAll()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("clear_failed", e)
        }
    }
}
