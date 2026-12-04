// Meetings and statuses must report failure honestly: no "saved" when the server never got it.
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

const api = require('../api');
const { localStorageService } = require('../localStorage');

const respond = (status, body = {}) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body });
const offline = () => Promise.reject(new TypeError('Network request failed'));

const MEETING = { title: 'Standup', start_time: '2026-11-06T09:00:00.000Z', end_time: '2026-11-06T09:30:00.000Z' };

beforeEach(async () => {
  Object.keys(mockStore).forEach(k => delete mockStore[k]);
  global.fetch = jest.fn();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await api.setAuthSession('token', { id: 'u1', phone_number: '+919000000001' });
});

afterEach(() => console.warn.mockRestore());

describe('createMeetingApi', () => {
  test('offline: throws the connection message and saves nothing locally', async () => {
    global.fetch.mockImplementation(offline);
    await expect(api.createMeetingApi(MEETING)).rejects.toThrow(api.MEETING_OFFLINE_MESSAGE);
    expect(await localStorageService.getMeetingsLocal()).toEqual([]);
  });

  test('server refuses: throws its reason, saves nothing', async () => {
    global.fetch.mockImplementation(() => respond(422, { detail: 'end_time must be after start_time' }));
    await expect(api.createMeetingApi(MEETING)).rejects.toThrow('end_time must be after start_time');
    expect(await localStorageService.getMeetingsLocal()).toEqual([]);
  });

  test('success: returns and caches the server meeting', async () => {
    global.fetch.mockImplementation(() => respond(200, { id: 'srv1', ...MEETING }));
    const created = await api.createMeetingApi(MEETING);
    expect(created.id).toBe('srv1');
    expect((await localStorageService.getMeetingsLocal()).map(m => m.id)).toEqual(['srv1']);
  });
});

describe('updateMeetingApi / deleteMeetingApi', () => {
  beforeEach(() => localStorageService.saveMeetingsLocal([{ id: 'srv1', ...MEETING }]));

  test('offline update throws and leaves the cached meeting unchanged', async () => {
    global.fetch.mockImplementation(offline);
    await expect(api.updateMeetingApi('srv1', { title: 'Renamed' })).rejects.toThrow(api.MEETING_OFFLINE_MESSAGE);
    expect((await localStorageService.getMeetingsLocal())[0].title).toBe('Standup');
  });

  test('offline delete throws and keeps the meeting', async () => {
    global.fetch.mockImplementation(offline);
    await expect(api.deleteMeetingApi('srv1')).rejects.toThrow(api.MEETING_OFFLINE_MESSAGE);
    expect(await localStorageService.getMeetingsLocal()).toHaveLength(1);
  });

  test('server error on delete throws and keeps the meeting', async () => {
    global.fetch.mockImplementation(() => respond(500));
    await expect(api.deleteMeetingApi('srv1')).rejects.toThrow();
    expect(await localStorageService.getMeetingsLocal()).toHaveLength(1);
  });

  test('delete of a meeting the server no longer has (404) removes it locally', async () => {
    global.fetch.mockImplementation(() => respond(404, { detail: 'Meeting not found' }));
    await expect(api.deleteMeetingApi('srv1')).resolves.toBe(true);
    expect(await localStorageService.getMeetingsLocal()).toEqual([]);
  });

  test('successful update caches the server copy', async () => {
    global.fetch.mockImplementation(() => respond(200, { id: 'srv1', ...MEETING, title: 'Renamed' }));
    await api.updateMeetingApi('srv1', { title: 'Renamed' });
    expect((await localStorageService.getMeetingsLocal())[0].title).toBe('Renamed');
  });
});

describe('statuses', () => {
  test('createStatusApi returns null when offline or refused', async () => {
    global.fetch.mockImplementation(offline);
    expect(await api.createStatusApi({ type: 'text', caption: 'hi' })).toBeNull();
    global.fetch.mockImplementation(() => respond(500));
    expect(await api.createStatusApi({ type: 'text', caption: 'hi' })).toBeNull();
  });

  test('createStatusApi returns the created status on success', async () => {
    global.fetch.mockImplementation(() => respond(200, { id: 'st1', type: 'text' }));
    expect((await api.createStatusApi({ type: 'text', caption: 'hi' })).id).toBe('st1');
  });

  test('deleteStatusApi: false when offline or the server fails, true when gone', async () => {
    global.fetch.mockImplementation(offline);
    expect(await api.deleteStatusApi('st1')).toBe(false);
    global.fetch.mockImplementation(() => respond(500));
    expect(await api.deleteStatusApi('st1')).toBe(false);
    global.fetch.mockImplementation(() => respond(404));
    expect(await api.deleteStatusApi('st1')).toBe(true);
    global.fetch.mockImplementation(() => respond(200));
    expect(await api.deleteStatusApi('st1')).toBe(true);
  });
});

describe('sign-out', () => {
  test('clears the call log even when the signed-in profile is unknown', async () => {
    await localStorageService.addCallRecordLocal({ call_id: 'call_1', phone_number: '+919000000002' });
    // e.g. an expired token found at startup: the session is cleared before a profile is loaded
    await api.clearAuthSession();
    await localStorageService.addCallRecordLocal({ call_id: 'call_2', phone_number: '+919000000003' });
    await api.setAuthSession('token2', null);
    await api.clearAuthSession();
    expect(await localStorageService.getCallHistoryLocal()).toEqual([]);
  });
});
