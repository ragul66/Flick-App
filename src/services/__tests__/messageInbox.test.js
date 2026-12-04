// Messages saved on the phone as they arrive, also for chats that aren't open
// (services/messageInbox.js), on a real SQLite history (Node's SQLite).
const { localStorageService } = require('../localStorage');
const { memorySqliteDriver } = require('../../test-utils/memorySqlite');
const { chatSocket } = require('../chatSocket');
const inbox = require('../messageInbox');

const ME = '9800000001';
const PRIYA = '9800000002';
const GROUP = 'group_family';

const chatMessage = (over = {}) => ({
  type: 'chat_message',
  data: {
    message_id: 'm1',
    sender_id: PRIYA,
    content: 'Good morning 🌞',
    timestamp: '2026-11-30T08:00:00Z',
    metadata: null,
    ...over,
  },
});
const groupMessage = (over = {}) => ({
  type: 'group_message',
  data: {
    message_id: 'g1',
    group_id: GROUP,
    sender_id: PRIYA,
    sender_name: 'Priya',
    content: 'Dinner at 8?',
    timestamp: '2026-11-30T09:00:00Z',
    ...over,
  },
});

beforeEach(() => {
  localStorageService._useMessageDriver(memorySqliteDriver());
  inbox.stopMessageInbox();
});

test('a message to a chat that isn’t open is saved, ready to show when the chat opens', async () => {
  expect(await inbox.saveIncomingFrame(chatMessage(), ME)).toBe(true);
  const saved = await localStorageService.getMessagesLocal(PRIYA);
  expect(saved).toEqual([
    expect.objectContaining({
      id: 'm1',
      text: 'Good morning 🌞',
      sender: 'them',
      status: 'delivered',
      ts: Date.parse('2026-11-30T08:00:00Z'),
    }),
  ]);
});

test('a copy the chat already saved is never replaced (it may be read, edited or reacted to)', async () => {
  await localStorageService.saveMessagesLocal(PRIYA, [
    { id: 'm1', text: 'Good morning 🌞 (edited)', sender: 'them', status: 'read', is_edited: true, ts: 1, reactions: [{ emoji: '🩷' }] },
  ]);
  expect(await inbox.saveIncomingFrame(chatMessage(), ME)).toBe(false);
  const [m] = await localStorageService.getMessagesLocal(PRIYA);
  expect(m).toEqual(expect.objectContaining({ status: 'read', is_edited: true, reactions: [{ emoji: '🩷' }] }));
});

test('the same message twice (socket and push) is saved once', async () => {
  await inbox.saveIncomingFrame(chatMessage(), ME);
  await inbox.saveIncomingFrame(chatMessage({ content: 'Good morning 🌞' }), ME);
  expect(await localStorageService.getMessagesLocal(PRIYA)).toHaveLength(1);
});

test('photos and voice notes keep their details', async () => {
  await inbox.saveIncomingFrame(
    chatMessage({ message_id: 'p1', content: '📷 Photo', metadata: JSON.stringify({ type: 'image', media_url: '/uploads/images/a.jpg' }) }),
    ME
  );
  const [photo] = await localStorageService.getMessagesLocal(PRIYA);
  expect(photo.metadata).toEqual(expect.objectContaining({ type: 'image', media_url: expect.stringContaining('/uploads/images/a.jpg') }));
});

test('group messages are saved under the group, with who sent them; my own are left to the chat', async () => {
  expect(await inbox.saveIncomingFrame(groupMessage(), ME)).toBe(true);
  expect(await inbox.saveIncomingFrame(groupMessage({ message_id: 'g2', sender_id: ME }), ME)).toBe(false);
  // "Priya added Arun" notices are kept too
  expect(await inbox.saveIncomingFrame(groupMessage({ message_id: 'g3', kind: 'system', sender_id: ME, content: 'You added Arun' }), ME)).toBe(true);

  const saved = await localStorageService.getMessagesLocal(GROUP);
  expect(saved.map((m) => m.id)).toEqual(['g1', 'g3']);
  expect(saved[0]).toEqual(expect.objectContaining({ sender: 'them', senderId: PRIYA, senderName: 'Priya' }));
  expect(saved[1].sender).toBe('system');
});

test('everything else is ignored: my own messages, unsent copies, typing, receipts', async () => {
  expect(inbox.incomingMessageOf(chatMessage({ sender_id: ME }), ME)).toBe(null);
  expect(inbox.incomingMessageOf(chatMessage({ message_id: 'temp_123' }), ME)).toBe(null);
  expect(inbox.incomingMessageOf({ type: 'typing', data: { sender_id: PRIYA } }, ME)).toBe(null);
  expect(inbox.incomingMessageOf({ type: 'message_status', data: { message_id: 'm1' } }, ME)).toBe(null);
  expect(inbox.incomingMessageOf(chatMessage(), null)).toBe(null); // nobody signed in
});

test('while signed in, live messages are saved as they come; after signing out they aren’t', async () => {
  inbox.startMessageInbox(ME);
  chatSocket.notifyListeners(chatMessage());
  await new Promise((r) => setTimeout(r, 20));
  expect(await localStorageService.getMessagesLocal(PRIYA)).toHaveLength(1);

  inbox.stopMessageInbox();
  chatSocket.notifyListeners(chatMessage({ message_id: 'm2' }));
  await new Promise((r) => setTimeout(r, 20));
  expect(await localStorageService.getMessagesLocal(PRIYA)).toHaveLength(1);
});

test('a message saved in the background is in the next chat backup', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  await inbox.saveIncomingFrame(chatMessage(), ME);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flick-inbox-')), 'backup.sqlite');
  expect(await localStorageService.exportMessagesForBackup(file)).toEqual({ messages: 1 });
});
