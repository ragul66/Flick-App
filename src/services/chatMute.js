/**
 * Muted chats (like WhatsApp): no notifications from one person or group for 8 hours, 1 week or
 * always. The server does the real work (Flick-Backend/mute.py): it doesn't send the push, so this
 * also holds while Flick is closed. Calls still ring, and messages still count as unread.
 *
 * The chat list is where the state lives (`muted` and `muted_until` on each chat, synced across my
 * devices). ChatListScreen hands it over with syncMutes, so an open chat knows it too.
 */

import { useEffect, useState } from 'react';

import { muteChatApi } from './api';
import { chatSocket } from './chatSocket';
import { appAlert } from './dialog';
import { daysAgo, formatClock, serverDate } from './time';

let mutes = new Map(); // chat id -> { muted, muted_until }
const listeners = new Set();

/** Is this chat ({ muted, muted_until }) muted right now? No end time = always. */
export const isMuted = (chat) =>
  !!chat?.muted && (!chat.muted_until || serverDate(chat.muted_until).getTime() > Date.now());

/** "Off", "Always", "Until 9:30 PM", "Until tomorrow, 9:30 PM" or "Until 28 Dec". */
export function muteLabel(chat) {
  if (!isMuted(chat)) return 'Off';
  if (!chat.muted_until) return 'Always';
  const until = serverDate(chat.muted_until);
  const days = -daysAgo(until);
  if (days <= 0) return `Until ${formatClock(until)}`;
  if (days === 1) return `Until tomorrow, ${formatClock(until)}`;
  return `Until ${until.toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
}

const publish = (next) => {
  mutes = next;
  listeners.forEach((fn) => fn());
};

/** The chat list changed: remember which chats are muted. */
export function syncMutes(chats) {
  const next = new Map();
  chats.forEach((c) => c?.muted && next.set(String(c.id), { muted: true, muted_until: c.muted_until || null }));
  const same =
    next.size === mutes.size && [...next].every(([id, m]) => mutes.has(id) && mutes.get(id).muted_until === m.muted_until);
  if (!same) publish(next);
}

/** Is the chat with this person or group muted? */
export const isChatMuted = (chatId) => isMuted(mutes.get(String(chatId)));

/** For screens: { muted, label } of a chat, kept up to date. */
export function useChatMute(chatId) {
  const read = () => mutes.get(String(chatId)) || null;
  const [state, setState] = useState(read);
  useEffect(() => {
    const update = () => setState(mutes.get(String(chatId)) || null);
    update();
    listeners.add(update);
    return () => listeners.delete(update);
  }, [chatId]);
  return { muted: isMuted(state), label: muteLabel(state) };
}

/** Mutes ('8h' | '1w' | 'always') or unmutes ('off') chats. Resolves { ok, error }. */
export async function setChatsMuted(chatIds, duration) {
  const results = await Promise.all(chatIds.map((id) => muteChatApi(id, duration)));
  const next = new Map(mutes);
  results.forEach((res, i) => {
    if (!res.ok) return;
    const state = { muted: !!res.data?.muted, muted_until: res.data?.muted_until || null };
    if (state.muted) next.set(String(chatIds[i]), state);
    else next.delete(String(chatIds[i]));
  });
  publish(next);
  // The chat list updates the same way as when another of my devices did it
  results.forEach((res, i) => {
    if (res.ok) chatSocket.notifyListeners({ type: 'chat_muted', data: { ...res.data, peer_id: String(chatIds[i]) } });
  });
  const failed = results.find((r) => !r.ok);
  return failed ? { ok: false, error: failed.error } : { ok: true, error: null };
}

const change = async (chatIds, duration, onDone) => {
  const res = await setChatsMuted(chatIds, duration);
  if (res.ok) onDone?.(duration);
  else
    appAlert(
      duration === 'off' ? 'Couldn’t unmute' : 'Couldn’t mute',
      // Nobody has written in this chat yet, so the server doesn't have it
      res.error === 'Chat not found' ? 'You can mute a chat once there are messages in it.' : res.error || 'Check your connection and try again.'
    );
};

/** Muted: turns notifications back on. Not muted: asks for how long. `onDone(duration)` after it worked. */
export function toggleMute(chatIds, muted, onDone) {
  if (!chatIds.length) return;
  if (muted) {
    change(chatIds, 'off', onDone);
    return;
  }
  // Stacked buttons list the last one on top: 8 hours first, Cancel at the bottom
  appAlert(
    chatIds.length > 1 ? `Mute ${chatIds.length} chats?` : 'Mute notifications?',
    'New messages won’t make a sound or show a notification. Calls will still ring.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Always', onPress: () => change(chatIds, 'always', onDone) },
      { text: '1 week', onPress: () => change(chatIds, '1w', onDone) },
      { text: '8 hours', onPress: () => change(chatIds, '8h', onDone) },
    ]
  );
}
