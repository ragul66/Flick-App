// This phone's device key (backend devices.py): made at sign-in, sent with every request and on the
// socket, kept while the phone stays signed in, gone after signing out.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '');
const TOKEN = `x.${b64({ sub: '+919800000001', phone_number: '+919800000001', exp: 4102444800 })}.y`;
const USER = { id: '+919800000001', phone_number: '+919800000001', username: 'Me' };

// Phone storage that survives an app restart (jest.resetModules) like the real thing
const mockData = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k) => (k in mockData ? mockData[k] : null)),
  setItem: jest.fn(async (k, v) => {
    mockData[k] = String(v);
  }),
  removeItem: jest.fn(async (k) => {
    delete mockData[k];
  }),
  getAllKeys: jest.fn(async () => Object.keys(mockData)),
  multiGet: jest.fn(async (keys) => keys.map((k) => [k, k in mockData ? mockData[k] : null])),
  multiRemove: jest.fn(async (keys) => keys.forEach((k) => delete mockData[k])),
}));

let api;
let storage;
beforeEach(() => {
  Object.keys(mockData).forEach((k) => delete mockData[k]);
  jest.resetModules();
  storage = require('@react-native-async-storage/async-storage');
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
  api = require('../api');
});

const lastHeaders = () => global.fetch.mock.calls[global.fetch.mock.calls.length - 1][1].headers;

test('signing in makes a device key, keeps it, and sends it with every request', async () => {
  expect(api.getDeviceKey()).toBeNull();
  await api.setAuthSession(TOKEN, USER);
  const key = api.getDeviceKey();
  expect(key).toMatch(/^ph[a-z0-9]{24}$/);
  expect(await storage.getItem('@flick_device_key')).toBe(key);

  await api.getMessagesApi('+919800000002');
  expect(lastHeaders()['X-Flick-Device']).toBe(key);
  expect(lastHeaders().Authorization).toBe(`Bearer ${TOKEN}`);
});

test('registering tells the server which phone this is', async () => {
  await api.setAuthSession(TOKEN, USER);
  await expect(api.registerDeviceApi({ appVersion: '1.2.3' })).resolves.toBe(true);
  const [url, init] = global.fetch.mock.calls[0];
  expect(url).toMatch(/\/api\/devices\/register$/);
  expect(JSON.parse(init.body)).toMatchObject({ device_key: api.getDeviceKey(), platform: expect.any(String), app_version: '1.2.3' });
});

test('the same key after the app restarts (and when a push wakes it up)', async () => {
  await api.setAuthSession(TOKEN, USER);
  const key = api.getDeviceKey();
  jest.resetModules(); // app restarted: storage stays, memory is empty
  const fresh = require('../api');
  expect(fresh.getDeviceKey()).toBeNull();
  await fresh.loadPersistedAuthSession();
  expect(fresh.getDeviceKey()).toBe(key);
});

test('signing out forgets the key (the next sign-in is a new device); an expired session keeps it', async () => {
  await api.setAuthSession(TOKEN, USER);
  const key = api.getDeviceKey();
  await api.clearAuthSession(api.SESSION_END.EXPIRED);
  expect(api.getDeviceKey()).toBe(key);
  expect(await storage.getItem('@flick_device_key')).toBe(key);

  await api.clearAuthSession(api.SESSION_END.LOGOUT);
  expect(api.getDeviceKey()).toBeNull();
  expect(await storage.getItem('@flick_device_key')).toBeNull();
  await api.setAuthSession(TOKEN, USER);
  expect(api.getDeviceKey()).not.toBe(key);
});
