/**
 * App lock: Flick opens only with the phone's own lock (fingerprint, face, or the phone's PIN,
 * pattern or password). There is no separate Flick password: the phone does the checking and only
 * says yes or no.
 *
 * The lock itself is native (AppLock.kt on Android, AppLock.swift on iPhone), so it's there before
 * any of the app is drawn. This is what the screens use: the settings, and `isLocked()`, so nothing
 * counts as read while it is behind the lock screen. The settings stay on this phone, and go when
 * someone logs out.
 */
import { useCallback, useEffect, useState } from 'react';
import { AppState, NativeEventEmitter, NativeModules } from 'react-native';

import { appAlert } from './dialog';

/** When Flick locks after it leaves the screen. It always locks when it's closed completely. */
export const LOCK_AFTER = [
  { ms: 0, label: 'As soon as I leave Flick', short: 'as soon as I leave', hint: 'Also when you come back from taking a photo' },
  { ms: 60 * 1000, label: 'After 1 minute', short: 'after 1 minute' },
  { ms: 30 * 60 * 1000, label: 'After 30 minutes', short: 'after 30 minutes' },
];
const DEFAULT_AFTER_MS = 60 * 1000;

const native = () => NativeModules.AppLock || null;

const listeners = new Set();
const changed = () => listeners.forEach((fn) => fn());

export const appLock = {
  /** False in a build from before App lock existed (the app has to be updated). */
  isAvailable: () => !!native(),

  /** Is the lock screen up right now (or hidden only for a call)? */
  isLocked() {
    try {
      return native()?.isLocked() === true;
    } catch (_) {
      return false;
    }
  },

  /** { on, afterMs, phoneHasLock } */
  async getState() {
    try {
      const state = await native()?.getState();
      if (state) return { on: !!state.on, afterMs: Number(state.afterMs), phoneHasLock: !!state.phoneHasLock };
    } catch (_) {
      // as if it were off
    }
    return { on: false, afterMs: DEFAULT_AFTER_MS, phoneHasLock: false };
  },

  /**
   * Turns App lock on or off, once the phone has checked that it's really its owner.
   * Resolves 'ok', 'cancelled' or 'no_phone_lock' (the phone has no screen lock to use).
   */
  async setOn(on) {
    const module = native();
    if (!module) return 'cancelled';
    try {
      const { afterMs } = await this.getState();
      const answer = await module.authenticate(on ? 'Turn on App lock' : 'Turn off App lock');
      if (answer === 'ok') await module.set(on, afterMs);
      return answer;
    } catch (_) {
      return 'cancelled';
    } finally {
      changed();
    }
  },

  async setAfter(afterMs) {
    const { on } = await this.getState();
    await native()?.set(on, afterMs);
    changed();
  },

  /** The phone's settings page where a screen lock is set up. Resolves false if it can't be opened. */
  openPhoneSecurity: () => native()?.openPhoneSecurity?.().catch(() => false) ?? Promise.resolve(false),

  /** A call can be answered without unlocking: the lock screen steps aside while the call is on screen. */
  setCallOnScreen(open) {
    native()?.setCallOnScreen(!!open);
  },

  /** Calls `fn(locked)` when Flick was locked or unlocked. Returns an unsubscribe function. */
  onChange(fn) {
    const module = native();
    if (!module) return () => {};
    const sub = new NativeEventEmitter(module).addListener('appLockChanged', (locked) => fn(!!locked));
    return () => sub.remove();
  },

  /** The phone's lock was removed, so App lock had to turn itself off: say so, once. */
  async tellIfTurnedOff() {
    try {
      if (!(await native()?.takeTurnedOff())) return;
    } catch (_) {
      return;
    }
    changed();
    appAlert(
      'App lock is off',
      'Your phone has no screen lock any more, so Flick can’t use it. Set one up in your phone’s settings, then turn App lock on again.'
    );
  },

  /** Logged out: the next person on this phone decides for themselves. */
  reset() {
    native()?.set(false, DEFAULT_AFTER_MS)?.catch?.(() => {});
    changed();
  },
};

/** For screens: { state, reload }. `state` is null until it's known; read again when Flick comes back. */
export function useAppLock() {
  const [state, setState] = useState(null);
  const reload = useCallback(async () => setState(await appLock.getState()), []);
  useEffect(() => {
    reload();
    listeners.add(reload);
    const sub = AppState.addEventListener('change', (next) => next === 'active' && reload());
    return () => {
      listeners.delete(reload);
      sub.remove();
    };
  }, [reload]);
  return { state, reload };
}

/** One line for the settings list: "Off", "On · locks after 1 minute". */
export function appLockLabel(state) {
  if (!state?.on) return 'Off';
  const after = LOCK_AFTER.find((o) => o.ms === state.afterMs);
  return after ? `On · locks ${after.short}` : 'On';
}
