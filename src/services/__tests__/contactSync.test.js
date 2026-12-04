/**
 * Unit tests for contact matching: number clean-up, batching, and what is sent to the server.
 */

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = {};
  return {
    getItem: jest.fn((k) => Promise.resolve(store[k] ?? null)),
    setItem: jest.fn((k, v) => {
      store[k] = String(v);
      return Promise.resolve(null);
    }),
    removeItem: jest.fn((k) => {
      delete store[k];
      return Promise.resolve(null);
    }),
  };
});

jest.mock('react-native-contacts', () => ({
  getAllWithoutPhotos: jest.fn(),
  checkPermission: jest.fn(() => Promise.resolve('authorized')),
  requestPermission: jest.fn(),
}));

jest.mock('../api', () => ({
  checkNumbersOnFlickApi: jest.fn(),
  saveContactsOnFlickApi: jest.fn(() => Promise.resolve(true)),
  getAuthSession: () => ({ user: { id: '+919000000001' } }),
}));

import Contacts from 'react-native-contacts';
import { checkNumbersOnFlickApi, saveContactsOnFlickApi } from '../api';
import {
  displayName,
  forgetContactsOnFlick,
  getCachedContactsOnFlick,
  matchContacts,
  refreshContactsIfStale,
  normalizePhone,
  readDeviceContacts,
  syncContactsWithFlick,
} from '../contactSync';

beforeEach(() => {
  jest.clearAllMocks();
  Contacts.checkPermission.mockResolvedValue('authorized');
});

describe('normalizePhone', () => {
  test.each([
    ['+91 90000 00002', '+919000000002'],
    ['+91-90000-00002', '+919000000002'],
    ['9000000002', '+919000000002'],
    ['090000 00002', '+919000000002'],
    ['0091 9000000002', '+919000000002'],
    ['91 90000 00002', '+919000000002'],
    ['(900) 000-0002', '+919000000002'],
    ['+1 415 555 0100', '+14155550100'],
  ])('%s -> %s', (raw, expected) => {
    expect(normalizePhone(raw)).toBe(expected);
  });

  test.each(['', null, '121', '*123#', '+12'])('rejects %p', (raw) => {
    expect(normalizePhone(raw)).toBeNull();
  });
});

describe('readDeviceContacts', () => {
  test('keeps contacts with a usable number, dedupes numbers, sorts by name', async () => {
    Contacts.getAllWithoutPhotos.mockResolvedValue([
      { recordID: '2', displayName: 'Zara', phoneNumbers: [{ number: '+91 90000 00003' }] },
      {
        recordID: '1',
        displayName: 'arun',
        phoneNumbers: [{ number: '9000000002' }, { number: '+919000000002' }, { number: '*99#' }],
      },
      { recordID: '3', displayName: 'Bank', phoneNumbers: [{ number: '121' }] },
      { recordID: '4', displayName: 'No phone', phoneNumbers: [] },
    ]);
    const list = await readDeviceContacts();
    expect(list.map((c) => c.name)).toEqual(['arun', 'Zara']);
    expect(list[0].numbers).toEqual(['+919000000002']);
  });
});

describe('matchContacts', () => {
  const contacts = [
    { key: 'a', name: 'Amma', numbers: ['+919000000002'] },
    { key: 'b', name: 'Bala', numbers: ['+919000000003'] },
  ];

  test('sends only numbers and labels Flick users with the saved contact name', async () => {
    checkNumbersOnFlickApi.mockResolvedValue([
      { id: '+919000000002', phone_number: '+919000000002', name: 'Tester B' },
    ]);
    const { onFlick, others } = await matchContacts(contacts);

    expect(checkNumbersOnFlickApi).toHaveBeenCalledWith(['+919000000002', '+919000000003']);
    const sent = JSON.stringify(checkNumbersOnFlickApi.mock.calls);
    expect(sent).not.toContain('Amma');
    expect(sent).not.toContain('Bala');

    expect(onFlick).toHaveLength(1);
    expect(displayName(onFlick[0])).toBe('Amma');
    expect(others.map((c) => c.name)).toEqual(['Bala']);
  });

  test('checks big address books in batches of 500', async () => {
    const many = Array.from({ length: 1201 }, (_, i) => ({
      key: String(i),
      name: `C${i}`,
      numbers: [`+91${9000000000 + i}`],
    }));
    checkNumbersOnFlickApi.mockResolvedValue([]);
    await matchContacts(many);
    expect(checkNumbersOnFlickApi.mock.calls.map(([nums]) => nums.length)).toEqual([500, 500, 201]);
  });

  test('throws when the server cannot be reached (not "nobody is on Flick")', async () => {
    checkNumbersOnFlickApi.mockRejectedValue(new Error('offline'));
    await expect(matchContacts(contacts)).rejects.toThrow('offline');
  });
});

describe('syncContactsWithFlick', () => {
  test('caches the Flick matches for the signed-in user', async () => {
    Contacts.getAllWithoutPhotos.mockResolvedValue([
      { recordID: '1', displayName: 'Amma', phoneNumbers: [{ number: '9000000002' }] },
    ]);
    checkNumbersOnFlickApi.mockResolvedValue([{ id: '+919000000002', phone_number: '+919000000002' }]);
    await syncContactsWithFlick();
    const cached = await getCachedContactsOnFlick();
    expect(cached).toHaveLength(1);
    expect(cached[0].contact_name).toBe('Amma');
  });

  test('tells the server only which numbers are on Flick, never names or other contacts', async () => {
    Contacts.getAllWithoutPhotos.mockResolvedValue([
      { recordID: '1', displayName: 'Amma', phoneNumbers: [{ number: '9000000002' }] },
      { recordID: '2', displayName: 'Bala', phoneNumbers: [{ number: '9000000003' }] },
    ]);
    checkNumbersOnFlickApi.mockResolvedValue([{ id: '+919000000002', phone_number: '+919000000002' }]);
    await syncContactsWithFlick();
    expect(saveContactsOnFlickApi).toHaveBeenCalledWith(['+919000000002']);
  });

  test('forgetting clears the cache and the server copy', async () => {
    await forgetContactsOnFlick();
    expect(saveContactsOnFlickApi).toHaveBeenCalledWith([]);
    expect(await getCachedContactsOnFlick()).toEqual([]);
  });

  test('after forgetting, the next background refresh runs at once', async () => {
    await forgetContactsOnFlick();
    Contacts.getAllWithoutPhotos.mockResolvedValue([
      { recordID: '1', displayName: 'Amma', phoneNumbers: [{ number: '9000000002' }] },
    ]);
    checkNumbersOnFlickApi.mockResolvedValue([{ id: '+919000000002', phone_number: '+919000000002' }]);
    const result = await refreshContactsIfStale(6 * 60 * 60 * 1000);
    expect(result?.onFlick).toHaveLength(1);
    expect(await refreshContactsIfStale(6 * 60 * 60 * 1000)).toBeNull(); // fresh now: skipped
  });

  test('hides the cached names once contact access is turned off', async () => {
    Contacts.checkPermission.mockResolvedValueOnce('denied');
    expect(await getCachedContactsOnFlick()).toEqual([]);
  });
});
