/**
 * Chat notifications in the phone's notification shade: one per chat (the server gives every push
 * of a chat, messages and reactions alike, the same key, "chat_<chat id>", see the backend's
 * notifications.chat_thread_key), and
 * removed as soon as the chat is read: here (chatSocket.markConversationAsRead), on Flick Web (a
 * "read_sync" frame, or a silent "chat_read" push when the app isn't open) or on sign-out.
 *
 * Also shows Flick's own alerts (showAppAlert, Android), such as a chat backup that stopped.
 *
 * Native side: NotificationTrayModule.kt (Android), NotificationTrayModule.swift (iOS). Without it
 * (an older build, tests) these do nothing.
 */
import { NativeModules } from 'react-native';

const tray = () => NativeModules.NotificationTray;

export const chatThreadKey = (chatId) => `chat_${String(chatId || '').trim()}`;

/**
 * Who a tapped notification is from: the name in its data, or its title without the count
 * ("Sadha (3 messages)" -> "Sadha"; older servers send only the title).
 */
export function chatNameFromPush(name, title) {
  return String(name || '').trim() || String(title || '').replace(/ \(\d+ messages\)$/, '').trim();
}

/** Removes the notifications with these keys ("chat_<id>"). */
export function clearNotificationKeys(keys) {
  const wanted = [...new Set((keys || []).filter((k) => typeof k === 'string' && k.length > 'chat_'.length))];
  const native = tray();
  if (!native?.clearChats || !wanted.length) return Promise.resolve(0);
  return native.clearChats(wanted).catch(() => 0);
}

/** Removes the notifications of these chats (ids of people or groups; any falsy id is skipped). */
export function clearChatNotifications(...chatIds) {
  return clearNotificationKeys(chatIds.filter(Boolean).map(chatThreadKey));
}

/** Signing out: every notification goes. */
export function clearAllNotifications() {
  const native = tray();
  if (!native?.clearAll) return Promise.resolve(false);
  return native.clearAll().catch(() => false);
}

/**
 * Shows one of Flick's own alerts (Android), e.g. "Chat backup paused". A newer alert with the same
 * `tag` replaces it, and clearNotificationKeys([tag]) removes it. Tapping it opens `url`
 * (flick://…, handled in App.tsx). Resolves true if it was shown (false: notifications are off,
 * or this build has no native support).
 */
export function showAppAlert({ tag, title, body, url }) {
  const native = tray();
  if (!native?.showAlert || !tag) return Promise.resolve(false);
  return native.showAlert(tag, title || '', body || '', url || 'flick://').then(
    (shown) => shown === true,
    () => false
  );
}
