// Notes service: the server's answer, the cache, the 24 hours, live changes, and errors people can read.
import AsyncStorage from '@react-native-async-storage/async-storage';

let mockUser = { id: '+919800000001' };
let mockAnswer = { ok: true, status: 200, body: { mine: null, notes: [] } };
const mockRequest = jest.fn(async () => {
  if (mockAnswer instanceof Error) throw mockAnswer;
  const { ok, status, body } = mockAnswer;
  return { ok, status, json: async () => body };
});
const mockAuth = [];
jest.mock('../api', () => ({
  apiRequest: (...a) => mockRequest(...a),
  getAuthSession: () => ({ user: mockUser }),
  addAuthListener: (fn) => mockAuth.push(fn),
}));
const mockFrames = [];
jest.mock('../chatSocket', () => ({ chatSocket: { addListener: (fn) => mockFrames.push(fn) } }));

const { notes, liveNotes } = require('../notes');

const HOUR = 3600000;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const note = (id, left = HOUR) => ({ id, user_id: id, text: id, user: { id, name: id }, created_at: at(-HOUR), expires_at: at(left) });
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  mockUser = { id: '+919800000001' };
  mockAnswer = { ok: true, status: 200, body: { mine: null, notes: [] } };
  notes.reset();
  mockRequest.mockClear();
  await AsyncStorage.clear();
});

it('keeps what the server says, and saves it on the phone', async () => {
  mockAnswer.body = { mine: note('me'), notes: [note('priya')] };
  await notes.refresh();
  expect(notes.get().notes[0].text).toBe('priya');
  expect(JSON.parse(await AsyncStorage.getItem('@flick_notes_v1:+919800000001')).mine.text).toBe('me');
});

it('drops notes whose 24 hours are over', () => {
  const live = liveNotes({ mine: note('me', -1), notes: [note('old', -1), note('new')] });
  expect(live.mine).toBeNull();
  expect(live.notes.map((n) => n.id)).toEqual(['new']);
});

it('shares and removes my note', async () => {
  mockAnswer.body = { mine: note('miss you') };
  expect((await notes.share('miss you', 'partner')).error).toBeUndefined();
  expect(mockRequest).toHaveBeenCalledWith('/api/notes', { method: 'PUT', body: { text: 'miss you', audience: 'partner' } });
  expect(notes.get().mine.text).toBe('miss you');
  mockAnswer.body = { mine: null };
  await notes.remove();
  expect(notes.get().mine).toBeNull();
});

it('explains what went wrong', async () => {
  mockAnswer = { ok: false, status: 400, body: { detail: 'Notes can be up to 60 characters.' } };
  expect((await notes.share('x')).error).toBe('Notes can be up to 60 characters.');
  mockAnswer = { ok: false, status: 404, body: { detail: 'Not Found' } }; // an older server
  expect((await notes.share('x')).error).toMatch(/aren’t available/);
  mockAnswer = new Error('Network request failed');
  expect((await notes.share('x')).error).toMatch(/No connection/);
});

it('asks again when something changes, only while notes are on screen', async () => {
  const frame = (f) => mockFrames.forEach((fn) => fn(f));
  frame({ type: 'notes_changed', data: {} });
  expect(mockRequest).not.toHaveBeenCalled();

  const off = notes.subscribe(() => {});
  for (const type of ['notes_changed', 'couple_updated', 'block_changed']) {
    mockRequest.mockClear();
    frame({ type, data: {} });
    await flush();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  }
  // Two changes in a row: the one that arrived while loading isn't missed
  mockRequest.mockClear();
  frame({ type: 'notes_changed', data: {} });
  frame({ type: 'notes_changed', data: {} });
  frame({ type: 'chat_message', data: {} });
  await flush();
  await flush();
  expect(mockRequest).toHaveBeenCalledTimes(2);
  off();
});

it('never shows the previous account’s notes', async () => {
  mockAnswer.body = { mine: note('me'), notes: [note('priya')] };
  mockAuth.forEach((fn) => fn({ user: mockUser }));
  const slow = notes.refresh();
  mockUser = { id: '+919800000009' }; // someone else signs in before the answer arrives
  mockAuth.forEach((fn) => fn({ user: mockUser }));
  await slow;
  expect(notes.get()).toEqual({ mine: null, notes: [] });
});
