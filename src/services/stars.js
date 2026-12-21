/**
 * Starred messages: important ones (an address, a date) kept easy to find. Private to me, on all my
 * devices (Flick-Backend/stars.py). This keeps the ids of my starred messages, so a chat can draw
 * the star; the list screen (StarredScreen) loads the messages themselves from the server.
 *
 * Saved on the phone per account, refreshed from the server when I sign in and when the connection
 * comes back. Started in App.tsx; `suspend` when the session expired, `reset` on log out.
 */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getAuthSession, starMessageApi, starredIdsApi } from './api';
import { chatSocket } from './chatSocket';

const KEY_PREFIX = 'flick_stars_';

let userId = null;
let ids = new Set(); // replaced, never changed in place, so screens notice
let changes = 0; // counts my own changes: a slower answer to an older question is ignored
let unsubscribeSocket = null;
const listeners = new Set();

function publish(next) {
  ids = next;
  listeners.forEach((fn) => fn(ids));
  if (!userId) return;
  const key = KEY_PREFIX + userId;
  (next.size ? AsyncStorage.setItem(key, JSON.stringify([...next])) : AsyncStorage.removeItem(key)).catch(() => {});
}

function apply(messageId, starred) {
  const id = String(messageId);
  if (ids.has(id) === starred) return;
  const next = new Set(ids);
  if (starred) next.add(id);
  else next.delete(id);
  publish(next);
}

/** The ids from the server. Resolves { ok, error }. */
async function refresh() {
  const me = userId;
  const at = changes;
  const res = await starredIdsApi();
  if (res.ok && Array.isArray(res.data?.ids) && me === userId && at === changes) publish(new Set(res.data.ids.map(String)));
  return { ok: res.ok, error: res.error };
}

function forget() {
  unsubscribeSocket?.();
  unsubscribeSocket = null;
  userId = null;
  ids = new Set();
  changes += 1;
  listeners.forEach((fn) => fn(ids));
}

export const stars = {
  /** Signed in: the saved ids at once, then the server's, then live changes from my other devices. */
  async start() {
    const user = getAuthSession()?.user;
    const me = user?.id || user?.phone_number || null;
    if (!me || me === userId) return;
    if (userId) forget();
    userId = me;
    unsubscribeSocket = chatSocket.addListener((frame) => {
      const { type, data } = frame || {};
      if (type === 'message_starred' && data?.message_id) apply(data.message_id, !!data.starred);
      else if (type === 'message_deleted' && data?.message_id) apply(data.message_id, false);
      else if (type === 'connection_status' && data?.connected) refresh();
    });
    try {
      const saved = JSON.parse((await AsyncStorage.getItem(KEY_PREFIX + me)) || '[]');
      if (me === userId && Array.isArray(saved) && saved.length && !ids.size) publish(new Set(saved.map(String)));
    } catch (_) {
      // unreadable: the server has them
    }
    if (me === userId) await refresh();
  },

  refresh,

  has: (messageId) => ids.has(String(messageId)),

  /** Stars or unstars a message. Shown at once, put back if it fails. Resolves { ok, error }. */
  async set(messageId, starred) {
    const before = ids.has(String(messageId));
    changes += 1;
    apply(messageId, starred);
    const res = await starMessageApi(messageId, starred);
    changes += 1;
    if (!res.ok) apply(messageId, before);
    return { ok: res.ok, error: res.error };
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Session expired: the saved ids stay for when this account signs in again. */
  suspend: forget,

  /** Logged out: nothing may be left for the next person on this phone. */
  async reset() {
    forget();
    try {
      const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(KEY_PREFIX));
      if (keys.length) await AsyncStorage.multiRemove(keys);
    } catch (_) {
      // nothing to clear
    }
  },
};

/** For screens: the ids of my starred messages (a Set), kept up to date. */
export function useStarredIds() {
  const [all, setAll] = useState(ids);
  useEffect(() => {
    setAll(ids);
    return stars.subscribe(setAll);
  }, []);
  return all;
}
