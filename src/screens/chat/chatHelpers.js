// Chat screen: small helpers and constants (formatting, ids, dates, media URLs).

import { Dimensions } from 'react-native';

import { BASE_URL } from '../../services/api';
import { liveMediaUrl } from '../../services/mediaUrl';

import { BRAND, LIGHT } from '../../theme/ThemeProvider';

import { serverDate } from '../../services/time';
import { DAILY_ANSWER } from '../../services/loveContent';
import { isGroupChat } from '../../components/GroupBits';



export const { width: SCREEN_WIDTH } = Dimensions.get('window');

/* ------------------------------------------------------------------ */
/* URL resolvers and text formatting (exported, other screens may use) */
/* ------------------------------------------------------------------ */

export const resolveImageUrl = (url) => {
  if (!url) return null;
  const s = String(url).trim();
  if (s.startsWith('/uploads/')) return `${BASE_URL}${s}`;
  if (
    s.startsWith('http://') ||
    s.startsWith('https://') ||
    s.startsWith('data:image') ||
    s.startsWith('file://') ||
    s.startsWith('content://')
  ) {
    return liveMediaUrl(s);
  }
  if (s.startsWith('/')) return `${BASE_URL}${s}`;
  // base64 payload without a data: prefix
  if (s.length > 120 && !s.includes(' ') && !s.includes('\n') && !s.includes('/')) {
    return `data:image/jpeg;base64,${s}`;
  }
  return s;
};

export const resolveAudioUrl = (url) => {
  if (!url) return null;
  const s = String(url).trim();
  if (s.startsWith('/uploads/')) return `${BASE_URL}${s}`;
  if (
    s.startsWith('http://') ||
    s.startsWith('https://') ||
    s.startsWith('data:audio') ||
    s.startsWith('file://') ||
    s.startsWith('content://')
  ) {
    return liveMediaUrl(s);
  }
  if (s.startsWith('/')) return `${BASE_URL}${s}`;
  if (s.length > 120 && !s.includes(' ') && !s.includes('\n') && !s.includes('/')) {
    return `data:audio/m4a;base64,${s}`;
  }
  return s;
};

/**
 * Accent shades from the original light design that have no exact theme token.
 * Light mode keeps the original hex so it looks unchanged; dark mode uses the nearest token.
 */
export const accents = (t) => ({
  amber: t.dark ? t.brandStrong : '#B45309',
  amberDeep: t.dark ? t.brandStrong : '#92400E',
  orange: t.dark ? t.brandStrong : '#D97706',
  noticeText: t.warning,
  noticeBg: t.warningSoft,
  green: t.dark ? t.success : '#047857',
  link: t.dark ? t.info : '#2563EB',
  dangerBorder: t.dark ? t.danger : '#FECACA',
  quoteBg: t.dark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
  headerField: t.headerField, // search field on the header
  toastBg: t.inverseSurface,
});

/**
 * Colours for things drawn straight on the chat wallpaper (day chips, empty state, loader).
 * The default "Classic" wallpaper follows the app theme; other vibes keep their own light/dark look.
 */
export const wallInk = (vibe, t) => {
  if (vibe.id === 'default') return { text: t.text, muted: t.muted, chip: t.textSecondary };
  if (vibe.dark) return { text: '#FFFFFF', muted: '#D4D4D8', chip: '#E4E4E7' };
  return { text: LIGHT.text, muted: LIGHT.muted, chip: LIGHT.textSecondary };
};

export const PAGE_SIZE = 30;
// Jumping to a quoted message loads at most this many older pages looking for it
export const MAX_JUMP_PAGES = 15;

/** The key a bubble is drawn under. It survives the temporary id → server id swap after sending. */
export const messageKey = (m) => String(m?.localKey || m?.id || '');

export const WAVE_BARS = 26;



// each vibe now really changes the chat wallpaper.
// Couple themes (couple: true) also draw a hearts wallpaper (pattern: 'love') and tint my bubbles:
// bubbleMe has a light and a dark shade so the text colour of the app theme stays readable.
export const AMBIENT_VIBES = [
  { id: 'default', label: 'Classic', icon: 'message-circle', color: BRAND, bg: '#ECE5DD', dark: false },
  {
    id: 'love',
    label: 'In love',
    icon: 'heart',
    color: '#E11D48',
    bg: '#FBE4EA',
    dark: false,
    couple: true,
    pattern: 'love',
    bubbleMe: { light: '#FFD3E0', dark: '#6E2342' },
  },
  {
    id: 'blush',
    label: 'Blush',
    icon: 'sun',
    color: '#F43F5E',
    bg: '#FDECE3',
    dark: false,
    couple: true,
    pattern: 'love',
    bubbleMe: { light: '#FFDCCF', dark: '#6B3A2C' },
  },
  {
    id: 'midnight',
    label: 'Midnight love',
    icon: 'moon',
    color: '#FB7185',
    bg: '#25101C',
    dark: true,
    couple: true,
    pattern: 'love',
    bubbleMe: { light: '#FFD3E0', dark: '#7A2848' },
  },
  { id: 'coffee', label: 'Coffee chat', icon: 'coffee', color: '#D97706', bg: '#EADBC8', dark: false },
  { id: 'dev', label: 'Dev sprint', icon: 'code', color: '#3B82F6', bg: '#DCE7F5', dark: false },
  { id: 'night', label: 'Late night', icon: 'moon', color: '#8B5CF6', bg: '#1B1D2B', dark: true },
  { id: 'party', label: 'Celebration', icon: 'zap', color: '#EC4899', bg: '#F7DCEB', dark: false },
];

export const vibeById = (id) => AMBIENT_VIBES.find((v) => v.id === id) || null;

/** My bubble colour under this vibe (couple themes), or null for the app theme's own colour. */
export const vibeBubbleMe = (vibe, t) => (vibe?.bubbleMe ? (t.dark ? vibe.bubbleMe.dark : vibe.bubbleMe.light) : null);

/*
 * Lovers' messages. They are normal chat messages with a type in their metadata, so they are
 * saved, work offline (outbox), reach Flick Web and send a notification like any message.
 *   thinking_of_you  one tap "💭 Thinking of you" (the first love signal; kept as its own type)
 *   love_signal      { signal: 'hug' | 'kiss' | 'morning' | 'night' | 'angry' | 'sorry' }: the others
 *   chat_theme       "set the chat theme for both of us": the other phone switches to it too
 * Each signal has its own card with the teddies (`teddy`, data/teddyArt.js), "send one back" button (`backId`: answers with another signal, e.g.
 * angry → sorry) and animation (components/LoveBurst.js; `shake`: the card shakes):
 *   motion 'up' = floats up, 'down' = falls from the top, 'hug' = a squeeze, then bursts outwards
 */
export const THINKING_OF_YOU = 'thinking_of_you';
export const LOVE_SIGNAL = 'love_signal';
// Soft, romantic words ("Wish I could hold you right now"), never "sending you…" sentences.
// Without a nickname the lines say "my love". Bursts use one red heart.
export const LOVE_SIGNALS = {
  thinking: {
    id: 'thinking',
    teddy: 'x_thinking',
    lead: '💭',
    // With the name I call them (nickname, else their first name)
    named: (n) => `You’re always on my mind, ${n}`,
    emoji: '💭❤️',
    title: 'You’re always on my mind',
    text: '💭 You’re always on my mind',
    menu: 'Thinking of you',
    back: 'Thinking of you too ❤️',
    from: (name) => `${name} is thinking of you`,
    particles: ['❤️', '❤️', '❤️', '❤️', '❤️', '❤️', '❤️'],
    motion: 'up',
  },
  hug: {
    id: 'hug',
    teddy: 'love_hugs',
    lead: '🤗',
    // With the name I call them (nickname, else their first name)
    named: (n) => `Wish I could hold you right now, ${n}`,
    emoji: '🤗',
    title: 'Wish I could hold you right now',
    text: '🤗 Wish I could hold you right now',
    menu: 'A warm hug',
    back: 'Hug you back 🤗',
    from: (name) => `${name} is holding you close`,
    particles: ['❤️', '🤗', '❤️', '❤️', '❤️'],
    motion: 'hug',
  },
  kiss: {
    id: 'kiss',
    teddy: 'love_mwah',
    lead: '😘',
    // With the name I call them (nickname, else their first name)
    named: (n) => `A little kiss for you, ${n}`,
    emoji: '😘',
    title: 'A little kiss for you',
    text: '😘 A little kiss for you',
    menu: 'A little kiss',
    back: 'Kiss you back 😘',
    from: (name) => `A little kiss from ${name}`,
    particles: ['💋', '😘', '❤️', '💋', '❤️'],
    motion: 'up',
  },
  morning: {
    id: 'morning',
    teddy: 'hello_gm',
    lead: '☀️',
    // With the name I call them (nickname, else their first name)
    named: (n) => `Good morning ${n}, have a lovely day`,
    emoji: '☀️',
    title: 'Good morning, my love',
    text: '☀️ Good morning, my love',
    menu: 'Good morning',
    back: 'Good morning ☀️',
    from: (name) => `Good morning from ${name}`,
    particles: ['🌼', '🌸', '✨', '❤️', '☀️', '🌷'],
    motion: 'up',
  },
  night: {
    id: 'night',
    teddy: 'hello_gn',
    lead: '🌙',
    // With the name I call them (nickname, else their first name)
    named: (n) => `Sleep well ${n}, sweet dreams`,
    emoji: '🌙',
    title: 'Sleep well, my love',
    text: '🌙 Sleep well, my love',
    menu: 'Good night',
    back: 'Good night 🌙',
    from: (name) => `Good night from ${name}`,
    particles: ['⭐', '✨', '🌟', '💫', '⭐', '🌙'],
    motion: 'down',
  },
  // A playful sulk: the card shakes, and the "back" button sends a sorry instead of anger back
  angry: {
    id: 'angry',
    teddy: 'mood_hmph',
    lead: '😤',
    // With the name I call them (nickname, else their first name)
    named: (n) => `I’m a little upset with you, ${n}`,
    emoji: '😤',
    title: 'I’m a little upset with you',
    text: '😤 I’m a little upset with you',
    menu: 'I’m upset',
    back: 'Say sorry 🥺',
    backId: 'sorry',
    from: (name) => `${name} is a little upset with you`,
    particles: ['😤', '💢', '😠', '💢', '😤', '🔥'],
    motion: 'up',
    shake: true,
  },
  sorry: {
    id: 'sorry',
    teddy: 'hello_sorry',
    lead: '🥺',
    // With the name I call them (nickname, else their first name)
    named: (n) => `I’m sorry ${n}, forgive me?`,
    emoji: '🥺',
    title: 'I’m sorry, my love',
    text: '🥺 I’m sorry, my love',
    menu: 'I’m sorry',
    back: 'All forgiven 🤗',
    backId: 'hug',
    from: (name) => `${name} is sorry`,
    particles: ['🥺', '❤️', '🌸', '❤️', '🙏'],
    motion: 'up',
  },
};
export const LOVE_SIGNAL_ORDER = ['thinking', 'hug', 'kiss', 'morning', 'night', 'angry', 'sorry'];
export const THINKING_OF_YOU_TEXT = LOVE_SIGNALS.thinking.text;

/** The love signal a message's metadata carries, or null. */
export const loveSignalOf = (metadata) => {
  if (!metadata) return null;
  if (metadata.type === THINKING_OF_YOU) return LOVE_SIGNALS.thinking;
  if (metadata.type === LOVE_SIGNAL) return LOVE_SIGNALS[metadata.signal] || null;
  return null;
};
/**
 * Metadata to send for a love signal. `name` is what I call them (my nickname for my person):
 * "Good morning, Kutty" (without one just "Good morning"). Older apps just ignore it.
 */
export const loveSignalMetadata = (id, name = null) => {
  const meta = id === 'thinking' ? { type: THINKING_OF_YOU } : { type: LOVE_SIGNAL, signal: id };
  const clean = cleanLoveName(name);
  return clean ? { ...meta, to_name: clean } : meta;
};
const cleanLoveName = (name) => String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || null;
/** The message text for a love signal: with their name when I have one. */
export const loveSignalText = (id, name = null) => {
  const signal = LOVE_SIGNALS[id];
  if (!signal) return '';
  const clean = cleanLoveName(name);
  return clean ? `${signal.lead} ${signal.named(clean)}` : signal.text;
};
/** The card title of a love signal message: "Good morning, Kutty", or the plain one. */
export const loveSignalTitle = (signal, metadata) => {
  const clean = cleanLoveName(metadata?.to_name);
  return signal && clean ? signal.named(clean) : signal?.title || '';
};
export const isThinkingOfYou = (m) => m?.metadata?.type === THINKING_OF_YOU;
export const isLoveMessage = (m) => !!loveSignalOf(m?.metadata);

// Reactions that make hearts float for the person whose message got them. Always the same red
// heart, whichever love emoji it was: one kind of heart looks cleaner than a mix.
export const LOVE_REACTIONS = ['❤️', '😘', '🥰', '😍', '💕', '💖', '💗', '💞', '🩷', '❤️‍🔥', '💋', '😻'];
export const isLoveReaction = (emoji) => LOVE_REACTIONS.includes(emoji);
export const reactionParticles = () => ['❤️'];

// A photo sent as a polaroid: white instant-photo frame, handwritten caption, heart sticker
export const PHOTO_STYLE_POLAROID = 'polaroid';

export const CHAT_THEME = 'chat_theme';
export const chatThemeText = (vibe) => `🎨 Changed the chat theme to ${vibe?.label || 'Classic'}`;
/** Centred notice for a theme change, from my side or theirs. */
export const chatThemeNotice = (item) => {
  const vibe = vibeById(item?.metadata?.vibe_id);
  const name = vibe ? `${vibe.label}${vibe.couple ? ' 💕' : ''}` : 'a new theme';
  return item?.sender === 'me' ? `You changed the chat theme to ${name}` : `Chat theme changed to ${name}`;
};

/* ------------------------------ helpers ------------------------------ */

export const isSameUser = (id1, id2) => {
  if (!id1 || !id2) return false;
  const s1 = String(id1).trim();
  const s2 = String(id2).trim();
  if (s1 === s2) return true;
  const d1 = s1.replace(/\D/g, '');
  const d2 = s2.replace(/\D/g, '');
  if (d1 && d2) {
    if (d1 === d2) return true;
    if (d1.length >= 7 && d2.length >= 7) return d1.endsWith(d2) || d2.endsWith(d1);
  }
  return false;
};

// Statuses of my messages that haven't reached the server yet
export const UNSENT = new Set(['sending', 'queued', 'failed']);

// Reactions: quick row in the long-press sheet (same set as Flick Web), plus more on "+"
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

// Only one heart (❤️, in the quick row). No emoji newer than 2019, so older Androids show them all.
export const MORE_REACTIONS = [
  // love and sweet
  '😍', '🥰', '😘', '😚', '🤗', '😊', '☺️', '😇', '🥺', '😻', '💋', '🌹',
  // happy and silly
  '🤣', '😆', '😁', '😄', '😅', '😉', '😜', '🤪', '😋', '😎', '🤩', '🥳', '🙂', '🙃', '😌', '😏',
  // hmm
  '🤔', '🧐', '🤨', '😐', '😑', '🙄', '😬', '🤭', '🤫', '😶', '😳',
  // sad and cross
  '😔', '😞', '😩', '😭', '😤', '😠', '😡', '🤯', '😱', '😨',
  // tired, sick, cheeky
  '😴', '🥱', '🤤', '🤢', '🤮', '🤒', '💀', '👻', '🙈', '🙉', '🙊',
  // hands
  '👏', '🙌', '👌', '✌️', '🤞', '🤝', '💪', '👊', '👋', '🤙', '👀', '👎',
  // things
  '🔥', '💯', '✨', '🎉', '🥂', '🎂', '🌸', '⭐', '⚡', '✅', '❌', '💤',
];

export const clock = (d = new Date()) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });

/**
 * A message from the server (history page, live frame or push) in the shape the chat list renders
 * and the phone saves (SQLite). Used by the chat screen and by services/messageInbox.js, so a
 * message saved in the background looks exactly like one saved by the open chat.
 */
export function formatServerMessage(m, { currentUserId, isGroup = false } = {}) {
  let meta = m.metadata;
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta);
    } catch (_) { }
  }
  meta = meta ? { ...meta } : null;
  const isAudioMsg =
    meta?.type !== 'document' && (meta?.type === 'audio' ||
    String(m.content || '').includes('🎙️ Voice message') ||
    String(meta?.media_url || '').includes('/audio/') ||
    String(meta?.media_url || '').endsWith('.m4a') ||
    String(meta?.uri || '').endsWith('.m4a'));

  if (isAudioMsg) {
    meta = meta ? { ...meta } : {};
    meta.type = 'audio';
    if (meta?.media_url) meta.media_url = resolveAudioUrl(meta.media_url);
    else if (meta?.uri) meta.media_url = resolveAudioUrl(meta.uri);
    if (!meta.duration && m.content) {
      const match = String(m.content).match(/\((\d+):(\d+)\)/);
      if (match) {
        meta.duration = `${match[1]}:${match[2]}`;
        meta.seconds = parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
      } else {
        meta.duration = '0:06';
        meta.seconds = 6;
      }
    }
  } else {
    if (meta?.media_url) meta.media_url = resolveImageUrl(meta.media_url);
    else if (meta?.uri) meta.media_url = resolveImageUrl(meta.uri);

    if (!meta && m.content) {
      const trimmed = String(m.content).trim();
      if (
        trimmed.startsWith('http') ||
        trimmed.startsWith('/uploads') ||
        trimmed.startsWith('file:') ||
        trimmed.startsWith('content:') ||
        trimmed.startsWith('data:image')
      ) {
        meta = { type: 'image', media_url: resolveImageUrl(trimmed) };
      }
    }
  }
  const when = serverDate(m.timestamp);
  return {
    id: String(m.id || m.message_id),
    text: m.content,
    reply_to: m.reply_to || null,
    time: clock(when),
    ts: isNaN(when.getTime()) ? undefined : when.getTime(),
    sender: m.kind === 'system' ? 'system' : isSameUser(m.sender_id, currentUserId) ? 'me' : 'them',
    status: (m.status || 'read').toLowerCase(),
    metadata: meta,
    is_edited: m.is_edited || false,
    reactions: Array.isArray(m.reactions) ? m.reactions : [],
    // The id this phone gave the message while sending: matches the queued copy exactly
    ...(m.client_msg_id ? { clientMsgId: String(m.client_msg_id) } : {}),
    ...(isGroup
      ? {
          senderId: m.sender_id,
          senderName: m.sender_name,
          senderColor: m.sender_color,
          senderAvatarUrl: m.sender_avatar_url,
        }
      : {}),
  };

}

export const pad2 = (n) => String(n).padStart(2, '0');

export const fmtDuration = (sec) => `${Math.floor(sec / 60)}:${pad2(sec % 60)}`;

export const localDateString = (value) => {
  const d = serverDate(value);
  if (isNaN(d.getTime())) return undefined;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

export const dayKey = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** Day divider in a chat, same as Flick Web: "Today", "Yesterday", "Thursday, 3 December" (+ year if not this year). */
export const dayLabel = (ts, now = new Date()) => {
  const d = new Date(ts);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const opts = { weekday: 'long', day: 'numeric', month: 'long' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString([], opts);
};

/** Messages further apart than this start a new run (same as Flick Web). */
export const RUN_GAP_MS = 5 * 60 * 1000;

const isNotice = (m) => !m || m.sender === 'system' || m.metadata?.type === CHAT_THEME;

/**
 * Whether `b` continues `a`'s run of bubbles: same person (in groups, the same member), same day,
 * at most RUN_GAP_MS apart. Runs sit close together.
 */
export const sameRun = (a, b, isGroup = false) => {
  if (!a || !b || isNotice(a) || isNotice(b)) return false;
  if (a.sender !== b.sender) return false;
  if (isGroup && a.sender === 'them' && a.senderId !== b.senderId) return false;
  if (!a.ts || !b.ts) return true; // no times to compare: keep the run together
  if (dayKey(a.ts) !== dayKey(b.ts)) return false;
  return Math.abs(b.ts - a.ts) <= RUN_GAP_MS;
};

export function formatLastSeen(lastSeenDate) {
  // No time = the person hides their last seen (or I hide mine): show nothing, like WhatsApp
  if (!lastSeenDate) return '';
  try {
    const d = serverDate(lastSeenDate);
    if (isNaN(d.getTime())) return 'last seen recently';
    const now = new Date();
    const diffSec = Math.floor((now.getTime() - d.getTime()) / 1000);
    if (diffSec >= 0 && diffSec < 60) return 'last seen just now';
    const timeStr = clock(d);
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return `last seen today at ${timeStr}`;
    if (d.toDateString() === yesterday.toDateString()) return `last seen yesterday at ${timeStr}`;
    const dateStr = d.toLocaleDateString([], { day: 'numeric', month: 'short' });
    return `last seen ${dateStr} at ${timeStr}`;
  } catch (_) {
    return 'last seen recently';
  }
}

export const stripMd = (t) =>
  String(t || '')
    .replace(/\*\*/g, '')
    .replace(/^\s*[\*\-]\s+/gm, '• ')
    .replace(/\*/g, '');

// stable pseudo-random waveform per message
export const makeWave = (id) => {
  let h = 7;
  String(id).split('').forEach((c) => {
    h = (h * 31 + c.charCodeAt(0)) >>> 0;
  });
  return Array.from({ length: WAVE_BARS }, () => {
    h = (h * 1664525 + 1013904223) >>> 0;
    return 6 + ((h >>> 24) % 18);
  });
};

export const isPlainTextMessage = (m) =>
  !!m &&
  !m.metadata?.type &&
  !m.metadata?.is_flash &&
  !m.metadata?.meeting &&
  !m.metadata?.meetings &&
  !String(m.text || '').startsWith('📷') &&
  !String(m.text || '').startsWith('🎥') &&
  !String(m.text || '').includes('🎙️ Voice message');

/**
 * The text "Copy" puts on the clipboard: a message's words, or the caption of a photo or video.
 * Empty when there is nothing to copy (a sticker, a voice note, a photo without a caption) and for
 * what is only meant to be seen here (view once, flash messages).
 */
export function copyableText(m) {
  const meta = m?.metadata || {};
  if (!m || m.sender === 'system' || meta.view_once || meta.is_flash) return '';
  if (meta.caption) return String(meta.caption).trim();
  if (!isPlainTextMessage(m) && meta.type !== DAILY_ANSWER) return '';
  // As it reads in the chat: **bold** without its stars. Any other * was typed, so it stays (2*3)
  return String(m.text || '').replace(/\*\*([\s\S]+?)\*\*/g, '$1').trim();
}

/** One line that stands for a message in a list (starred messages, the pinned message): its words, or what it is. */
export const messageLabel = (m) => {
  const meta = m?.metadata || {};
  const text = stripMd(m?.text).replace(/\s+/g, ' ').trim();
  if (text && !/^(https?:|file:|content:|data:|\/uploads\/)\S+$/.test(text)) return text;
  if (meta.type === 'video') return '🎥 Video';
  if (meta.type === 'audio') return '🎙️ Voice message';
  if (meta.type === 'document') return `📄 ${meta.file_name || 'Document'}`;
  if (meta.type === 'image' || meta.media_url) return '📷 Photo';
  return text || 'Message';
};

/** Can this message be starred or pinned? Only what the server has, and not what's meant to disappear. */
export const canStarOrPin = (m) =>
  !!m &&
  m.sender !== 'system' &&
  !UNSENT.has(m.status) &&
  !String(m.id || '').startsWith('temp') &&
  !m.metadata?.view_once &&
  !m.metadata?.is_flash;

export const goMeetings = (navigation, params) => {
  try {
    navigation.navigate('Meetings', params);
  } catch (_) {
    navigation.navigate('MainTabs', { screen: 'Meetings', params });
  }
};

/* ---------------------------- small pieces --------------------------- */

// Ticks a chat-list row can show in front of my last message
const LIST_TICKS = ['sent', 'delivered', 'read'];

/**
 * The ticks of a chat's last message when I sent it ('sent' | 'delivered' | 'read'), else null.
 * From the server's chat-list row (1:1 chats: last_from_me / last_status), kept up to date by
 * the receipts that arrive live. Groups show "You: …" instead.
 */
export const lastMessageTicks = (chat) =>
  !!chat && !isGroupChat(chat) && chat.last_from_me === true && LIST_TICKS.includes(chat.last_status)
    ? chat.last_status
    : null;

/** A server status ("SENT" / "DELIVERED" / "READ") as list ticks; anything else is one tick. */
export const tickFromServer = (status) => {
  const s = String(status || '').toLowerCase();
  return LIST_TICKS.includes(s) ? s : 'sent';
};

export const renderStatusTicks = (status) => {
  const s = (status || 'sent').toLowerCase();
  if (s === 'failed') return '⚠️';
  if (s === 'read' || s === 'delivered') return '✓✓';
  if (s === 'sending' || s === 'queued') return '🕒';
  return '✓';
};

/**
 * The quote of a reply to someone's note (services/notes.js). Both of us see the same label, and
 * since a note isn't a message there is nothing to jump to when the quote is tapped.
 */
export const noteQuote = (note) => ({ id: `note_${note.id}`, sender: '📝 Note', text: note.text });
export const isNoteQuote = (ref) => String(ref?.id || '').startsWith('note_');

/**
 * Where the message a reply quotes is in `list`, or -1. `ref` is the reply's quote ({ id, text })
 * or an id. The quote may carry the id the sender's phone gave the message while sending (before
 * the server's id arrived): that matches the message's clientMsgId / localKey. Quotes whose id
 * matches nothing fall back to the text, when exactly one message has it.
 */
export function findQuotedMessage(list, ref) {
  const quote = ref && typeof ref === 'object' ? ref : { id: ref };
  const id = quote.id != null ? String(quote.id) : '';
  if (id) {
    const idx = list.findIndex(
      (m) => String(m.id) === id || String(m.clientMsgId || '') === id || String(m.localKey || '') === id
    );
    if (idx >= 0) return idx;
  }
  const text = stripMd(quote.text || '').trim();
  if (!text) return -1;
  const same = [];
  list.forEach((m, i) => {
    if (m.sender !== 'system' && stripMd(m.text || '').trim() === text) same.push(i);
  });
  return same.length === 1 ? same[0] : -1;
}

/** 1536 -> "1.5 KB", 2_400_000 -> "2.3 MB" */
export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** "Report.final.PDF" -> "PDF"; no extension -> "FILE" */
export function fileTypeLabel(name) {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || ''));
  return m ? m[1].toUpperCase() : 'FILE';
}

// A colour per kind of document, for its icon
const DOC_COLORS = { PDF: '#E5484D', DOC: '#2F6FED', DOCX: '#2F6FED', XLS: '#1E9E5A', XLSX: '#1E9E5A', CSV: '#1E9E5A', PPT: '#E2702B', PPTX: '#E2702B', ZIP: '#8E6CEF', TXT: '#6B7280' };
export const fileTypeColor = (label) => DOC_COLORS[label] || '#64748B';

/**
 * Can this message be forwarded? Only messages that reached the server (their photo / video /
 * voice note / document is on the server too), and not view-once photos / videos, flash drops or
 * meeting cards.
 */
export function canForward(m) {
  if (!m || m.sender === 'system' || UNSENT.has(m.status) || String(m.id || '').startsWith('temp')) return false;
  const meta = m.metadata || {};
  // Text, photos, videos, voice notes and documents (like WhatsApp); not view-once media (meant
  // to be seen once), flash drops, meeting cards, which belong to their chat
  const kind = meta.type || (meta.media_url ? 'image' : null);
  if (kind && !['image', 'video', 'audio', 'document'].includes(kind)) return false;
  if (meta.view_once || meta.is_flash || meta.meeting || meta.meetings) return false;
  const url = String(meta.media_url || '');
  if (kind && !/^https?:\/\//.test(url) && !url.startsWith('/uploads/')) return false; // not on the server yet
  return !!(m.text || url);
}

/**
 * Is this picked item (react-native-image-picker asset) a video rather than a photo? By its type,
 * or by the file name when the picker gave no type.
 */
export const isVideoAsset = (asset) =>
  !!asset &&
  (String(asset.type || '').toLowerCase().startsWith('video/') ||
    /\.(mp4|mov|m4v|3gp|webm|mkv)$/i.test(String(asset.fileName || asset.uri || '')));

/** What a forwarded copy carries: the text and the attachment (already on the server), marked "Forwarded". */
export function forwardPayload(m) {
  const meta = m.metadata || {};
  const keep = ['type', 'media_url', 'caption', 'duration', 'seconds', 'file_name', 'size', 'mime_type', 'width', 'height'];
  const metadata = { forwarded: true };
  keep.forEach((k) => {
    if (meta[k] != null && meta[k] !== '') metadata[k] = meta[k];
  });
  if (metadata.media_url) metadata.media_url = resolveImageUrl(metadata.media_url);
  if (metadata.media_url && !metadata.type) metadata.type = 'image';
  return { text: String(m.text || ''), metadata };
}
