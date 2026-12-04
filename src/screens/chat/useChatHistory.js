// Chat screen: the chat's history beyond the first page (scrolling back).
import { useRef, useState } from 'react';
import { getMessagesApi } from '../../services/api';
import { oldestTs, reconcileWithServer } from '../../services/historyReconcile';
import { localStorageService } from '../../services/localStorage';
import { PAGE_SIZE } from './chatHelpers';

/**
 * Paging through a chat's history. The server is the truth; the phone's saved copy (SQLite) fills
 * in while offline.
 *
 * - acceptFirstPage(page, complete): the latest page arrived (the screen loads it when the chat
 *   opens): reconcile it with what's shown, save it, and remember where older pages start.
 * - loadOlderMessages(): the page before the oldest message the server has sent ("before" its id,
 *   so nothing is skipped when new messages arrive meanwhile). Offline: older saved messages.
 *
 * `messages` / `setMessages` are the screen's list; `parseCloudMessage` turns a server message
 * into a list item.
 */
export default function useChatHistory({ otherUserId, messages, setMessages, parseCloudMessage }) {
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Oldest message time the server has confirmed so far (history at or after it is verified)
  const validatedFromRef = useRef(Infinity);
  // The oldest message the server has sent us (its id): older pages are asked for "before" it
  const oldestServerIdRef = useRef(null);
  // When loading older messages from the server last failed (offline): don't retry on every scroll
  const olderFailedAtRef = useRef(0);
  // The latest values, for callers that load several pages in a row (jumping to a quoted message)
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const hasMoreRef = useRef(true);
  hasMoreRef.current = hasMore;
  const loadingRef = useRef(false);

  const acceptFirstPage = (formatted, complete) => {
    setMessages((prev) => {
      const merged = reconcileWithServer(prev, formatted, { complete });
      // complete: this is the whole history, so older saved messages the server lacks go too
      localStorageService.saveMessagesLocal(otherUserId, merged, { fromStart: complete });
      return merged;
    });
    validatedFromRef.current = oldestTs(formatted);
    oldestServerIdRef.current = formatted.length ? formatted[0].id : null;
    setOffset(formatted.length);
    setHasMore(!complete);
  };

  // Older messages saved on this phone (scrolling back offline), added to what's on screen
  const showOlderSaved = async () => {
    const shownTs = messagesRef.current.map((m) => m.ts).filter((t) => typeof t === 'number');
    if (!shownTs.length) return 0;
    const saved = await localStorageService.getOlderMessagesLocal(otherUserId, Math.min(...shownTs), PAGE_SIZE);
    if (saved.length) {
      setMessages((prev) => {
        const known = new Set(prev.map((m) => String(m.id)));
        const extra = saved.filter((m) => !known.has(String(m.id)));
        return extra.length ? [...extra, ...prev].sort((a, b) => (a.ts || 0) - (b.ts || 0)) : prev;
      });
    }
    return saved.length;
  };

  /**
   * Loads the page before the oldest message shown. Resolves to { more } (whether older messages
   * may still exist), or null when nothing was loaded (already loading, or offline with nothing
   * older saved).
   */
  const loadOlderMessages = async () => {
    if (loadingRef.current || !hasMoreRef.current) return null;
    loadingRef.current = true;
    setLoadingOlder(true);
    try {
      // Offline a moment ago: show what's saved on the phone instead of asking again right away
      if (Date.now() - olderFailedAtRef.current < 5000) {
        return (await showOlderSaved()) ? { more: true } : null;
      }
      // "before" the oldest message the server sent: nothing is skipped when new messages arrive
      // meanwhile (offset still goes along for servers that don't know "before" yet)
      const older = await getMessagesApi(otherUserId, PAGE_SIZE, offset, oldestServerIdRef.current);
      if (older) {
        olderFailedAtRef.current = 0;
        const formatted = older.map(parseCloudMessage);
        const reachedStart = older.length < PAGE_SIZE;
        setMessages((prev) => {
          const merged = reconcileWithServer(prev, formatted, {
            complete: reachedStart,
            validatedFrom: validatedFromRef.current,
          });
          // reachedStart: the server has nothing older, so older saved leftovers go too
          localStorageService.saveMessagesLocal(otherUserId, merged, { fromStart: reachedStart });
          return merged;
        });
        validatedFromRef.current = Math.min(validatedFromRef.current, oldestTs(formatted));
        if (formatted.length) oldestServerIdRef.current = formatted[0].id;
        setOffset((prev) => prev + older.length);
        setHasMore(!reachedStart);
        hasMoreRef.current = !reachedStart;
        return { more: !reachedStart };
      }
      olderFailedAtRef.current = Date.now();
      return (await showOlderSaved()) ? { more: true } : null;
    } catch (e) {
      console.warn('Error loading older messages:', e);
      return null;
    } finally {
      loadingRef.current = false;
      setLoadingOlder(false);
    }
  };

  return {
    hasMore,
    loadingOlder,
    // The messages on screen right now (after any page that just arrived)
    messagesRef,
    loadOlderMessages,
    acceptFirstPage,
    // Before the first server page: older pages start after the saved messages shown
    setStartOffset: setOffset,
  };
}
