/**
 * People I blocked, and reporting (Google Play requires both for apps where people talk).
 *
 * The server does the real work (Backend/blocks.py): a blocked person's messages, calls and typing
 * never reach me, also not after I unblock; I can't message or call them until I unblock. This keeps
 * the list on the phone so screens know at once (the chat shows "You blocked this contact" instead of
 * the message box), saved between launches and refreshed from the server when I sign in. Blocking
 * on another of my devices (Flick Web) arrives live as a `block_changed` frame.
 *
 * Started in App.tsx when someone is signed in; cleared on sign-out.
 */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { chatSocket } from './chatSocket';
import { listBlocksApi, reportApi, setBlockedApi } from './api';
import { isSameUser } from '../screens/chat/chatHelpers';

const STORE_KEY = 'flick_blocked_people';

/** Why someone is reported (the server keeps the same list). */
export const REPORT_REASONS = [
  { key: 'spam', label: 'Spam' },
  { key: 'harassment', label: 'Harassment or bullying' },
  { key: 'inappropriate', label: 'Nudity or inappropriate content' },
  { key: 'scam', label: 'Scam or fraud' },
  { key: 'impersonation', label: 'Pretending to be someone else' },
  { key: 'other', label: 'Something else' },
];

// [{ user_id, phone_number, name, avatar_url, avatar_color, blocked_at }]
let people = [];
let loaded = false;
let unsubscribeSocket = null;
const listeners = new Set();

function emit() {
  for (const fn of listeners) {
    try {
      fn(people);
    } catch (_) {
      // a screen's listener failing must not stop the others
    }
  }
}

async function save(next) {
  people = next;
  emit();
  try {
    await AsyncStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch (_) {
    // kept in memory; the server has the real list
  }
}

async function loadSaved() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(STORE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list) && !people.length) {
      people = list;
      emit();
    }
  } catch (_) {
    // nothing saved yet
  }
}

/** Everyone I blocked, newest first. */
export const blockedPeople = () => people;

/** Did I block this person? Takes an account id or a phone number. */
export function isBlocked(idOrPhone) {
  if (!idOrPhone) return false;
  return people.some((p) => isSameUser(p.user_id, idOrPhone) || isSameUser(p.phone_number, idOrPhone));
}

/** Calls `fn(list)` whenever the list changes. Returns an unsubscribe function. */
export function subscribeBlocks(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** For screens: whether this person is blocked, kept up to date. */
export function useBlocked(idOrPhone) {
  const [blocked, setIsBlocked] = useState(() => isBlocked(idOrPhone));
  useEffect(() => {
    setIsBlocked(isBlocked(idOrPhone));
    return subscribeBlocks(() => setIsBlocked(isBlocked(idOrPhone)));
  }, [idOrPhone]);
  return blocked;
}

/** For screens: the whole list, kept up to date. */
export function useBlockedPeople() {
  const [list, setList] = useState(people);
  useEffect(() => {
    setList(people);
    return subscribeBlocks(setList);
  }, []);
  return list;
}

/** The list from the server (it's the truth: Flick Web may have changed it). */
export async function refreshBlocks() {
  await loadSaved();
  const res = await listBlocksApi();
  if (res.ok && Array.isArray(res.data?.blocked)) await save(res.data.blocked);
  return res.ok;
}

/**
 * Blocks or unblocks `person` ({ id or user_id, phone_number, name, avatar_url }).
 * Resolves { ok, error }. The list changes only once the server agrees.
 */
export async function setBlocked(person, blocked) {
  const userId = person?.user_id || person?.id || person?.phone_number;
  if (!userId) return { ok: false, error: 'Unknown contact' };
  const res = await setBlockedApi(userId, blocked);
  if (!res.ok) return { ok: false, error: res.error };
  const serverId = res.data?.user_id || userId;
  const others = people.filter((p) => !isSameUser(p.user_id, serverId) && !isSameUser(p.user_id, userId));
  if (blocked) {
    await save([
      {
        user_id: serverId,
        phone_number: person.phone_number || null,
        name: person.name || person.username || null,
        avatar_url: person.avatar_url || person.avatarUrl || null,
        avatar_color: person.avatar_color || person.avatarColor || null,
        blocked_at: new Date().toISOString(),
      },
      ...others,
    ]);
  } else {
    await save(others);
  }
  return { ok: true, error: null };
}

/**
 * Reports a person ({ userId }) or a group ({ groupId }). The server keeps the chat's last
 * messages for review. `block: true` blocks the person too. Resolves { ok, error }.
 */
export async function report({ userId, groupId, reason, details, block = false, person }) {
  const res = await reportApi({ userId, groupId, reason, details, block: !!(block && userId) });
  if (!res.ok) return { ok: false, error: res.error };
  if (block && userId) {
    const others = people.filter((p) => !isSameUser(p.user_id, userId));
    await save([
      {
        user_id: userId,
        phone_number: person?.phone_number || null,
        name: person?.name || null,
        avatar_url: person?.avatar_url || null,
        avatar_color: person?.avatar_color || null,
        blocked_at: new Date().toISOString(),
      },
      ...others,
    ]);
  }
  return { ok: true, error: null };
}

/** Signed in: load the saved list, refresh it from the server, and follow live changes. */
export function startBlocking() {
  loadSaved().then(() => refreshBlocks().catch(() => {}));
  if (unsubscribeSocket) return;
  unsubscribeSocket = chatSocket.addListener((frame) => {
    if (frame?.type === 'block_changed') refreshBlocks().catch(() => {});
  });
}

/** Signed out: forget the list (the next account has its own). */
export async function stopBlocking() {
  unsubscribeSocket?.();
  unsubscribeSocket = null;
  loaded = false;
  people = [];
  emit();
  try {
    await AsyncStorage.removeItem(STORE_KEY);
  } catch (_) {
    // nothing to clear
  }
}
