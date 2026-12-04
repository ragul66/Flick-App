/**
 * Fills in a chat's history on this phone from the server.
 *
 * The phone saves the messages it has seen: the ones that arrived, and the pages loaded while
 * scrolling a chat. Older history that was never scrolled to (or that an older app version
 * dropped) isn't on the phone. Before a chat backup (services/backup.js) and for Moments, the
 * server's whole history is paged through (text only, 100 messages a request) and every message
 * the phone doesn't have is saved. Messages already saved are left as they are.
 */
import { isGroupChat } from '../components/GroupBits';
import { getAuthSession, getMessagesApi, loadPersistedAuthSession } from './api';
import { localStorageService } from './localStorage';
import { formatServerMessage } from '../screens/chat/chatHelpers';

const PAGE = 100; // the server's largest page
const MAX_PAGES = 500; // 50,000 messages: a stop in case the server keeps answering

export class HistoryFillError extends Error {}

/** The signed-in account, also in a background run where the app hasn't loaded it yet. */
async function signedInUser() {
  let session = getAuthSession();
  if (!session?.token) session = await loadPersistedAuthSession();
  return session?.token ? session.user : null;
}

/**
 * Saves every message of one chat the phone is missing. `chatId`: the id the chat screen uses
 * (chat.id, else the phone number). Resolves to { added, fetched }; throws HistoryFillError
 * when the server can't be reached.
 */
export async function fillChatHistory(chatId, { isGroup = false } = {}) {
  const me = await signedInUser();
  if (!chatId || !me) throw new HistoryFillError('Sign in to Flick first.');
  let before = null;
  let offset = 0;
  let added = 0;
  let fetched = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const list = await getMessagesApi(chatId, PAGE, offset, before);
    if (!list) throw new HistoryFillError('Couldn’t load the chat history. Check your connection.');
    if (list.length) {
      const formatted = list.map((m) => formatServerMessage(m, { currentUserId: me.id, isGroup }));
      added += await localStorageService.addMessagesIfMissingLocal(chatId, formatted);
      fetched += list.length;
    }
    if (list.length < PAGE) break; // the start of the history
    const oldest = String(list[0].id ?? list[0].message_id ?? ''); // pages come oldest first
    if (!oldest || oldest === before) break;
    before = oldest;
    offset += list.length;
  }
  return { added, fetched };
}

/**
 * Fills in every chat in the chat list. One chat that fails (a group that was deleted…) doesn't
 * stop the others; if every chat fails (no connection) it throws. Resolves to
 * { chats, added, failed }.
 */
export async function fillAllChats({ onProgress } = {}) {
  const me = await signedInUser();
  if (!me) throw new HistoryFillError('Sign in to Flick first.');
  const list = await localStorageService.getConversationListLocal(me.id).catch(() => []);
  const chats = (Array.isArray(list) ? list : []).filter((c) => c && (c.id || c.phone_number));
  let added = 0;
  let failed = 0;
  for (let i = 0; i < chats.length; i++) {
    const c = chats[i];
    try {
      added += (await fillChatHistory(String(c.id || c.phone_number), { isGroup: isGroupChat(c) })).added;
    } catch (e) {
      failed++;
      console.warn('[HistoryFill] Chat not filled in:', e?.message || e);
    }
    onProgress?.((i + 1) / chats.length);
  }
  if (chats.length && failed === chats.length) {
    throw new HistoryFillError('Couldn’t load your chats from Flick. Check your connection.');
  }
  return { chats: chats.length, added, failed };
}

// Moments fills in its chat at most this often (each fill pages through the whole history)
const FILL_EVERY_MS = 6 * 60 * 60 * 1000;
const lastFilled = new Map();

/** fillChatHistory, at most once every few hours per chat (Moments opening). Never throws. */
export async function fillChatHistorySometimes(chatId, options) {
  const key = String(chatId || '');
  if (!key || Date.now() - (lastFilled.get(key) || 0) < FILL_EVERY_MS) return null;
  lastFilled.set(key, Date.now());
  try {
    return await fillChatHistory(key, options);
  } catch (_) {
    lastFilled.delete(key); // try again next time
    return null;
  }
}
