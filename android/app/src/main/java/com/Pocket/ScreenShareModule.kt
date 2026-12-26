package com.Pocket

import android.content.pm.ActivityInfo
import android.media.projection.MediaProjection
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.oney.WebRTCModule.AbstractVideoCaptureController
import com.oney.WebRTCModule.GetUserMediaImpl
import com.oney.WebRTCModule.WebRTCModule
import com.oney.WebRTCModule.WebRTCModuleOptions
import org.webrtc.ScreenCapturerAndroid

/**
 * Screen sharing in a video call: what the WebRTC library doesn't do by itself. The library asks for
 * permission and films the screen; this adds the movie's sound (ScreenSound.kt), keeps the call going
 * behind the movie (ScreenShareService.kt), and films sideways when the movie is.
 * JavaScript side: src/services/screenShare.js.
 */
class ScreenShareModule(private val reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    private companion object {
        const val TAG = "ScreenShare"
        const val FPS = 30
        const val KEEP_RUNNING_TASK = "FlickScreenShare"
    }

    private class Share(val capturer: ScreenCapturerAndroid, val projection: MediaProjection, val maxSide: Int) {
        var sound: ScreenSound? = null
        var callback: MediaProjection.Callback? = null
        var size: Pair<Int, Int>? = null
    }

    private val main = Handler(Looper.getMainLooper())
    private val worker by lazy { Handler(HandlerThread(TAG).apply { start() }.looper) }
    private var share: Share? = null // main thread only
    private var taskId: Int? = null

    override fun getName() = "ScreenShare"

    override fun invalidate() {
        main.post { end() }
        super.invalidate()
    }

    /** First, while Flick is still on screen. Resolves false when Android won't let the call run behind another app. */
    @ReactMethod
    fun prepare(name: String, promise: Promise) {
        main.post {
            end()
            ScreenShareService.onStop = { share?.projection?.stop() }
            ScreenShareService.start(reactContext, name) { ok ->
                if (ok) keepJsRunning() else end()
                promise.resolve(ok)
            }
        }
    }

    /** The library is filming the screen as this track. Resolves true when the sound comes along. */
    @ReactMethod
    fun attach(trackId: String, withSound: Boolean, maxSide: Double, promise: Promise) {
        main.post {
            val capturer = capturerOf(trackId)
            val projection = capturer?.mediaProjection
            if (capturer == null || projection == null) {
                Log.w(TAG, "The shared screen wasn't found: no sound")
                promise.resolve(false)
                return@post
            }
            val now = Share(capturer, projection, maxSide.toInt())
            share = now
            followShape(now)
            if (withSound && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                now.sound = ScreenSound(projection).also { WebRTCModuleOptions.getInstance().screenAudioBytesProvider = it }
            }
            ScreenShareService.showSharing()
            promise.resolve(now.sound != null)
        }
    }

    /**
     * Mutes your voice only. (Muting the call's sound track, as in a normal call, would silence the
     * movie too: the two travel together. Here the microphone goes silent before they're mixed.)
     */
    @ReactMethod
    fun setMicMuted(muted: Boolean, promise: Promise) {
        try {
            webRtc()?.currentAudioDeviceModuleOrNil()?.setMicrophoneMute(muted)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("MUTE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stop(promise: Promise) {
        main.post {
            end()
            promise.resolve(true)
        }
    }

    /** The movie fills the phone held sideways, also when the phone's own auto-rotate is off. */
    @ReactMethod
    fun setSideways(on: Boolean) {
        main.post {
            reactContext.currentActivity?.requestedOrientation =
                if (on) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }

    private fun end() {
        val old = share
        share = null
        WebRTCModuleOptions.getInstance().screenAudioBytesProvider = null
        old?.sound?.stop()
        old?.callback?.let { old.projection.unregisterCallback(it) }
        ScreenShareService.onStop = null
        ScreenShareService.stop(reactContext)
        try {
            webRtc()?.currentAudioDeviceModuleOrNil()?.setMicrophoneMute(false)
        } catch (_: Exception) {}
        taskId?.let { HeadlessJsTaskContext.getInstance(reactContext).finishTask(it) }
        taskId = null
    }

    private fun webRtc() = reactContext.getNativeModule("WebRTCModule") as? WebRTCModule

    /** React Native stops all timers while the app isn't on screen; the call still needs them. */
    private fun keepJsRunning() {
        try {
            taskId = HeadlessJsTaskContext.getInstance(reactContext)
                .startTask(HeadlessJsTaskConfig(KEEP_RUNNING_TASK, Arguments.createMap(), 0, true))
        } catch (e: RuntimeException) {
            Log.w(TAG, "Timers stop while another app is in front: ${e.message}")
        }
    }

    /**
     * The library keeps what it films with to itself. Asking Android again for the same permission isn't
     * possible (it counts once), so this looks it up. If a new version of the library moves it, sharing
     * goes on without sound.
     */
    private fun capturerOf(trackId: String): ScreenCapturerAndroid? = try {
        val tracks = GetUserMediaImpl::class.java.getDeclaredField("tracks").apply { isAccessible = true }
            .get(webRtc()!!.userMediaImpl) as Map<*, *>
        val track = tracks[trackId]!!
        val controller = track.javaClass.getDeclaredField("videoCaptureController").apply { isAccessible = true }.get(track)
        (controller as AbstractVideoCaptureController).videoCapturer as? ScreenCapturerAndroid
    } catch (e: Exception) {
        Log.w(TAG, "Screen capturer not found", e)
        null
    }

    /** One app is shared: its window has its own shape, and it changes when the movie goes full screen. */
    private fun followShape(now: Share) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
        val callback = object : MediaProjection.Callback() {
            override fun onCapturedContentResize(width: Int, height: Int) {
                // The library also reacts to the phone being turned, to the size of the whole screen: go last
                main.removeCallbacksAndMessages(now)
                main.postAtTime({ if (share === now) film(now, width, height) }, now, SystemClock.uptimeMillis() + 300)
            }
        }
        now.callback = callback
        now.projection.registerCallback(callback, main)
    }

    private fun film(now: Share, width: Int, height: Int) {
        if (width <= 0 || height <= 0) return
        val scale = minOf(1f, now.maxSide.toFloat() / maxOf(width, height))
        val size = Pair((width * scale).toInt() and 1.inv(), (height * scale).toInt() and 1.inv())
        if (size == now.size) return
        now.size = size
        worker.post {
            try {
                now.capturer.changeCaptureFormat(size.first, size.second, FPS)
            } catch (e: Exception) {
                Log.w(TAG, "Couldn't change the shape: ${e.message}")
            }
        }
    }
}
