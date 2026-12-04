// In-memory phone storage
const mockStore = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async k => (k in mockStore ? mockStore[k] : null)),
  setItem: jest.fn(async (k, v) => {
    mockStore[k] = v;
  }),
  removeItem: jest.fn(async k => {
    delete mockStore[k];
  }),
  multiRemove: jest.fn(async keys => keys.forEach(k => delete mockStore[k])),
  getAllKeys: jest.fn(async () => Object.keys(mockStore)),
}));

const { localStorageService } = require('../localStorage');

const record = over => ({
  call_id: `call_${Math.random()}`,
  name: 'Bob Kumar',
  phone_number: '+919000000002',
  type: 'outgoing',
  status: 'connected',
  timestamp: Date.now(),
  ...over,
});

beforeEach(() => Object.keys(mockStore).forEach(k => delete mockStore[k]));

test('video calls are saved as video, voice calls as voice', async () => {
  await localStorageService.addCallRecordLocal(record({ media: 'video' }));
  await localStorageService.addCallRecordLocal(
    record({ media: 'voice', timestamp: Date.now() - 60000 }),
  );
  const log = await localStorageService.getCallHistoryLocal();
  expect(log.map(c => c.media).sort()).toEqual(['video', 'voice']);
});

test('older records without a type count as voice', async () => {
  await localStorageService.addCallRecordLocal(record({}));
  const [entry] = await localStorageService.getCallHistoryLocal();
  expect(entry.media).toBe('voice');
});

test('updating a video call record keeps it a video call', async () => {
  const id = 'call_same';
  await localStorageService.addCallRecordLocal(
    record({ call_id: id, media: 'video', status: 'missed' }),
  );
  await localStorageService.addCallRecordLocal(
    record({ call_id: id, status: 'connected' }),
  );
  const log = await localStorageService.getCallHistoryLocal();
  expect(log).toHaveLength(1);
  expect(log[0].media).toBe('video');
});
