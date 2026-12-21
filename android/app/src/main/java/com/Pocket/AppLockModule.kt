package com.Pocket

import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

/** App lock for the JavaScript side (src/services/appLock.js). The lock itself is AppLock.kt. */
class AppLockModule(private val reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    private val handler = Handler(Looper.getMainLooper())

    override fun getName() = "AppLock"

    override fun initialize() {
        super.initialize()
        AppLock.onChange = { locked ->
            if (reactContext.hasActiveReactInstance()) {
                reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("appLockChanged", locked)
            }
        }
    }

    override fun invalidate() {
        AppLock.onChange = null
        super.invalidate()
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun isLocked(): Boolean = AppLock.locked

    @ReactMethod
    fun getState(promise: Promise) {
        promise.resolve(Arguments.createMap().apply {
            putBoolean("on", AppLock.on)
            putDouble("afterMs", AppLock.afterMs.toDouble())
            putBoolean("phoneHasLock", AppLock.phoneHasLock)
        })
    }

    @ReactMethod
    fun set(on: Boolean, afterMs: Double, promise: Promise) {
        handler.post {
            AppLock.set(on, afterMs.toLong())
            promise.resolve(true)
        }
    }

    /** "ok", "cancelled" or "no_phone_lock". */
    @ReactMethod
    fun authenticate(title: String, promise: Promise) {
        handler.post { AppLock.authenticate(title) { promise.resolve(it.name.lowercase()) } }
    }

    @ReactMethod
    fun setCallOnScreen(open: Boolean) {
        handler.post { AppLock.setCallOnScreen(open) }
    }

    @ReactMethod
    fun takeTurnedOff(promise: Promise) = promise.resolve(AppLock.takeTurnedOff())

    /** The phone's settings page where a screen lock is set up. */
    @ReactMethod
    fun openPhoneSecurity(promise: Promise) {
        try {
            reactContext.startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            promise.resolve(true)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    // NativeEventEmitter needs these two
    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Double) {}
}
