/**
 * My stickers (pictures I added, or saved from a chat) and the ones I sent lately.
 *
 * Kept on this phone, one list per account (signing in with another account on the same phone
 * shows that account's own stickers). A picture is uploaded once, when it's added: sending it
 * afterwards only sends its URL, so a sticker goes out instantly, also on a slow connection.
 */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getAuthSession, uploadImageApi } from './api';
import { builtInSticker } from '../data/stickers';

const KEY_PREFIX = 'flick_stickers_v1_';
export const MAX_MY_STICKERS = 120;
export const MAX_RECENT_STICKERS = 16;
const IMAGE_EXTS = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/jpeg': 'jpg', 'image/jpg': 'jpg' };

let state = { mine: [], recent: [] };
let loadedFor = null; // the account whose lists are in `state`
let loading = null;
const listeners = new Set();

const accountId = () => {
  const id = getAuthSession()?.user?.id;
  return id ? String(id) : null;
};

const emit = () => listeners.forEach((l) => l(state));

const persist = async () => {
  if (!loadedFor) return;
  try {
    await AsyncStorage.setItem(KEY_PREFIX + loadedFor, JSON.stringify(state));
  } catch (_) {}
};

// Only well-formed entries: a built-in one we still have, or a picture with a URL
const cleanList = (list, max) =>
  (Array.isArray(list) ? list : [])
    .filter((s) => s && s.id && (s.url ? typeof s.url === 'string' : !!builtInSticker(s.id)))
    .slice(0, max);

/** Loads the signed-in account's stickers (once per account). */
export function loadStickers() {
  const id = accountId();
  if (!id) {
    state = { mine: [], recent: [] };
    loadedFor = null;
    emit();
    return Promise.resolve(state);
  }
  if (loadedFor === id) return Promise.resolve(state);
  if (loading?.id === id) return loading.promise;
  const promise = (async () => {
    let saved = null;
    try {
      saved = JSON.parse((await AsyncStorage.getItem(KEY_PREFIX + id)) || 'null');
    } catch (_) {}
    if (accountId() !== id) return state; // signed out meanwhile
    state = {
      mine: cleanList(saved?.mine, MAX_MY_STICKERS),
      recent: cleanList(saved?.recent, MAX_RECENT_STICKERS),
    };
    loadedFor = id;
    loading = null;
    emit();
    return state;
  })();
  loading = { id, promise };
  return promise;
}

export const getStickers = () => state;

const sameSticker = (a, b) => a.id === b.id || (!!a.url && a.url === b.url);

/** Puts a sticker I just sent first in "Recent". */
export async function noteRecentSticker(sticker) {
  if (!sticker?.id) return;
  await loadStickers();
  const entry = sticker.url ? { id: sticker.id, url: sticker.url } : { id: sticker.id };
  state = { ...state, recent: [entry, ...state.recent.filter((s) => !sameSticker(s, entry))].slice(0, MAX_RECENT_STICKERS) };
  emit();
  await persist();
}

const newId = () => `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

async function addToMine(url) {
  await loadStickers();
  const existing = state.mine.find((s) => s.url === url);
  if (existing) return { ok: true, existed: true, sticker: existing };
  if (state.mine.length >= MAX_MY_STICKERS) {
    return { ok: false, error: `You can keep up to ${MAX_MY_STICKERS} stickers. Remove one to add another.` };
  }
  const sticker = { id: newId(), url, addedAt: Date.now() };
  state = { ...state, mine: [sticker, ...state.mine] };
  emit();
  await persist();
  return { ok: true, sticker };
}

/**
 * Adds a picture from the photo picker (an image-picker asset) as one of my stickers: uploads it,
 * then keeps its URL. Returns { ok, sticker } or { ok: false, error }.
 */
export async function addStickerFromAsset(asset) {
  if (!asset?.uri && !asset?.base64) return { ok: false, error: 'That picture couldn’t be read' };
  if (state.mine.length >= MAX_MY_STICKERS) {
    return { ok: false, error: `You can keep up to ${MAX_MY_STICKERS} stickers. Remove one to add another.` };
  }
  const ext = IMAGE_EXTS[String(asset.type || '').toLowerCase()] || 'jpg';
  const uploaded = await uploadImageApi(asset.base64 || null, ext, { fileUri: asset.uri || null });
  const url = uploaded?.media_url || uploaded?.url;
  if (!url) return { ok: false, error: 'Couldn’t upload the sticker. Check your connection and try again.' };
  return addToMine(url);
}

/** "Add to my stickers" on a picture sticker someone sent me (it's on the server already). */
export async function saveStickerFromChat(sticker) {
  if (!sticker?.url) return { ok: false, error: 'Only picture stickers can be saved' };
  return addToMine(sticker.url);
}

export const isInMyStickers = (url) => !!url && state.mine.some((s) => s.url === url);

/** Removes one of my stickers (messages already sent with it keep showing it). */
export async function removeMySticker(id) {
  await loadStickers();
  state = {
    ...state,
    mine: state.mine.filter((s) => s.id !== id),
    recent: state.recent.filter((s) => s.id !== id),
  };
  emit();
  await persist();
}

/** My stickers and recents, kept up to date. */
export function useStickers() {
  const [value, setValue] = useState(state);
  useEffect(() => {
    listeners.add(setValue);
    loadStickers().then(setValue).catch(() => {});
    return () => listeners.delete(setValue);
  }, []);
  return value;
}

// For tests
export const __resetStickersForTests = () => {
  state = { mine: [], recent: [] };
  loadedFor = null;
  loading = null;
};
