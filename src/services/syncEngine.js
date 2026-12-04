/**
 * Delta Sync Engine for Flick Messenger.
 * Replaces high-frequency full-list polling with incremental, cursor-based synchronization.
 *
 * Guarantees:
 * 1. Single in-flight synchronization guard (concurrent callers share one promise).
 * 2. Idempotent delta application (safe to execute multiple times or with overlapping windows).
 * 3. Preserves ephemeral, real-time WebSocket state (online status, live presence).
 * 4. Paged consumption with cursor advancement only after successful local persistence.
 * 5. Exponential backoff on network errors; never wipes cache on transient failures.
 */

import { syncConversationsApi, getAuthSession } from './api';
import { localStorageService } from './localStorage';
import { outbox } from './outbox';

export const isSameUser = (u1, u2) => {
  if (!u1 || !u2) return false;
  const s1 = String(u1).trim();
  const s2 = String(u2).trim();
  if (s1 === s2) return true;
  const d1 = s1.replace(/\D/g, '');
  const d2 = s2.replace(/\D/g, '');
  if (d1 && d2) {
    if (d1 === d2) return true;
    if (d1.length >= 7 && d2.length >= 7) {
      return d1.endsWith(d2) || d2.endsWith(d1);
    }
  }
  return false;
};

/**
 * The AI agent chat of older versions ("ai_assistant"). Flick no longer has an AI agent: such a
 * chat, still in a saved list or sent by an old server, is dropped.
 */
export const isRemovedAgentChat = (c) =>
  !!c && (c.id === 'ai_assistant' || c.phone_number === 'ai_assistant' || !!c.isAgent || !!c.is_agent);

/**
 * Pure function: Applies a sync page (created, updated, deleted, full_sync) to a conversation list.
 * Preserves local ephemeral fields (presence) unless the incoming record has fresher data.
 */
export function applyConversationDelta(currentList = [], page = {}) {
  const existingList = Array.isArray(currentList) ? currentList : [];
  const { full_sync, created = [], updated = [], deleted = [] } = page;

  if (full_sync) {
    // Full sync: Replace cache with incoming list, but preserve active ephemeral presence
    const existingPresenceMap = new Map();
    for (const c of existingList) {
      if (c && c.online !== undefined) {
        existingPresenceMap.set(String(c.id), c.online);
        if (c.phone_number) existingPresenceMap.set(String(c.phone_number), c.online);
      }
    }

    const merged = created.map((item) => {
      const isOnline =
        existingPresenceMap.get(String(item.id)) ??
        existingPresenceMap.get(String(item.phone_number)) ??
        !!item.online;
      return {
        ...item,
        // The server's unread count already includes everything up to this time
        synced_time: item.time,
        online: isOnline,
      };
    });

    return merged.filter((c) => !isRemovedAgentChat(c));
  }

  // Delta Sync: Clone current list to maintain immutability
  let nextList = [...existingList];

  // 1. Process deletions
  if (Array.isArray(deleted) && deleted.length > 0) {
    nextList = nextList.filter((item) => {
      return !deleted.some((delId) => isSameUser(item.id, delId) || isSameUser(item.phone_number, delId));
    });
  }

  // 2. Process created and updated records
  const incomingChanges = [...created, ...updated];
  for (const incoming of incomingChanges) {
    if (!incoming || !incoming.id) continue;

    const existingIdx = nextList.findIndex(
      (c) => isSameUser(c.id, incoming.id) || isSameUser(c.phone_number, incoming.phone_number)
    );

    if (existingIdx >= 0) {
      const prev = nextList[existingIdx];
      // Keep ephemeral online presence from socket unless incoming explicitly defines it
      const preservedOnline = prev.online !== undefined ? prev.online : incoming.online;
      const preservedLastSeen = prev.last_seen || incoming.last_seen;

      nextList[existingIdx] = {
        ...prev,
        ...incoming,
        synced_time: incoming.time,
        online: !!preservedOnline,
        last_seen: preservedLastSeen,
      };
    } else {
      // New conversation record
      nextList.push({
        ...incoming,
        synced_time: incoming.time,
        online: !!incoming.online,
      });
    }
  }

  return nextList.filter((c) => !isRemovedAgentChat(c));
}

class SyncEngine {
  constructor() {
    this.inFlightPromise = null;
    this.listeners = new Set();
    // The first sync after each app launch / login is a full one. Delta sync only sees changes
    // made through the app; a full check also catches data removed directly on the server.
    this.fullSyncedUserId = null;
  }

  addListener(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notifyListeners(updatedChats, syncMeta) {
    for (const listener of this.listeners) {
      try {
        listener(updatedChats, syncMeta);
      } catch (err) {
        console.warn('[SyncEngine] Listener error:', err);
      }
    }
  }

  /**
   * Main synchronization routine.
   * Concurrent invocations share the single in-flight promise.
   *
   * @param {Object} options
   * @param {boolean} options.forceFullSync - If true, discards stored cursor and requests full snapshot.
   * @param {number} options.limit - Page size for pagination (default 50).
   */
  async syncConversations({ forceFullSync = false, limit = 50 } = {}) {
    if (this.inFlightPromise) {
      return this.inFlightPromise;
    }

    this.inFlightPromise = this._runSyncLoop({ forceFullSync, limit }).finally(() => {
      this.inFlightPromise = null;
    });

    return this.inFlightPromise;
  }

  async _runSyncLoop({ forceFullSync, limit }) {
    const { user } = getAuthSession();
    const userId = user?.id;
    if (!userId) {
      return { success: false, reason: 'unauthenticated' };
    }

    const fullSync = forceFullSync || this.fullSyncedUserId !== userId;
    let cursor = fullSync ? null : await localStorageService.getSyncCursorLocal(userId);
    let hasMore = true;
    let pageCount = 0;
    let totalUpdated = 0;

    // Load active cached list
    let currentList = await localStorageService.getConversationListLocal(userId);

    while (hasMore) {
      pageCount++;
      let pageData = null;
      let attempt = 0;
      const maxRetries = 3;

      // Exponential backoff retry loop for network requests
      while (attempt <= maxRetries) {
        try {
          pageData = await syncConversationsApi(cursor, limit);
          break;
        } catch (netErr) {
          attempt++;
          if (attempt > maxRetries) {
            console.warn('[SyncEngine] Sync failed after max retries:', netErr.message);
            // On failure, do NOT wipe local cache
            return {
              success: false,
              error: netErr,
              pageCount,
              currentList,
            };
          }
          const backoffMs = Math.min(1000 * Math.pow(2, attempt - 1), 6000);
          await new Promise((res) => setTimeout(res, backoffMs));
        }
      }

      if (!pageData) break;

      // Apply the delta page
      currentList = applyConversationDelta(currentList, pageData);
      totalUpdated += (pageData.created?.length || 0) + (pageData.updated?.length || 0) + (pageData.deleted?.length || 0);

      // Persist the updated conversation list FIRST
      await localStorageService.saveConversationListLocal(userId, currentList);

      // Only AFTER list is safely persisted, persist the advanced cursor
      if (pageData.cursor) {
        await localStorageService.setSyncCursorLocal(userId, pageData.cursor);
        cursor = pageData.cursor;
      }

      if (pageData.full_sync) {
        this.fullSyncedUserId = userId;
        // The server's list is the whole truth: drop saved messages of conversations it no longer has
        // (keeping chats that still have unsent messages in the outbox)
        const keepIds = [
          ...currentList.flatMap((c) => [c.id, c.phone_number]),
          ...outbox.items.map((i) => i.peerId),
        ].filter(Boolean);
        localStorageService.pruneMessageCachesExcept(keepIds);
      }

      // Notify UI listeners for instant rendering
      this.notifyListeners(currentList, {
        page: pageCount,
        hasMore: !!pageData.has_more,
        fullSync: !!pageData.full_sync,
        delta: pageData, // what changed, so screens can apply just that to what they show
      });

      hasMore = !!pageData.has_more;
    }

    return {
      success: true,
      pageCount,
      totalUpdated,
      currentList,
    };
  }
}

export const syncEngine = new SyncEngine();
