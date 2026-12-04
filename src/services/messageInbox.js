/**
 * Saves messages as they arrive, whether or not their chat is open.
 *
 * Before this, a message was saved on the phone (SQLite, messageStore.ts) only by the open chat
 * screen: one that arrived while the chat was closed was only in the chat list's preview until the
 * chat was opened and fetched from the server. Now it's saved straight away, so:
 * - opening the chat shows it at once, also offline;
 * - chat backups (backup.js) include it;
 * - what this phone tells the server it has (chatSocket's device_ack) is really on the phone.
 *
 * Both 1:1 messages (`chat_message`, also when they come by push while the socket is down, see
 * notifications.js) and group messages (`group_message`). The open chat screen keeps saving its
 * messages as before; both use formatServerMessage, and a message already saved is left alone
 * (the saved copy may be newer: read, edited, reacted to). Edits and deletes of messages in a
 * closed chat are picked up when it opens (the screen reconciles with the server).
 *
 * Started in App.tsx when someone is signed in, stopped on sign-out.
 */
import { chatSocket } from './chatSocket';
import { localStorageService } from './localStorage';
import { formatServerMessage, isSameUser } from '../screens/chat/chatHelpers';

let myId = null;
let unsubscribe = null;

/** What to save for a live frame: { chatId, message }, or null for anything else. */
export function incomingMessageOf(frame, currentUserId) {
  const { type, data } = frame || {};
  if (!data || !currentUserId) return null;
  const id = data.message_id ?? data.id;
  if (id == null || String(id).startsWith('temp')) return null;

  if (type === 'chat_message') {
    // Mine (sent from my other device) come as message_sent_sync and are handled by the chat
    if (!data.sender_id || isSameUser(data.sender_id, currentUserId)) return null;
    return {
      chatId: String(data.sender_id),
      message: formatServerMessage(
        {
          id,
          content: data.content,
          reply_to: data.reply_to || null,
          timestamp: data.timestamp || Date.now(),
          sender_id: data.sender_id,
          status: 'delivered',
          metadata: data.metadata || null,
          is_edited: false,
        },
        { currentUserId, isGroup: false }
      ),
    };
  }

  if (type === 'group_message') {
    if (!data.group_id) return null;
    // My own group messages: this phone sent them (outbox) or the chat fetches them
    if (data.kind !== 'system' && isSameUser(data.sender_id, currentUserId)) return null;
    return {
      chatId: String(data.group_id),
      message: formatServerMessage({ ...data, id, status: 'read' }, { currentUserId, isGroup: true }),
    };
  }
  return null;
}

/** Saves one frame's message if it is one. Resolves true if a message was added. */
export async function saveIncomingFrame(frame, currentUserId = myId) {
  const found = incomingMessageOf(frame, currentUserId);
  if (!found) return false;
  try {
    return await localStorageService.saveIncomingMessageLocal(found.chatId, found.message);
  } catch (e) {
    console.warn('[MessageInbox] Could not save an incoming message:', e?.message || e);
    return false;
  }
}

/** Starts saving incoming messages for the signed-in user (App.tsx). */
export function startMessageInbox(currentUserId) {
  myId = currentUserId ? String(currentUserId) : null;
  if (!myId || unsubscribe) return;
  unsubscribe = chatSocket.addListener((frame) => {
    saveIncomingFrame(frame);
  });
}

/** Signed out: stop (the next account starts its own). */
export function stopMessageInbox() {
  unsubscribe?.();
  unsubscribe = null;
  myId = null;
}
