/**
 * App-wide user preferences (Settings screen) and the light / dark colour themes.
 *
 * Components:  const { theme, prefs, updatePref } = usePreferences();
 *              const theme = useTheme();
 * Non-React code (services, socket handlers): getPreferences()
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { BRAND, DARK, LIGHT, scaledType } from './theme';

const PREFS_KEY = '@flick_settings_v1';

export const DEFAULT_PREFS = {
  appearance: 'light', // 'light' | 'dark' | 'system'
  textSize: 'medium', // 'small' | 'medium' | 'large'
  enterToSend: false,
  autoDownload: true,
  readReceipts: true,
  lastSeen: 'everyone', // 'everyone' | 'nobody'
  msgNotifications: true,
  sound: true,
  vibrate: true,
  preview: true,
  letterTicks: true, // love letters instead of ticks (and "writing you a letter…" while they type)
  loveSounds: true, // soft heartbeat chime for love signals and love reactions (Android)
};

const FONT_SCALE = { small: 0.9, medium: 1, large: 1.15 };

// Colours and the other tokens live in theme.ts; re-exported here for existing imports
export { BRAND, LIGHT, DARK } from './theme';

const parseHex = (hex) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const toHex = (rgb) => `#${rgb.map((c) => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, amount) => a.map((c, i) => c + (b[i] - c) * amount);

/**
 * Readable text colour for anything drawn on `hex` (avatar colours, category tiles): near-black on
 * light colours such as gold or yellow, white on everything else.
 */
export function onColor(hex, dark = '#16171B', light = '#FFFFFF') {
  const rgb = parseHex(hex);
  if (!rgb) return light;
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  // Only really light colours (gold, yellow, pastels) get dark text; blues, greens, pinks keep white
  return luminance > 0.4 ? dark : light;
}

/**
 * Soft avatar: a light wash of the person's colour with initials in a deep shade of it (light
 * mode), or a deep wash with bright initials (dark mode). Calmer next to Flick rose than solid
 * circles, and every colour stays recognisable.
 */
export function avatarTint(hex, dark = false) {
  const rgb = parseHex(hex) || parseHex(BRAND);
  const white = [255, 255, 255];
  const black = [0, 0, 0];
  const base = dark ? [17, 26, 44] : white;
  return {
    bg: toHex(mix(base, rgb, dark ? 0.24 : 0.15)),
    fg: toHex(dark ? mix(rgb, white, 0.58) : mix(rgb, black, 0.52)),
  };
}

/* ------------------------- module-level store ------------------------- */

let currentPrefs = { ...DEFAULT_PREFS };
const prefListeners = new Set();

/** Latest preferences, for code outside React (socket, notifications). */
export const getPreferences = () => currentPrefs;

const migrate = (saved) => {
  const next = { ...DEFAULT_PREFS, ...saved };
  // v1 stored a boolean darkMode switch
  if (saved && saved.appearance === undefined && typeof saved.darkMode === 'boolean') {
    next.appearance = saved.darkMode ? 'dark' : 'light';
  }
  delete next.darkMode;
  if (next.lastSeen === 'contacts') next.lastSeen = 'everyone';
  return next;
};

const setStore = (next) => {
  currentPrefs = next;
  prefListeners.forEach((l) => {
    try {
      l(next);
    } catch (_) {}
  });
  AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch((e) =>
    console.warn('Could not save settings:', e?.message)
  );
};

/* ------------------------------ context ------------------------------ */

const PreferencesContext = createContext(null);

export function PreferencesProvider({ children }) {
  const [prefs, setPrefs] = useState(currentPrefs);
  // False until saved settings are read, so the first frame already uses the right theme
  const [ready, setReady] = useState(false);
  const [systemScheme, setSystemScheme] = useState(Appearance.getColorScheme());

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(PREFS_KEY)
      .then((raw) => {
        if (!alive || !raw) return;
        const loaded = migrate(JSON.parse(raw));
        currentPrefs = loaded;
        setPrefs(loaded);
      })
      .catch((e) => console.warn('Could not load settings:', e?.message))
      .finally(() => {
        if (alive) setReady(true);
      });

    prefListeners.add(setPrefs);
    const sub = Appearance.addChangeListener(({ colorScheme }) => setSystemScheme(colorScheme));
    return () => {
      alive = false;
      prefListeners.delete(setPrefs);
      sub.remove();
    };
  }, []);

  const updatePref = useCallback((key, value) => setStore({ ...currentPrefs, [key]: value }), []);
  const resetPrefs = useCallback(() => setStore({ ...DEFAULT_PREFS }), []);

  const isDark = prefs.appearance === 'dark' || (prefs.appearance === 'system' && systemScheme === 'dark');

  const theme = useMemo(() => {
    const scale = FONT_SCALE[prefs.textSize] || 1;
    // Scaled font size for user-facing text that should follow "Text size"
    const fs = (size) => Math.round(size * scale * 10) / 10;
    return {
      ...(isDark ? DARK : LIGHT),
      scale,
      fs,
      // The type scale (theme.ts TYPE) at the user's text size: messages, names, previews
      type: scaledType(fs),
    };
  }, [isDark, prefs.textSize]);

  const value = useMemo(
    () => ({ prefs, theme, isDark, ready, updatePref, resetPrefs }),
    [prefs, theme, isDark, ready, updatePref, resetPrefs]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

const FALLBACK = {
  prefs: DEFAULT_PREFS,
  theme: { ...LIGHT, scale: 1, fs: (s) => s, type: scaledType((s) => s) },
  isDark: false,
  ready: true,
  updatePref: () => {},
  resetPrefs: () => {},
};

export function usePreferences() {
  return useContext(PreferencesContext) || FALLBACK;
}

export function useTheme() {
  return usePreferences().theme;
}

/**
 * Builds a StyleSheet from the current theme, rebuilt only when the theme changes.
 *   const makeStyles = (t) => StyleSheet.create({ root: { backgroundColor: t.surface } });
 *   const styles = useThemedStyles(makeStyles);
 */
export function useThemedStyles(factory) {
  const theme = useTheme();
  return useMemo(() => factory(theme), [factory, theme]);
}
