/**
 * Flick design tokens: the single source for colours, spacing, type, radii, shadows and sizes.
 * CLAUDE.md: use only values from this file — no hard-coded colours or spacing in screens.
 *
 *   import { SPACE, RADIUS, TYPE, FW, SHADOW, SIZE } from '../theme/theme';
 *   title: { ...TYPE.headline, color: t.text, marginBottom: SPACE.sm }
 *
 * Colours come from the active theme (`useTheme()` / `useThemedStyles`), built from LIGHT / DARK
 * below. `t.type` is TYPE scaled by the user's "Text size" setting: use it for content people read
 * (messages, names, previews); use TYPE for chrome (badges, tab labels, chips) that must keep its size.
 */

import { FONTS } from './fonts';

/* -------------------------------- colours -------------------------------- */

/** Flick rose (Flick for lovers). */
export const BRAND = '#E11D48';

/*
 * Token guide (Flick for lovers: "Blush" light theme, "Midnight love" dark theme)
 *   brand / brandText      rose fills (FAB, send button, badges) and the ink drawn on them
 *   brandSoft / brandPale  blush-tinted chips and tiles
 *   brandStrong            rose used as text or an icon on a plain background (readable)
 *   accentRose             the soft rose heart (chat header "thinking of you", "writing you a letter…")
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
  accentRose: '#FB7185',
  accentRoseSoft: '#FDA4AF', // "writing you a letter…" in the chat header

  // Love-signal cards in the chat ("Thinking of you", hugs…)
  loveBg: '#FFE4EC',
  loveBorder: '#FDA4BC',
  loveInk: '#BE123C',
  loveButton: '#E11D48',
  loveButtonText: '#FFFFFF',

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
  menuScrim: 'rgba(15,17,21,0.18)', // lighter dim behind small popup menus
  partnerBorder: '#FBCFDA', // the pinned "your person" card
  shadow: '#7A1030',
  statusBar: 'dark-content', // over the white headers
};

/* Dark ("Midnight love"): deep plum-navy with soft rose; rose marks what's selected. */
export const DARK: typeof LIGHT = {
  dark: true,
  brand: '#FB7185',
  brandText: '#2A0B1A',
  brandSoft: '#4A1D3A',
  brandPale: '#2A1A3A',
  brandStrong: '#FDA4AF',
  accentRose: '#FB7185',
  accentRoseSoft: '#FDA4AF',

  loveBg: '#4A1A2E',
  loveBorder: '#9F2D55',
  loveInk: '#FFD1DE',
  loveButton: '#9F2D55',
  loveButtonText: '#FFFFFF',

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
  menuScrim: 'rgba(0,0,0,0.35)',
  partnerBorder: '#3A2F5E',
  shadow: '#000000',
  statusBar: 'light-content',
};

export type Palette = typeof LIGHT;

/**
 * Colours that stay the same in both themes: the photo viewer (always a black canvas), the
 * polaroid's paper, the chat wallpaper's doodles and the attachment sheet's category circles.
 */
export const FIXED = {
  white: '#FFFFFF',
  black: '#000000',
  photoBar: 'rgba(0,0,0,0.8)',
  photoScrim: 'rgba(0,0,0,0.45)',
  photoButton: 'rgba(255,255,255,0.16)',
  photoField: 'rgba(255,255,255,0.2)',
  photoToast: 'rgba(30,30,30,0.9)',
  photoOutline: 'rgba(255,255,255,0.6)',
  polaroidPaper: '#FFFFFF',
  polaroidPhoto: '#E5E7EB',
  polaroidInk: '#3F3F46',
  wallpaperDoodle: '#7A6A4F',
  // Attachment sheet circles
  violet: '#8B5CF6',
  amber: '#F59E0B',
  indigo: '#5B6CFF',
  emerald: '#10B981',
  iris: '#6366F1',
} as const;

/* -------------------------------- spacing -------------------------------- */

/** 4-point spacing scale. Padding, margins and gaps come from here. */
export const SPACE = {
  xxs: 2, // hairline nudges only (between stacked bubbles, under a name)
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/* --------------------------------- radius -------------------------------- */

export const RADIUS = {
  xs: 4, // a bubble's tail corner
  sm: 8, // small chips (day / system notices), image corners inside a bubble
  md: 12, // cards inside a bubble, menus, inputs in sheets
  lg: 16, // cards, search fields, buttons
  bubble: 18, // chat bubbles
  card: 20, // grouped settings cards (Me, Settings)
  xl: 24, // large cards, the chat body's top corners
  xxl: 28, // bottom sheets, the chat list card
  pill: 999, // fully round: chips, badges, round buttons
} as const;

/* ---------------------------------- type --------------------------------- */

/** Weights as Nunito families (fontWeight would make Android fake a bold on top of a bold file). */
export const FW = {
  regular: { fontFamily: FONTS.regular },
  semibold: { fontFamily: FONTS.semibold },
  bold: { fontFamily: FONTS.bold },
  heavy: { fontFamily: FONTS.heavy },
} as const;

type TextToken = { fontFamily: string; fontSize: number; lineHeight: number; letterSpacing?: number };

/**
 * Type scale (Nunito). Each step has one size and line height; combine with FW to change weight:
 *   { ...TYPE.body, ...FW.bold }
 */
export const TYPE = {
  largeTitle: { fontFamily: FONTS.heavy, fontSize: 28, lineHeight: 34, letterSpacing: -0.2 }, // tab screen titles
  title: { fontFamily: FONTS.heavy, fontSize: 20, lineHeight: 26 }, // sheet / pushed-screen titles, empty states
  headline: { fontFamily: FONTS.bold, fontSize: 17, lineHeight: 22 }, // chat header name, important rows
  callout: { fontFamily: FONTS.bold, fontSize: 16, lineHeight: 22 }, // list row titles
  body: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 21 }, // messages, inputs, body copy
  subhead: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20 }, // previews, secondary copy, buttons
  footnote: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18 }, // hints, notices
  caption: { fontFamily: FONTS.semibold, fontSize: 12, lineHeight: 16 }, // meta, day chips, section labels
  micro: { fontFamily: FONTS.semibold, fontSize: 11, lineHeight: 14 }, // timestamps in bubbles, tab labels, badges
} satisfies Record<string, TextToken>;

export type TypeScale = typeof TYPE;

/** TYPE scaled by the user's "Text size" setting (`fs` from ThemeProvider). */
export const scaledType = (fs: (n: number) => number): TypeScale => {
  const out = {} as Record<string, TextToken>;
  (Object.keys(TYPE) as (keyof TypeScale)[]).forEach((k) => {
    const s: TextToken = TYPE[k];
    out[k] = { ...s, fontSize: fs(s.fontSize), lineHeight: fs(s.lineHeight) };
  });
  return out as TypeScale;
};

/** Section labels above grouped lists (Me, Settings): one look everywhere. */
export const SECTION_LABEL = { ...TYPE.caption, fontFamily: FONTS.heavy, letterSpacing: 1, textTransform: 'uppercase' as const };

/* --------------------------------- sizes --------------------------------- */

export const SIZE = {
  hit: 44, // minimum tap target (CLAUDE.md)
  header: 56, // top bars
  iconSm: 16,
  icon: 20,
  iconLg: 24,
  avatarSm: 28, // group sender avatars
  avatarMd: 40, // headers
  avatarLg: 52, // list rows
  avatarXl: 92, // profile cards
  input: 48, // single-line inputs and the message bar
  button: 50, // primary buttons
  fab: 56,
  badge: 22, // unread counts, selection checks
  presence: 14, // the green "online" dot
  bubbleMaxWidth: '78%', // CLAUDE.md
} as const;

/* -------------------------------- shadows -------------------------------- */

/**
 * Elevation levels, coloured by the theme's shadow colour.
 *   card: { ...SHADOW.sm(t) }
 */
const shadowLevel = (y: number, radius: number, opacity: number, elevation: number) => (t: { shadow: string }) => ({
  shadowColor: t.shadow,
  shadowOffset: { width: 0, height: y },
  shadowOpacity: opacity,
  shadowRadius: radius,
  elevation,
});

export const SHADOW = {
  sm: shadowLevel(1, 3, 0.1, 2), // inputs, chips, small buttons
  md: shadowLevel(4, 10, 0.16, 5), // cards, the scroll-down button
  lg: shadowLevel(6, 14, 0.22, 8), // FAB, menus, floating bars
} as const;

/* --------------------------------- motion -------------------------------- */

/** Durations (ms). Subtle: 150–250ms for most UI. See components/motion.js. */
export const MOTION = { fast: 160, base: 220, slow: 320 } as const;
