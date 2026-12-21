package com.Pocket

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Application
import android.app.Dialog
import android.app.KeyguardManager
import android.content.Context
import android.content.SharedPreferences
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity

/**
 * App lock: Flick opens only with the phone's own lock (fingerprint, face, or the phone's PIN,
 * pattern or password). Android does the checking; Flick only hears "yes" or "no" and never sees
 * the fingerprint or the PIN. Settings and rules: src/services/appLock.js, src/screens/AppLockScreen.js.
 *
 * - Locked when Flick starts, and when it comes back after more than the chosen time.
 * - The lock screen is a window of its own above everything, also above the app's pop-ups. It goes
 *   up when Flick leaves the screen, so the chats don't flash when it comes back; if it isn't time
 *   to lock yet, it goes away again at once. The recent-apps list doesn't show the chats either.
 * - A call can be answered without unlocking: the lock screen steps aside while the call screen is
 *   open (setCallOnScreen) and is back when the call ends.
 * - The phone's own lock was removed: nothing left to check with, so App lock turns itself off and
 *   the app says so (turnedOff).
 *
 * Everything here runs on the main thread, except reading `locked`.
 */
@SuppressLint("StaticFieldLeak") // the activity is let go in onActivityDestroyed
object AppLock : Application.ActivityLifecycleCallbacks {
    enum class Result { OK, CANCELLED, NO_PHONE_LOCK }

    private const val PREFS = "flick_app_lock"
    private const val DEFAULT_AFTER_MS = 60_000L
    // The call screen is on its way in: give it this long to be drawn before the lock screen goes
    private const val CALL_SCREEN_MS = 450L

    private val handler = Handler(Looper.getMainLooper())
    private lateinit var app: Application
    private lateinit var prefs: SharedPreferences

    private var activity: FragmentActivity? = null
    private var screen: LockScreen? = null
    private var prompt: BiometricPrompt? = null
    private var authenticating = false
    private var asked = false // the phone's prompt comes up by itself once each time Flick is opened
    private var firstOpen = true // since Android started this process
    private var leftAt = 0L // when Flick left the screen (time since the phone started, also counts sleep); 0 = it hasn't
    private var callOnScreen = false

    @Volatile var locked = false
        private set

    /** Tells the app (AppLockModule) that Flick was locked or unlocked. */
    var onChange: ((Boolean) -> Unit)? = null

    val on: Boolean get() = prefs.getBoolean("on", false)
    val afterMs: Long get() = prefs.getLong("after_ms", DEFAULT_AFTER_MS)
    val phoneHasLock: Boolean get() = app.getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true

    fun start(application: Application) {
        app = application
        prefs = application.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        application.registerActivityLifecycleCallbacks(this)
    }

    fun set(turnOn: Boolean, afterMs: Long) {
        prefs.edit().putBoolean("on", turnOn).putLong("after_ms", maxOf(0L, afterMs)).remove("turned_off").apply()
        if (!turnOn) unlock()
        activity?.let { hideFromRecents(it) }
    }

    /** App lock turned itself off because the phone has no lock any more? Asked once. */
    fun takeTurnedOff(): Boolean {
        val turnedOff = prefs.getBoolean("turned_off", false)
        if (turnedOff) prefs.edit().remove("turned_off").apply()
        return turnedOff
    }

    /** The call screen opened or closed. */
    fun setCallOnScreen(open: Boolean) {
        if (callOnScreen == open) return
        callOnScreen = open
        handler.removeCallbacks(stepAside)
        if (!locked) return
        if (open) {
            handler.postDelayed(stepAside, CALL_SCREEN_MS)
        } else {
            activity?.let { show(it) }
            ask()
        }
    }

    private val stepAside = Runnable {
        if (!callOnScreen) return@Runnable
        prompt?.cancelAuthentication()
        hide()
    }

    /** Asks for the fingerprint, face or phone PIN. `done` is called once, on the main thread. */
    fun authenticate(title: String, done: (Result) -> Unit) {
        val host = activity
        if (!phoneHasLock) return done(Result.NO_PHONE_LOCK)
        if (host == null || authenticating || host.supportFragmentManager.isStateSaved) return done(Result.CANCELLED)
        authenticating = true
        var finished = false
        val finish = { result: Result ->
            if (!finished) {
                finished = true
                authenticating = false
                prompt = null
                done(result)
            }
        }
        try {
            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setAllowedAuthenticators(BIOMETRIC_WEAK or DEVICE_CREDENTIAL)
                .setConfirmationRequired(false) // a face that was recognised is enough, no extra tap
                .build()
            prompt = BiometricPrompt(host, ContextCompat.getMainExecutor(host), object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = finish(Result.OK)

                // Cancelled, too many tries, … (one finger that isn't recognised isn't an error: they can try again)
                override fun onAuthenticationError(code: Int, message: CharSequence) {
                    Log.i("AppLock", "Not unlocked: $code $message")
                    finish(if (phoneHasLock) Result.CANCELLED else Result.NO_PHONE_LOCK)
                }
            }).also { it.authenticate(info) }
        } catch (e: Exception) {
            Log.w("AppLock", "The phone's prompt couldn't open", e)
            finish(Result.CANCELLED)
        }
    }

    /** Asks to unlock Flick. */
    private fun ask() {
        asked = true
        authenticate("Unlock Flick") { result ->
            when (result) {
                Result.OK -> unlock()
                Result.NO_PHONE_LOCK -> turnOffByItself()
                // Stays locked, with the button to try again. A pop-up may have opened meanwhile: back above it
                Result.CANCELLED -> screen?.toFront()
            }
        }
    }

    private fun lock() {
        if (locked || !on) return
        if (!phoneHasLock) return turnOffByItself()
        locked = true
        onChange?.invoke(true)
    }

    private fun unlock() {
        val was = locked
        locked = false
        hide()
        if (was) onChange?.invoke(false)
    }

    private fun turnOffByItself() {
        prefs.edit().putBoolean("on", false).putBoolean("turned_off", true).apply()
        unlock()
        activity?.let { hideFromRecents(it) }
    }

    private fun show(host: FragmentActivity) {
        if (screen?.host !== host) hide()
        val current = screen ?: LockScreen(host).also { screen = it }
        current.bind(locked)
        if (!current.isShowing) current.show()
    }

    private fun hide() {
        try {
            screen?.dismiss()
        } catch (_: Exception) {} // its activity is already gone
        screen = null
    }

    /** The recent-apps list shows a plain page instead of the chats. */
    private fun hideFromRecents(host: Activity) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) host.setRecentsScreenshotEnabled(!on)
    }

    /** Opened by tapping the notification of an incoming call: the call screen opens in a moment. */
    private fun openedForCall(host: Activity) = host.intent?.getStringExtra("type") == "incoming_call"

    // --- Flick comes to the screen and leaves it ---

    override fun onActivityCreated(host: Activity, state: Bundle?) {
        if (host !is MainActivity) return
        activity = host
        hideFromRecents(host)
        if (firstOpen) lock()
        firstOpen = false
    }

    override fun onActivityStarted(host: Activity) {
        if (host !is MainActivity) return
        // Back from the phone's own PIN screen (older Android shows it as another app): not a return
        if (!authenticating && leftAt != 0L && SystemClock.elapsedRealtime() - leftAt >= afterMs) lock()
        leftAt = 0L
        if (locked && !callOnScreen) show(host) else hide()
    }

    override fun onActivityResumed(host: Activity) {
        if (host !is MainActivity) return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) host.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        if (!locked || callOnScreen) return
        show(host)
        if (!asked && !openedForCall(host)) ask()
    }

    override fun onActivityPaused(host: Activity) {
        if (host !is MainActivity) return
        // Before Android 13 only this keeps the chats out of the recent-apps list. Only while leaving,
        // so screenshots still work while Flick is open
        if (on && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) host.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    override fun onActivityStopped(host: Activity) {
        if (host !is MainActivity || host.isChangingConfigurations) return
        leftAt = SystemClock.elapsedRealtime()
        asked = false
        if (on && !callOnScreen && !host.isFinishing) show(host)
    }

    override fun onActivityDestroyed(host: Activity) {
        if (host !== activity) return
        hide()
        activity = null
    }

    override fun onActivitySaveInstanceState(host: Activity, state: Bundle) {}

    /**
     * The lock screen: Flick's heart on rose, like the launch screen, and a button to unlock. While
     * Flick is leaving the screen but not locked, only the heart.
     */
    private class LockScreen(val host: FragmentActivity) : Dialog(host, R.style.FlickLockScreen) {
        private val words = LinearLayout(host)

        init {
            setCancelable(false)
            setContentView(content())
            window?.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT)
            // Back leaves Flick, it doesn't open it (from Android 13 on: see onStart)
            setOnKeyListener { _, key, event ->
                if (key == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP) host.moveTaskToBack(true)
                key == KeyEvent.KEYCODE_BACK
            }
        }

        // Newer Android tells about Back this way, not with a key
        private val onBack: Any? =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) OnBackInvokedCallback { host.moveTaskToBack(true) } else null

        override fun onStart() {
            super.onStart()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, onBack as OnBackInvokedCallback)
            }
        }

        override fun onStop() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                onBackInvokedDispatcher.unregisterOnBackInvokedCallback(onBack as OnBackInvokedCallback)
            }
            super.onStop()
        }

        fun bind(locked: Boolean) {
            words.visibility = if (locked) View.VISIBLE else View.INVISIBLE
        }

        /** Windows of one app lie in the order they were opened: open this one again. */
        fun toFront() {
            if (!isShowing || host.isFinishing || host.isDestroyed) return
            dismiss()
            show()
        }

        override fun onWindowFocusChanged(hasFocus: Boolean) {
            super.onWindowFocusChanged(hasFocus)
            // Something opened above the lock screen (e.g. the preview of a photo that was just chosen)
            if (!hasFocus && locked && !authenticating && screen === this) {
                handler.post { if (locked && !authenticating && screen === this) toFront() }
            }
        }

        private fun content(): View {
            fun dp(n: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, n.toFloat(), host.resources.displayMetrics).toInt()
            fun font(name: String) = try {
                Typeface.createFromAsset(host.assets, "fonts/$name.ttf")
            } catch (_: Exception) {
                Typeface.DEFAULT_BOLD
            }
            val rose = ContextCompat.getColor(host, R.color.splash_rose)
            val white = ContextCompat.getColor(host, android.R.color.white)
            fun text(value: String, sp: Float, family: String) = TextView(host).apply {
                text = value
                setTextColor(white)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
                typeface = font(family)
                gravity = Gravity.CENTER
            }

            words.apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                addView(text("Flick is locked", 22f, "Nunito-Bold"))
                addView(text("Use your fingerprint, face or phone PIN", 15f, "Nunito-Regular").apply { setPadding(0, dp(8), 0, dp(32)) })
                addView(text("Unlock", 16f, "Nunito-ExtraBold").apply {
                    setTextColor(rose)
                    background = GradientDrawable().apply {
                        cornerRadius = dp(28).toFloat()
                        setColor(white)
                    }
                    minWidth = dp(200)
                    minHeight = dp(52)
                    setPadding(dp(24), dp(12), dp(24), dp(12))
                    isClickable = true
                    isFocusable = true
                    accessibilityDelegate = object : View.AccessibilityDelegate() {
                        override fun onInitializeAccessibilityNodeInfo(view: View, info: android.view.accessibility.AccessibilityNodeInfo) {
                            super.onInitializeAccessibilityNodeInfo(view, info)
                            info.className = "android.widget.Button"
                        }
                    }
                    setOnClickListener { ask() }
                }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
            }

            return LinearLayout(host).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                setBackgroundColor(rose)
                setPadding(dp(24), dp(24), dp(24), dp(24))
                addView(ImageView(host).apply {
                    setImageResource(R.drawable.flick_launch_mark)
                    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
                }, LinearLayout.LayoutParams(dp(96), dp(96)).apply { bottomMargin = dp(24) })
                addView(words)
            }
        }
    }
}
