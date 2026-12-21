/**
 * Love signals and love reactions, shared by the whole app.
 *
 *   loveSignals.burst('sent', { signal: 'hug' })              I sent one: its animation, no sound
 *   loveSignals.burst('received', { signal: 'kiss', name })   theirs: animation, card, soft
 *                                                             vibration and the love sound
 *   loveSignals.burst('reaction', { particles: ['💋', …] })   they reacted ❤️ 😘 🥰… to my message:
 *                                                             floating hearts, vibration and sound
 *
 * Signals are defined in screens/chat/chatHelpers.js (LOVE_SIGNALS). The overlay that draws them
 * (components/LoveBurst.js) is mounted once at the app root, so they show on any screen.
 */

import { Platform, Vibration } from 'react-native';
import { getPreferences } from '../theme/ThemeProvider';
import { playLoveSound } from './loveSound';

const listeners = new Set();
// Many arriving at once (several sent while offline) give one burst, not a storm
const BURST_GAP_MS = 2500;
let lastBurstAt = 0;

export const loveSignals = {
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  burst(kind = 'sent', { name = null, signal = 'thinking', particles = null, quiet = false } = {}) {
    const now = Date.now();
    if (now - lastBurstAt < BURST_GAP_MS) return false;
    lastBurstAt = now;
    listeners.forEach((fn) => {
      try {
        fn({ kind, name, signal, particles, at: now });
      } catch (e) {
        console.warn('[loveSignals] listener error:', e);
      }
    });
    // `quiet`: from a chat I muted, so it shows but makes no sound
    if (!quiet && (kind === 'received' || kind === 'reaction')) {
      heartbeatVibration();
      playLoveSound();
    }
    return true;
  },

  /** Test helper: forget the last burst time. */
  _reset() {
    lastBurstAt = 0;
  },
};

/** A soft "ba-dum" (Android); iOS only has one fixed vibration. Off when Vibrate is off in Settings. */
export function heartbeatVibration() {
  if (getPreferences()?.vibrate === false) return;
  try {
    if (Platform.OS === 'android') Vibration.vibrate([0, 35, 110, 55]);
    else Vibration.vibrate();
  } catch (_) {}
}
