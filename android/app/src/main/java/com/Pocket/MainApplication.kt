package com.Pocket

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.oney.WebRTCModule.WebRTCModuleOptions

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here:
          add(AudioPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    createNotificationChannels()
    AppLock.start(this)
    // Screen sharing: the library films the screen only from a service of its own (ScreenShareModule.kt)
    WebRTCModuleOptions.getInstance().enableMediaProjectionService = true
    CallVideoFormats.use()
    loadReactNative(this)
  }

  private fun createNotificationChannels() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val notificationManager = getSystemService(NotificationManager::class.java)

      // 1. Messages Notification Channel
      val messagesChannel = NotificationChannel(
        "pocket_messages",
        "Pocket Messages",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Notifications for new messages and chat updates"
        enableLights(true)
        enableVibration(true)
        setShowBadge(true)
      }

      // 2. Voice Calls Notification Channel
      val callsChannel = NotificationChannel(
        "pocket_calls",
        "Pocket Voice Calls",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Notifications for incoming real-time voice calls"
        enableLights(true)
        enableVibration(true)
        setShowBadge(true)
        lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
      }

      notificationManager?.createNotificationChannel(messagesChannel)
      notificationManager?.createNotificationChannel(callsChannel)
    }
  }
}

