/* global atob, Buffer */
/**
 * API service for Pocket Backend.
 * Handles OTP authentication, user profiles, and chat message history.
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearAllNotifications } from './notificationTray';
import { localStorageService } from './localStorage';
import { resetBackupOnSignOut } from './backup';
import { serverDate } from './time';
import { liveMediaUrl } from './mediaUrl';

// Unified Cloud Backend on Railway (https://flick-backend-production-5d72f9a1.up.railway.app)
export const BASE_URL = 'https://flick-backend-production-5d72f9a1.up.railway.app';
export const WS_BASE_URL = 'wss://flick-backend-production-5d72f9a1.up.railway.app';

const TOKEN_KEY = '@pocket_auth_token';
const PROFILE_KEY = '@pocket_user_profile';
const NEEDS_PROFILE_KEY = '@flick_needs_profile_setup';

// Generous enough for a Render cold start, short enough that the UI never hangs forever
const REQUEST_TIMEOUT_MS = 20000;

// Why the last session ended; the login screen reads this once to explain it
export const SESSION_END = { LOGOUT: 'logout', EXPIRED: 'expired' };

/*
 * This phone's device key: a random id made when you sign in, sent with every request (header
 * X-Flick-Device) and on the socket, so the server knows which of your devices got which message
 * (backend devices.py). Kept until you sign out; a new sign-in makes a new one.
 */
const DEVICE_KEY = '@flick_device_key';
let currentDeviceKey = null;

const newDeviceKey = () => {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let key = 'ph';
  for (let i = 0; i < 24; i++) key += chars[Math.floor(Math.random() * chars.length)];
  return key;
};

/** The device key, or null before signing in. */
export const getDeviceKey = () => currentDeviceKey;

/** Loads this phone's device key, making one if there is none yet. */
export async function ensureDeviceKey() {
  if (currentDeviceKey) return currentDeviceKey;
  try {
    const saved = await AsyncStorage.getItem(DEVICE_KEY);
    if (saved && /^[A-Za-z0-9_-]{8,64}$/.test(saved)) {
      currentDeviceKey = saved;
      return saved;
    }
    currentDeviceKey = newDeviceKey();
    await AsyncStorage.setItem(DEVICE_KEY, currentDeviceKey);
  } catch (e) {
    console.warn('Failed to load the device key:', e);
    currentDeviceKey = currentDeviceKey || newDeviceKey();
  }
  return currentDeviceKey;
}

let currentAuthToken = null;
let currentUserProfile = null;
let needsProfileSetup = false;
let lastSessionEndReason = null;
const authListeners = new Set();

export const addAuthListener = (cb) => {
  if (typeof cb === 'function') {
    authListeners.add(cb);
    return () => authListeners.delete(cb);
  }
  return () => {};
};

const notifyAuthChange = (session) => {
  for (const listener of authListeners) {
    try {
      listener(session);
    } catch (e) {
      console.warn('Auth listener error:', e);
    }
  }
};

const currentSession = () => ({
  token: currentAuthToken,
  user: currentUserProfile,
  needsProfileSetup,
});

/* ----------------------------- JWT helpers ----------------------------- */

function decodeJwtPayload(token) {
  try {
    const parts = String(token).split('.');
    if (parts.length !== 3) return null;
    let base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    // JWTs drop base64 padding; atob in Hermes requires it
    while (base64.length % 4) base64 += '=';
    const decodedStr =
      typeof atob === 'function'
        ? atob(base64)
        : typeof Buffer !== 'undefined'
        ? Buffer.from(base64, 'base64').toString('utf8')
        : null;
    if (!decodedStr) return null;
    const payload = JSON.parse(decodedStr);
    return payload && typeof payload === 'object' ? payload : null;
  } catch (_) {
    return null;
  }
}

const isTokenExpired = (payload) =>
  !!payload && typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now();

/* ----------------------------- Session ----------------------------- */

/**
 * Stores the signed-in session and notifies listeners.
 * `options.needsProfileSetup` marks a brand-new account that still has to pick a name.
 */
export const setAuthSession = async (token, user, options = {}) => {
  // Never resurrect a session that was cleared while a request was in flight
  const nextToken = token || currentAuthToken;
  if (!nextToken) return;

  currentAuthToken = nextToken;
  if (user) currentUserProfile = user;
  await ensureDeviceKey();
  if (typeof options.needsProfileSetup === 'boolean') needsProfileSetup = options.needsProfileSetup;
  lastSessionEndReason = null;

  try {
    await AsyncStorage.setItem(TOKEN_KEY, String(nextToken));
    if (user) {
      await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(user));
    }
    if (typeof options.needsProfileSetup === 'boolean') {
      if (options.needsProfileSetup) {
        await AsyncStorage.setItem(NEEDS_PROFILE_KEY, '1');
      } else {
        await AsyncStorage.removeItem(NEEDS_PROFILE_KEY);
      }
    }
  } catch (e) {
    console.warn('Failed to persist auth session to storage:', e);
  }
  notifyAuthChange(currentSession());
};

/* --------------------------- Staying signed in --------------------------- */

// The phone renews its token once it's this old (it's valid for a year from the last renewal)
export const TOKEN_RENEW_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
let renewing = null;

/**
 * Keeps the phone signed in, like WhatsApp: when the token is more than a week old, asks the
 * server for a fresh one (POST /api/auth/refresh) and quietly swaps it in. Called when the app
 * opens and comes back to the screen. Never signs anyone out: a failure (offline, an older server)
 * just tries again next time; a revoked token is handled by apiFetch's 401 like any request.
 * Resolves to true if the token was renewed.
 */
export function renewSessionIfOld(now = Date.now()) {
  if (renewing) return renewing;
  const token = currentAuthToken;
  const payload = token ? decodeJwtPayload(token) : null;
  if (!payload || typeof payload.iat !== 'number' || now - payload.iat * 1000 < TOKEN_RENEW_AFTER_MS) {
    return Promise.resolve(false);
  }
  renewing = (async () => {
    try {
      const res = await apiFetch('/api/auth/refresh', { method: 'POST', timeoutMs: 15000 });
      if (!res.ok) return false;
      const fresh = (await res.json())?.access_token;
      // Still the same session (not signed out or switched account meanwhile)
      if (!fresh || currentAuthToken !== token) return false;
      currentAuthToken = fresh;
      await AsyncStorage.setItem(TOKEN_KEY, String(fresh));
      return true;
    } catch (_) {
      return false;
    } finally {
      renewing = null;
    }
  })();
  return renewing;
}

/** Called once the new-user profile screen has been completed (or skipped). */
export const markProfileSetupComplete = () =>
  setAuthSession(currentAuthToken, currentUserProfile, { needsProfileSetup: false });

export const loadPersistedAuthSession = async () => {
  try {
    const [rawToken, rawUser, rawNeedsProfile] = await Promise.all([
      AsyncStorage.getItem(TOKEN_KEY),
      AsyncStorage.getItem(PROFILE_KEY),
      AsyncStorage.getItem(NEEDS_PROFILE_KEY),
    ]);

    const token =
      rawToken && rawToken !== 'null' && rawToken !== 'undefined' ? rawToken.trim() : null;
    if (!token) return { token: null, user: null };

    const payload = decodeJwtPayload(token);
    if (isTokenExpired(payload)) {
      await clearAuthSession(SESSION_END.EXPIRED);
      return { token: null, user: null };
    }

    let user = null;
    if (rawUser && rawUser !== 'null' && rawUser !== 'undefined') {
      try {
        const parsed = JSON.parse(rawUser);
        if (parsed && typeof parsed === 'object' && (parsed.id || parsed.phone_number)) {
          user = parsed;
        }
      } catch (_) {}
    }

    // Profile missing or corrupted: recover the identity from the token itself
    if (!user && payload && (payload.sub || payload.phone_number)) {
      const id = String(payload.sub || payload.phone_number);
      user = {
        id,
        phone_number: String(payload.phone_number || payload.sub),
        username: `User ${id.slice(-4)}`,
      };
    }

    // A token we can't tie to any user is unusable; sign out instead of inventing one
    if (!user) {
      await clearAuthSession(SESSION_END.EXPIRED);
      return { token: null, user: null };
    }

    currentAuthToken = token;
    currentUserProfile = user;
    needsProfileSetup = rawNeedsProfile === '1';
    await ensureDeviceKey();
    return { token, user, needsProfileSetup };
  } catch (e) {
    console.warn('Failed to load persisted auth session:', e);
  }
  return { token: null, user: null };
};

export const getAuthSession = () => currentSession();

/** Returns why the previous session ended (once), so the login screen can explain it. */
export const consumeSessionEndReason = () => {
  const reason = lastSessionEndReason;
  lastSessionEndReason = null;
  return reason;
};

export const clearAuthSession = async (reason = SESSION_END.LOGOUT) => {
  const previousUserId = currentUserProfile?.id;
  currentAuthToken = null;
  currentUserProfile = null;
  needsProfileSetup = false;
  lastSessionEndReason = reason;
  try {
    await Promise.all([
      AsyncStorage.removeItem(TOKEN_KEY),
      AsyncStorage.removeItem(PROFILE_KEY),
      AsyncStorage.removeItem(NEEDS_PROFILE_KEY),
    ]);
    if (reason !== SESSION_END.EXPIRED) {
      // Signed out: the next sign-in on this phone is a new device
      currentDeviceKey = null;
      await AsyncStorage.removeItem(DEVICE_KEY);
    }
    // Always clear: even when the profile is unknown (e.g. an expired token found at startup),
    // the previous account's cached chats, calls, statuses and meetings must not reach the next one
    await localStorageService.clearUserSessionDataLocal(previousUserId || null);
    // Stop backing up this account's chats and forget its Google account (the backup stays in Drive)
    await resetBackupOnSignOut();
    clearAllNotifications(); // the previous account's notifications must not stay on screen
  } catch (e) {
    console.warn('Failed to clear persisted auth session:', e);
  }
  notifyAuthChange({ ...currentSession(), reason });
};

/** The server rejected our token (expired, revoked, or the account is gone). */
export const expireSession = async () => {
  if (!currentAuthToken) return;
  console.warn('Session rejected by server, signing out');
  await clearAuthSession(SESSION_END.EXPIRED);
};

/**
 * Signs out on this device: tells the server to stop sending this phone push
 * notifications for the account, then clears everything stored locally.
 */
export async function logoutApi() {
  if (currentAuthToken) {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', timeoutMs: 4000 });
    } catch (_) {
      // Offline is fine: the local session is cleared regardless
    }
  }
  await clearAuthSession(SESSION_END.LOGOUT);
}

/** Permanently deletes the account on the server, then signs out. Throws if the server refuses. */
export async function deleteAccountApi() {
  const response = await apiFetch('/api/auth/me', { method: 'DELETE' });
  if (!response.ok) {
    const data = await readJson(response);
    throw new Error(data.detail || 'Could not delete your account. Please try again.');
  }
  await clearAuthSession(SESSION_END.LOGOUT);
}

/* ----------------------------- Request helper ----------------------------- */

/**
 * fetch() wrapper for every backend call: adds the bearer token and JSON headers,
 * applies a timeout, and signs the user out when the server answers 401.
 */
async function apiFetch(path, { method = 'GET', body, timeoutMs = REQUEST_TIMEOUT_MS, auth = true } = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const tokenUsed = auth ? currentAuthToken : null;

  const headers = { 'Content-Type': 'application/json' };
  if (tokenUsed) headers.Authorization = `Bearer ${tokenUsed}`;
  if (currentDeviceKey) headers['X-Flick-Device'] = currentDeviceKey;

  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      signal: controller.signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // Only expire if the token that failed is still the current one (not a stale request after re-login)
    if (response.status === 401 && tokenUsed && tokenUsed === currentAuthToken) {
      expireSession();
    }
    return response;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('The server took too long to respond. Check your connection and try again.');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Raw request for callers that need the HTTP status (e.g. the outbox's retry rules). */
export const apiRequest = (path, options) => apiFetch(path, options);

/**
 * Tells the server this phone is the account's phone (after signing in, and on every start), with
 * its name and app version. Best-effort: false when it couldn't (it's retried on the next start).
 * @param {{ name?: string | null, appVersion?: string | null, fcmToken?: string | null }} [options]
 * @returns {Promise<boolean>}
 */
export async function registerDeviceApi({ name = null, appVersion = null, fcmToken = null } = {}) {
  try {
    const key = await ensureDeviceKey();
    if (!currentAuthToken || !key) return false;
    const response = await apiFetch('/api/devices/register', {
      method: 'POST',
      body: {
        device_key: key,
        platform: Platform.OS,
        name: name || Platform.constants?.Model || (Platform.OS === 'ios' ? 'iPhone' : 'Android phone'),
        app_version: appVersion,
        fcm_token: fcmToken,
      },
    });
    return response.ok;
  } catch (e) {
    console.warn('registerDeviceApi error:', e?.message);
    return false;
  }
}

/** Largest document (any file: PDF, Word, PowerPoint, …) that can be shared; the server refuses bigger ones too. */
export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
/** How the document limit is written in messages to the user. */
export const MAX_DOCUMENT_LABEL = '50 MB';
/** Largest video that can be sent (the server refuses bigger ones too). */
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
/** How the video limit is written in messages to the user. */
export const MAX_VIDEO_LABEL = '100 MB';

/**
 * How long an upload of this many bytes may take before it's given up (and retried later).
 * Sized for a weak mobile connection (about 2.5 KB/s, roughly 2G / one bar of signal) plus time
 * to connect, so a photo on a slow network gets the time it needs instead of a fixed limit it
 * can never finish within. At least 1 minute, at most 10.
 */
export function uploadTimeoutFor(bytes = 0) {
  const ms = 30000 + Math.max(0, Number(bytes) || 0) * 0.4;
  return Math.round(Math.min(600000, Math.max(60000, ms)));
}

/** Rough size in bytes of what a base64 string decodes to. */
export const base64Bytes = (b64) => Math.floor((String(b64 || '').length * 3) / 4);

/** "file://" form of a local path (the voice recorder may return a bare path). */
export const fileUrl = (uri) => (typeof uri === 'string' && uri.startsWith('/') ? `file://${uri}` : uri);

/**
 * Uploads a file from the phone as a normal file upload (multipart: the file is sent as it is,
 * no base64). `file` = { uri, name, type }. `fields` = extra form fields (e.g. { duration: 4 }).
 * Resolves to the Response, like apiRequest.
 */
export async function apiUploadFile(path, file, { timeoutMs = 300000, fields = null } = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const tokenUsed = currentAuthToken;
  const form = new FormData();
  if (fields) {
    Object.entries(fields).forEach(([key, value]) => {
      if (value !== undefined && value !== null) form.append(key, String(value));
    });
  }
  form.append('file', { uri: fileUrl(file.uri), name: file.name || 'file', type: file.type || 'application/octet-stream' });
  try {
    // No Content-Type header: fetch adds multipart/form-data with its boundary
    const response = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        ...(tokenUsed ? { Authorization: `Bearer ${tokenUsed}` } : {}),
        ...(currentDeviceKey ? { 'X-Flick-Device': currentDeviceKey } : {}),
      },
      body: form,
      signal: controller.signal,
    });
    if (response.status === 401 && tokenUsed && tokenUsed === currentAuthToken) {
      expireSession();
    }
    return response;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('The upload took too long. It will be tried again.');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

const readJson = async (response) => {
  try {
    return await response.json();
  } catch (_) {
    return {};
  }
};

const absoluteMediaUrl = (data) => {
  if (data?.media_url && !data.media_url.startsWith('http')) {
    data.media_url = `${BASE_URL}${data.media_url}`;
  }
  return data;
};

/**
 * Delta sync endpoint: fetches created, updated, and deleted conversations since cursor.
 */
export async function syncConversationsApi(cursor = null, limit = 50) {
  try {
    const queryParts = [];
    if (cursor) queryParts.push(`cursor=${encodeURIComponent(cursor)}`);
    if (limit) queryParts.push(`limit=${encodeURIComponent(limit)}`);
    const qs = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';

    const response = await apiFetch(`/api/sync/conversations${qs}`);
    if (!response.ok) {
      throw new Error(`Sync failed with HTTP status ${response.status}`);
    }
    return await response.json();
  } catch (error) {
    console.warn('syncConversationsApi error:', error.message);
    throw error;
  }
}

/**
 * Sends OTP to the given phone number.
 */
export async function sendOtpApi(phoneNumber) {
  try {
    const response = await apiFetch('/api/auth/send-otp', {
      method: 'POST',
      auth: false,
      body: { phone_number: phoneNumber },
    });
    const data = await readJson(response);
    if (!response.ok) {
      throw new Error(data.detail || 'Failed to send OTP');
    }
    return data;
  } catch (error) {
    console.warn('sendOtpApi error:', error.message);
    throw error;
  }
}

/**
 * Verifies OTP and returns user profile + JWT token. Stores the session on success.
 */
export async function verifyOtpApi(phoneNumber, otpCode) {
  try {
    const response = await apiFetch('/api/auth/verify-otp', {
      method: 'POST',
      auth: false,
      body: {
        phone_number: phoneNumber,
        // No username: new accounts start as "User 1234" (from their number) until they pick a name
        otp_code: otpCode,
      },
    });
    const data = await readJson(response);
    if (!response.ok) {
      throw new Error(data.detail || 'Invalid OTP code');
    }
    await setAuthSession(data.access_token, data.user, {
      needsProfileSetup: data.is_new_user === true,
    });
    return data;
  } catch (error) {
    console.warn('verifyOtpApi error:', error.message);
    throw error;
  }
}

/**
 * Fetches available contacts and conversations.
 */
export async function getContactsApi() {
  try {
    const response = await apiFetch('/api/users');
    if (!response.ok) {
      return [];
    }
    return await response.json();
  } catch (error) {
    console.warn('getContactsApi error:', error.message);
    return [];
  }
}

/**
 * Matches device phone numbers against registered Pocket users.
 */
export async function syncContactsApi(phoneNumbers = []) {
  try {
    const response = await apiFetch('/api/contacts/sync', {
      method: 'POST',
      body: { phone_numbers: phoneNumbers },
    });
    if (!response.ok) {
      return [];
    }
    const data = await response.json();
    return data.registered_users || [];
  } catch (error) {
    console.warn('syncContactsApi error:', error.message);
    return [];
  }
}

/**
 * Same lookup as syncContactsApi (at most 500 numbers), but throws when the check fails, so
 * callers can tell "nobody is on Flick" from "couldn't check".
 */
export async function checkNumbersOnFlickApi(phoneNumbers) {
  const response = await apiFetch('/api/contacts/sync', {
    method: 'POST',
    body: { phone_numbers: phoneNumbers },
  });
  if (!response.ok) {
    const error = new Error(`Contact check failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  const data = await readJson(response);
  return data.registered_users || [];
}

/**
 * Tells the server which of your contacts are on Flick (their numbers only), so Flick Web can list
 * them. An empty list clears it. Best effort: returns false on failure.
 */
export async function saveContactsOnFlickApi(phoneNumbers) {
  try {
    const response = await apiFetch('/api/contacts/on-flick', {
      method: 'PUT',
      body: { phone_numbers: phoneNumbers },
    });
    return response.ok;
  } catch (_) {
    return false;
  }
}

/**
 * Registers device FCM Push Token with the backend for background notifications.
 * The server attaches it to the account in the bearer token.
 */
export async function updateFcmTokenApi(fcmToken) {
  if (!fcmToken || !currentAuthToken) return false;
  try {
    const response = await apiFetch('/api/users/fcm-token', {
      method: 'POST',
      body: { fcm_token: fcmToken },
    });
    return response.ok;
  } catch (error) {
    console.warn('updateFcmTokenApi error:', error.message);
    return false;
  }
}

/**
 * Sends the settings the server has to enforce for other people
 * (last seen, read receipts, push notification behaviour).
 */
export async function syncPreferencesApi(prefs) {
  if (!currentAuthToken || !prefs) return false;
  try {
    const response = await apiFetch('/api/users/preferences', {
      method: 'PUT',
      body: {
        last_seen: prefs.lastSeen === 'nobody' ? 'nobody' : 'everyone',
        read_receipts: !!prefs.readReceipts,
        msg_notifications: !!prefs.msgNotifications,
        preview: !!prefs.preview,
        sound: !!prefs.sound,
      },
    });
    return response.ok;
  } catch (error) {
    console.warn('syncPreferencesApi error:', error.message);
    return false;
  }
}

/**
 * Tells the server these messages reached this phone (as push notifications, while the app was in
 * the background or closed), so their senders see grey double ticks right away, like WhatsApp.
 * Works from the push handler with the app closed: the saved sign-in is loaded first if needed.
 */
export async function markDeliveredApi({ messageIds = [], groupIds = [] } = {}) {
  const message_ids = messageIds.filter(Boolean).map(String);
  const group_ids = groupIds.filter(Boolean).map(String);
  if (!message_ids.length && !group_ids.length) return false;
  try {
    if (!currentAuthToken) await loadPersistedAuthSession();
    if (!currentAuthToken) return false;
    const response = await apiFetch('/api/messages/delivered', {
      method: 'POST',
      body: { message_ids, group_ids },
      timeoutMs: 10000,
    });
    return response.ok;
  } catch (error) {
    console.warn('markDeliveredApi error:', error.message);
    return false;
  }
}

/**
 * Fetches conversation message history with pagination.
 * Returns the server's list (possibly empty: nothing on the server), or null when the
 * request failed, so callers never mistake "offline" for "everything was deleted".
 *
 * `before`: the id of the oldest message already loaded; the server answers with the page
 * before it (can't skip messages when new ones arrive meanwhile, unlike `offset`). `offset` is
 * still sent: servers from before `before` existed use it instead.
 */
export async function getMessagesApi(otherUserId, limit = 30, offset = 0, before = null) {
  try {
    const cursor = before ? `&before=${encodeURIComponent(before)}` : '';
    const response = await apiFetch(
      `/api/messages/${encodeURIComponent(otherUserId)}?limit=${limit}&offset=${offset}${cursor}`
    );
    if (!response.ok) {
      return null;
    }
    const data = await response.json();
    return Array.isArray(data) ? data : null;
  } catch (error) {
    console.warn('getMessagesApi error:', error.message);
    return null;
  }
}

/**
 * Uploads image / photo to Cloud Backend. With `fileUri` (the picked photo on the phone) the file
 * is sent as it is, a third smaller than base64; if that can't be done, the base64 copy is sent.
 */
export async function uploadImageApi(imageBase64, ext = 'jpg', { fileUri = null } = {}) {
  try {
    if (!imageBase64 && !fileUri) return null;
    if (fileUri) {
      try {
        const type = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
        const fileResponse = await apiUploadFile(
          '/api/upload/image',
          { uri: fileUri, name: `photo.${ext}`, type },
          { timeoutMs: uploadTimeoutFor(base64Bytes(imageBase64) || 2 * 1024 * 1024), fields: { ext } }
        );
        if (fileResponse.ok) return absoluteMediaUrl(await fileResponse.json());
        if (!imageBase64 || fileResponse.status === 401 || fileResponse.status === 413 || fileResponse.status === 429) {
          return null;
        }
      } catch (e) {
        if (!imageBase64) throw e;
      }
    }
    const response = await apiFetch('/api/upload/image', {
      method: 'POST',
      timeoutMs: uploadTimeoutFor(String(imageBase64).length),
      body: {
        image_base64: imageBase64,
        ext: ext,
      },
    });
    if (!response.ok) {
      return null;
    }
    return absoluteMediaUrl(await response.json());
  } catch (error) {
    console.warn('uploadImageApi error:', error.message);
    return null;
  }
}

// The server turns the clip into a GIF: allow for that on top of the upload itself
const STICKER_CONVERT_MS = 90000;

/**
 * Sends a short video (a picker asset: uri, type, fileName, fileSize) to be made into a moving
 * sticker: the server keeps its first seconds as a looping GIF. Returns { ok: true, media_url }
 * or { ok: false, error } with the server's reason when it gave one (too big, unreadable, ...).
 */
export async function uploadStickerVideoApi({ uri, type, fileName, fileSize } = {}) {
  if (!uri) return { ok: false, error: 'That video couldn’t be read' };
  const file = { uri, name: fileName || 'clip.mp4', type: type || 'video/mp4' };
  let response;
  try {
    response = await apiUploadFile('/api/upload/sticker-video', file, {
      timeoutMs: uploadTimeoutFor(fileSize || 0) + STICKER_CONVERT_MS,
    });
  } catch (error) {
    console.warn('uploadStickerVideoApi error:', error.message);
    return { ok: false, error: 'Couldn’t upload the video. Check your connection and try again.' };
  }
  let data = {};
  try {
    data = (await response.json()) || {};
  } catch (_) {}
  if (response.ok && data.media_url) return { ok: true, ...absoluteMediaUrl(data) };
  // The server's reasons are written for people (a crash's and a sign-in error's aren't)
  const { status } = response;
  const reason = (status < 500 && status !== 401) || status === 503 ? data.detail : null;
  return {
    ok: false,
    error: typeof reason === 'string' && reason ? reason : 'Couldn’t make a sticker from that video. Try again.',
  };
}

/**
 * Uploads recorded voice audio to Cloud Backend.
 */
export async function uploadAudioApi(audioBase64, duration = 0) {
  try {
    const response = await apiFetch('/api/upload/audio', {
      method: 'POST',
      timeoutMs: uploadTimeoutFor(String(audioBase64 || '').length),
      body: {
        audio_base64: audioBase64,
        duration: duration,
      },
    });
    if (!response.ok) {
      return null;
    }
    return absoluteMediaUrl(await response.json());
  } catch (error) {
    console.warn('uploadAudioApi error:', error.message);
    return null;
  }
}

/**
 * Sends a message via REST API with optional reply_to metadata.
 */
export async function sendMessageApi(receiverId, content, tempMsgId = null, replyTo = null, metadata = null) {
  try {
    // 15-second timeout guard to prevent indefinite hang on Render cold-start or slow networks
    const response = await apiFetch('/api/messages/send', {
      method: 'POST',
      timeoutMs: 15000,
      body: {
        receiver_id: receiverId,
        content: content,
        temp_msg_id: tempMsgId,
        reply_to: replyTo,
        metadata: metadata,
      },
    });
    if (!response.ok) {
      return null;
    }
    return await response.json();
  } catch (error) {
    console.warn('sendMessageApi error:', error.message);
    return null;
  }
}

/**
 * Updates the signed-in user's profile details (username, avatar_url, avatar_color, quote).
 */
export async function updateProfileApi({ username, avatar_url, avatar_color, quote }) {
  try {
    const tokenAtStart = currentAuthToken;
    const response = await apiFetch('/api/users/profile', {
      method: 'PUT',
      body: {
        username,
        avatar_url,
        avatar_color,
        quote,
      },
    });
    const data = await readJson(response);

    if (!response.ok) {
      throw new Error(data?.detail || `Failed to update profile (${response.status})`);
    }
    if (data && typeof data === 'object' && tokenAtStart && tokenAtStart === currentAuthToken) {
      await setAuthSession(currentAuthToken, { ...(currentUserProfile || {}), ...data });
    }
    return data;
  } catch (error) {
    console.warn('updateProfileApi error:', error.message);
    throw error;
  }
}

/**
 * Fetches current authenticated user profile.
 * Returns the cached profile when offline; a 401 signs the user out (via apiFetch).
 */
export async function getMyProfileApi() {
  const tokenAtStart = currentAuthToken;
  if (!tokenAtStart) return currentUserProfile;
  try {
    const response = await apiFetch('/api/auth/me');
    if (!response.ok) {
      return currentUserProfile;
    }
    const data = await response.json();
    if (data && data.id && tokenAtStart === currentAuthToken) {
      await setAuthSession(currentAuthToken, { ...(currentUserProfile || {}), ...data });
    }
    return currentUserProfile;
  } catch (error) {
    console.warn('getMyProfileApi error:', error.message);
    return currentUserProfile;
  }
}

/**
 * Safely resolves avatar URLs to full accessible URLs (handling relative /uploads/... paths).
 */
export function getResolvedAvatarUrl(url) {
  if (!url) return null;
  const trimmed = String(url).trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('file:')
  ) {
    return liveMediaUrl(trimmed);
  }
  const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${BASE_URL}${cleanPath}`;
}

/**
 * Fetches another user's public profile by user ID or phone number.
 */
export async function getUserProfileApi(userId) {
  if (!userId) return null;
  try {
    const response = await apiFetch(`/api/users/profile/${encodeURIComponent(userId)}`);
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.warn('getUserProfileApi error:', error.message);
    return null;
  }
}

/**
 * Creates a new status story on the backend.
 * Returns the created status, or null when it wasn't posted (offline or refused), so callers
 * must check the result before telling the user it was posted.
 */
export async function createStatusApi({ type = 'image', media_url = null, caption = null, bg_gradient = '#1E293B' }) {
  try {
    const response = await apiFetch('/api/statuses', {
      method: 'POST',
      body: {
        type,
        media_url,
        caption,
        bg_gradient,
      },
    });
    if (!response.ok) {
      return null;
    }
    return await response.json();
  } catch (error) {
    console.warn('createStatusApi error:', error.message);
    return null;
  }
}

/**
 * Fetches the active status feed (my statuses + contacts) from the backend.
 */
export async function getStatusFeedApi() {
  try {
    const response = await apiFetch('/api/statuses/feed');
    if (!response.ok) {
      return null;
    }
    return await response.json();
  } catch (error) {
    console.warn('getStatusFeedApi error:', error.message);
    return null;
  }
}

/**
 * Records that a status has been viewed.
 */
export async function markStatusViewedApi(statusId) {
  if (!statusId) return null;
  try {
    const response = await apiFetch(`/api/statuses/${encodeURIComponent(statusId)}/view`, {
      method: 'POST',
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.warn('markStatusViewedApi error:', error.message);
    return null;
  }
}

/**
 * Deletes a status from the backend database.
 * true when it's gone (deleted now, or the server no longer has it); false when the request failed.
 */
export async function deleteStatusApi(statusId) {
  if (!statusId) return false;
  try {
    const response = await apiFetch(`/api/statuses/${encodeURIComponent(statusId)}`, {
      method: 'DELETE',
    });
    // 404: already deleted or expired on the server, so there's nothing left to remove
    return response.ok || response.status === 404;
  } catch (error) {
    console.warn('deleteStatusApi error:', error.message);
    return false;
  }
}

/**
 * Edits a message on the backend and updates database.
 */
export async function editMessageApi(messageId, newContent) {
  if (!messageId || !newContent) return null;
  try {
    const response = await apiFetch(`/api/messages/${encodeURIComponent(messageId)}`, {
      method: 'PUT',
      body: { content: newContent },
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.warn('editMessageApi error:', error.message);
    return null;
  }
}

/**
 * I opened a view-once photo / video: the server deletes its file and marks the message opened
 * for both of us. Resolves to true once that's done (or there's nothing left to do: the message
 * is gone, or isn't view-once), false when it should be tried again (offline, server error).
 */
export async function markViewOnceOpenedApi(messageId) {
  try {
    const response = await apiFetch(`/api/messages/${encodeURIComponent(String(messageId))}/view-once/opened`, {
      method: 'POST',
      timeoutMs: 15000,
    });
    return response.ok || response.status === 404 || response.status === 400;
  } catch (error) {
    console.warn('markViewOnceOpenedApi error:', error.message);
    return false;
  }
}

/**
 * Deletes a message on the backend for me or for everyone.
 */
export async function deleteMessageApi(messageId, forEveryone = true) {
  if (!messageId) return false;
  try {
    const response = await apiFetch(
      `/api/messages/${encodeURIComponent(messageId)}?for_everyone=${forEveryone}`,
      { method: 'DELETE' }
    );
    return response.ok;
  } catch (error) {
    console.warn('deleteMessageApi error:', error.message);
    return false;
  }
}

/**
 * Voice Calling REST Signaling Endpoints
 */
async function postCallSignal(path, payload) {
  try {
    const res = await apiFetch(path, { method: 'POST', timeoutMs: 10000, body: payload });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.warn(`${path} error:`, e?.message || e);
    return null;
  }
}

/**
 * Starts a call. null when the server couldn't be reached; { refused: reason } when the server
 * says no (for example, they aren't in your contacts and haven't messaged or called you).
 */
export async function sendCallOfferApi(payload) {
  try {
    const res = await apiFetch('/api/call/offer', { method: 'POST', timeoutMs: 10000, body: payload });
    if (res.ok) return await res.json();
    if (res.status >= 400 && res.status < 500) {
      const body = await readJson(res);
      return { refused: typeof body?.detail === 'string' ? body.detail : 'This call can’t be made.' };
    }
    return null;
  } catch (e) {
    console.warn('/api/call/offer error:', e?.message || e);
    return null;
  }
}
export const sendCallAnswerApi = (payload) => postCallSignal('/api/call/answer', payload);
export const sendCallRejectApi = (payload) => postCallSignal('/api/call/reject', payload);
export const sendCallEndApi = (payload) => postCallSignal('/api/call/end', payload);

/** STUN/TURN servers for WebRTC calls (TURN credentials are short-lived and per user). */
export async function getIceServersApi() {
  try {
    const res = await apiFetch('/api/call/ice-servers', { timeoutMs: 8000 });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

export async function getCallStatusApi(callId) {
  if (!callId) return null;
  try {
    const res = await apiFetch(`/api/call/status/${encodeURIComponent(callId)}`, { timeoutMs: 10000 });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

/**
 * ============================================================================
 * Calendar & Meetings Collaboration APIs (Microsoft Teams / Arattai Inspired)
 * ============================================================================
 */

export async function getMeetingsApi(params = {}) {
  try {
    const query = new URLSearchParams();
    if (params.date_str) query.append('date_str', params.date_str);
    if (params.start_date) query.append('start_date', params.start_date);
    if (params.end_date) query.append('end_date', params.end_date);
    if (params.status) query.append('status', params.status);

    const qs = query.toString();
    const res = await apiFetch(`/api/meetings${qs ? `?${qs}` : ''}`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        // Cache to local storage
        localStorageService.saveMeetingsLocal(data);
        return data;
      }
    }
  } catch (e) {
    console.warn('getMeetingsApi network fallback:', e.message);
  }

  // Offline / Local fallback
  const localList = await localStorageService.getMeetingsLocal();
  if (params.date_str && Array.isArray(localList)) {
    return localList.filter((m) => m.start_time && m.start_time.startsWith(params.date_str));
  }
  return localList || [];
}

// Thrown by the meeting calls below so the screen never reports a change the server didn't make
export const MEETING_OFFLINE_MESSAGE = 'Couldn’t save — check your connection and try again.';

async function meetingRequest(path, options) {
  let res;
  try {
    res = await apiFetch(path, options);
  } catch (e) {
    console.warn(`${path} network error:`, e?.message);
    throw new Error(MEETING_OFFLINE_MESSAGE);
  }
  const data = await readJson(res);
  if (!res.ok) {
    const error = new Error(
      typeof data?.detail === 'string' ? data.detail : `Couldn’t save the meeting (${res.status}). Try again.`
    );
    error.status = res.status;
    throw error;
  }
  return data;
}

/**
 * Creates a meeting on the server and caches it. Throws when the server can't be reached or
 * refuses, and then leaves the local copy untouched: a meeting saved only on this phone would be
 * wiped by the next online refresh, so it's never presented as scheduled.
 */
export async function createMeetingApi(meetingData) {
  const created = await meetingRequest('/api/meetings', { method: 'POST', body: meetingData });
  await localStorageService.addMeetingLocal(created);
  return created;
}

/** Updates a meeting on the server, then the local copy. Throws on failure (local copy unchanged). */
export async function updateMeetingApi(meetingId, updateData) {
  const updated = await meetingRequest(`/api/meetings/${encodeURIComponent(meetingId)}`, {
    method: 'PUT',
    body: updateData,
  });
  await localStorageService.updateMeetingLocal(meetingId, updated);
  return updated;
}

/** Deletes a meeting on the server, then locally. Throws on failure (local copy unchanged). */
export async function deleteMeetingApi(meetingId) {
  try {
    await meetingRequest(`/api/meetings/${encodeURIComponent(meetingId)}`, { method: 'DELETE' });
  } catch (e) {
    // 404: the server doesn't have it (already deleted, or an old phone-only copy), so just drop it
    if (e?.status !== 404) throw e;
  }
  await localStorageService.deleteMeetingLocal(meetingId);
  return true;
}

export async function checkMeetingConflictsApi(startTime, endTime, excludeId = null) {
  try {
    const res = await apiFetch('/api/meetings/check-conflicts', {
      method: 'POST',
      body: {
        start_time: startTime,
        end_time: endTime,
        exclude_meeting_id: excludeId,
      },
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (e) {
    console.warn('checkMeetingConflictsApi network fallback:', e.message);
  }

  // Local conflict check
  const list = await localStorageService.getMeetingsLocal();
  const sTime = new Date(startTime).getTime();
  const eTime = new Date(endTime).getTime();
  const conflicts = list.filter((m) => {
    if (m.id === excludeId || m.status === 'CANCELLED') return false;
    const mStart = serverDate(m.start_time).getTime();
    const mEnd = serverDate(m.end_time).getTime();
    return mStart < eTime && mEnd > sTime;
  });

  return {
    has_conflict: conflicts.length > 0,
    conflicts,
  };
}

/**
 * Group chats. Each helper returns { ok, data, error } so screens can show the server's reason
 * (e.g. "Only group admins can do that").
 */
async function groupRequest(path, { method = 'GET', body } = {}) {
  try {
    const response = await apiFetch(path, { method, body });
    const data = await readJson(response);
    if (!response.ok) return { ok: false, data: null, error: data?.detail || 'Something went wrong' };
    return { ok: true, data, error: null };
  } catch (error) {
    return { ok: false, data: null, error: error?.message || 'No connection' };
  }
}

const groupPath = (groupId, suffix = '') => `/api/groups/${encodeURIComponent(groupId)}${suffix}`;

export const createGroupApi = ({ name, memberIds, avatarColor }) =>
  groupRequest('/api/groups', { method: 'POST', body: { name, member_ids: memberIds, avatar_color: avatarColor } });
export const getGroupApi = (groupId) => groupRequest(groupPath(groupId));
export const updateGroupApi = (groupId, changes) => groupRequest(groupPath(groupId), { method: 'PATCH', body: changes });
export const addGroupMembersApi = (groupId, memberIds) =>
  groupRequest(groupPath(groupId, '/members'), { method: 'POST', body: { member_ids: memberIds } });
export const removeGroupMemberApi = (groupId, userId) =>
  groupRequest(groupPath(groupId, `/members/${encodeURIComponent(userId)}`), { method: 'DELETE' });
export const leaveGroupApi = (groupId) => groupRequest(groupPath(groupId, '/leave'), { method: 'POST' });
export const setGroupAdminApi = (groupId, userId, admin) =>
  groupRequest(groupPath(groupId, `/admins/${encodeURIComponent(userId)}`), { method: 'POST', body: { admin } });
export const deleteGroupChatApi = (groupId) => groupRequest(groupPath(groupId, '/chat'), { method: 'DELETE' });

/* ---- Flick Web: linked browsers ---- */
export const inspectWebLinkApi = (code) => groupRequest('/api/web/link/inspect', { method: 'POST', body: { code } });
export const approveWebLinkApi = (code) => groupRequest('/api/web/link/approve', { method: 'POST', body: { code } });
export const listWebSessionsApi = () => groupRequest('/api/web/sessions');
export const logoutWebSessionApi = (sessionId) =>
  groupRequest(`/api/web/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });

/* ---- reactions: one emoji per person per message; null removes mine ---- */
export const reactToMessageApi = (messageId, emoji) =>
  groupRequest(`/api/messages/${encodeURIComponent(messageId)}/reaction`, { method: 'PUT', body: { emoji: emoji || null } });

/* ---- blocking and reporting (Google Play requires both; see services/blocking.js) ---- */
export const listBlocksApi = () => groupRequest('/api/blocks');
export const setBlockedApi = (userId, blocked) =>
  groupRequest(`/api/blocks/${encodeURIComponent(userId)}`, { method: 'PUT', body: { blocked } });
export const reportApi = ({ userId, groupId, reason, details, block = false }) =>
  groupRequest('/api/reports', {
    method: 'POST',
    body: { user_id: userId || null, group_id: groupId || null, reason, details: details || null, block },
  });

/* ---- archived chats (synced across my devices) ---- */
export const archiveChatApi = (peerId, archived) =>
  groupRequest(`/api/chats/${encodeURIComponent(peerId)}/archive`, { method: 'PUT', body: { archived } });

/* ---- muted chats (synced across my devices); duration: '8h' | '1w' | 'always' | 'off' ---- */
export const muteChatApi = (peerId, duration) =>
  groupRequest(`/api/chats/${encodeURIComponent(peerId)}/mute`, { method: 'PUT', body: { duration } });

/* ---- starred messages (private, synced across my devices; see services/stars.js) ---- */
export const starMessageApi = (messageId, starred) =>
  groupRequest(`/api/messages/${encodeURIComponent(messageId)}/star`, { method: 'PUT', body: { starred } });
export const starredIdsApi = () => groupRequest('/api/starred/ids');
export const listStarredApi = (offset = 0, limit = 50) => groupRequest(`/api/starred?limit=${limit}&offset=${offset}`);

/* ---- the message pinned at the top of a chat, for everyone in it; null removes it ---- */
export const getPinApi = (peerId) => groupRequest(`/api/chats/${encodeURIComponent(peerId)}/pin`);
export const setPinApi = (peerId, messageId) =>
  groupRequest(`/api/chats/${encodeURIComponent(peerId)}/pin`, { method: 'PUT', body: { message_id: messageId || null } });
