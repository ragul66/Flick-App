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

/** Flick rose (Flick for lovers). */
export const BRAND = '#E11D48';

/*
 * Token guide (Flick for lovers: "Blush" light theme, "Midnight love" dark theme)
 *   brand / brandText      rose fills (FAB, send button, badges) and the ink drawn on them
 *   brandSoft / brandPale  blush-tinted chips and tiles
 *   brandStrong            rose used as text or an icon on a plain background (readable)
 *   hero*                  the Chats home header: soft blush with a rose glow (light mode)
 *   header*                every other screen's top bar: white (light) / deep plum (dark)
 *   headerGlow*            the soft light spots drawn on the hero header (see GlassBackdrop)
 *   glass / glassStrong    soft panels on the header (search bar, round buttons), and their edge
 *   ink / inkText          the strongest fill (rarely used), and the text on it
 *   selected*              a chosen chip / segment: rose with white text
 *   inverse*               a small contrasting pill (toasts) and the chat vault
 *   tabBar*                the floating tab bar: white with a blush pill for the open tab
 */

/* Light ("Blush"): blush backgrounds, white cards and headers, rose accents, plum text. */
export const LIGHT = {
  dark: false,
  brand: BRAND,
  brandText: '#FFFFFF',
  brandSoft: '#FFE4EA',
  brandPale: '#FFF1F4',
  brandStrong: '#BE123C',

  hero: '#FFE4EA',
  heroText: '#2D1B2E',
  heroMuted: '#6E5468',
  heroField: 'rgba(255,255,255,0.75)',
  heroBorder: 'rgba(255,255,255,0.95)',
  heroGlowA: '#FFFFFF', // soft light, top left
  heroGlowB: '#FDA4AF', // rose glow, right
  heroBar: 'dark-content',

  header: '#FFFFFF',
  headerText: '#2D1B2E',
  headerMuted: '#6E5468',
  headerField: '#FFF1F4',
  headerBorder: '#F7DCE3',
  headerGlowA: '#FDA4AF',
  headerGlowB: '#E11D48',

  glass: 'rgba(225,29,72,0.07)',
  glassStrong: 'rgba(225,29,72,0.12)',
  glassBorder: 'rgba(225,29,72,0.14)',

  canvas: '#FFF5F7', // grouped screen background (Settings-style)
  surface: '#FFFFFF', // cards, rows, plain screen backgrounds
  surfaceAlt: '#FFF0F3', // inputs, chips, soft fills on a surface
  elevated: '#FFFFFF', // sheets, modals, menus
  border: '#F4D6DE',
  divider: '#FBE8ED',

  text: '#2D1B2E',
  textSecondary: '#4A3348',
  muted: '#6E5468',
  placeholder: '#9C8296',

  ink: '#2D1B2E',
  inkText: '#FFFFFF',
  selected: BRAND,
  selectedText: '#FFFFFF',
  inverseSurface: '#2D1B2E',
  inverseField: '#3E2A3F',
  inverseText: '#FFFFFF',
  inverseMuted: '#C9B3C4',

  tabBar: 'rgba(255,255,255,0.94)',
  tabBarBorder: 'rgba(255,255,255,0.96)',
  tabInactive: '#7D6478',

  bubbleMe: '#FFD6E0',
  bubbleMeText: '#2D1B2E',
  bubbleThem: '#FFFFFF',
  bubbleThemText: '#2D1B2E',
  chatBg: '#FFF5F7', // default ("Classic") chat wallpaper

  danger: '#D92D20',
  dangerSoft: '#FEF0EE',
  success: '#10B981',
  successSoft: '#E8FAF3',
  info: '#3B82F6',
  infoSoft: '#EEF4FF',
  online: '#22C55E',

  track: '#EBD5DD',
  overlay: 'rgba(45,27,46,0.45)',
  shadow: '#7A1030',
  statusBar: 'dark-content', // over the white headers
};

/* Dark ("Midnight love"): deep plum-navy with soft rose; rose marks what's selected. */
export const DARK = {
  dark: true,
  brand: '#FB7185',
  brandText: '#2A0B1A',
  brandSoft: '#4A1D3A',
  brandPale: '#2A1A3A',
  brandStrong: '#FDA4AF',

  hero: '#1F1638',
  heroText: '#F7EAF2',
  heroMuted: '#B9A6C9',
  heroField: 'rgba(255,255,255,0.07)',
  heroBorder: 'rgba(255,255,255,0.1)',
  heroGlowA: '#FB7185',
  heroGlowB: '#7C5CFF',
  heroBar: 'light-content',

  header: '#1F1638',
  headerText: '#F7EAF2',
  headerMuted: '#B9A6C9',
  headerField: 'rgba(255,255,255,0.07)',
  headerBorder: 'rgba(255,255,255,0.1)',
  headerGlowA: '#FB7185',
  headerGlowB: '#7C5CFF',

  glass: 'rgba(255,255,255,0.06)',
  glassStrong: 'rgba(36,26,64,0.9)',
  glassBorder: 'rgba(255,255,255,0.1)',

  canvas: '#160F2B',
  surface: '#1F1638',
  surfaceAlt: '#2A1F4D',
  elevated: '#241A40',
  border: '#3A2F5E',
  divider: '#2A1F4D',

  text: '#F7EAF2',
  textSecondary: '#E2D3E6',
  muted: '#B9A6C9',
  placeholder: '#8E7EA3',

  ink: '#F7EAF2',
  inkText: '#160F2B',
  selected: '#FB7185',
  selectedText: '#2A0B1A',
  inverseSurface: '#2F2450',
  inverseField: '#3A2F5E',
  inverseText: '#F7EAF2',
  inverseMuted: '#B9A6C9',

  tabBar: 'rgba(31,22,56,0.95)',
  tabBarBorder: 'rgba(255,255,255,0.08)',
  tabInactive: '#A595B8',

  bubbleMe: '#5B2350',
  bubbleMeText: '#FFF1F6',
  bubbleThem: '#241A40',
  bubbleThemText: '#F7EAF2',
  chatBg: '#160F2B',

  danger: '#F87171',
  dangerSoft: '#3A1E2E',
  success: '#34D399',
  successSoft: '#173A2F',
  info: '#93C5FD',
  infoSoft: '#1E2A4A',
  online: '#34D399',

  track: '#3D3260',
  overlay: 'rgba(0,0,0,0.6)',
  shadow: '#000000',
  statusBar: 'light-content',
};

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
  const base = dark ? [21, 23, 28] : white;
  return {
    bg: toHex(mix(base, rgb, dark ? 0.28 : 0.2)),
    fg: toHex(dark ? mix(rgb, white, 0.35) : mix(rgb, black, 0.42)),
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
    return {
      ...(isDark ? DARK : LIGHT),
      scale,
      // Scaled font size for user-facing text that should follow "Text size"
      fs: (size) => Math.round(size * scale * 10) / 10,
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
  theme: { ...LIGHT, scale: 1, fs: (s) => s },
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
