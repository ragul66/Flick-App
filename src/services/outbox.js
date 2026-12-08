/**
 * Outbox: every message the user sends (text, photo, voice note, document)
 * goes through here so nothing is lost on a bad or missing connection.
 *
 * - Items are saved to the device, so they survive the app being closed.
 * - They are sent one at a time, in order. When the network is down or slow, the item
 *   stays queued and is retried with backoff, and immediately when the socket reconnects
 *   or the app comes back to the foreground.
 * - Retrying is safe: each item keeps the id the app generated (its temp id), and the
 *   server ignores a second copy with the same id (client_msg_id).
 *
 * Screens listen for events to update message ticks:
 *   { type: 'status', peerId, tempId, status: 'queued' | 'sending' | 'failed', error? }
 *   { type: 'sent', peerId, tempId, messageId, status, metadata }
 *   { type: 'pending', count }
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import {
  apiRequest,
  apiUploadFile,
  base64Bytes,
  BASE_URL,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_LABEL,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_LABEL,
  uploadTimeoutFor,
} from './api';
import { chatSocket } from './chatSocket';
import { localStorageService } from './localStorage';
import { parseServerTime } from './time';

const STORE_PREFIX = '@flick_outbox_v1:';
const MEDIA_PREFIX = '@flick_outbox_media_v1:';

// A message goes over the open socket first (one small frame, no new connection). No ack within a
// few seconds: it is ALSO sent over HTTPS at once, and whichever is confirmed first wins (the
// server keeps one copy, by client_msg_id). On a weak signal (a theatre) that catches the short
// moments the network works, instead of waiting out one slow path after the other.
const HEDGE_MIN_MS = 2500;
const HEDGE_MAX_MS = 6000;
// How long the socket's ack is still accepted after HTTPS started too
const WS_ACK_MIN_MS = 7000;
const WS_ACK_MAX_MS = 20000;
// A text message is tiny: a request that hasn't answered in 15 s is stuck; try again instead
const SEND_TIMEOUT_MS = 15000;
// Photos / voice notes are sent as a file (no base64, a third smaller). After this many failed
// tries that way (the file may be gone, or an older server), the saved base64 copy is used.
const MAX_FILE_UPLOAD_TRIES = 3;
// Sent as the file itself, never as base64: documents (up to 50 MB) and videos (up to 100 MB)
const FILE_KINDS = new Set(['document', 'video']);

/**
 * Time a document / video upload of this many bytes gets before it's given up (and retried):
 * enough for about 30 KB/s (a weak mobile connection), so a 100 MB video isn't cut off and started
 * again forever. At least 5 minutes, at most an hour.
 */
export const largeUploadTimeout = (bytes = 0) =>
  Math.round(Math.max(300000, uploadTimeoutFor(bytes), Math.min(3600000, 60000 + (Number(bytes) || 0) / 32)));
// Retry soon and often while something is waiting (1, 2, 4, 8, then every 10 s): messages are
// small, and a weak signal gives short windows. Any sign of the network coming back (a frame on
// the socket, the app reopening) sends at once without waiting for the timer.
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 10000;
const WAKE_THROTTLE_MS = 1500;

export const OUTBOX_STATUS = { QUEUED: 'queued', SENDING: 'sending', FAILED: 'failed' };

const clock = (d = new Date()) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });

/** How long the socket gets alone before the message is also sent over HTTPS. */
export function hedgeDelayMs() {
  const rtt = typeof chatSocket.getRoundTripMs === 'function' ? chatSocket.getRoundTripMs() : 0;
  return Math.min(HEDGE_MAX_MS, Math.max(HEDGE_MIN_MS, 2000 + 2 * (rtt || 0)));
}

const HEDGE = Symbol('hedge');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** How long the socket's ack is accepted at all (it may still win after HTTPS started). */
export function wsAckTimeoutMs() {
  const rtt = typeof chatSocket.getRoundTripMs === 'function' ? chatSocket.getRoundTripMs() : 0;
  return Math.min(WS_ACK_MAX_MS, Math.max(WS_ACK_MIN_MS, 5000 + 4 * (rtt || 0)));
}

const IMAGE_MIME = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic' };

const absoluteUrl = (url) => (url && !/^https?:\/\//.test(url) ? `${BASE_URL}${url}` : url);

// Outcome of one delivery attempt
const ok = (data) => ({ ok: true, data });
const retryable = (error) => ({ retry: true, error });
const permanent = (error) => ({ permanent: true, error });

/** Network errors, timeouts, rate limits and server errors are worth retrying; other 4xx are not. */
async function classify(response) {
  if (response.ok) {
    let data = {};
    try {
      data = await response.json();
    } catch (_) {}
    return ok(data);
  }
  let detail = '';
  try {
    detail = (await response.json())?.detail || '';
  } catch (_) {}
  const s = response.status;
  if (s === 401 || s === 408 || s === 425 || s === 429 || s >= 500) return retryable(detail || `HTTP ${s}`);
  return permanent(detail || `HTTP ${s}`);
}

class Outbox {
  constructor() {
    this.userId = null;
    this.items = [];
    this.listeners = new Set();
    this.flushing = false;
    this.flushAgain = false;
    this.retryTimer = null;
    this.failuresInRow = 0;
    this.started = false;
  }

  /* ----------------------------- lifecycle ----------------------------- */

  /** Loads this user's queued items and starts sending them. Call after login / session restore. */
  async init(userId) {
    if (!userId) return;
    if (this.userId === userId && this.started) {
      this.flush();
      return;
    }
    this.userId = userId;
    this.items = [];
    try {
      const raw = await AsyncStorage.getItem(STORE_PREFIX + userId);
      const saved = raw ? JSON.parse(raw) : [];
      // Anything that was mid-send when the app closed is simply queued again
      // (AI agent questions queued by older versions are dropped: there is no AI agent any more)
      this.items = (Array.isArray(saved) ? saved : [])
        .filter((i) => i && i.kind !== 'agent')
        .map((i) => (i.state === OUTBOX_STATUS.SENDING ? { ...i, state: OUTBOX_STATUS.QUEUED } : i));
    } catch (e) {
      console.warn('[Outbox] Could not load queue:', e?.message);
    }

    if (!this.started) {
      this.started = true;
      // Connection came back, or the app returned to the foreground: try again right away
      chatSocket.addListener((frame) => {
        if (frame?.type === 'connection_status' && frame.data?.connected) this.flushNow();
        else if (frame?.type === 'app_active') this.flushNow();
        // Anything at all came in: the network works right now, send what's waiting
        else if (frame?.type !== 'connection_status') this.wake();
      });
      AppState.addEventListener('change', (next) => {
        if (next === 'active') this.flushNow();
      });
    }
    this.emitPending();
    this.flush();
  }

  /**
   * Stops sending but keeps this account's queue saved on the phone (session expired). Logging
   * back in to the same account resumes it through init(); another account never sees it.
   */
  suspend() {
    this.userId = null;
    this.items = [];
    this.failuresInRow = 0;
    clearTimeout(this.retryTimer);
    this.emitPending();
  }

  /** Forgets everything (logout). Queued items of the signed-out account are discarded. */
  async reset() {
    const userId = this.userId;
    const mediaKeys = this.items.filter((i) => i.media).map((i) => MEDIA_PREFIX + i.tempId);
    this.userId = null;
    this.items = [];
    this.failuresInRow = 0;
    clearTimeout(this.retryTimer);
    if (userId) {
      try {
        await AsyncStorage.multiRemove([STORE_PREFIX + userId, ...mediaKeys]);
      } catch (_) {}
    }
    this.emitPending();
  }

  /* ------------------------------ public API ----------------------------- */

  /**
   * Queues a chat message. `media` = { kind: 'image' | 'audio', base64, ext?, seconds?, fileUri? } or
   * { kind: 'document', uri, name, type, size } (a file copied into the app, uploaded as it is) is
   * uploaded first; its URL is then put into metadata.media_url.
   */
  async enqueueMessage({ peerId, tempId, text, replyTo = null, metadata = null, media = null }) {
    const item = {
      kind: 'message',
      peerId: String(peerId),
      tempId,
      text,
      replyTo,
      metadata,
      media: media
        ? {
            kind: media.kind,
            ext: media.ext || null,
            seconds: media.seconds || 0,
            url: null,
            // photos / voice notes: the file on the phone, uploaded as it is when still there
            ...(!FILE_KINDS.has(media.kind) && media.fileUri ? { fileUri: media.fileUri, fileTries: 0 } : {}),
            // documents and videos: the file on the phone (kept until it's uploaded)
            ...(FILE_KINDS.has(media.kind) ? { uri: media.uri, name: media.name, type: media.type, size: media.size } : {}),
            // view-once photos / videos: the server never caches the file and deletes it once opened
            ...(media.viewOnce ? { viewOnce: true } : {}),
          }
        : null,
      state: OUTBOX_STATUS.QUEUED,
      attempts: 0,
      createdAt: Date.now(),
    };
    if (media?.base64) {
      // Kept under its own key: one large value per photo instead of one huge queue entry
      await AsyncStorage.setItem(MEDIA_PREFIX + tempId, media.base64).catch(() => {});
    }
    await this.add(item);
  }

  has(tempId) {
    return this.items.some((i) => i.tempId === tempId);
  }

  get(tempId) {
    return this.items.find((i) => i.tempId === tempId) || null;
  }

  itemsFor(peerId) {
    return this.items.filter((i) => i.peerId === String(peerId));
  }

  pendingCount() {
    return this.items.filter((i) => i.state !== OUTBOX_STATUS.FAILED).length;
  }

  /** "Send now" on a queued or failed item. */
  retry(tempId) {
    const item = this.get(tempId);
    if (!item) return false;
    item.state = OUTBOX_STATUS.QUEUED;
    item.error = null;
    this.emit({ type: 'status', peerId: item.peerId, tempId, status: OUTBOX_STATUS.QUEUED });
    this.persist();
    this.flushNow();
    return true;
  }

  /** User deleted an unsent message. */
  async remove(tempId) {
    const item = this.get(tempId);
    if (!item) return;
    this.items = this.items.filter((i) => i !== item);
    if (item.media) AsyncStorage.removeItem(MEDIA_PREFIX + tempId).catch(() => {});
    await this.persist();
    this.emitPending();
  }

  addListener(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /* ------------------------------ internals ------------------------------ */

  async add(item) {
    if (!this.userId) {
      console.warn('[Outbox] Not signed in; message not queued');
      return;
    }
    this.items.push(item);
    await this.persist();
    this.emit({ type: 'status', peerId: item.peerId, tempId: item.tempId, status: item.state });
    this.emitPending();
    this.flushNow();
  }

  emit(event) {
    this.listeners.forEach((l) => {
      try {
        l(event);
      } catch (e) {
        console.warn('[Outbox] listener error:', e);
      }
    });
  }

  emitPending() {
    this.emit({ type: 'pending', count: this.pendingCount() });
  }

  async persist() {
    if (!this.userId) return;
    try {
      await AsyncStorage.setItem(STORE_PREFIX + this.userId, JSON.stringify(this.items));
    } catch (e) {
      console.warn('[Outbox] Could not save queue:', e?.message);
    }
  }

  setState(item, state, error = null) {
    item.state = state;
    item.error = error;
    this.emit({ type: 'status', peerId: item.peerId, tempId: item.tempId, status: state, error });
  }

  flushNow() {
    this.failuresInRow = 0;
    clearTimeout(this.retryTimer);
    this.flush();
  }

  scheduleRetry() {
    clearTimeout(this.retryTimer);
    const delay = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** Math.min(this.failuresInRow, 6));
    this.retryTimer = setTimeout(() => this.flush(), delay);
    // Get the live connection back quickly too (it is the fastest way out on a weak signal)
    chatSocket.hurry?.();
  }

  /** The network just showed signs of life: send what's waiting now (not after the back-off). */
  wake() {
    if (this.flushing || !this.userId) return;
    if (!this.items.some((i) => i.state === OUTBOX_STATUS.QUEUED)) return;
    const now = Date.now();
    if (now - (this.wokeAt || 0) < WAKE_THROTTLE_MS) return;
    this.wokeAt = now;
    this.flushNow();
  }

  async flush() {
    if (!this.userId) return;
    if (this.flushing) {
      this.flushAgain = true;
      return;
    }
    this.flushing = true;
    clearTimeout(this.retryTimer);
    const userAtStart = this.userId;

    try {
      for (;;) {
        // Oldest first; permanently failed items wait for the user and don't block the rest
        const item = this.items.find((i) => i.state !== OUTBOX_STATUS.FAILED);
        if (!item) break;

        this.setState(item, OUTBOX_STATUS.SENDING);
        let result;
        try {
          result = await this.deliverMessage(item);
        } catch (e) {
          // fetch throws on no network / timeout
          result = retryable(e?.message || 'Network error');
        }

        if (this.userId !== userAtStart) return; // logged out mid-send
        if (!this.items.includes(item)) continue; // user deleted it meanwhile

        if (result.ok) {
          this.failuresInRow = 0;
          this.items = this.items.filter((i) => i !== item);
          await this.persist();
          this.emitPending();
          continue;
        }

        item.attempts += 1;
        if (result.permanent) {
          this.setState(item, OUTBOX_STATUS.FAILED, result.error);
          await this.persist();
          this.emitPending();
          continue;
        }

        // Network trouble: keep everything queued (in order) and try again later
        this.setState(item, OUTBOX_STATUS.QUEUED, result.error);
        await this.persist();
        this.failuresInRow += 1;
        this.scheduleRetry();
        break;
      }
    } finally {
      this.flushing = false;
      if (this.flushAgain) {
        this.flushAgain = false;
        this.flush();
      }
    }
  }

  /* --------------------------- delivery: messages -------------------------- */

  // Documents (up to 50 MB) and videos (up to 100 MB): sent as the file itself, no base64 copy
  async uploadDocument(item) {
    const { uri, name, type, size } = item.media;
    if (!uri) return permanent('The document is no longer on this device');
    if (size && size > MAX_DOCUMENT_BYTES) return permanent(`Documents can be up to ${MAX_DOCUMENT_LABEL}`);
    return this.uploadFile(item, '/api/upload/document', { uri, name, type }, size);
  }

  async uploadVideo(item) {
    const { uri, name, type, size, viewOnce } = item.media;
    if (!uri) return permanent('The video is no longer on this device');
    if (size && size > MAX_VIDEO_BYTES) return permanent(`Videos can be up to ${MAX_VIDEO_LABEL}`);
    const file = { uri, name: name || 'video.mp4', type: type || 'video/mp4' };
    return this.uploadFile(item, '/api/upload/video', file, size, viewOnce ? { view_once: '1' } : null);
  }

  async uploadFile(item, path, file, size, fields = null) {
    let res;
    try {
      res = await apiUploadFile(path, file, { timeoutMs: largeUploadTimeout(size), ...(fields ? { fields } : {}) });
    } catch (e) {
      return retryable(e?.message || 'Upload failed');
    }
    const result = await classify(res);
    if (!result.ok) return result;
    const url = absoluteUrl(result.data?.media_url || result.data?.url);
    if (!url) return retryable('Upload returned no URL');
    item.media.url = url;
    item.metadata = { ...(item.metadata || {}), media_url: url, uri: url };
    await this.persist();
    return ok({ url });
  }

  async uploadMedia(item) {
    if (item.media.kind === 'document') return this.uploadDocument(item);
    if (item.media.kind === 'video') return this.uploadVideo(item);
    const base64 = await AsyncStorage.getItem(MEDIA_PREFIX + item.tempId).catch(() => null);
    const isAudio = item.media.kind === 'audio';
    const path = isAudio ? '/api/upload/audio' : '/api/upload/image';

    let result = null;
    // 1. As a file: smallest on the wire. Kept to a few tries while a base64 copy exists, in case
    // the file was cleaned up by the phone or the server doesn't take files yet.
    const { fileUri } = item.media;
    if (fileUri && (!base64 || (item.media.fileTries || 0) < MAX_FILE_UPLOAD_TRIES)) {
      item.media.fileTries = (item.media.fileTries || 0) + 1;
      const ext = (item.media.ext || 'jpg').toLowerCase();
      const file = isAudio
        ? { uri: fileUri, name: 'voice.m4a', type: 'audio/mp4' }
        : { uri: fileUri, name: `photo.${ext}`, type: IMAGE_MIME[ext] || 'image/jpeg' };
      const fields = isAudio
        ? { duration: item.media.seconds || 0 }
        : { ext, ...(item.media.viewOnce ? { view_once: '1' } : {}) };
      const timeoutMs = uploadTimeoutFor(base64 ? base64Bytes(base64) : 2 * 1024 * 1024);
      try {
        result = await classify(await apiUploadFile(path, file, { timeoutMs, fields }));
      } catch (e) {
        result = retryable(e?.message || 'Upload failed');
      }
      // A refused file (unreadable, or a server that only takes base64): send the copy instead
      if (result.permanent && base64) {
        item.media.fileTries = MAX_FILE_UPLOAD_TRIES;
        result = null;
      }
      if (result && !result.ok) {
        await this.persist();
        return result;
      }
    }

    // 2. The base64 copy saved with the message (always there for older queued items)
    if (!result) {
      if (!base64) return permanent('The photo or voice note is no longer on this device');
      const res = await apiRequest(path, {
        method: 'POST',
        timeoutMs: uploadTimeoutFor(base64.length),
        body: isAudio
          ? { audio_base64: base64, duration: item.media.seconds || 0 }
          : { image_base64: base64, ext: item.media.ext || 'jpg', ...(item.media.viewOnce ? { view_once: true } : {}) },
      });
      result = await classify(res);
      if (!result.ok) return result;
    }

    const url = absoluteUrl(result.data?.media_url || result.data?.url);
    if (!url) return retryable('Upload returned no URL');
    item.media.url = url;
    item.metadata = { ...(item.metadata || {}), media_url: url, uri: url };
    await this.persist();
    AsyncStorage.removeItem(MEDIA_PREFIX + item.tempId).catch(() => {});
    return ok({ url });
  }

  async deliverMessage(item) {
    if (item.media && !item.media.url) {
      const uploaded = await this.uploadMedia(item);
      if (!uploaded.ok) return uploaded;
    }

    // 1. The live socket alone for a moment (usually confirmed in well under a second)
    const socketAck = chatSocket.isConnected() ? this.sendViaSocket(item) : Promise.resolve(null);
    const early = await Promise.race([socketAck, wait(hedgeDelayMs()).then(() => HEDGE)]);
    if (early && early !== HEDGE) return this.sentBy(item, early);

    // 2. Not confirmed yet (or no socket): HTTPS as well, both racing; the first confirmation wins
    const rest = this.sendViaRest(item);
    const winner = await new Promise((resolve) => {
      let left = 2;
      let restResult = null;
      const lost = () => {
        left -= 1;
        if (left === 0) resolve({ rest: restResult });
      };
      socketAck.then((ack) => (ack ? resolve({ ack }) : lost()));
      rest.then((r) => {
        restResult = r;
        if (r.ok) resolve({ rest: r });
        else lost();
      });
    });
    if (winner.ack) return this.sentBy(item, winner.ack);
    const result = winner.rest;
    if (result.ok && result.data?.message_id) return this.sentBy(item, result.data);
    return result;
  }

  /** Confirmed by the server (socket ack or HTTPS answer): show it as sent. */
  sentBy(item, data) {
    this.markSent(item, String(data.message_id), (data.status || 'sent').toLowerCase(), data.timestamp);
    return ok(data);
  }

  /** The HTTPS way: one request, classified (never throws). */
  async sendViaRest(item) {
    try {
      const res = await apiRequest('/api/messages/send', {
        method: 'POST',
        timeoutMs: SEND_TIMEOUT_MS,
        body: {
          receiver_id: item.peerId,
          content: item.text,
          temp_msg_id: item.tempId,
          reply_to: item.replyTo,
          metadata: item.metadata,
        },
      });
      return await classify(res);
    } catch (e) {
      return retryable(e?.message || 'Network error');
    }
  }

  sendViaSocket(item) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        off();
        resolve(value);
      };
      const off = chatSocket.addListener((frame) => {
        if (frame?.type !== 'ack_sent') return;
        const id = String(frame.data?.temp_msg_id || frame.data?.temp_id || '');
        if (id === item.tempId) finish(frame.data);
      });
      const timer = setTimeout(() => finish(null), wsAckTimeoutMs());
      const sent = chatSocket.sendMessage(item.peerId, item.text, item.tempId, item.replyTo, item.metadata);
      if (!sent) finish(null);
    });
  }

  markSent(item, messageId, status, serverTimestamp) {
    // The server's time is what the other person sees, so the sender shows it too
    // (a message queued offline would otherwise keep the time it was typed)
    const sentAt = parseServerTime(serverTimestamp);
    const timing = sentAt ? { ts: sentAt.getTime(), time: clock(sentAt) } : {};
    this.emit({
      type: 'sent',
      peerId: item.peerId,
      tempId: item.tempId,
      messageId,
      status,
      metadata: item.metadata,
      ...timing,
    });
    // Keep the saved conversation right even if the chat screen isn't open
    this.patchStored(item.peerId, (list) =>
      list.map((m) =>
        m.id === item.tempId ? { ...m, id: messageId, status, metadata: item.metadata || m.metadata, ...timing } : m
      )
    );
  }

  async patchStored(peerId, fn) {
    try {
      const list = await localStorageService.getMessagesLocal(peerId);
      if (list.length) await localStorageService.saveMessagesLocal(peerId, fn(list));
    } catch (_) {}
  }
}

export const outbox = new Outbox();
