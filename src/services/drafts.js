/**
 * Drafts: what someone typed in a chat but hasn't sent. Kept on this phone, one per chat, so it is
 * still in the message box when they come back (also after the app was closed), and shown as
 * "Draft: …" in the chat list. Per account; removed when they log out.
 *
 * Typing saves a moment later, not on every key, and the chat list hears about it then too.
 */

import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getAuthSession } from './api';

const KEY_PREFIX = 'flick_drafts_';
const SAVE_DELAY_MS = 300;

let userId = null;
let map = {}; // chat id -> text
let loading = null; // the one load of this account
let saveTimer = null;
const listeners = new Set();

const currentUser = () => {
  const user = getAuthSession?.()?.user;
  return user?.id || user?.phone_number || null;
};

const emit = () => listeners.forEach((fn) => fn(map));

function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  emit();
  if (!userId) return;
  const key = KEY_PREFIX + userId;
  const filled = Object.keys(map).length > 0;
  (filled ? AsyncStorage.setItem(key, JSON.stringify(map)) : AsyncStorage.removeItem(key)).catch(() => {});
}

function forget() {
  clearTimeout(saveTimer);
  saveTimer = null;
  userId = null;
  map = {};
  loading = null;
}

export const drafts = {
  /** Reads this account's drafts from the phone, once. */
  load() {
    const me = currentUser();
    if (me !== userId) {
      forget();
      userId = me;
    }
    if (!loading) {
      loading = (async () => {
        if (!me) return;
        try {
          const saved = JSON.parse((await AsyncStorage.getItem(KEY_PREFIX + me)) || '{}');
          if (me !== userId || !saved || typeof saved !== 'object') return;
          map = { ...saved, ...map }; // typed while this was loading: newer
          emit();
        } catch (_) {
          // unreadable: start without drafts
        }
      })();
    }
    return loading;
  },

  get: (chatId) => map[String(chatId)] || '',

  /** The message box of this chat changed. An empty text removes the draft at once. */
  set(chatId, text) {
    if (!chatId) return;
    this.load();
    const id = String(chatId);
    const value = String(text || '');
    if (value.trim()) {
      map = { ...map, [id]: value };
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, SAVE_DELAY_MS);
    } else if (id in map) {
      map = { ...map };
      delete map[id];
      save();
    }
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Session expired: the drafts stay on the phone for when this account signs in again. */
  suspend() {
    if (saveTimer) save();
    forget();
    emit();
  },

  /** Logged out: no draft may be left for the next person on this phone. */
  async reset() {
    forget();
    emit();
    try {
      const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(KEY_PREFIX));
      if (keys.length) await AsyncStorage.multiRemove(keys);
    } catch (_) {}
  },
};

/** For screens: every draft, { chatId: text }, kept up to date. */
export function useDrafts() {
  const [all, setAll] = useState(map);
  useEffect(() => {
    const off = drafts.subscribe(setAll);
    setAll(map);
    drafts.load();
    return off;
  }, []);
  return all;
}
