/**
 * One place for turning server timestamps into what people see.
 *
 * The server stores and sends every time in UTC. Anything shown on screen is converted to the
 * phone's own timezone here, so a message sent at 3:46 PM in India shows 3:46 PM, not 10:16 AM.
 */

// "2026-10-27T10:16:00" (no Z / +hh:mm) is UTC from the server, not local time
const HAS_ZONE = /([zZ]|[+-]\d{2}:?\d{2})$/;
const ISO_NO_ZONE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/** Server time (ISO string, epoch ms/seconds, or Date) -> Date, or null if it can't be read. */
export function parseServerTime(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') {
    const ms = value < 1e12 ? value * 1000 : value; // seconds or milliseconds
    const d = new Date(ms);
    return isNaN(d.getTime()) ? null : d;
  }
  let s = String(value).trim();
  if (/^\d+$/.test(s)) return parseServerTime(Number(s));
  if (ISO_NO_ZONE.test(s) && !HAS_ZONE.test(s)) s = `${s.replace(' ', 'T')}Z`;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

/** Epoch ms for sorting/comparisons (0 when unknown). */
export const serverTimeMs = (value) => parseServerTime(value)?.getTime() || 0;

/** "3:46 PM" in the phone's timezone. */
export const formatClock = (date) =>
  date ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }) : '';

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Whole calendar days between two dates in local time (today = 0, yesterday = 1). */
export const daysAgo = (date, now = new Date()) =>
  Math.round((startOfDay(now) - startOfDay(date)) / 86400000);

/**
 * Chat-list style label, like other messaging apps:
 * today "3:46 PM" · "Yesterday" · this week "Monday" · this year "27 Oct" · older "27/10/2025"
 */
export function formatListTime(value, now = new Date()) {
  const d = parseListTime(value, now);
  if (!d) return '';
  const days = daysAgo(d, now);
  if (days <= 0) return formatClock(d);
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString([], { weekday: 'long' });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'numeric', year: 'numeric' });
}

/**
 * Drop-in for `new Date(serverValue)`: same "invalid date" result when unreadable (so existing
 * isNaN checks keep working), but times without a timezone are read as UTC, not local.
 */
export const serverDate = (value) => parseServerTime(value) || new Date(NaN);

// Older servers sent the chat-list time pre-formatted as "10:16 AM" in UTC (their clock).
const LEGACY_UTC_CLOCK = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i;

/**
 * Time of a chat-list row as a Date. Also understands the legacy "10:16 AM" (UTC) format:
 * it is taken as that UTC time today, or yesterday if that would be in the future.
 */
export function parseListTime(value, now = new Date()) {
  const d = parseServerTime(value);
  if (d) return d;
  const m = LEGACY_UTC_CLOCK.exec(String(value || '').trim());
  if (!m) return null;
  let h = parseInt(m[1], 10) % 12;
  if (m[3].toUpperCase() === 'PM') h += 12;
  const utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, parseInt(m[2], 10)));
  if (utc.getTime() > now.getTime() + 60000) utc.setUTCDate(utc.getUTCDate() - 1);
  return utc;
}
