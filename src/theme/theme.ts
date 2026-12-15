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

/** Original Flick rose used by saved avatar colours, the Classic Vibe swatch and brand artwork. */
export const BRAND = '#E11D48';

/*
 * Token guide (Flick for lovers: "Blush" light theme, "Midnight love" dark theme)
 *   brand / brandText      rose fills (FAB, send button, badges) and the ink drawn on them
 *   brandSoft / brandPale  blush-tinted chips and tiles
 *   brandStrong            rose used as text or an icon on a plain background (readable)
 *   accentRose             the soft rose heart (chat header "thinking of you", "writing you a letter…")
 *   hero*                  the Chats home header: soft blush with a rose glow (light mode)
 *   header*                every other screen's top bar: white (light) / midnight blue (dark)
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
  brand: '#E51D48',
  brandPressed: '#C91840',
  brandText: '#FFFFFF',
  brandSoft: '#FFF0F4',
  brandPale: '#FFF6F8',
  brandPill: '#FFDFE7', // behind the open tab's icon and the chosen filter
  brandStrong: '#B91C46',
  accentRose: '#CE365F',
  accentRoseSoft: '#AD3457', // "writing you a letter…" in the chat header

  // Love-signal cards in the chat ("Thinking of you", hugs…)
  loveBg: '#FFE4EC',
  loveBorder: '#FDA4BC',
  loveInk: '#BE123C',
  loveButton: '#E11D48',
  loveButtonText: '#FFFFFF',

  hero: '#F9E7ED',
  heroText: '#211C24',
  heroMuted: '#6C5E6B',
  heroField: 'rgba(255,255,255,0.83)',
  heroBorder: '#E9D9E2',
  heroGlowA: '#FFFFFF', // soft light, top left
  heroGlowB: '#E7A7BB', // rose glow, right
  heroBar: 'dark-content',

  header: '#FFFFFF',
  headerText: '#211C24',
  headerMuted: '#706572',
  headerField: '#F5EEF2',
  headerBorder: '#EDE5EB',
  headerGlowA: '#FDA4AF',
  headerGlowB: '#E11D48',

  glass: 'rgba(112,83,103,0.06)',
  glassStrong: '#F5EEF2',
  glassBorder: '#E8DFE6',

  canvas: '#FAF8FA', // grouped screen background (Settings-style)
  surface: '#FFFFFF', // cards, rows, plain screen backgrounds
  surfaceAlt: '#F5EEF2', // inputs, chips, soft fills on a surface
  elevated: '#FFFFFF', // sheets, modals, menus
  border: '#EDE5EB',
  divider: '#F0E8ED',

  text: '#211C24',
  textSecondary: '#554D58',
  muted: '#6F6572',
  placeholder: '#736975',

  ink: '#211C24',
  inkText: '#FFFFFF',
  selected: '#C91840',
  selectedText: '#FFFFFF',
  inverseSurface: '#302632',
  inverseField: '#423644',
  inverseText: '#FFFFFF',
  inverseMuted: '#C9B3C4',

  tabBar: 'rgba(255,255,255,0.94)',
  tabBarBorder: '#EBE3E9',
  tabInactive: '#706674',

  bubbleMeta: '#615663',
  bubbleMe: '#FCE4EC',
  bubbleMeText: '#211C24',
  bubbleThem: '#FFFFFF',
  bubbleThemText: '#211C24',
  chatBg: '#FFF5F7', // default ("Classic") chat wallpaper

  danger: '#C6273C',
  dangerSoft: '#FEF0EE',
  success: '#047954',
  successSoft: '#E6F5EE',
  info: '#315CB5',
  infoSoft: '#EEF4FF',
  online: '#059669',

  warning: '#895817',
  warningSoft: '#FAF1DF',

  attachments: {
    gallery: { bg: '#F0E9FA', ink: '#73459F' },
    stickers: { bg: '#FBF1D8', ink: '#906319' },
    document: { bg: '#E9EEFC', ink: '#485BA8' },
    flash: { bg: '#FBE9F1', ink: '#AB3B67' },
    split: { bg: '#E3F4EC', ink: '#247452' },
    vault: { bg: '#EEE9FB', ink: '#66509B' },
    vibe: { bg: '#F4EAF3', ink: '#84537E' },
    love: { bg: '#FBE6EA', ink: '#B33152' },
  },

  track: '#DBD0D8',
  overlay: 'rgba(45,27,46,0.45)',
  menuScrim: 'rgba(15,17,21,0.18)', // lighter dim behind small popup menus
  partnerBorder: '#EACBD6', // the pinned "your person" card
  shadow: '#453144',
  statusBar: 'dark-content', // over the white headers
};

/* Dark ("Midnight love"): midnight blue with soft rose; rose marks what's selected. */
export const DARK: typeof LIGHT = {
  dark: true,
  brand: '#F05283',
  brandPressed: '#DB3F70',
  brandText: '#200C19',
  brandSoft: '#382337',
  brandPale: '#2B2030',
  brandPill: '#4A2A42',
  brandStrong: '#FF92B2',
  accentRose: '#F5789F',
  accentRoseSoft: '#FFA1BC',

  loveBg: '#4A1A2E',
  loveBorder: '#9F2D55',
  loveInk: '#FFD1DE',
  loveButton: '#9F2D55',
  loveButtonText: '#FFFFFF',

  hero: '#10192B',
  heroText: '#F3F5FA',
  heroMuted: '#AFBBD0',
  heroField: '#1B273D',
  heroBorder: '#324059',
  heroGlowA: '#495D82',
  heroGlowB: '#65435D',
  heroBar: 'light-content',

  header: '#111A2C',
  headerText: '#F3F5FA',
  headerMuted: '#A9B6CB',
  headerField: '#19243A',
  headerBorder: '#253149',
  headerGlowA: '#495D82',
  headerGlowB: '#65435D',

  glass: '#19243A',
  glassStrong: '#202D43',
  glassBorder: '#2C3950',

  canvas: '#080D19',
  surface: '#111A2C',
  surfaceAlt: '#19243A',
  elevated: '#202D43',
  border: '#2D3A51',
  divider: '#202B40',

  text: '#F3F5FA',
  textSecondary: '#C7D1E1',
  muted: '#A3B1C6',
  placeholder: '#9BA9BF',

  ink: '#F3F5FA',
  inkText: '#080D19',
  selected: '#F05283',
  selectedText: '#200C19',
  inverseSurface: '#2A374E',
  inverseField: '#35445D',
  inverseText: '#F3F5FA',
  inverseMuted: '#BCC7D8',

  tabBar: 'rgba(17,26,44,0.97)',
  tabBarBorder: '#2C3950',
  tabInactive: '#A7B4C9',

  bubbleMeta: '#C0CBDB',
  bubbleMe: '#263B59',
  bubbleMeText: '#F3F5FA',
  bubbleThem: '#172338',
  bubbleThemText: '#F3F5FA',
  chatBg: '#160F2B',

  danger: '#FB7185',
  dangerSoft: '#3B2331',
  success: '#34D399',
  successSoft: '#173A2F',
  info: '#93C5FD',
  infoSoft: '#1D314B',
  online: '#34D399',

  warning: '#F0C37A',
  warningSoft: '#332D28',

  attachments: {
    gallery: { bg: '#31283F', ink: '#D3ADEB' },
    stickers: { bg: '#352E26', ink: '#E9C684' },
    document: { bg: '#252E48', ink: '#B4C4FC' },
    flash: { bg: '#3B2637', ink: '#F2A9C5' },
    split: { bg: '#1D3431', ink: '#8AD6B6' },
    vault: { bg: '#2D2A43', ink: '#C6B9F0' },
    vibe: { bg: '#352C3B', ink: '#D8B5D2' },
    love: { bg: '#3B2733', ink: '#FFA2B5' },
  },

  track: '#37445D',
  overlay: 'rgba(0,0,0,0.6)',
  menuScrim: 'rgba(0,0,0,0.35)',
  partnerBorder: '#4C3346',
  shadow: '#000000',
  statusBar: 'light-content',
};

export type Palette = typeof LIGHT;

/**
 * Colours that stay the same in both themes: the photo viewer (always a black canvas), the
 * polaroid's paper, the chat wallpaper's doodles and media controls.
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
  title: { fontFamily: FONTS.bold, fontSize: 22, lineHeight: 28 }, // sheet / pushed-screen titles, empty states
  headline: { fontFamily: FONTS.bold, fontSize: 17, lineHeight: 22 }, // chat header name, important rows
  callout: { fontFamily: FONTS.bold, fontSize: 16, lineHeight: 22 }, // list row titles
  body: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 22 }, // messages, inputs, body copy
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
export const SECTION_LABEL = { ...TYPE.caption, fontFamily: FONTS.bold, letterSpacing: 0.8, textTransform: 'uppercase' as const };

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
  sm: shadowLevel(1, 3, 0.07, 1), // inputs, chips, small buttons
  md: shadowLevel(3, 8, 0.10, 3), // cards, the scroll-down button
  lg: shadowLevel(4, 12, 0.14, 5), // FAB, menus, floating bars
} as const;

/* --------------------------------- motion -------------------------------- */

/** Durations (ms). Subtle: 150–250ms for most UI. See components/motion.js. */
export const MOTION = { fast: 160, base: 220, slow: 320 } as const;
