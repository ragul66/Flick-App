// People I blocked and reporting (services/blocking.js). The server enforces blocks
// (Backend/blocks.py, test_blocks.py); here: the list the screens use stays right.
jest.mock('../api', () => ({
  listBlocksApi: jest.fn(),
  setBlockedApi: jest.fn(),
  reportApi: jest.fn(),
}));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const api = require('../api');
const { chatSocket } = require('../chatSocket');
const blocking = require('../blocking');

const PRIYA = { id: 'u_priya', phone_number: '+919800000002', name: 'Priya' };
const ARUN = { user_id: 'u_arun', phone_number: '+919800000003', name: 'Arun' };

beforeEach(async () => {
  await blocking.stopBlocking();
  jest.clearAllMocks();
  await AsyncStorage.clear();
  api.listBlocksApi.mockResolvedValue({ ok: true, data: { blocked: [] } });
  api.setBlockedApi.mockImplementation(async (id) => ({ ok: true, data: { user_id: id } }));
  api.reportApi.mockResolvedValue({ ok: true, data: { report_id: 'r1' } });
});

test('block, then the chat knows at once (by account id or phone number); unblock undoes it', async () => {
  const seen = [];
  const off = blocking.subscribeBlocks((list) => seen.push(list.length));
  expect(await blocking.setBlocked(PRIYA, true)).toEqual({ ok: true, error: null });
  expect(api.setBlockedApi).toHaveBeenCalledWith('u_priya', true);
  expect(blocking.isBlocked('u_priya')).toBe(true);
  expect(blocking.isBlocked('9800000002')).toBe(true); // the number without +91
  expect(blocking.blockedPeople()[0]).toEqual(expect.objectContaining({ user_id: 'u_priya', name: 'Priya' }));

  await blocking.setBlocked(PRIYA, false);
  expect(blocking.isBlocked('u_priya')).toBe(false);
  expect(seen).toEqual([1, 0]);
  off();
});

test('if the server says no, nothing changes on the phone', async () => {
  api.setBlockedApi.mockResolvedValue({ ok: false, error: 'No connection' });
  expect(await blocking.setBlocked(PRIYA, true)).toEqual({ ok: false, error: 'No connection' });
  expect(blocking.isBlocked('u_priya')).toBe(false);
});

test('the list is kept between launches, and the server’s list wins when signing in', async () => {
  await blocking.setBlocked(PRIYA, true);
  // App restarted: memory is empty, the saved list comes back
  await blocking.stopBlocking();
  await AsyncStorage.setItem('flick_blocked_people', JSON.stringify([{ user_id: 'u_priya', phone_number: PRIYA.phone_number }]));
  // Meanwhile Priya was unblocked and Arun blocked on Flick Web
  api.listBlocksApi.mockResolvedValue({ ok: true, data: { blocked: [ARUN] } });
  blocking.startBlocking();
  await new Promise((r) => setTimeout(r, 10));
  expect(blocking.isBlocked('u_arun')).toBe(true);
  expect(blocking.isBlocked('u_priya')).toBe(false);
});

test('a block made on another of my devices arrives live', async () => {
  blocking.startBlocking();
  await new Promise((r) => setTimeout(r, 10));
  api.listBlocksApi.mockResolvedValue({ ok: true, data: { blocked: [ARUN] } });
  chatSocket.notifyListeners({ type: 'block_changed', data: { user_id: 'u_arun', blocked: true } });
  await new Promise((r) => setTimeout(r, 10));
  expect(blocking.isBlocked('u_arun')).toBe(true);
});

test('signing out forgets the list (the next account has its own)', async () => {
  await blocking.setBlocked(PRIYA, true);
  await blocking.stopBlocking();
  expect(blocking.blockedPeople()).toEqual([]);
  expect(await AsyncStorage.getItem('flick_blocked_people')).toBe(null);
});

test('report a person and block them in one go', async () => {
  const res = await blocking.report({ userId: 'u_priya', reason: 'spam', details: ' links ', block: true, person: PRIYA });
  expect(res.ok).toBe(true);
  expect(api.reportApi).toHaveBeenCalledWith({ userId: 'u_priya', groupId: undefined, reason: 'spam', details: ' links ', block: true });
  expect(blocking.isBlocked('u_priya')).toBe(true);
});

test('reporting a group never blocks anyone; a failed report changes nothing', async () => {
  await blocking.report({ groupId: 'grp_x', reason: 'scam', block: true });
  expect(api.reportApi).toHaveBeenCalledWith(expect.objectContaining({ groupId: 'grp_x', block: false }));
  expect(blocking.blockedPeople()).toEqual([]);

  api.reportApi.mockResolvedValue({ ok: false, error: 'No connection' });
  expect(await blocking.report({ userId: 'u_priya', reason: 'spam', block: true })).toEqual({ ok: false, error: 'No connection' });
  expect(blocking.isBlocked('u_priya')).toBe(false);
});

test('the report reasons match what the server accepts', () => {
  expect(blocking.REPORT_REASONS.map((r) => r.key)).toEqual(['spam', 'harassment', 'inappropriate', 'scam', 'impersonation', 'other']);
});
