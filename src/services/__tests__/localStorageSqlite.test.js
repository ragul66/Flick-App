// localStorage.js on SQLite: chats saved by the old app version (AsyncStorage, newest 200 per chat)
// are all there after the update, nothing is lost by saving, and sign-out clears everything.
import { memorySqliteDriver } from '../../test-utils/memorySqlite';

const mockStore = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k) => (k in mockStore ? mockStore[k] : null)),
  setItem: jest.fn(async (k, v) => {
    mockStore[k] = String(v);
  }),
  removeItem: jest.fn(async (k) => {
    delete mockStore[k];
  }),
  getAllKeys: jest.fn(async () => Object.keys(mockStore)),
  multiGet: jest.fn(async (keys) => keys.map((k) => [k, k in mockStore ? mockStore[k] : null])),
  multiRemove: jest.fn(async (keys) => keys.forEach((k) => delete mockStore[k])),
}));

const { localStorageService } = require('../localStorage');

const msg = (i) => ({ id: `m${i}`, text: `hi ${i}`, ts: 1_000_000 + i * 1000, sender: 'them', status: 'read' });
const range = (a, b) => Array.from({ length: b - a }, (_, k) => msg(a + k));

beforeEach(() => {
  Object.keys(mockStore).forEach((k) => delete mockStore[k]);
});

test('after the update, every chat saved by the old version is still there', async () => {
  // What the old version left behind
  mockStore.pocket_chat_9876543210 = JSON.stringify(range(0, 200));
  mockStore.pocket_chat_old_chat = JSON.stringify([msg(1)]);
  mockStore.pocket_chat_list = JSON.stringify([{ id: '+919876543210' }]); // the chat list, not a chat
  localStorageService._useMessageDriver(memorySqliteDriver());

  const chat = await localStorageService.getMessagesLocal('+919876543210');
  expect(chat).toHaveLength(200);
  expect(chat[0].id).toBe('m0');
  expect(await localStorageService.getMessagesLocal('old_chat')).toHaveLength(1);
  // The old copies are left as they were (a safety net), the chat list untouched
  expect(JSON.parse(mockStore.pocket_chat_9876543210)).toHaveLength(200);
  expect(mockStore.pocket_chat_list).toBeDefined();
});

test('history grows past 200 and older messages can be read back offline', async () => {
  localStorageService._useMessageDriver(memorySqliteDriver());
  await localStorageService.saveMessagesLocal('+919876543210', range(0, 200));
  // New messages arrive; the screen saves its newest part each time
  for (let i = 200; i < 260; i++) {
    const onScreen = await localStorageService.getMessagesLocal('+919876543210');
    await localStorageService.saveMessagesLocal('+919876543210', [...onScreen, msg(i)]);
  }
  const newest = await localStorageService.getMessagesLocal('+919876543210');
  expect(newest).toHaveLength(200);
  expect(newest[newest.length - 1].id).toBe('m259');
  const older = await localStorageService.getOlderMessagesLocal('+919876543210', newest[0].ts, 100);
  expect(older.map((m) => m.id)).toEqual(range(0, 60).map((m) => m.id));
});

test('status updates and appends', async () => {
  localStorageService._useMessageDriver(memorySqliteDriver());
  await localStorageService.saveMessagesLocal('peer', [msg(1)]);
  await localStorageService.appendMessageLocal('peer', msg(2));
  await localStorageService.updateMessageStatusLocal('peer', 'm2', 'DELIVERED');
  const list = await localStorageService.getMessagesLocal('peer');
  expect(list.map((m) => [m.id, m.status])).toEqual([['m1', 'read'], ['m2', 'delivered']]);
});

test('sign-out removes every saved message, in SQLite and the old copies', async () => {
  mockStore.pocket_chat_peer = JSON.stringify([msg(9)]);
  localStorageService._useMessageDriver(memorySqliteDriver());
  await localStorageService.saveMessagesLocal('peer', [msg(1), msg(2)]);
  await localStorageService.clearUserSessionDataLocal('+919800000000');
  expect(await localStorageService.getMessagesLocal('peer')).toEqual([]);
  expect(mockStore.pocket_chat_peer).toBeUndefined();
});

test('without SQLite everything still works on AsyncStorage, as before', async () => {
  localStorageService._useMessageDriver(null);
  await localStorageService.saveMessagesLocal('peer', range(0, 250));
  const list = await localStorageService.getMessagesLocal('peer');
  expect(list).toHaveLength(200); // the old limit
  expect(await localStorageService.getOlderMessagesLocal('peer', list[0].ts)).toEqual([]);
});
