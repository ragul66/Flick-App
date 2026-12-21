package com.Pocket

import android.content.Intent
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.swmansion.rnscreens.fragment.restoration.RNScreensFragmentFactory

class MainActivity : ReactActivity() {

  /**
   * Android closed Flick in the background and it's opened again: Android tries to bring back the old
   * screens, which react-native-screens can't do (it crashed here). This factory drops them, and
   * React draws the screens again. Has to be set before super.onCreate.
   */
  override fun onCreate(savedInstanceState: Bundle?) {
    supportFragmentManager.fragmentFactory = RNScreensFragmentFactory()
    super.onCreate(savedInstanceState)
    // Android also hands back the intent Flick was first opened with. If that was a shared picture,
    // it was already offered; a new share comes in through onNewIntent.
    if (savedInstanceState != null && intent?.action in listOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE)) {
      intent.action = ShareIntentModule.HANDLED
    }
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "Pocket"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  /**
   * Flick is already open and a picture is shared to it from another app: keep the new intent, so
   * ShareIntentModule reads the pictures when the app comes back to the front.
   */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
  }
}
