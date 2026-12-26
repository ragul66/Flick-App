/**
 * Screen sharing in a video call, the phone's side of it: what this phone can share, the movie's
 * sound, and keeping the call going behind the movie (android ScreenShareModule.kt). The call itself
 * is callEngine.js. Sharing from an iPhone comes later; watching works on every phone.
 */

import { AppRegistry, Dimensions, NativeModules, PixelRatio, Platform } from 'react-native';

const { ScreenShare } = NativeModules;

// Filmed with at most this many pixels on the long side: sharp on a phone, and light enough to stay smooth
const MAX_SIDE = 1280;

// Runs (and does nothing) while the screen is shared: React Native stops the app's timers when
// another app is in front, unless a task like this one is going
AppRegistry.registerHeadlessTask('FlickScreenShare', () => () => new Promise(() => {}));

const isAndroid = Platform.OS === 'android' && !!ScreenShare;

export const screenShare = {
  /** This phone can share its screen. */
  supported: isAndroid,
  /** Android 10 and newer let a call take the movie's sound along. */
  soundSupported: isAndroid && Platform.Version >= 29,
  /** Android 14 and newer can share one app instead of everything on the screen. */
  oneAppSupported: isAndroid && Platform.Version >= 34,
  /** The shared movie can be turned sideways with a button. */
  sidewaysSupported: isAndroid,

  /** First step, while Flick is still open. False: this phone won't keep the call going behind another app. */
  async prepare(name) {
    return !!(await ScreenShare?.prepare(name));
  },

  /** What to ask the phone for: its own pop-up then asks the person to confirm, every time. */
  constraints({ wholeScreen }) {
    const { width, height } = Dimensions.get('screen');
    const longSide = PixelRatio.getPixelSizeForLayoutSize(Math.max(width, height));
    return {
      android: { resolutionScale: Math.min(1, MAX_SIDE / longSide), createConfigForDefaultDisplay: !!wholeScreen },
    };
  },

  /** The phone is filming its screen as `trackId`. True when the movie's sound is part of the call now. */
  async attach(trackId, withSound) {
    return !!(await ScreenShare?.attach(trackId, !!withSound, MAX_SIDE));
  },

  /** Your voice off or on, without touching the movie's sound. False: it couldn't be done. */
  async setMicMuted(muted) {
    try {
      return !!(await ScreenShare?.setMicMuted(!!muted));
    } catch (e) {
      console.warn('[ScreenShare] mute failed:', e?.message);
      return false;
    }
  },

  async stop() {
    try {
      await ScreenShare?.stop();
    } catch (e) {
      console.warn('[ScreenShare] stop failed:', e?.message);
    }
  },

  setSideways(on) {
    ScreenShare?.setSideways(!!on);
  },
};
