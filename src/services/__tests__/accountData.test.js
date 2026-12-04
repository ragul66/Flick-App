// Local data that belongs to the signed-in account: cleared on sign-out, never leaked to the
// next account, plus the per-user "seen statuses" list and single call-log deletes.
const mockStore = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async k => (k in mockStore ? mockStore[k] : null)),
  setItem: jest.fn(async (k, v) => {
    mockStore[k] = String(v);
  }),
  removeItem: jest.fn(async k => {
    delete mockStore[k];
  }),
  multiRemove: jest.fn(async keys => keys.forEach(k => delete mockStore[k])),
  getAllKeys: jest.fn(async () => Object.keys(mockStore)),
}));

const { localStorageService } = require('../localStorage');

beforeEach(() => Object.keys(mockStore).forEach(k => delete mockStore[k]));

describe('conversation list cache', () => {
  test('a user with no list of their own does not get the legacy (previous account) list', async () => {
    mockStore.pocket_chat_list = JSON.stringify([{ id: 'alice-chat' }]);
    expect(await localStorageService.getConversationListLocal('+919000000002')).toEqual([]);
  });

  test('a user gets their own scoped list', async () => {
    await localStorageService.saveConversationListLocal('+919000000002', [{ id: 'bob-chat' }]);
    expect(await localStorageService.getConversationListLocal('+919000000002')).toEqual([{ id: 'bob-chat' }]);
  });

  test('without a user id the unscoped list is still read (unread badge)', async () => {
    mockStore.pocket_chat_list = JSON.stringify([{ id: 'x' }]);
    expect(await localStorageService.getConversationListLocal()).toEqual([{ id: 'x' }]);
  });
});

describe('sign-out clears the account’s data', () => {
  test('call log, statuses, meetings, seen statuses, contacts and chats are removed', async () => {
    await localStorageService.addCallRecordLocal({ call_id: 'call_1', phone_number: '+919000000002' });
    await localStorageService.addMyStatusesLocal([{ id: 's1', timestamp: Date.now() }]);
    await localStorageService.saveMeetingsLocal([{ id: 'm1' }]);
    await localStorageService.addSeenStatusIdsLocal('+919000000001', ['st_1']);
    await localStorageService.saveConversationListLocal('+919000000001', [{ id: 'c' }]);
    await localStorageService.saveMessagesLocal('+919000000002', [{ id: 'msg1' }]);
    mockStore['@flick_contacts_on_flick_+919000000001'] = '[]';
    mockStore['@flick_settings_v1'] = '{"appearance":"dark"}'; // device setting, not account data

    await localStorageService.clearUserSessionDataLocal('+919000000001');

    expect(Object.keys(mockStore)).toEqual(['@flick_settings_v1']);
    expect(await localStorageService.getCallHistoryLocal()).toEqual([]);
    expect(await localStorageService.getMyStatusesLocal()).toEqual([]);
    expect(await localStorageService.getMeetingsLocal()).toEqual([]);
    expect(await localStorageService.getSeenStatusIdsLocal('+919000000001')).toEqual([]);
  });

  test('works without knowing who was signed in', async () => {
    await localStorageService.addCallRecordLocal({ call_id: 'call_1', phone_number: '+919000000002' });
    await localStorageService.addSeenStatusIdsLocal('+919000000001', ['st_1']);
    await localStorageService.clearUserSessionDataLocal(null);
    expect(Object.keys(mockStore)).toEqual([]);
  });
});

describe('seen statuses', () => {
  test('are remembered per user, without duplicates', async () => {
    await localStorageService.addSeenStatusIdsLocal('+919000000001', ['a', 'b']);
    await localStorageService.addSeenStatusIdsLocal('+919000000001', 'a');
    expect(await localStorageService.getSeenStatusIdsLocal('+919000000001')).toEqual(['b', 'a']);
    expect(await localStorageService.getSeenStatusIdsLocal('+919000000002')).toEqual([]);
  });

  test('keep only the most recent 500', async () => {
    const ids = Array.from({ length: 520 }, (_, i) => `s${i}`);
    await localStorageService.addSeenStatusIdsLocal('u1', ids);
    const saved = await localStorageService.getSeenStatusIdsLocal('u1');
    expect(saved).toHaveLength(500);
    expect(saved[0]).toBe('s20');
    expect(saved[499]).toBe('s519');
  });

  test('need a user', async () => {
    expect(await localStorageService.addSeenStatusIdsLocal(null, ['a'])).toEqual([]);
    expect(Object.keys(mockStore)).toEqual([]);
  });
});

describe('call log', () => {
  test('one entry can be deleted, leaving the others', async () => {
    await localStorageService.addCallRecordLocal({ call_id: 'call_a', phone_number: '+919000000002', timestamp: 1_000_000 });
    await localStorageService.addCallRecordLocal({ call_id: 'call_b', phone_number: '+919000000003', timestamp: 2_000_000 });
    const [first] = await localStorageService.getCallHistoryLocal();

    const updated = await localStorageService.deleteCallRecordLocal(first.id);

    expect(updated.map(c => c.call_id)).toEqual(['call_a']);
    expect((await localStorageService.getCallHistoryLocal()).map(c => c.call_id)).toEqual(['call_a']);
  });
});

describe('my statuses', () => {
  test('server statuses (created_at, no timestamp) are kept for 24 hours', async () => {
    const now = new Date().toISOString();
    const old = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
    await localStorageService.saveMyStatusesLocal([
      { id: 'fresh', created_at: now },
      { id: 'expired', created_at: old },
    ]);
    expect((await localStorageService.getMyStatusesLocal()).map(s => s.id)).toEqual(['fresh']);
  });

  test('adding a status that is already cached replaces it instead of duplicating', async () => {
    await localStorageService.addMyStatusesLocal([{ id: 's1', caption: 'a', timestamp: Date.now() }]);
    await localStorageService.addMyStatusesLocal([{ id: 's1', caption: 'b', timestamp: Date.now() }]);
    const list = await localStorageService.getMyStatusesLocal();
    expect(list).toHaveLength(1);
    expect(list[0].caption).toBe('b');
  });
});
