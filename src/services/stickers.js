/**
 * My stickers (pictures, GIFs and short videos I added, or saved from a chat) and the ones I sent
 * lately. A video is made into a looping GIF by the server, so every sticker is a picture.
 *
 * Kept on this phone, one list per account (signing in with another account on the same phone
 * shows that account's own stickers). A picture is uploaded once, when it's added: sending it
 * afterwards only sends its URL, so a sticker goes out instantly, also on a slow connection.
 */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { MAX_VIDEO_BYTES, MAX_VIDEO_LABEL, getAuthSession, uploadImageApi, uploadStickerVideoApi } from './api';
import { builtInSticker } from '../data/stickers';

const KEY_PREFIX = 'flick_stickers_v1_';
export const MAX_MY_STICKERS = 120;
export const MAX_RECENT_STICKERS = 16;
// The longest side of a sticker picture: the photo picker shrinks bigger ones to this
export const STICKER_MAX_PX = 512;
const IMAGE_EXTS = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/jpeg': 'jpg', 'image/jpg': 'jpg' };
const MOVING_KINDS = ['gif', 'webp'];
// A video becomes a moving sticker on the server: its first STICKER_CLIP_SECONDS, as a looping GIF
// (Flick-Backend/sticker_video.py). Longer videos aren't taken: they'd be uploaded whole for that.
export const STICKER_CLIP_SECONDS = 5;
export const MAX_STICKER_VIDEO_SECONDS = 15;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** The first `count` bytes of a base64 string (fewer when it's shorter or not base64). */
function headBytes(base64, count) {
  const s = typeof base64 === 'string' ? base64.slice(0, Math.ceil(count / 3) * 4) : '';
  const bytes = [];
  for (let i = 0; i + 3 < s.length; i += 4) {
    const v = [0, 1, 2, 3].map((k) => B64.indexOf(s[i + k]));
    if (v.some((x) => x < 0)) break;
    // 4 base64 digits (6 bits each) are 3 bytes
    const n = ((v[0] * 64 + v[1]) * 64 + v[2]) * 64 + v[3];
    bytes.push(Math.floor(n / 65536), Math.floor(n / 256) % 256, n % 256);
  }
  return bytes;
}

const ascii = (bytes, from, to) => String.fromCharCode(...bytes.slice(from, to));

/**
 * What a picture really is, from its first bytes: 'gif', 'webp', 'png', 'jpg' or null. The photo
 * picker's own `type` can't be trusted for this: on an iPhone it calls a WebP a JPEG, and on Android a
 * GIF it had to shrink (into a still JPEG) is still called a GIF.
 */
export function imageKindOf(base64) {
  const b = headBytes(base64, 12);
  if (b.length < 12) return null;
  if (ascii(b, 0, 4) === 'GIF8') return 'gif';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'webp';
  if (b[0] === 0x89 && ascii(b, 1, 4) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  return null;
}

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
 * then keeps its URL. A GIF or WebP is uploaded exactly as it is, so a moving sticker keeps moving.
 * Returns { ok, sticker } or { ok: false, error }.
 */
export async function addStickerFromAsset(asset) {
  if (!asset?.uri && !asset?.base64) return { ok: false, error: 'That picture couldn’t be read' };
  if (state.mine.length >= MAX_MY_STICKERS) {
    return { ok: false, error: `You can keep up to ${MAX_MY_STICKERS} stickers. Remove one to add another.` };
  }
  const named = IMAGE_EXTS[String(asset.type || '').toLowerCase()] || null;
  const actual = imageKindOf(asset.base64);
  // A GIF or WebP bigger than STICKER_MAX_PX comes back from the picker on Android as a still JPEG:
  // it would stop moving, and a see-through background would turn black
  if (MOVING_KINDS.includes(named) && actual && !MOVING_KINDS.includes(actual)) {
    return {
      ok: false,
      error: `It’s bigger than ${STICKER_MAX_PX} × ${STICKER_MAX_PX} px, so it would stop moving. Choose a GIF or WebP up to ${STICKER_MAX_PX} px.`,
    };
  }
  const ext = actual || named || 'jpg';
  const uploaded = await uploadImageApi(asset.base64 || null, ext, { fileUri: asset.uri || null });
  const url = uploaded?.media_url || uploaded?.url;
  if (!url) return { ok: false, error: 'Couldn’t upload the sticker. Check your connection and try again.' };
  return addToMine(url);
}

/** Whether a photo-picker asset is a video (images never have a duration). */
export const isVideoAsset = (asset) =>
  /^video\//i.test(String(asset?.type || '')) || (asset?.duration != null && !asset?.base64);

/**
 * Adds a short video from the photo picker as one of my stickers: the server makes its first
 * STICKER_CLIP_SECONDS into a looping GIF, which is then kept like any picture sticker.
 * Returns { ok, sticker } or { ok: false, error }.
 */
export async function addStickerFromVideo(asset) {
  if (!asset?.uri) return { ok: false, error: 'That video couldn’t be read' };
  if (state.mine.length >= MAX_MY_STICKERS) {
    return { ok: false, error: `You can keep up to ${MAX_MY_STICKERS} stickers. Remove one to add another.` };
  }
  // Android gives whole seconds (rounded down), an iPhone gives fractions
  if ((Number(asset.duration) || 0) > MAX_STICKER_VIDEO_SECONDS) {
    return {
      ok: false,
      error: `Choose a clip of up to ${MAX_STICKER_VIDEO_SECONDS} seconds. Its first ${STICKER_CLIP_SECONDS} seconds become the moving sticker.`,
    };
  }
  if ((Number(asset.fileSize) || 0) > MAX_VIDEO_BYTES) {
    return { ok: false, error: `Videos can be up to ${MAX_VIDEO_LABEL}. Choose a shorter clip.` };
  }
  const made = await uploadStickerVideoApi(asset);
  if (!made?.ok || !made.media_url) {
    return { ok: false, error: made?.error || 'Couldn’t make a sticker from that video. Try again.' };
  }
  return addToMine(made.media_url);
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
