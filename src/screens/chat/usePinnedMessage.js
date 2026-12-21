// Chat screen: the message pinned at the top of this chat, for everyone in it (backend pins.py).
import { useCallback, useEffect, useRef, useState } from 'react';
import { getAuthSession, getPinApi, setPinApi } from '../../services/api';
import { chatSocket } from '../../services/chatSocket';
import { isSameUser, messageLabel } from './chatHelpers';

// Pins seen since the app started, so a chat opened again shows its pin at once. Per account.
const remembered = new Map();
const keyOf = (chatId) => `${getAuthSession()?.user?.id || ''}|${chatId}`;

/** { id, text, by } of the server's pin, or null. */
const fromServer = (pin) => {
  if (!pin?.message_id) return null;
  return {
    id: String(pin.message_id),
    text: messageLabel({ text: pin.message?.content, metadata: pin.message?.metadata }),
    by: isSameUser(pin.pinned_by, getAuthSession()?.user?.id) ? 'You' : pin.pinned_by_name || '',
  };
};

/**
 * `pinned`: { id, text, by } or null. `setPinned(item | null)` pins a message of this chat (or
 * removes the pin) for everyone; shown at once, put back if it fails. Resolves { ok, error }.
 */
export default function usePinnedMessage(chatId, chatPhone) {
  const [pinned, setState] = useState(() => remembered.get(keyOf(chatId)) || null);
  const pinnedRef = useRef(pinned);
  // Counts live changes and my own: a slower answer to an older question is ignored
  const changesRef = useRef(0);

  const show = useCallback(
    (next) => {
      pinnedRef.current = next;
      setState(next);
      if (next) remembered.set(keyOf(chatId), next);
      else remembered.delete(keyOf(chatId));
    },
    [chatId]
  );

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const at = changesRef.current;
      const res = await getPinApi(chatId);
      if (alive && res.ok && at === changesRef.current) show(fromServer(res.data?.pin));
    };
    if (chatId) load();
    const off = chatSocket.addListener(({ type, data }) => {
      const current = pinnedRef.current;
      if (type === 'message_pinned') {
        if (!isSameUser(data?.peer_id, chatId) && !(chatPhone && isSameUser(data?.peer_id, chatPhone))) return;
        changesRef.current += 1;
        show(fromServer(data.pin));
      } else if (type === 'message_deleted' && current && String(data?.message_id) === current.id) {
        changesRef.current += 1;
        show(null);
      } else if (type === 'message_edited' && current && String(data?.message_id) === current.id) {
        show({ ...current, text: messageLabel({ text: data.content }) });
      } else if ((type === 'connection_status' && data?.connected) || type === 'app_active') {
        load();
      }
    });
    return () => {
      alive = false;
      off();
    };
  }, [chatId, chatPhone, show]);

  const setPinned = useCallback(
    async (item) => {
      const before = pinnedRef.current;
      changesRef.current += 1;
      show(item ? { id: String(item.id), text: messageLabel(item), by: 'You' } : null);
      const mine = changesRef.current;
      const res = await setPinApi(chatId, item?.id);
      // Someone else changed it meanwhile: theirs is what everyone sees now
      if (!res.ok && changesRef.current === mine) show(before);
      return { ok: res.ok, error: res.error };
    },
    [chatId, show]
  );

  return { pinned, setPinned };
}
