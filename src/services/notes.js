/**
 * Notes: a short line inside someone's chat in the Chats list, gone after 24 hours (backend notes.py
 * decides who sees what). Kept on the server, cached on the phone so they show at once and offline.
 *
 *   const { mine, notes: others } = useNotes();
 *   await notes.share('miss you', 'partner');    // or 'everyone'; { error } when it didn't work
 *
 * A change on any phone arrives as a `notes_changed` frame (without the text): we ask again.
 */

import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { addAuthListener, apiRequest, getAuthSession } from './api';
import { chatSocket } from './chatSocket';
import { parseServerTime } from './time';

export const MAX_NOTE_CHARS = 60; // same as the server's
export const NOTE_FOR_EVERYONE = 'everyone';
export const NOTE_FOR_PARTNER = 'partner';

const CACHE_KEY = '@flick_notes_v1';
const NONE = { mine: null, notes: [] };
const EXPIRY_CHECK_MS = 30000;

let current = NONE;
let loadedFor = null; // whose saved copy has been read
let inflight = null;
let again = false; // something changed while a request was on its way
const listeners = new Set();

const myId = () => getAuthSession()?.user?.id || null;
const cacheKey = (uid) => `${CACHE_KEY}:${uid}`;

const emit = () => listeners.forEach((fn) => fn(current));

function setCurrent(next) {
  current = next;
  emit();
  const uid = myId();
  if (uid) AsyncStorage.setItem(cacheKey(uid), JSON.stringify(current)).catch(() => {});
}

async function loadCache() {
  const uid = myId();
  if (!uid || loadedFor === uid) return;
  loadedFor = uid;
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(cacheKey(uid))) || 'null');
    // Not if the server has answered, or someone else signed in, meanwhile
    if (saved && current === NONE && myId() === uid) {
      current = { mine: saved.mine || null, notes: Array.isArray(saved.notes) ? saved.notes : [] };
      emit();
    }
  } catch (_) {}
}

async function call(options) {
  try {
    const res = await apiRequest('/api/notes', options);
    let data = null;
    try {
      data = await res.json();
    } catch (_) {}
    if (res.ok) return { data };
    // 404: the server hasn't been updated with notes yet
    const detail = res.status !== 404 && typeof data?.detail === 'string' ? data.detail : null;
    return { error: detail || 'Notes aren’t available right now. Try again later.' };
  } catch (_) {
    return { error: 'No connection. Try again when you are online.' };
  }
}

async function load() {
  const uid = myId();
  const { data } = await call();
  if (data && myId() === uid) setCurrent({ mine: data.mine || null, notes: Array.isArray(data.notes) ? data.notes : [] });
}

export const notes = {
  get: () => current,

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Fresh from the server. Called again while loading, it loads once more afterwards. */
  refresh() {
    if (!myId()) return Promise.resolve();
    if (inflight) {
      again = true;
      return inflight;
    }
    inflight = (async () => {
      do {
        again = false;
        await load();
      } while (again);
    })().finally(() => {
      inflight = null;
    });
    return inflight;
  },

  /** Sets my note (replacing the one I have) for the next 24 hours. */
  async share(text, audience = NOTE_FOR_EVERYONE) {
    const result = await call({ method: 'PUT', body: { text, audience } });
    if (result.data) setCurrent({ ...current, mine: result.data.mine || null });
    return result;
  },

  async remove() {
    const result = await call({ method: 'DELETE' });
    if (result.data) setCurrent({ ...current, mine: null });
    return result;
  },

  /** Forget everything (sign out). */
  reset() {
    current = NONE;
    loadedFor = null;
    emit();
  },
};

// Someone's note changed; pairing and blocking also change whose notes I see. Only while a screen
// shows notes: it asks for them itself when it opens.
const CHANGES = new Set(['notes_changed', 'couple_updated', 'block_changed']);
chatSocket.addListener((frame) => {
  if (!listeners.size) return;
  if (CHANGES.has(frame?.type) || (frame?.type === 'connection_status' && frame.data?.connected)) notes.refresh();
});

// Signed out, or someone else signed in: never show the previous account's notes
let lastUser = null;
addAuthListener?.((session) => {
  const uid = session?.user?.id || null;
  if (uid !== lastUser) {
    lastUser = uid;
    notes.reset();
  }
});

const isLive = (note, now) => !!note && (parseServerTime(note.expires_at)?.getTime() || 0) > now;

/** My note and everyone else's, without the ones whose 24 hours are over. */
export function liveNotes(state, now = Date.now()) {
  return {
    mine: isLive(state.mine, now) ? state.mine : null,
    notes: state.notes.filter((n) => n?.user && isLive(n, now)),
  };
}

export function useNotes() {
  const [state, setState] = useState(() => liveNotes(current));
  useEffect(() => {
    const show = () => setState(liveNotes(current));
    const off = notes.subscribe(show);
    loadCache();
    notes.refresh();
    // A note whose time runs out while the screen is open goes away by itself
    const timer = setInterval(() => {
      const live = liveNotes(current);
      setState((prev) => (prev.notes.length === live.notes.length && !prev.mine === !live.mine ? prev : live));
    }, EXPIRY_CHECK_MS);
    return () => {
      off();
      clearInterval(timer);
    };
  }, []);
  return state;
}
