/**
 * Keeps a chat's saved message history in line with the server (the source of truth).
 * Used when a chat opens and when older pages load, so messages deleted on the server
 * (by the other person, an admin, or a database cleanup) disappear from the phone too.
 */

import type { ChatMessage } from '../types/messages';

// Statuses of my messages that haven't reached the server yet
const UNSENT = new Set(['sending', 'queued', 'failed']);

export const isUnsent = (m: ChatMessage): boolean => m.sender === 'me' && UNSENT.has(m.status);

export interface ReconcileOptions {
  /** The server has nothing older than this page (it is the start of the history) */
  complete: boolean;
  /** Every message from this time (ms) onwards was confirmed by earlier pages */
  validatedFrom?: number;
  now?: number;
}

// A message newer than everything the server returned arrived while the request was on its way.
// The server will list it next time; until then it stays (for at most this long).
const IN_FLIGHT_WINDOW_MS = 10 * 60 * 1000;

/**
 * Merges a page of server history into what's on screen, treating the server as the truth.
 *
 * The server has already confirmed every message from `validatedFrom` onwards (earlier pages).
 * For this page, a saved message older than that boundary that the server did NOT return is
 * gone from the server (deleted), if it falls inside this page's span, or anywhere when the
 * server has nothing older (`complete`). Unsent messages (still in the outbox) stay until the
 * server lists them, and on the latest page a message newer than the page (it arrived during the
 * request) stays too.
 */
export function reconcileWithServer(
  prev: ChatMessage[],
  page: ChatMessage[],
  { complete, validatedFrom = Infinity, now = Date.now() }: ReconcileOptions
): ChatMessage[] {
  const serverIds = new Set(page.map((m) => String(m.id)));
  const serverClientIds = new Set(page.map((m) => m.clientMsgId).filter(Boolean).map(String));
  const prevById = new Map(prev.map((m) => [String(m.id), m]));
  const pageOldest = page.length ? Math.min(...page.map((m) => m.ts || Infinity)) : Infinity;
  const pageNewest = page.length ? Math.max(...page.map((m) => m.ts || 0)) : 0;
  const isLatestPage = validatedFrom === Infinity;

  // Has the server already got this queued message? By the id the phone sent it with, or (older
  // servers) a message of mine with the same text sent at or after it was queued. A plain text match
  // would hide a new "📷 Photo" or "ok" just because an older one exists.
  const serverHasCopy = (m: ChatMessage): boolean =>
    serverClientIds.has(String(m.id)) ||
    page.some((s) => s.sender === m.sender && s.text === m.text && !s.clientMsgId && (s.ts || 0) >= (m.ts || 0) - 5000);

  // Keep locally-known extras the server copy lacks: a photo's local preview, and the key the
  // list draws the bubble under (so it isn't rebuilt, and doesn't flicker, when the copy is swapped)
  const fromServer = page.map((m) => {
    const local = prevById.get(String(m.id));
    if (!local) return m;
    let merged = m;
    if (local.metadata && !m.metadata) merged = { ...merged, metadata: local.metadata };
    // A view-once photo / video opened on this phone stays opened, even if the server hasn't
    // heard yet (it's told when the viewer closes, or later when offline): never viewable twice
    if (local.metadata?.view_once && local.metadata.opened && merged.metadata?.view_once && !merged.metadata.opened) {
      merged = { ...merged, metadata: { ...merged.metadata, opened: true, media_url: null, uri: null } };
    }
    if (local.localKey && !m.localKey) merged = { ...merged, localKey: local.localKey };
    return merged;
  });

  const kept = prev.filter((m) => {
    if (serverIds.has(String(m.id))) return false; // replaced by the server copy
    if (isUnsent(m)) return !serverHasCopy(m); // still waiting to send
    if (m.ts && m.ts >= validatedFrom) return true; // confirmed by an earlier page
    // Arrived (live) after the server built this page: keep it, it's in the next fetch
    if (isLatestPage && m.ts && m.ts > pageNewest && now - m.ts < IN_FLIGHT_WINDOW_MS) return true;
    if (complete) return false; // server has no such message at all
    return !!m.ts && m.ts < pageOldest; // older than this page: checked when that page loads
  });

  return [...kept, ...fromServer].sort(
    (a, b) => (a.ts || 0) - (b.ts || 0) || (isUnsent(a) ? 1 : 0) - (isUnsent(b) ? 1 : 0)
  );
}

export const oldestTs = (page: ChatMessage[]): number => (page.length ? Math.min(...page.map((m) => m.ts || Infinity)) : Infinity);

/**
 * Where the "N unread messages" divider goes: above the first of the last `unreadCount`
 * messages from the other person. Returns that message's id, or null when nothing is unread.
 */
export function unreadDividerAnchor(messages: ChatMessage[], unreadCount: number): string | null {
  if (!unreadCount || unreadCount <= 0) return null;
  const incoming = messages.filter((m) => m.sender === 'them');
  if (!incoming.length) return null;
  return String(incoming[incoming.length - Math.min(unreadCount, incoming.length)].id);
}
