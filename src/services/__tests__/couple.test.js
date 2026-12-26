// Flick for lovers: the couple store (server answers mocked) and its date / time helpers.

const mockApi = jest.fn();
jest.mock('../api', () => ({
  apiRequest: (...a) => mockApi(...a),
  getAuthSession: () => ({ token: 't', user: { id: '+919800000001', username: 'Meera' } }),
  getResolvedAvatarUrl: (u) => u,
  addAuthListener: () => () => {},
  BASE_URL: 'https://api.test',
}));
jest.mock('../chatSocket', () => ({ chatSocket: { addListener: jest.fn(() => () => {}) } }));
const mockEnqueue = jest.fn(async () => {});
jest.mock('../outbox', () => ({
  outbox: { enqueueMessage: (...a) => mockEnqueue(...a) },
  OUTBOX_STATUS: { QUEUED: 'queued' },
}));
const mockAppend = jest.fn(async () => {});
jest.mock('../localStorage', () => ({ localStorageService: { appendMessageLocal: (...a) => mockAppend(...a) } }));

const {
  couple,
  coupleDays,
  daysTogether,
  nextAnniversary,
  formatDay,
  partnerTime,
  partnerChat,
  partnerName,
  nameFor,
  sendToPartner,
} = require('../couple');
const { questionOfDay, moodText, answerOf, dailyAnswerText } = require('../loveContent');
const { talkWeek, talkText } = require('../../components/PartnerCallCard');

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

const PAIRED = {
  status: 'paired',
  code: 'FLK-8Q2M',
  anniversary: '2025-10-10',
  nickname: 'Kutty',
  partner: { id: '+919800000002', phone_number: '+919800000002', name: 'Arjun Kumar' },
};

beforeEach(() => {
  mockApi.mockReset();
  mockEnqueue.mockClear();
  mockAppend.mockClear();
  couple.reset();
});

describe('dates', () => {
  it('counts the first day as day 1', () => {
    expect(daysTogether('2025-10-10', new Date(2025, 9, 10, 18))).toBe(1);
    expect(daysTogether('2025-10-10', new Date(2025, 9, 11, 8))).toBe(2);
    expect(daysTogether('2025-10-10', new Date(2026, 10, 25))).toBe(412);
    expect(daysTogether(null)).toBeNull();
  });

  it('counts from the day we paired until there is an anniversary, then shows both', () => {
    // Paired at a local time, so the test holds in every time zone
    const paired_at = new Date(2026, 11, 20, 0, 30).toISOString().replace('Z', '123+00:00');
    const now = new Date(2026, 11, 23, 9);
    expect(coupleDays({ paired_at }, now)).toEqual({ days: 4, label: 'paired since 20 Dec 2026', paired: null });
    expect(coupleDays({ paired_at }, new Date(2026, 11, 20, 1)).days).toBe(1);
    expect(coupleDays({ paired_at, anniversary: '2026-12-01' }, now)).toEqual({
      days: 23,
      label: 'together since 1 Dec 2026',
      paired: 'paired on Flick for 4 days',
    });
    // The same day twice says nothing new, and an unknown pairing day is left out
    expect(coupleDays({ paired_at, anniversary: '2026-12-20' }, now).paired).toBeNull();
    expect(coupleDays({ paired_at: null, anniversary: '2026-12-20' }, now).paired).toBeNull();
    expect(coupleDays({ status: 'none' }, now)).toBeNull();
  });

  it('finds the next anniversary, today included', () => {
    expect(nextAnniversary('2025-10-10', new Date(2026, 9, 10, 15))).toMatchObject({ days: 0, years: 1 });
    expect(nextAnniversary('2025-10-10', new Date(2026, 9, 9))).toMatchObject({ days: 1, years: 1 });
    expect(nextAnniversary('2025-10-10', new Date(2026, 9, 11)).years).toBe(2);
  });

  it('writes days the friendly way', () => {
    expect(formatDay('2025-10-10')).toBe('10 Oct 2025');
    expect(formatDay('2025-10-10', { year: false })).toBe('10 Oct');
    expect(formatDay('nope')).toBe('');
  });

  it("shows their local time from their offset", () => {
    const noonUtc = new Date(Date.UTC(2026, 0, 1, 12, 0));
    expect(partnerTime(330, noonUtc)).toBe('5:30 PM');
    expect(partnerTime(-300, noonUtc)).toBe('7:00 AM');
    expect(partnerTime(null, noonUtc)).toBeNull();
  });
});

describe('the couple store', () => {
  it('joins with a code and tells listeners', async () => {
    mockApi.mockResolvedValueOnce(reply(200, PAIRED));
    const seen = [];
    const off = couple.subscribe((c) => seen.push(c.status));
    const res = await couple.join('flk 8q2m', { anniversary: '2025-10-10', nickname: 'Kutty' });
    off();
    expect(res.error).toBeUndefined();
    expect(mockApi).toHaveBeenCalledWith('/api/couple/join', {
      method: 'POST',
      body: { code: 'flk 8q2m', anniversary: '2025-10-10', nickname: 'Kutty' },
    });
    expect(couple.get().status).toBe('paired');
    expect(seen).toEqual(['paired']);
  });

  it("passes on the server's reason when it refuses", async () => {
    mockApi.mockResolvedValueOnce(reply(404, { detail: 'No one has that code. Check it and try again.' }));
    const res = await couple.join('FLK-ZZZZ');
    expect(res.error).toBe('No one has that code. Check it and try again.');
    expect(couple.get()).toBeNull();
  });

  it('says so when offline', async () => {
    mockApi.mockRejectedValueOnce(new Error('Network request failed'));
    const res = await couple.createInvite();
    expect(res.offline).toBe(true);
  });
});

describe('sending to my person', () => {
  it('saves the message in our chat and queues it', async () => {
    await sendToPartner(PAIRED, '🤗 Wish I could hold you right now', { type: 'love_signal', signal: 'hug' });
    expect(mockAppend).toHaveBeenCalledWith(
      '+919800000002',
      expect.objectContaining({ sender: 'me', text: '🤗 Wish I could hold you right now', status: 'queued' })
    );
    const queued = mockEnqueue.mock.calls[0][0];
    expect(queued).toMatchObject({ peerId: '+919800000002', metadata: { type: 'love_signal', signal: 'hug' } });
    expect(queued.tempId).toBe(mockAppend.mock.calls[0][1].id);
  });

  it('does nothing without a partner', async () => {
    expect(await sendToPartner({ status: 'none' }, 'hi')).toBe(false);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it('opens their chat and uses my nickname for them', () => {
    expect(partnerChat(PAIRED)).toMatchObject({ id: '+919800000002', name: 'Arjun Kumar' });
    expect(partnerName(PAIRED)).toBe('Kutty');
    expect(partnerName({ partner: { name: 'Arjun' } })).toBe('Arjun');
  });
});

describe('the name shown for someone', () => {
  const chat = { id: '+919800000002', phone_number: '+919800000002', name: 'Arjun Kumar' };
  const friend = { id: '+919800000009', phone_number: '+919800000009', name: 'Asha' };

  it('is my nickname for my person, by account id or by phone number', () => {
    expect(nameFor(PAIRED, chat, chat.name)).toBe('Kutty');
    expect(nameFor(PAIRED, { id: 'usr_x', phone_number: '9800000002' }, 'Arjun Kumar')).toBe('Kutty');
  });

  it('is their Flick name while I have not named them', () => {
    expect(nameFor({ ...PAIRED, nickname: null }, chat, 'Something else')).toBe('Arjun Kumar');
  });

  it('stays the normal name for everyone else, for groups, and when we are not a pair', () => {
    expect(nameFor(PAIRED, friend, friend.name)).toBe('Asha');
    expect(nameFor(PAIRED, { id: 'grp_9800000002', name: 'Trip' }, 'Trip')).toBe('Trip');
    expect(nameFor({ ...PAIRED, status: 'waiting' }, chat, chat.name)).toBe('Arjun Kumar');
    expect(nameFor({ status: 'none' }, chat, chat.name)).toBe('Arjun Kumar');
    expect(nameFor(null, chat, chat.name)).toBe('Arjun Kumar');
  });
});

describe('love signals use the name I call them', () => {
  const { loveSignalText, loveSignalMetadata, loveSignalTitle, LOVE_SIGNALS } = require('../../screens/chat/chatHelpers');
  const { loveNameFor } = require('../couple');
  it('my nickname for them, else their first name', () => {
    expect(loveNameFor(PAIRED)).toBe('Kutty');
    expect(loveNameFor({ ...PAIRED, nickname: null })).toBe('Arjun');
    expect(loveNameFor({ status: 'none' })).toBeNull();
  });
  it('good morning with their name, plain without one', () => {
    expect(loveSignalText('morning', 'Kutty')).toBe('☀️ Good morning Kutty, have a lovely day');
    expect(loveSignalText('night', 'Kutty')).toBe('🌙 Sleep well Kutty, sweet dreams');
    expect(loveSignalText('morning', null)).toBe('☀️ Good morning, my love');
    expect(loveSignalMetadata('morning', 'Kutty')).toEqual({ type: 'love_signal', signal: 'morning', to_name: 'Kutty' });
    expect(loveSignalMetadata('thinking')).toEqual({ type: 'thinking_of_you' });
    expect(loveSignalTitle(LOVE_SIGNALS.morning, { to_name: 'Kutty' })).toBe('Good morning Kutty, have a lovely day');
    expect(loveSignalTitle(LOVE_SIGNALS.morning, {})).toBe('Good morning, my love');
  });
});

describe('love content', () => {
  it('gives both of us the same question all day', () => {
    expect(questionOfDay(new Date(2026, 10, 26, 8))).toBe(questionOfDay(new Date(2026, 10, 26, 23)));
    expect(questionOfDay(new Date(2026, 10, 26))).not.toBe(questionOfDay(new Date(2026, 10, 27)));
  });

  it('reads the answer back out of the message', () => {
    expect(answerOf({ text: dailyAnswerText('Q?', 'Your smile') })).toBe('Your smile');
    expect(moodText('Missing you')).toBe('🥺 Missing you');
    expect(moodText(null)).toBeNull();
  });
});

describe('talk time this week', () => {
  it('adds up calls with my person per day', () => {
    const now = new Date(2026, 10, 26, 20);
    const at = (daysAgo, h) => new Date(2026, 10, 26 - daysAgo, h).getTime();
    const logs = [
      { phone_number: '+919800000002', timestamp: at(0, 9), duration_seconds: 600 },
      { phone_number: '+919800000002', timestamp: at(0, 19), duration_seconds: 1200 },
      { phone_number: '9800000002', timestamp: at(3, 22), duration_seconds: 3900 },
      { phone_number: '+919811111111', timestamp: at(1, 10), duration_seconds: 999 }, // someone else
      { phone_number: '+919800000002', timestamp: at(9, 10), duration_seconds: 999 }, // last week
    ];
    const week = talkWeek(logs, '+919800000002', now);
    expect(week.days).toHaveLength(7);
    expect(week.days[6]).toMatchObject({ seconds: 1800, today: true });
    expect(week.days[3].seconds).toBe(3900);
    expect(week.total).toBe(5700);
    expect(talkText(week.total)).toBe('1 h 35 min');
    expect(talkText(600)).toBe('10 min');
  });
});
