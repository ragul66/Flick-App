/* global Buffer */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAuthSession, loadPersistedAuthSession, clearAuthSession } from '../api';

// In-memory AsyncStorage mock
const mockStorage = new Map();

jest.mock('@react-native-async-storage/async-storage', () => ({
  setItem: jest.fn(async (key, val) => mockStorage.set(key, String(val))),
  getItem: jest.fn(async (key) => mockStorage.get(key) || null),
  multiSet: jest.fn(async (pairs) => {
    for (const [k, v] of pairs) {
      mockStorage.set(k, String(v));
    }
  }),
  multiGet: jest.fn(async (keys) => keys.map((k) => [k, mockStorage.get(k) || null])),
  multiRemove: jest.fn(async (keys) => {
    for (const k of keys) {
      mockStorage.delete(k);
    }
  }),
  removeItem: jest.fn(async (key) => mockStorage.delete(key)),
  clear: jest.fn(async () => mockStorage.clear()),
}));

describe('Auth Session Persistence & Recovery', () => {
  beforeEach(async () => {
    mockStorage.clear();
    await clearAuthSession();
  });

  test('Persists and reloads full valid user session', async () => {
    const user = { id: '+919876543210', phone_number: '+919876543210', username: 'Test User' };
    const token = 'jwt.dummy.token';

    await setAuthSession(token, user);

    const session = await loadPersistedAuthSession();
    expect(session.token).toBe(token);
    expect(session.user).toEqual(user);
  });

  test('Gracefully returns null when storage is completely wiped / empty', async () => {
    mockStorage.clear();

    const session = await loadPersistedAuthSession();
    expect(session.token).toBeNull();
    expect(session.user).toBeNull();
  });

  test('Ignores string "null" and string "undefined" in AsyncStorage', async () => {
    mockStorage.set('@pocket_auth_token', 'null');
    mockStorage.set('@pocket_user_profile', 'undefined');

    const session = await loadPersistedAuthSession();
    expect(session.token).toBeNull();
    expect(session.user).toBeNull();
  });

  test('Recovers user identity from JWT payload when profile string is corrupted or missing', async () => {
    // Generate valid base64 payload { sub: "+919876543210", phone_number: "+919876543210" }
    const payloadJson = JSON.stringify({ sub: '+919876543210', phone_number: '+919876543210' });
    const b64Payload = Buffer.from(payloadJson).toString('base64');
    const validJwt = `header.${b64Payload}.signature`;

    mockStorage.set('@pocket_auth_token', validJwt);
    mockStorage.set('@pocket_user_profile', '{invalid json corrupted');

    const session = await loadPersistedAuthSession();
    expect(session.token).toBe(validJwt);
    expect(session.user).not.toBeNull();
    expect(session.user.id).toBe('+919876543210');
    expect(session.user.phone_number).toBe('+919876543210');
  });

  test('Notifies reactive auth listeners on setAuthSession and clearAuthSession', async () => {
    const { addAuthListener } = require('../api');
    const received = [];
    const unsubscribe = addAuthListener((sess) => {
      received.push(sess);
    });

    await setAuthSession('token_123', { id: 'u1', username: 'Test' });
    expect(received.length).toBe(1);
    expect(received[0].token).toBe('token_123');

    await clearAuthSession();
    expect(received.length).toBe(2);
    expect(received[1].token).toBeNull();

    unsubscribe();
  });
});


describe('Session expiry & server rejection', () => {
  const makeJwt = (payload) =>
    `h.${Buffer.from(JSON.stringify(payload)).toString('base64').replace(/=+$/, '')}.s`;

  beforeEach(async () => {
    mockStorage.clear();
    await clearAuthSession();
    global.fetch = jest.fn();
  });

  test('An expired JWT is discarded on launch and reported as expired', async () => {
    const { consumeSessionEndReason, SESSION_END } = require('../api');
    const expired = makeJwt({ sub: '+919876543210', exp: Math.floor(Date.now() / 1000) - 60 });
    mockStorage.set('@pocket_auth_token', expired);
    mockStorage.set('@pocket_user_profile', JSON.stringify({ id: '+919876543210' }));

    const session = await loadPersistedAuthSession();
    expect(session.token).toBeNull();
    expect(mockStorage.has('@pocket_auth_token')).toBe(false);
    expect(consumeSessionEndReason()).toBe(SESSION_END.EXPIRED);
  });

  test('A token with no recoverable identity signs out instead of inventing a user', async () => {
    mockStorage.set('@pocket_auth_token', 'dev_token_12345');

    const session = await loadPersistedAuthSession();
    expect(session.token).toBeNull();
    expect(session.user).toBeNull();
  });

  test('New accounts keep the profile-setup flag across restarts until completed', async () => {
    const { markProfileSetupComplete } = require('../api');
    const token = makeJwt({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 });
    await setAuthSession(token, { id: 'u1' }, { needsProfileSetup: true });

    expect((await loadPersistedAuthSession()).needsProfileSetup).toBe(true);
    await markProfileSetupComplete();
    expect((await loadPersistedAuthSession()).needsProfileSetup).toBe(false);
  });

  test('A 401 from the server clears the session and notifies listeners', async () => {
    const { getMyProfileApi, getAuthSession, addAuthListener } = require('../api');
    await setAuthSession('jwt.dummy.token', { id: 'u1' });
    const seen = [];
    const off = addAuthListener((s) => seen.push(s));
    global.fetch.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });

    await getMyProfileApi();
    await new Promise((r) => setImmediate(r));

    expect(getAuthSession().token).toBeNull();
    expect(seen[seen.length - 1].reason).toBe('expired');
    off();
  });

  test('A late profile response after logout does not resurrect the session', async () => {
    const { getAuthSession } = require('../api');
    await clearAuthSession();
    await setAuthSession(null, { id: 'ghost' });
    expect(getAuthSession().token).toBeNull();
    expect(getAuthSession().user).toBeNull();
  });
});
