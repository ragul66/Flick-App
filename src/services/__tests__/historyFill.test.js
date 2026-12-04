// Filling in a chat's history from the server (services/historyFill.js): every page is fetched,
// only missing messages are saved, and failures are reported.
jest.mock('../api', () => ({
  BASE_URL: 'https://api.test',
  getAuthSession: () => ({ token: 't', user: { id: 'u_me' } }),
  loadPersistedAuthSession: jest.fn(),
  getMessagesApi: jest.fn(),
}));

const api = require('../api');
const { localStorageService } = require('../localStorage');
const { memorySqliteDriver } = require('../../test-utils/memorySqlite');
const { fillAllChats, fillChatHistory } = require('../historyFill');

// A pretend server history of `n` messages; pages oldest first, like /api/messages
const serverHistory = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    sender_id: i % 2 ? 'u_me' : 'u_her',
    receiver_id: i % 2 ? 'u_her' : 'u_me',
    content: i === 7 ? '📷 Photo' : `hi ${i}`,
    metadata: i === 7 ? { type: 'image', media_url: '/uploads/images/p.jpg' } : null,
    timestamp: new Date(Date.UTC(2026, 10, 1) + i * 60000).toISOString(),
    status: 'READ',
  }));
const serve = (all) =>
  api.getMessagesApi.mockImplementation(async (_chat, limit, _offset, before) => {
    const end = before ? all.findIndex((m) => m.id === before) : all.length;
    return all.slice(Math.max(0, end - limit), end);
  });

beforeEach(() => {
  jest.clearAllMocks();
  localStorageService._useMessageDriver(memorySqliteDriver());
});

test('a chat with 1,090 messages on the server but only the newest 30 on the phone gets all of them', async () => {
  const all = serverHistory(1090);
  serve(all);
  await localStorageService.addMessagesIfMissingLocal('u_her', []); // nothing yet
  const res = await fillChatHistory('u_her');
  expect(res.fetched).toBe(1090);
  expect(res.added).toBe(1090);
  expect(api.getMessagesApi).toHaveBeenCalledTimes(11); // 100 a page
  const photos = await localStorageService.getMediaMessagesLocal('u_her');
  expect(photos.map((m) => m.id)).toEqual(['s7']);
  // Again: nothing new, nothing changed
  expect((await fillChatHistory('u_her')).added).toBe(0);
});

test('messages already saved keep their phone copy', async () => {
  serve(serverHistory(5));
  await localStorageService.saveMessagesLocal('u_her', [{ id: 's2', text: 'edited here', ts: 1, sender: 'me' }]);
  await fillChatHistory('u_her');
  const saved = await localStorageService.getMessagesLocal('u_her', 100);
  expect(saved.find((m) => m.id === 's2').text).toBe('edited here');
  expect(saved).toHaveLength(5);
});

test('every chat in the list is filled; one failing chat doesn’t stop the rest, all failing throws', async () => {
  await localStorageService.saveConversationListLocal('u_me', [
    { id: 'u_her', name: 'Her' },
    { id: 'grp_gone', name: 'Old group', is_group: true },
  ]);
  const all = serverHistory(3);
  api.getMessagesApi.mockImplementation(async (chat) => (chat === 'grp_gone' ? null : all));
  expect(await fillAllChats()).toEqual({ chats: 2, added: 3, failed: 1 });

  api.getMessagesApi.mockResolvedValue(null); // offline
  await expect(fillAllChats()).rejects.toThrow(/connection/);
});
