// One notification per chat, removed when the chat is read (here, on Flick Web, or at sign-out).
import { NativeModules } from 'react-native';

const clearChats = jest.fn(async () => 1);
const clearAll = jest.fn(async () => true);
NativeModules.NotificationTray = { clearChats, clearAll };

const { chatNameFromPush, chatThreadKey, clearChatNotifications, clearNotificationKeys, clearAllNotifications } = require('../notificationTray');

beforeEach(() => {
  clearChats.mockClear();
  clearAll.mockClear();
});

test('the chat key matches the server\'s (notifications.chat_thread_key)', () => {
  expect(chatThreadKey('+919600000001')).toBe('chat_+919600000001');
  expect(chatThreadKey('grp_abc')).toBe('chat_grp_abc');
});

test('a tapped notification opens the chat under the plain name, not "Sadha (3 messages)"', () => {
  expect(chatNameFromPush('Sadha', 'Sadha (3 messages)')).toBe('Sadha');
  expect(chatNameFromPush(undefined, 'Sadha (3 messages)')).toBe('Sadha');
  expect(chatNameFromPush('', 'Appa (home)')).toBe('Appa (home)');
  expect(chatNameFromPush(undefined, undefined)).toBe('');
});

test('clears the notifications of the given chats, once each, skipping empty ids', async () => {
  await clearChatNotifications('+919600000001', null, '', '+919600000001', 'grp_abc');
  expect(clearChats).toHaveBeenCalledWith(['chat_+919600000001', 'chat_grp_abc']);
  await clearNotificationKeys([undefined, 'chat_']);
  expect(clearChats).toHaveBeenCalledTimes(1);
});

test('reading a chat here removes its notification', () => {
  const { chatSocket } = require('../chatSocket');
  chatSocket.markConversationAsRead('+919600000001');
  expect(clearChats).toHaveBeenCalledWith(['chat_+919600000001']);
});

test('sign-out removes every notification; a failing native call never throws', async () => {
  await clearAllNotifications();
  expect(clearAll).toHaveBeenCalled();
  clearChats.mockRejectedValueOnce(new Error('boom'));
  await expect(clearChatNotifications('x')).resolves.toBe(0);
});
