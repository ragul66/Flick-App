/**
 * Finds which of the phone's contacts are on Flick.
 *
 * Privacy: contacts are read on the phone, and only their phone numbers (cleaned up, no
 * names, emails or photos) are sent to the server, which answers with the numbers that
 * belong to Flick accounts. Names stay on the phone and are only used to label the results.
 * The server never lists Flick users you don't already have in your contacts. It keeps which
 * Flick accounts are in your contacts (not their names, not anyone who isn't on Flick) so Flick
 * Web can list them too; that's cleared when contact access is turned off.
 */
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Contacts from 'react-native-contacts';
import { checkNumbersOnFlickApi, getAuthSession, saveContactsOnFlickApi } from './api';

export const INVITE_MESSAGE = 'Hey! I’m on Flick. Join me and let’s chat: https://flick.app'; // TODO: your real link

const DEFAULT_COUNTRY_CODE = '91';
const BATCH_SIZE = 500; // the server's limit per request
const cacheKey = (userId) => `@flick_contacts_on_flick_${userId || 'anon'}`;

/**
 * "+91 90000 00002", "090000 00002", "0091 9000000002", "9000000002" → "+919000000002".
 * Returns null for things that can't be a mobile number (short codes, empty).
 */
export function normalizePhone(raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  let digits = text.replace(/\D/g, '');
  if (text.startsWith('+')) return digits.length >= 8 ? `+${digits}` : null;
  if (digits.startsWith('00')) digits = digits.slice(2); // international prefix
  else if (digits.length === 11 && digits.startsWith('0')) digits = DEFAULT_COUNTRY_CODE + digits.slice(1); // trunk 0
  else if (digits.length === 10) digits = DEFAULT_COUNTRY_CODE + digits;
  return digits.length >= 11 ? `+${digits}` : null;
}

/* ---------------------------- permission ---------------------------- */

/** 'granted' | 'denied' | 'blocked' (denied with "don't ask again": only Settings can change it) */
export async function getContactsPermission() {
  if (Platform.OS === 'android') {
    const ok = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CONTACTS);
    return ok ? 'granted' : 'denied';
  }
  return iosStatus(await checkIOSPermission());
}

// react-native-contacts 8.0.10 on iOS 18+ (New Architecture) never answers checkPermission while
// access is undecided or "limited". No answer = not granted yet; asking (requestPermission) does
// answer, and only shows the prompt if the person hasn't decided.
const checkIOSPermission = () =>
  Promise.race([Contacts.checkPermission(), new Promise((resolve) => setTimeout(() => resolve('undefined'), 800))]);

// "limited": the person picked which contacts Flick may see; those are enough
const iosStatus = (status) =>
  status === 'authorized' || status === 'limited' ? 'granted' : status === 'denied' ? 'blocked' : 'denied';

export async function requestContactsPermission() {
  if (Platform.OS === 'android') {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CONTACTS, {
      title: 'Find your contacts on Flick',
      message: 'Flick checks the phone numbers in your contacts to show who is on Flick. Names never leave your phone.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    });
    if (result === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
    return result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
  }
  return iosStatus(await Contacts.requestPermission());
}

export const openAppSettings = () => Linking.openSettings().catch(() => {});

/* ---------------------------- reading ---------------------------- */

/**
 * The phone's contacts that have at least one usable number:
 * [{ key, name, numbers: ['+91…'], display: '+91 90000 00002' }], sorted by name.
 */
export async function readDeviceContacts() {
  const raw = await Contacts.getAllWithoutPhotos();
  const list = [];
  for (const c of raw || []) {
    const name =
      (c.displayName || [c.givenName, c.middleName, c.familyName].filter(Boolean).join(' ')).trim();
    const numbers = [];
    let display = '';
    for (const p of c.phoneNumbers || []) {
      const n = normalizePhone(p.number);
      if (n && !numbers.includes(n)) {
        numbers.push(n);
        if (!display) display = String(p.number).trim();
      }
    }
    if (numbers.length) list.push({ key: String(c.recordID), name: name || display, numbers, display });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/* ---------------------------- matching ---------------------------- */

/**
 * Splits the contacts into Flick users and everyone else.
 *   onFlick: Flick accounts (from the server) labelled with the name saved in your contacts
 *   others:  contacts with no Flick account (for "Invite to Flick")
 * Throws if the server can't be reached.
 */
export async function matchContacts(contacts) {
  const byNumber = new Map(); // number -> contact
  for (const c of contacts) for (const n of c.numbers) if (!byNumber.has(n)) byNumber.set(n, c);
  const numbers = [...byNumber.keys()];

  const users = [];
  for (let i = 0; i < numbers.length; i += BATCH_SIZE) {
    users.push(...(await checkNumbersOnFlickApi(numbers.slice(i, i + BATCH_SIZE))));
  }

  const seen = new Set();
  const matchedContacts = new Set();
  const onFlick = [];
  for (const u of users) {
    if (!u?.id || seen.has(u.id)) continue;
    seen.add(u.id);
    const contact = byNumber.get(normalizePhone(u.phone_number)) || byNumber.get(normalizePhone(u.id));
    if (contact) matchedContacts.add(contact.key);
    onFlick.push({ ...u, contact_name: contact?.name || null });
  }
  onFlick.sort((a, b) => displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base' }));
  const others = contacts.filter((c) => !matchedContacts.has(c.key));
  return { onFlick, others };
}

/** The name you saved for them, else their Flick name, else the number. */
export const displayName = (u) => u?.contact_name || u?.name || u?.username || u?.phone_number || 'Flick user';

/* ---------------------------- cache ---------------------------- */
// The last result, so screens can show your contacts on Flick instantly and offline.

export async function getCachedContactsOnFlick() {
  try {
    // Names come from your contacts: only while Flick may still read them
    if ((await getContactsPermission()) !== 'granted') return [];
    const data = await AsyncStorage.getItem(cacheKey(getAuthSession()?.user?.id));
    const parsed = data ? JSON.parse(data) : null;
    return Array.isArray(parsed?.onFlick) ? parsed.onFlick : [];
  } catch (_) {
    return [];
  }
}

export async function saveContactsOnFlick(onFlick) {
  try {
    await AsyncStorage.setItem(
      cacheKey(getAuthSession()?.user?.id),
      JSON.stringify({ at: Date.now(), onFlick })
    );
  } catch (_) {
    // only a cache
  }
}

/**
 * Read the phone's contacts, check them on Flick, cache the result, and let Flick Web know which
 * accounts they are. Needs the permission.
 */
export async function syncContactsWithFlick() {
  const contacts = await readDeviceContacts();
  const result = await matchContacts(contacts);
  await saveContactsOnFlick(result.onFlick);
  saveContactsOnFlickApi(result.onFlick.map((u) => u.phone_number).filter(Boolean));
  return result;
}

/**
 * Re-checks your contacts in the background when the last check is older than `maxAgeMs` (and
 * contact access is on), so a contact saved since then can be messaged and called. Never throws.
 */
export async function refreshContactsIfStale(maxAgeMs) {
  try {
    if ((await getContactsPermission()) !== 'granted') return null;
    const data = await AsyncStorage.getItem(cacheKey(getAuthSession()?.user?.id));
    const at = (data && JSON.parse(data)?.at) || 0;
    if (Date.now() - at < maxAgeMs) return null;
    return await syncContactsWithFlick();
  } catch (_) {
    return null;
  }
}

/** Contact access was turned off: forget the matches here and for Flick Web. */
export async function forgetContactsOnFlick() {
  try {
    // Removed rather than emptied, so the next check (once access is back) isn't skipped as "fresh"
    await AsyncStorage.removeItem(cacheKey(getAuthSession()?.user?.id));
  } catch (_) {
    // only a cache
  }
  await saveContactsOnFlickApi([]);
}
