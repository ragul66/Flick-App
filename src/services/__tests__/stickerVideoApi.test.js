// A short video sent to be made into a moving sticker (the server keeps its first seconds as a GIF):
// the picked file goes up as it is, and the server's reasons reach the person when it refuses.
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

const respond = (status, body = {}) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body });

const CLIP = { uri: 'file:///cache/clip.mp4', type: 'video/mp4', fileName: 'clip.mp4', fileSize: 2 * 1024 * 1024 };

beforeEach(async () => {
  Object.keys(mockStore).forEach(k => delete mockStore[k]);
  global.fetch = jest.fn();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await api.setAuthSession('token', { id: 'u1', phone_number: '+919000000001' });
});

afterEach(() => console.warn.mockRestore());

test('the clip goes up as a file and comes back as the GIF sticker URL', async () => {
  global.fetch.mockImplementation(() => respond(200, { media_url: '/uploads/images/sticker_1.gif', seconds: 5 }));
  const res = await api.uploadStickerVideoApi(CLIP);
  expect(res).toMatchObject({ ok: true, media_url: `${api.BASE_URL}/uploads/images/sticker_1.gif` });

  const [url, init] = global.fetch.mock.calls[0];
  expect(url).toBe(`${api.BASE_URL}/api/upload/sticker-video`);
  expect(init.method).toBe('POST');
  expect(init.headers.Authorization).toBe('Bearer token');
  expect(init.body).toBeInstanceOf(FormData);
});

test('the server’s reason is shown when it refuses the clip', async () => {
  global.fetch.mockImplementation(() => respond(422, { detail: 'That video couldn’t be read. Try another clip.' }));
  expect(await api.uploadStickerVideoApi(CLIP)).toEqual({ ok: false, error: 'That video couldn’t be read. Try another clip.' });

  global.fetch.mockImplementation(() => respond(503, { detail: 'Stickers from videos aren’t available right now.' }));
  expect((await api.uploadStickerVideoApi(CLIP)).error).toBe('Stickers from videos aren’t available right now.');
});

test('a crash or no connection gets a plain message instead', async () => {
  global.fetch.mockImplementation(() => respond(500, { detail: 'Traceback (most recent call last)' }));
  expect((await api.uploadStickerVideoApi(CLIP)).error).toMatch(/Couldn’t make a sticker/);

  global.fetch.mockImplementation(() => Promise.reject(new TypeError('Network request failed')));
  expect((await api.uploadStickerVideoApi(CLIP)).error).toMatch(/connection/);

  expect((await api.uploadStickerVideoApi({})).ok).toBe(false);
});
