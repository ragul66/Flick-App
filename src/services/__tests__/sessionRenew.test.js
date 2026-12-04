/* eslint-env node */
// Staying signed in (services/api.js renewSessionIfOld): a token older than a week is swapped for
// a fresh one; a failure never signs anyone out.
const AsyncStorage = require('@react-native-async-storage/async-storage');
const api = require('../api');

const DAY = 24 * 60 * 60 * 1000;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const tokenIssued = (msAgo) => {
  const iat = Math.floor((Date.now() - msAgo) / 1000);
  return `${b64({ alg: 'HS256' })}.${b64({ sub: 'u_me', iat, exp: iat + 365 * 86400 })}.sig`;
};

const respond = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(async () => {
  global.fetch = jest.fn();
  await AsyncStorage.clear();
});

test('a token issued 10 days ago is renewed and saved; the user stays signed in', async () => {
  await api.setAuthSession(tokenIssued(10 * DAY), { id: 'u_me', phone_number: '+919800000001' });
  global.fetch.mockResolvedValue(respond(200, { access_token: 'fresh-token' }));
  expect(await api.renewSessionIfOld()).toBe(true);
  expect(global.fetch.mock.calls[0][0]).toMatch(/\/api\/auth\/refresh$/);
  expect(api.getAuthSession().token).toBe('fresh-token');
  expect(await AsyncStorage.getItem('@pocket_auth_token')).toBe('fresh-token'); // kept after a restart
});

test('a token from yesterday is left alone; offline just tries again later', async () => {
  const recent = tokenIssued(1 * DAY);
  await api.setAuthSession(recent, { id: 'u_me', phone_number: '+919800000001' });
  expect(await api.renewSessionIfOld()).toBe(false);
  expect(global.fetch).not.toHaveBeenCalled();

  const old = tokenIssued(20 * DAY);
  await api.setAuthSession(old, { id: 'u_me', phone_number: '+919800000001' });
  global.fetch.mockRejectedValue(new Error('Network request failed'));
  expect(await api.renewSessionIfOld()).toBe(false);
  expect(api.getAuthSession().token).toBe(old); // still signed in with the old one
});
