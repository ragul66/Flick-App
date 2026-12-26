/**
 * The couple (Flick for lovers): who I'm paired with, our anniversary, nicknames, moods and
 * "Our story". Kept on the server (backend couple_routes.py) so both phones always agree, and
 * cached on the phone so the Us screen opens instantly and works offline.
 *
 *   const { couple, loading, refresh } = useCouple();
 *   couple.status: 'none' | 'waiting' | 'paired'
 *
 * The other phone's changes arrive as a live `couple_updated` frame and refresh the cache.
 * Messages to the partner from outside the chat (love signals on the Us screen, today's answer,
 * letters) go through the normal outbox, so they work offline, on Flick Web and with push.
 */

import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { addAuthListener, apiRequest, getAuthSession } from './api';
import { chatSocket } from './chatSocket';
import { outbox, OUTBOX_STATUS } from './outbox';
import { localStorageService } from './localStorage';
import { isSameUser } from './syncEngine';

const CACHE_KEY = '@flick_couple_v1';
const NONE = { status: 'none' };

let current = null; // null until the cache or the server has answered
let loaded = false;
let inflight = null;
const listeners = new Set();

const myId = () => getAuthSession()?.user?.id || null;
const cacheKey = () => `${CACHE_KEY}:${myId() || 'anon'}`;

function setCurrent(next) {
  current = next || NONE;
  listeners.forEach((fn) => {
    try {
      fn(current);
    } catch (_) {}
  });
  AsyncStorage.setItem(cacheKey(), JSON.stringify(current)).catch(() => {});
}

async function loadCache() {
  if (loaded) return current;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(cacheKey());
    if (raw && current === null) {
      current = JSON.parse(raw);
      listeners.forEach((fn) => fn(current));
    }
  } catch (_) {}
  return current;
}

/** What the server said, or { error } with a message to show. */
async function call(path, options) {
  try {
    const res = await apiRequest(path, options);
    let data = null;
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      const detail = typeof data?.detail === 'string' ? data.detail : 'Something went wrong. Try again.';
      return { error: detail, status: res.status };
    }
    return { data };
  } catch (e) {
    return { error: 'No connection. Try again when you are online.', offline: true };
  }
}

async function apply(result) {
  if (result.data?.status) setCurrent(result.data);
  return result;
}

export const couple = {
  get: () => current,

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Fresh copy from the server (several callers at once share one request). */
  refresh() {
    if (!myId()) return Promise.resolve(current);
    if (!inflight) {
      inflight = call('/api/couple')
        .then(apply)
        .finally(() => {
          inflight = null;
        });
    }
    return inflight.then(() => current);
  },

  createInvite: () => call('/api/couple/invite', { method: 'POST' }).then(apply),
  join: (code, { anniversary = null, nickname = null } = {}) =>
    call('/api/couple/join', { method: 'POST', body: { code, anniversary, nickname } }).then(apply),
  update: (fields) => call('/api/couple', { method: 'PATCH', body: fields }).then(apply),
  unpair: () => call('/api/couple', { method: 'DELETE' }).then(apply),

  /** Tells the server my time zone (for "their time" on the partner's phone), once per start. */
  shareTimeZone() {
    if (current?.status !== 'paired') return;
    const tz = -new Date().getTimezoneOffset();
    if (current._tzSent === tz) return;
    current = { ...current, _tzSent: tz };
    call('/api/couple', { method: 'PATCH', body: { tz } });
  },

  /** Forget everything (sign out). */
  reset() {
    current = null;
    loaded = false;
    listeners.forEach((fn) => fn(NONE));
  },
};

// The other phone changed something (paired, new nickname, mood, milestone, unpaired)
chatSocket.addListener((frame) => {
  if (frame?.type === 'couple_updated') couple.refresh();
  else if (frame?.type === 'connection_status' && frame.data?.connected && current?.status === 'paired') couple.refresh();
});

// Signed out, or someone else signed in: never show the previous account's couple
let lastUser = null;
addAuthListener?.((session) => {
  const uid = session?.user?.id || null;
  if (uid !== lastUser) {
    lastUser = uid;
    couple.reset();
  }
});

/**
 * The couple, kept up to date; `loading` is true only before anything (cache or server) is known.
 * { refresh: false } only reads what is known (no request), e.g. inside a chat.
 */
export function useCouple({ refresh = true } = {}) {
  const [state, setState] = useState(current);
  useEffect(() => {
    const off = couple.subscribe(setState);
    loadCache().then((c) => setState(c));
    if (refresh) couple.refresh().then(() => couple.shareTimeZone());
    return off;
  }, [refresh]);
  return { couple: state || NONE, loading: state === null, refresh: couple.refresh };
}

/* ------------------------------- helpers ------------------------------- */

const DAY = 24 * 60 * 60 * 1000;

const parseDay = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Days since the anniversary, counting the first day as day 1 (null without a date). */
export function daysTogether(anniversary, now = new Date()) {
  const start = parseDay(anniversary);
  if (!start) return null;
  return Math.max(1, Math.round((startOfDay(now) - start) / DAY) + 1);
}

/**
 * The day we paired on Flick, as 'YYYY-MM-DD' in local time (null if unknown). The server's time is
 * in UTC, so just cutting off its date would show the day before for a pairing after midnight in India.
 */
export function pairedDay(pair) {
  const at = new Date(String(pair?.paired_at || '').replace(/\.\d+/, ''));
  return Number.isNaN(at.getTime()) ? null : isoDay(at);
}

/**
 * The numbers on our card. The anniversary counts first; without one, the days since we paired do.
 * { days, label, paired }: `paired` is the small extra line under an anniversary (null when there's
 * nothing more to say). Null when neither date is known.
 */
export function coupleDays(pair, now = new Date()) {
  const since = pairedDay(pair);
  const pairedFor = daysTogether(since, now);
  const together = daysTogether(pair?.anniversary, now);
  if (together) {
    const extra = pairedFor && since !== pair.anniversary;
    return {
      days: together,
      label: `together since ${formatDay(pair.anniversary)}`,
      paired: extra ? `paired on Flick for ${pairedFor} ${pairedFor === 1 ? 'day' : 'days'}` : null,
    };
  }
  return pairedFor ? { days: pairedFor, label: `paired since ${formatDay(since)}`, paired: null } : null;
}

/** The next anniversary: { days, date, years } (days 0 = today). */
export function nextAnniversary(anniversary, now = new Date()) {
  const start = parseDay(anniversary);
  if (!start) return null;
  const today = startOfDay(now);
  let next = new Date(today.getFullYear(), start.getMonth(), start.getDate());
  if (next < today) next = new Date(today.getFullYear() + 1, start.getMonth(), start.getDate());
  const days = Math.round((next - today) / DAY);
  return { days, date: next, years: next.getFullYear() - start.getFullYear() };
}

/** How far through the year towards the next anniversary (0–1), for the progress bar. */
export function anniversaryProgress(anniversary, now = new Date()) {
  const next = nextAnniversary(anniversary, now);
  if (!next) return 0;
  return Math.max(0, Math.min(1, 1 - next.days / 365));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2025-10-10' -> '10 Oct 2025' (or '10 Oct' with { year: false }). */
export function formatDay(iso, { year = true } = {}) {
  const d = parseDay(iso);
  if (!d) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year ? ` ${d.getFullYear()}` : ''}`;
}

/** A Date as 'YYYY-MM-DD' in local time. */
export const isoDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Their local time as "9:42 PM", from their offset in minutes east of UTC. */
export function partnerTime(tzMinutes, now = new Date()) {
  if (tzMinutes === null || tzMinutes === undefined) return null;
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  const there = new Date(utc + tzMinutes * 60000);
  let h = there.getHours();
  const m = String(there.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

/** The partner as a chat, for navigation.navigate('ChatDetail', { chat }). */
export function partnerChat(c) {
  const p = c?.partner;
  if (!p) return null;
  return {
    id: p.id,
    phone_number: p.phone_number || p.id,
    name: p.name,
    username: p.name,
    avatar_url: p.avatar_url || null,
    avatar_color: p.avatar_color || null,
  };
}

/** The name to show for the partner: my nickname for them, else their name. */
export const partnerName = (c) => c?.nickname || c?.partner?.name || 'Your person';

/** Is this person ({ id, phone_number }: a chat, a contact…) the one I'm paired with? */
export function isMyPerson(c, person) {
  const partner = c?.status === 'paired' ? c.partner : null;
  if (!partner || !person || person.is_group || person.isGroup || String(person.id).startsWith('grp_')) return false;
  return [person.id, person.phone_number].some((id) => isSameUser(id, partner.id) || isSameUser(id, partner.phone_number));
}

/**
 * The name to show for someone, the same on every screen: my person by my nickname for them (their
 * own Flick name until I set one), anyone else by `name`. Only for showing: what is saved or sent
 * to the other phone keeps their own name.
 */
export const nameFor = (c, person, name) => (isMyPerson(c, person) ? partnerName(c) : name);

/**
 * The name my love signals use for them: my nickname for them, else their first name
 * ("Good morning, Kutty").
 */
export const loveNameFor = (c) => (c?.status === 'paired' ? c.nickname || partnerFirstName(c) : null);

/** First name only, for short labels ("Arjun is online"). */
export const partnerFirstName = (c) => String(c?.partner?.name || 'Your person').trim().split(/\s+/)[0];

const clock = (d = new Date()) => {
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
};

/**
 * Sends a message to the partner from outside the chat. It is saved in the conversation at once
 * (so it is there when the chat opens) and delivered by the outbox like any other message.
 */
export async function sendToPartner(c, text, metadata = null) {
  const peerId = c?.partner?.id;
  if (!peerId || !text) return false;
  const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await localStorageService.appendMessageLocal(peerId, {
    id: tempId,
    text,
    time: clock(),
    ts: Date.now(),
    sender: 'me',
    status: OUTBOX_STATUS.QUEUED,
    metadata,
    reply_to: null,
    is_edited: false,
  });
  await outbox.enqueueMessage({ peerId, tempId, text, metadata });
  return true;
}
