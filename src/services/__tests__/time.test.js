// Run as a phone in India (UTC+5:30), where the bug showed up
process.env.TZ = 'Asia/Kolkata';

const { parseServerTime, formatClock, formatListTime, serverDate } = require('../time');

describe('parseServerTime', () => {
  test('a server time without a timezone is UTC, not local', () => {
    const d = parseServerTime('2026-10-27T10:16:00');
    expect(d.toISOString()).toBe('2026-10-27T10:16:00.000Z');
    expect(formatClock(d)).toMatch(/3:46\s?PM/); // what an Indian phone should show
  });

  test('explicit UTC and offsets are respected', () => {
    expect(parseServerTime('2026-10-27T10:16:00+00:00').toISOString()).toBe('2026-10-27T10:16:00.000Z');
    expect(parseServerTime('2026-10-27T10:16:00Z').toISOString()).toBe('2026-10-27T10:16:00.000Z');
    expect(parseServerTime('2026-10-27T15:46:00+05:30').toISOString()).toBe('2026-10-27T10:16:00.000Z');
    expect(parseServerTime('2026-10-27T10:16:00.123456+00:00').getUTCMinutes()).toBe(16); // Python microseconds
  });

  test('epoch seconds and milliseconds', () => {
    expect(parseServerTime(1793009760).toISOString()).toBe(parseServerTime(1793009760000).toISOString());
  });

  test('unreadable values', () => {
    expect(parseServerTime('10:16 AM')).toBeNull();
    expect(parseServerTime('')).toBeNull();
    expect(isNaN(serverDate('nonsense').getTime())).toBe(true);
  });
});

describe('formatListTime (chat list labels)', () => {
  const now = new Date('2026-10-27T12:00:00+05:30'); // Tuesday noon in India

  test('today shows the local clock time', () => {
    expect(formatListTime('2026-10-27T04:46:00+00:00', now)).toMatch(/10:16\s?AM/);
  });

  test('a late-night UTC time that is already "today" in India', () => {
    // 20:00 UTC on the 26th = 01:30 on the 27th in India
    expect(formatListTime('2026-10-26T20:00:00+00:00', now)).toMatch(/1:30\s?AM/);
  });

  test('yesterday, this week, this year, older', () => {
    expect(formatListTime('2026-10-26T06:00:00+00:00', now)).toBe('Yesterday');
    expect(formatListTime('2026-10-23T06:00:00+00:00', now)).toBe('Friday');
    expect(formatListTime('2026-09-02T06:00:00+00:00', now)).toMatch(/2\s?Sep|Sep\s?2/);
    expect(formatListTime('2025-01-15T06:00:00+00:00', now)).toMatch(/2025/);
  });
});

describe('legacy "10:16 AM" chat-list times from older servers (UTC)', () => {
  const { parseListTime } = require('../time');
  const now = new Date('2026-10-27T17:56:00+05:30'); // 5:56 PM in India = 12:26 UTC

  test("today's UTC clock time shows as local time", () => {
    expect(formatListTime('10:16 AM', now)).toMatch(/3:46\s?PM/);
  });

  test('a UTC time later than now is from the previous UTC day', () => {
    // 23:30 UTC on the 26th = 5:00 AM on the 27th in India: still "today" locally
    expect(parseListTime('11:30 PM', now).toISOString()).toBe('2026-10-26T23:30:00.000Z');
    expect(formatListTime('11:30 PM', now)).toMatch(/5:00\s?AM/);
  });

  test('newest-first sorting works across old and new formats', () => {
    const times = ['10:03 AM', '2026-10-27T10:16:00+00:00', '09:00 AM'].map((v) => parseListTime(v, now).getTime());
    expect(times[1] > times[0] && times[0] > times[2]).toBe(true);
  });
});
