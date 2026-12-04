/**
 * Local Storage Persistence Manager for Offline-First Pocket Messaging.
 * Caches chat histories, draft messages, and conversation lists locally.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { MessageStore, openNativeDriver } from './messageStore';

const CHAT_PREFIX = 'pocket_chat_';
const CHAT_LIST_KEY = 'pocket_chat_list';
const SYNC_CURSOR_PREFIX = 'pocket_sync_cursor_';
const CALL_LOGS_KEY = 'pocket_call_logs';
const STATUS_KEY = 'pocket_my_statuses';
const MEETINGS_KEY = 'pocket_meetings_list';
// Status ids this account has already watched (per signed-in user), so "seen" rings survive restarts
const SEEN_STATUS_PREFIX = 'pocket_seen_statuses_';
const MAX_SEEN_STATUS_IDS = 500; // statuses expire after 24h, so a few hundred ids is plenty
// Written by contactSync.js (`@flick_contacts_on_flick_<userId>`); cleared here on sign-out
const CONTACTS_ON_FLICK_PREFIX = '@flick_contacts_on_flick_';
const DAY_MS = 24 * 60 * 60 * 1000;

// Server statuses carry `created_at` instead of our local `timestamp`
const statusTime = (s) => s?.timestamp || Date.parse(s?.created_at || '') || 0;

const normalizeChatKey = (chatId) => {
  if (!chatId) return '';
  const s = String(chatId).trim();
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 7) {
    return digits.slice(-10);
  }
  return s;
};

// How many of a chat's newest messages the chat screen starts with (older ones load on scroll)
const OPEN_CHAT_MESSAGES = 200;

const isChatHistoryKey = (k) => k.startsWith(CHAT_PREFIX) && !k.startsWith(CHAT_LIST_KEY);

/**
 * Saved chat history lives in SQLite (messageStore.ts): every message, one row each. When this
 * app build has no SQLite (or it fails), the old AsyncStorage copy is used, exactly as before.
 * undefined = not opened yet, null = not available.
 */
let messageStore;
const legacyChats = {
  // The AsyncStorage copies from before SQLite: copied into SQLite once, on first start
  async entries() {
    const keys = (await AsyncStorage.getAllKeys()).filter(isChatHistoryKey);
    const pairs = keys.length ? await AsyncStorage.multiGet(keys) : [];
    return pairs.map(([k, v]) => [k.slice(CHAT_PREFIX.length), v]);
  },
};

function getMessageStore() {
  if (messageStore === undefined) {
    const driver = openNativeDriver();
    messageStore = driver ? new MessageStore(driver, legacyChats) : null;
  }
  return messageStore;
}

// A SQLite failure mid-session: stay on AsyncStorage until the app restarts
function messageStoreFailed(e, what) {
  console.warn(`[LocalStorage] SQLite ${what} failed, using AsyncStorage for now:`, e?.message || e);
  messageStore = null;
}

// The AI agent chat saved by older versions: Flick no longer has one, so it is never returned
const withoutOldAgentChat = (list) =>
  list.filter((c) => !(c && (c.id === 'ai_assistant' || c.phone_number === 'ai_assistant' || c.isAgent || c.is_agent)));

export const localStorageService = {
  /** Tests: use this SQLite driver (or null: AsyncStorage only) instead of the phone's SQLite. */
  _useMessageDriver(driver) {
    messageStore = driver ? new MessageStore(driver, legacyChats) : null;
  },

  /**
   * Retrieves user's own posted statuses (active within 24h)
   */
  async getMyStatusesLocal() {
    try {
      const data = await AsyncStorage.getItem(STATUS_KEY);
      if (data) {
        const list = JSON.parse(data);
        const now = Date.now();
        // 24 hour expiration
        const active = list.filter((s) => s && now - statusTime(s) < DAY_MS);
        return active;
      }
    } catch (e) {
      console.warn('[LocalStorage] Error loading my statuses:', e);
    }
    return [];
  },

  /**
   * Replaces the cached list of my statuses (e.g. with the server's list)
   */
  async saveMyStatusesLocal(list) {
    if (!Array.isArray(list)) return [];
    try {
      await AsyncStorage.setItem(STATUS_KEY, JSON.stringify(list));
      return list;
    } catch (e) {
      console.warn('[LocalStorage] Error saving statuses:', e);
    }
    return [];
  },

  /**
   * Appends one or multiple new status items (an item with an id already cached replaces it)
   */
  async addMyStatusesLocal(newItems) {
    if (!newItems) return [];
    try {
      const existing = await this.getMyStatusesLocal();
      const itemsToAdd = Array.isArray(newItems) ? newItems : [newItems];
      const newIds = new Set(itemsToAdd.map((s) => s?.id).filter(Boolean));
      const updated = [...itemsToAdd, ...existing.filter((s) => !newIds.has(s?.id))];
      await AsyncStorage.setItem(STATUS_KEY, JSON.stringify(updated));
      return updated;
    } catch (e) {
      console.warn('[LocalStorage] Error saving status:', e);
    }
    return [];
  },

  /**
   * Deletes a specific status
   */
  async deleteMyStatusLocal(statusId) {
    try {
      const existing = await this.getMyStatusesLocal();
      const updated = existing.filter((s) => s.id !== statusId);
      await AsyncStorage.setItem(STATUS_KEY, JSON.stringify(updated));
      return updated;
    } catch (e) {
      console.warn('[LocalStorage] Error deleting status:', e);
    }
  },

  /**
   * Retrieves call history records (with automatic deduplication)
   */
  async getCallHistoryLocal() {
    try {
      const data = await AsyncStorage.getItem(CALL_LOGS_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) {
          const seenCallIds = new Set();
          const deduped = [];
          let hadDuplicates = false;

          for (const item of parsed) {
            if (!item) continue;
            const rawCallId = String(item.call_id || item.id || '');
            const baseId = rawCallId.split('_').slice(0, 2).join('_'); // e.g. "call_1729658291000"
            const phoneDigits = String(item.phone_number || item.id || '').replace(/\D/g, '').slice(-10);
            const ts = item.timestamp || item.started_at || 0;
            // 15-second time bucket per phone number
            const timeBucket = phoneDigits && ts ? `${phoneDigits}_${Math.floor(ts / 15000)}` : null;

            if (baseId && seenCallIds.has(baseId)) {
              hadDuplicates = true;
              continue;
            }
            if (timeBucket && seenCallIds.has(timeBucket)) {
              hadDuplicates = true;
              continue;
            }

            if (baseId) seenCallIds.add(baseId);
            if (timeBucket) seenCallIds.add(timeBucket);
            deduped.push(item);
          }

          // Asynchronously heal storage if duplicate records were cleaned up
          if (hadDuplicates) {
            AsyncStorage.setItem(CALL_LOGS_KEY, JSON.stringify(deduped)).catch(() => {});
          }

          // Guarantee unique IDs for React list renderers
          const keySet = new Set();
          return deduped.map((item, idx) => {
            const rawId = item?.id || item?.call_id || `call_${item?.timestamp || idx}`;
            let uniqueId = String(rawId);
            if (keySet.has(uniqueId)) {
              uniqueId = `${uniqueId}_${item?.timestamp || Date.now()}_${idx}`;
            }
            keySet.add(uniqueId);
            return {
              ...item,
              id: uniqueId,
            };
          });
        }
      }
    } catch (e) {
      console.warn('[LocalStorage] Error loading call logs:', e);
    }
    return [];
  },

  /**
   * Appends or updates a call log entry (outgoing, incoming, missed)
   * Prevents duplicate entries when end-call is triggered through multiple events.
   */
  async addCallRecordLocal(callRecord) {
    if (!callRecord) return;
    try {
      const existing = await this.getCallHistoryLocal();
      const rawCallId = callRecord.call_id || callRecord.id || null;
      const nowMs = Date.now();
      const recTime = callRecord.timestamp || callRecord.started_at || nowMs;
      const recPhone = String(callRecord.phone_number || callRecord.id || '').replace(/\D/g, '').slice(-10);

      const startTimeFormatted = callRecord.start_time || callRecord.time || new Date(recTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
      const endTimeFormatted = callRecord.end_time || new Date(callRecord.ended_at || nowMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });

      // Check if this call is already logged
      const existingIdx = existing.findIndex((item) => {
        if (!item) return false;
        // 1. Direct call_id match
        if (rawCallId) {
          const itemCallId = item.call_id || item.id;
          if (itemCallId && (String(itemCallId).includes(String(rawCallId)) || String(rawCallId).includes(String(itemCallId)))) {
            return true;
          }
        }
        // 2. Matching phone within 15 seconds
        const itemPhone = String(item.phone_number || item.id || '').replace(/\D/g, '').slice(-10);
        const itemTime = item.timestamp || item.started_at || 0;
        if (recPhone && itemPhone && recPhone === itemPhone && Math.abs(itemTime - recTime) < 15000) {
          return true;
        }
        return false;
      });

      const uniqueSuffix = Math.random().toString(36).substring(2, 7);
      const newEntry = {
        id: rawCallId ? `${rawCallId}_${nowMs}_${uniqueSuffix}` : `call_${nowMs}_${uniqueSuffix}`,
        call_id: rawCallId || `call_${nowMs}`,
        name: callRecord.name || 'Flick Contact',
        phone_number: callRecord.phone_number || callRecord.id || '+919876543210',
        avatar: callRecord.avatar || 'FK',
        avatar_color: callRecord.avatar_color || callRecord.avatarColor || '#FFB800',
        avatar_url: callRecord.avatar_url || callRecord.avatarUrl || null,
        type: callRecord.type || 'outgoing', // 'incoming' | 'outgoing' | 'missed'
        media: callRecord.media === 'video' ? 'video' : 'voice', // shown as Voice / Video in the call log
        status: callRecord.status || 'connected', // 'connected' | 'missed' | 'declined'
        duration: callRecord.duration || '00:00',
        duration_seconds: callRecord.duration_seconds || 0,
        timestamp: recTime,
        started_at: recTime,
        ended_at: callRecord.ended_at || nowMs,
        start_time: startTimeFormatted,
        end_time: endTimeFormatted,
        time: startTimeFormatted,
        date: callRecord.date || new Date().toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }),
      };

      let updated;
      if (existingIdx >= 0) {
        // Update existing record rather than creating duplicate
        const prev = existing[existingIdx];
        const merged = {
          ...prev,
          ...newEntry,
          id: prev.id, // Preserve original unique ID
          call_id: prev.call_id || newEntry.call_id,
          duration: (newEntry.duration && newEntry.duration !== 'Missed' && newEntry.duration !== '00:00') ? newEntry.duration : prev.duration,
          duration_seconds: Math.max(prev.duration_seconds || 0, newEntry.duration_seconds || 0),
          status: newEntry.status === 'connected' ? 'connected' : prev.status,
          // A call that was a video call stays one, whichever side wrote the record first
          media: prev.media === 'video' || newEntry.media === 'video' ? 'video' : 'voice',
        };
        updated = [...existing];
        updated[existingIdx] = merged;
      } else {
        // Keep up to 100 most recent call records
        updated = [newEntry, ...existing.slice(0, 99)];
      }

      await AsyncStorage.setItem(CALL_LOGS_KEY, JSON.stringify(updated));
      return updated;
    } catch (e) {
      console.warn('[LocalStorage] Error saving call log:', e);
    }
  },

  /**
   * Removes one call-log entry (by the `id` getCallHistoryLocal returned). Returns the new list.
   */
  async deleteCallRecordLocal(entryId) {
    if (!entryId) return null;
    try {
      // Read through getCallHistoryLocal so ids match what the screen was given
      const existing = await this.getCallHistoryLocal();
      const updated = existing.filter((item) => item.id !== entryId);
      await AsyncStorage.setItem(CALL_LOGS_KEY, JSON.stringify(updated));
      return updated;
    } catch (e) {
      console.warn('[LocalStorage] Error deleting call log entry:', e);
      return null;
    }
  },

  /**
   * Clears all call history
   */
  async clearCallHistoryLocal() {
    try {
      await AsyncStorage.removeItem(CALL_LOGS_KEY);
    } catch (e) {
      console.warn('[LocalStorage] Error clearing call logs:', e);
    }
  },

  /**
   * Retrieves cached messages for a specific conversation
   */
  async getMessagesLocal(chatId, limit = OPEN_CHAT_MESSAGES) {
    if (!chatId) return [];
    const store = getMessageStore();
    if (store) {
      try {
        return await store.latest(normalizeChatKey(chatId), limit);
      } catch (e) {
        messageStoreFailed(e, 'read');
      }
    }
    try {
      const key = `${CHAT_PREFIX}${normalizeChatKey(chatId)}`;
      const data = await AsyncStorage.getItem(key);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) {
          const seen = new Set();
          return parsed.filter((m) => {
            const idKey = String(m?.id || '');
            if (!idKey || seen.has(idKey)) return false;
            seen.add(idKey);
            return true;
          });
        }
      }
    } catch (e) {
      console.warn('[LocalStorage] Error loading cached messages for:', chatId, e);
    }
    return [];
  },

  /**
   * Saved messages older than `beforeTs` (ms), oldest first: scrolling back while offline.
   * Empty without SQLite (AsyncStorage only ever kept the newest 200, already on screen).
   */
  async getOlderMessagesLocal(chatId, beforeTs, limit = 30) {
    const store = getMessageStore();
    if (!chatId || !store || !Number.isFinite(beforeTs)) return [];
    try {
      return await store.older(normalizeChatKey(chatId), beforeTs, limit);
    } catch (e) {
      messageStoreFailed(e, 'read');
      return [];
    }
  },

  _saveTimers: {},
  _pendingSaves: {}, // the list a debounced save will write, per chat key

  /**
   * Saves cached messages with debouncing to prevent JS bridge saturation on rapid updates
   */
  saveMessagesLocalDebounced(chatId, messages, delay = 350) {
    if (!chatId || !Array.isArray(messages)) return;
    const key = normalizeChatKey(chatId);
    if (this._saveTimers[key]) {
      clearTimeout(this._saveTimers[key]);
    }
    this._pendingSaves[key] = messages;
    this._saveTimers[key] = setTimeout(() => {
      const list = this._pendingSaves[key] || messages;
      delete this._saveTimers[key];
      delete this._pendingSaves[key];
      this.saveMessagesLocal(chatId, list);
    }, delay);
  },

  /**
   * Saves or replaces cached messages for a specific conversation
   */
  async saveMessagesLocal(chatId, messages, { fromStart = false } = {}) {
    if (!chatId || !Array.isArray(messages)) return;
    // An empty list is a screen that hasn't loaded yet, never "delete everything" (that wiped whole
    // chats): clearing and deleting go through clearChatLocal / removeMessagesLocal
    if (!messages.length && !fromStart) return;
    const normKey = normalizeChatKey(chatId);
    if (this._saveTimers[normKey]) {
      clearTimeout(this._saveTimers[normKey]);
      delete this._saveTimers[normKey];
      delete this._pendingSaves[normKey];
    }
    const store = getMessageStore();
    if (store) {
      // Replaces the span these messages cover; older saved messages stay (see messageStore.replace)
      try {
        await store.replace(normKey, messages, { fromStart });
        return;
      } catch (e) {
        messageStoreFailed(e, 'save');
      }
    }
    try {
      // Deduplicate messages by ID to prevent duplicate items from being saved
      const seen = new Set();
      const deduped = [];
      for (const m of messages) {
        const idKey = String(m?.id || '');
        if (idKey && !seen.has(idKey)) {
          seen.add(idKey);
          deduped.push(m);
        } else if (!idKey) {
          deduped.push(m);
        }
      }
      // Keep up to 200 most recent messages locally per conversation
      const key = `${CHAT_PREFIX}${normalizeChatKey(chatId)}`;
      const trimmed = deduped.slice(-200);
      await AsyncStorage.setItem(key, JSON.stringify(trimmed));
    } catch (e) {
      console.warn('[LocalStorage] Error saving messages for:', chatId, e);
    }
  },

  /** Removes these messages from a chat's saved history (deleted for me / for everyone). */
  async removeMessagesLocal(chatId, ids = []) {
    const list = (ids || []).map(String).filter(Boolean);
    if (!chatId || !list.length) return;
    // A debounced save still waiting must not put them back
    const pendingKey = normalizeChatKey(chatId);
    if (this._pendingSaves[pendingKey]) {
      const drop = new Set(list);
      this._pendingSaves[pendingKey] = this._pendingSaves[pendingKey].filter((m) => !drop.has(String(m?.id)));
    }
    const store = getMessageStore();
    if (store) {
      try {
        await store.remove(normalizeChatKey(chatId), list);
        return;
      } catch (e) {
        messageStoreFailed(e, 'save');
      }
    }
    try {
      const key = `${CHAT_PREFIX}${normalizeChatKey(chatId)}`;
      const existing = await this.getMessagesLocal(chatId);
      const drop = new Set(list);
      await AsyncStorage.setItem(key, JSON.stringify(existing.filter((m) => !drop.has(String(m?.id)))));
    } catch (e) {
      console.warn('[LocalStorage] Error removing messages for:', chatId, e);
    }
  },

  /** Every saved message of a chat goes ("Clear chat", a deleted group). */
  async clearChatLocal(chatId) {
    if (!chatId) return;
    const store = getMessageStore();
    if (store) {
      try {
        await store.clearChat(normalizeChatKey(chatId));
      } catch (e) {
        messageStoreFailed(e, 'save');
      }
    }
    try {
      await AsyncStorage.removeItem(`${CHAT_PREFIX}${normalizeChatKey(chatId)}`);
    } catch (_) {}
  },

  /**
   * History fetched from the server (services/historyFill.js): saves the messages this phone
   * doesn't have yet; saved copies stay as they are. Returns how many were added.
   */
  async addMessagesIfMissingLocal(chatId, messages = []) {
    if (!chatId || !messages?.length) return 0;
    const store = getMessageStore();
    if (store) {
      try {
        return await store.addMany(normalizeChatKey(chatId), messages);
      } catch (e) {
        messageStoreFailed(e, 'save');
      }
    }
    return 0; // without SQLite the phone only keeps the newest 200 anyway
  },

  /** Every saved message of a chat with a picture or file, newest first (Moments). */
  async getMediaMessagesLocal(chatId) {
    if (!chatId) return [];
    const store = getMessageStore();
    if (store) {
      try {
        return await store.withMedia(normalizeChatKey(chatId));
      } catch (e) {
        messageStoreFailed(e, 'read');
      }
    }
    return this.getMessagesLocal(chatId, 1500);
  },

  /**
   * Deletes saved message history for every conversation not in `keepChatIds`
   * (the server no longer has them, e.g. after a full sync).
   */
  async pruneMessageCachesExcept(keepChatIds = []) {
    try {
      const keep = new Set([...keepChatIds].map((id) => normalizeChatKey(id)).filter(Boolean));
      let removed = 0;
      const store = getMessageStore();
      if (store) {
        try {
          removed = await store.pruneExcept(keep);
        } catch (e) {
          messageStoreFailed(e, 'prune');
        }
      }
      // The old AsyncStorage copies too, so a deleted chat can't come back from them
      const keys = await AsyncStorage.getAllKeys();
      const stale = keys.filter((k) => isChatHistoryKey(k) && !keep.has(k.slice(CHAT_PREFIX.length)));
      if (stale.length) await AsyncStorage.multiRemove(stale);
      return Math.max(removed, stale.length);
    } catch (e) {
      console.warn('[LocalStorage] Error pruning message caches:', e);
      return 0;
    }
  },

  /**
   * Appends or updates a single message in the local cache
   */
  /**
   * A message that arrived while its chat isn't open (services/messageInbox.js): saved only if the
   * chat doesn't have it yet, so opening the chat shows it at once, also offline. Returns true if
   * it was added.
   */
  async saveIncomingMessageLocal(chatId, message) {
    if (!chatId || message?.id == null) return false;
    const store = getMessageStore();
    if (store) {
      try {
        return await store.addIfMissing(normalizeChatKey(chatId), message);
      } catch (e) {
        messageStoreFailed(e, 'save');
      }
    }
    try {
      const existing = await this.getMessagesLocal(chatId);
      if (existing.some((m) => String(m.id) === String(message.id))) return false;
      await this.saveMessagesLocal(chatId, [...existing, message].sort((a, b) => (a.ts || 0) - (b.ts || 0)));
      return true;
    } catch (e) {
      console.warn('[LocalStorage] Error saving incoming message for:', chatId, e);
      return false;
    }
  },

  async appendMessageLocal(chatId, newMessage) {
    if (!chatId || !newMessage) return;
    const store = getMessageStore();
    if (store) {
      try {
        const alsoMatch = newMessage.temp_msg_id ? [String(newMessage.temp_msg_id)] : [];
        await store.upsert(normalizeChatKey(chatId), newMessage, alsoMatch);
        return;
      } catch (e) {
        messageStoreFailed(e, 'save');
      }
    }
    try {
      const existing = await this.getMessagesLocal(chatId);
      const index = existing.findIndex((m) => m.id === newMessage.id || m.id === newMessage.temp_msg_id);
      let updated;
      if (index >= 0) {
        updated = [...existing];
        updated[index] = { ...updated[index], ...newMessage };
      } else {
        updated = [...existing, newMessage];
      }
      await this.saveMessagesLocal(chatId, updated);
    } catch (e) {
      console.warn('[LocalStorage] Error appending message for:', chatId, e);
    }
  },

  /**
   * Updates message status (e.g. sent -> delivered -> read)
   */
  async updateMessageStatusLocal(chatId, messageId, status) {
    if (!chatId || !messageId) return;
    const store = getMessageStore();
    if (store) {
      try {
        await store.patch(normalizeChatKey(chatId), String(messageId), { status: String(status).toLowerCase() });
        return;
      } catch (e) {
        messageStoreFailed(e, 'save');
      }
    }
    try {
      const existing = await this.getMessagesLocal(chatId);
      const updated = existing.map((m) =>
        m.id === messageId || m.message_id === messageId ? { ...m, status: status.toLowerCase() } : m
      );
      await this.saveMessagesLocal(chatId, updated);
    } catch (e) {}
  },

  /**
   * Retrieves sync cursor for the specified user
   */
  async getSyncCursorLocal(userId) {
    if (!userId) return null;
    try {
      const key = `${SYNC_CURSOR_PREFIX}${normalizeChatKey(userId)}`;
      return await AsyncStorage.getItem(key);
    } catch (e) {
      console.warn('[LocalStorage] Error loading sync cursor:', e);
      return null;
    }
  },

  /**
   * Persists sync cursor for the specified user
   */
  async setSyncCursorLocal(userId, cursor) {
    if (!userId) return;
    try {
      const key = `${SYNC_CURSOR_PREFIX}${normalizeChatKey(userId)}`;
      if (cursor != null) {
        await AsyncStorage.setItem(key, String(cursor));
      } else {
        await AsyncStorage.removeItem(key);
      }
    } catch (e) {
      console.warn('[LocalStorage] Error saving sync cursor:', e);
    }
  },

  /**
   * Clears sync cursor for the specified user
   */
  async clearSyncCursorLocal(userId) {
    if (!userId) return;
    try {
      const key = `${SYNC_CURSOR_PREFIX}${normalizeChatKey(userId)}`;
      await AsyncStorage.removeItem(key);
    } catch (e) {
      console.warn('[LocalStorage] Error clearing sync cursor:', e);
    }
  },

  /**
   * Saves the list of conversation summaries for 0ms chat list startup.
   * Supports both saveConversationListLocal(chats) and saveConversationListLocal(userId, chats).
   */
  async saveConversationListLocal(userIdOrChats, maybeChats) {
    let userId = null;
    let chats = userIdOrChats;
    if (typeof userIdOrChats === 'string' || typeof userIdOrChats === 'number') {
      userId = String(userIdOrChats);
      chats = maybeChats;
    }
    if (!Array.isArray(chats)) return;
    try {
      if (userId) {
        const scopedKey = `${CHAT_LIST_KEY}_${normalizeChatKey(userId)}`;
        await AsyncStorage.setItem(scopedKey, JSON.stringify(chats));
      }
      // Keep global key updated for backward compatibility
      await AsyncStorage.setItem(CHAT_LIST_KEY, JSON.stringify(chats));
    } catch (e) {
      console.warn('[LocalStorage] Error saving chat list:', e);
    }
  },

  /**
   * Gets cached conversation summaries. With a userId only that account's list is read: the
   * unscoped legacy key may still hold a previous account's chats, so it's never a fallback.
   */
  async getConversationListLocal(userId = null) {
    try {
      if (userId) {
        const scopedKey = `${CHAT_LIST_KEY}_${normalizeChatKey(userId)}`;
        const scopedData = await AsyncStorage.getItem(scopedKey);
        const parsed = scopedData ? JSON.parse(scopedData) : [];
        return Array.isArray(parsed) ? withoutOldAgentChat(parsed) : [];
      }
      const data = await AsyncStorage.getItem(CHAT_LIST_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        return Array.isArray(parsed) ? withoutOldAgentChat(parsed) : [];
      }
    } catch (e) {
      console.warn('[LocalStorage] Error loading cached chat list:', e);
    }
    return [];
  },

  /**
   * Status ids this user has already watched (newest last)
   */
  async getSeenStatusIdsLocal(userId) {
    if (!userId) return [];
    try {
      const data = await AsyncStorage.getItem(`${SEEN_STATUS_PREFIX}${normalizeChatKey(userId)}`);
      const parsed = data ? JSON.parse(data) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch (e) {
      console.warn('[LocalStorage] Error loading seen statuses:', e);
      return [];
    }
  },

  /**
   * Remembers watched status ids for this user (keeps the most recent MAX_SEEN_STATUS_IDS)
   */
  async addSeenStatusIdsLocal(userId, ids) {
    const incoming = (Array.isArray(ids) ? ids : [ids]).filter(Boolean).map(String);
    if (!userId || incoming.length === 0) return [];
    try {
      const existing = await this.getSeenStatusIdsLocal(userId);
      const fresh = new Set(incoming);
      const updated = [...existing.filter((id) => !fresh.has(id)), ...incoming].slice(-MAX_SEEN_STATUS_IDS);
      await AsyncStorage.setItem(`${SEEN_STATUS_PREFIX}${normalizeChatKey(userId)}`, JSON.stringify(updated));
      return updated;
    } catch (e) {
      console.warn('[LocalStorage] Error saving seen statuses:', e);
      return [];
    }
  },

  /**
   * Chat backup (services/backup.js): copies every saved message into a new SQLite file at `path`.
   * Throws when this app build has no SQLite (chats on AsyncStorage can't be backed up).
   */
  async exportMessagesForBackup(path) {
    const store = getMessageStore();
    if (!store) throw new Error('Chat backup isn’t available in this version of the app.');
    return store.exportTo(path);
  },

  /** Restoring a backup: adds the messages in the SQLite file at `path` that aren't saved yet. */
  async mergeMessagesFromBackup(path) {
    const store = getMessageStore();
    if (!store) throw new Error('Restoring isn’t available in this version of the app.');
    return store.mergeFrom(path);
  },

  /**
   * Clears everything tied to the signed-in account on logout, so the next person to sign in
   * on this phone sees none of it: chats, sync cursors, call log, my statuses, seen statuses,
   * meetings and the contacts-on-Flick cache.
   */
  async clearUserSessionDataLocal(userId = null) {
    const store = getMessageStore();
    if (store) {
      try {
        await store.clearAll(); // every saved message of this account
      } catch (e) {
        messageStoreFailed(e, 'clear');
      }
    }
    try {
      if (userId) {
        const scopedListKey = `${CHAT_LIST_KEY}_${normalizeChatKey(userId)}`;
        const scopedCursorKey = `${SYNC_CURSOR_PREFIX}${normalizeChatKey(userId)}`;
        await AsyncStorage.multiRemove([scopedListKey, scopedCursorKey]);
      }
      // These caches aren't per account; remove them outright
      await AsyncStorage.multiRemove([CHAT_LIST_KEY, CALL_LOGS_KEY, STATUS_KEY, MEETINGS_KEY]);
      // Cached conversations aren't per account either; remove them so the next person
      // to sign in on this phone can't see the previous account's messages
      const keys = await AsyncStorage.getAllKeys();
      const accountKeys = keys.filter(
        (k) =>
          k.startsWith(CHAT_PREFIX) ||
          k.startsWith(SYNC_CURSOR_PREFIX) ||
          k.startsWith(SEEN_STATUS_PREFIX) ||
          k.startsWith(CONTACTS_ON_FLICK_PREFIX)
      );
      if (accountKeys.length) await AsyncStorage.multiRemove(accountKeys);
    } catch (e) {
      console.warn('[LocalStorage] Error clearing user session data:', e);
    }
  },

  /**
   * Calendar & Meetings Local Persistence
   */
  async getMeetingsLocal() {
    try {
      const data = await AsyncStorage.getItem(MEETINGS_KEY);
      if (data) {
        return JSON.parse(data);
      }
    } catch (e) {
      console.warn('[LocalStorage] Error loading meetings:', e);
    }
    return [];
  },

  async saveMeetingsLocal(meetings) {
    if (!Array.isArray(meetings)) return;
    try {
      await AsyncStorage.setItem(MEETINGS_KEY, JSON.stringify(meetings));
    } catch (e) {
      console.warn('[LocalStorage] Error saving meetings:', e);
    }
  },

  async addMeetingLocal(meeting) {
    if (!meeting) return;
    try {
      const list = await this.getMeetingsLocal();
      const exists = list.some((m) => m.id === meeting.id);
      const updated = exists ? list.map((m) => (m.id === meeting.id ? meeting : m)) : [meeting, ...list];
      await this.saveMeetingsLocal(updated);
      return updated;
    } catch (e) {
      console.warn('[LocalStorage] Error adding meeting:', e);
    }
  },

  async updateMeetingLocal(meetingId, updates) {
    try {
      const list = await this.getMeetingsLocal();
      const updated = list.map((m) => (m.id === meetingId ? { ...m, ...updates, updated_at: new Date().toISOString() } : m));
      await this.saveMeetingsLocal(updated);
      return updated;
    } catch (e) {
      console.warn('[LocalStorage] Error updating meeting:', e);
    }
  },

  async deleteMeetingLocal(meetingId) {
    try {
      const list = await this.getMeetingsLocal();
      const updated = list.filter((m) => m.id !== meetingId);
      await this.saveMeetingsLocal(updated);
      return updated;
    } catch (e) {
      console.warn('[LocalStorage] Error deleting meeting:', e);
    }
  },
};

