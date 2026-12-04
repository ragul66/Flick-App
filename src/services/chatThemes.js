/**
 * The chat theme (vibe) of each conversation, kept on the phone so it's still there next time.
 *
 * A theme set "for both of us" travels as a chat message ({ type: 'chat_theme', vibe_id,
 * theme_key }), so the other phone and Flick Web switch too, even if they were offline. Each such
 * message has its own theme_key; we remember the last one we've seen, so:
 *   - a new theme message (they changed it) always wins,
 *   - a theme you then pick just for yourself isn't undone by that same older message.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { CHAT_THEME, messageKey } from '../screens/chat/chatHelpers';

const KEY = '@flick_chat_theme_v1:';

/** { id, seen } saved for this chat, or null. `seen` = theme_key of the last theme message seen. */
export async function loadChatTheme(chatId) {
  if (!chatId) return null;
  try {
    const raw = await AsyncStorage.getItem(KEY + chatId);
    const saved = raw ? JSON.parse(raw) : null;
    if (!saved || typeof saved.id !== 'string') return null;
    return { id: saved.id, seen: typeof saved.seen === 'string' ? saved.seen : null };
  } catch (_) {
    return null;
  }
}

export function saveChatTheme(chatId, id, seen = null) {
  if (!chatId || !id) return;
  AsyncStorage.setItem(KEY + chatId, JSON.stringify({ id, seen: seen || null })).catch(() => {});
}

/** Stable identity of a theme message (survives the temporary id → server id swap). */
export const themeKeyOf = (m) => String(m?.metadata?.theme_key || messageKey(m) || '');

/** The newest chat-theme message in this list, or null. */
export function latestThemeMessage(messages) {
  let best = null;
  if (!Array.isArray(messages)) return null;
  for (const m of messages) {
    if (m?.metadata?.type !== CHAT_THEME || !m.metadata.vibe_id) continue;
    if (!best || (m.ts || 0) >= (best.ts || 0)) best = m;
  }
  return best;
}
