/**
 * Forwarding a message to other chats (like WhatsApp): who it can go to, and sending the copies.
 *
 * A forwarded copy is a new message from you with the same text and attachment (already on the
 * server, so nothing is uploaded again), marked "Forwarded". It goes through the outbox, so it is
 * sent even if the network is down right now, and shows in the target chat straight away.
 */
import { isGroupChat } from '../components/GroupBits';
import { getAuthSession } from './api';
import { normalizePhone, displayName } from './contactSync';
import { localStorageService } from './localStorage';
import { outbox, OUTBOX_STATUS } from './outbox';

/** WhatsApp's limit too: a message is forwarded to at most this many chats at once. */
export const MAX_FORWARD_TARGETS = 5;

const clock = (d = new Date()) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });

/** The key that tells two entries are the same chat: the group id, or the person's phone number. */
export const targetKey = (t) => (isGroupChat(t) ? String(t.id) : normalizePhone(t.phone_number || t.id) || String(t.id));

/**
 * Everyone a message can be forwarded to: your chats first (most recent first, groups you're
 * still in), then your phone contacts on Flick you haven't chatted with (A to Z). Never yourself.
 */
export function buildForwardTargets({ chats = [], contacts = [], me = getAuthSession()?.user } = {}) {
  const mine = normalizePhone(me?.phone_number || me?.id);
  const seen = new Set();
  const take = (t, source) => {
    if (!t?.id && !t?.phone_number) return null;
    if (isGroupChat(t) && t.is_member === false) return null;
    const key = targetKey(t);
    if (!key || key === mine || seen.has(key)) return null;
    seen.add(key);
    return { ...t, key, name: displayName(t), source };
  };
  const recent = [...chats]
    .sort((a, b) => (Date.parse(b.time || '') || 0) - (Date.parse(a.time || '') || 0))
    .map((c) => take(c, 'chat'))
    .filter(Boolean);
  const others = [...contacts]
    .map((c) => take(c, 'contact'))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { recent, others };
}

/** Matches a target against what's typed in the search box (name or number). */
export function matchesQuery(t, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  return (
    String(t.name || '').toLowerCase().includes(q) ||
    (digits.length >= 3 && String(t.phone_number || t.id || '').replace(/\D/g, '').includes(digits))
  );
}

const newTempId = () => `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

/**
 * Sends `payload` ({ text, metadata } from chat/chatHelpers.forwardPayload) to each target.
 * Returns the queued copies ({ chatId, tempId }).
 */
export async function forwardMessage(targets, payload) {
  const sent = [];
  for (const t of targets.slice(0, MAX_FORWARD_TARGETS)) {
    const chatId = String(t.id || t.phone_number);
    const tempId = newTempId();
    // `forwarded: false`: a new message (e.g. a sticker shared from another app), not a copy
    const metadata = payload.forwarded === false ? { ...(payload.metadata || {}) } : { ...(payload.metadata || {}), forwarded: true };
    // In the target chat right away (as "queued"), like a message typed there
    await localStorageService.appendMessageLocal(chatId, {
      id: tempId,
      text: payload.text,
      reply_to: null,
      time: clock(),
      ts: Date.now(),
      sender: 'me',
      status: OUTBOX_STATUS.QUEUED,
      metadata,
      is_edited: false,
    });
    await outbox.enqueueMessage({ peerId: chatId, tempId, text: payload.text, metadata });
    sent.push({ chatId, tempId });
  }
  return sent;
}
