// Forwarding: who a message can go to, and sending the copies (marked "Forwarded").
jest.mock('../api', () => ({
  getAuthSession: () => ({ user: { id: '+919000000000', phone_number: '+919000000000' } }),
  checkNumbersOnFlickApi: jest.fn(),
  BASE_URL: 'https://api.test',
}));
jest.mock('../outbox', () => ({
  OUTBOX_STATUS: { QUEUED: 'queued' },
  outbox: { enqueueMessage: jest.fn(async () => {}) },
}));
jest.mock('../localStorage', () => ({
  localStorageService: { appendMessageLocal: jest.fn(async () => {}) },
}));

const { buildForwardTargets, forwardMessage, matchesQuery, MAX_FORWARD_TARGETS } = require('../forward');
const { outbox } = require('../outbox');
const { localStorageService } = require('../localStorage');
const { canForward, forwardPayload } = require('../../screens/chat/chatHelpers');

const chats = [
  { id: '+919111111111', phone_number: '+919111111111', name: 'Sadha', time: '2026-11-08T09:00:00Z' },
  { id: 'grp_family', name: 'Family', is_group: true, time: '2026-11-08T10:00:00Z' },
  { id: 'grp_old', name: 'Left group', is_group: true, is_member: false, time: '2026-11-08T11:00:00Z' },
  { id: '+919000000000', phone_number: '+919000000000', name: 'Me', time: '2026-11-07T12:00:00Z' },
];
const contacts = [
  { id: '+919111111111', phone_number: '+919111111111', contact_name: 'Sadha (contact)' }, // already a chat
  { id: '+919222222222', phone_number: '+919222222222', contact_name: 'Zara' },
  { id: '+919333333333', phone_number: '+919333333333', contact_name: 'Arun' },
];

test('chats first (newest first), then contacts on Flick not chatted with (A to Z); never me or left groups', () => {
  const { recent, others } = buildForwardTargets({ chats, contacts });
  expect(recent.map((t) => t.name)).toEqual(['Family', 'Sadha']);
  expect(others.map((t) => t.name)).toEqual(['Arun', 'Zara']);
});

test('search by name or number', () => {
  const { recent, others } = buildForwardTargets({ chats, contacts });
  const all = [...recent, ...others];
  expect(all.filter((t) => matchesQuery(t, 'zar')).map((t) => t.name)).toEqual(['Zara']);
  expect(all.filter((t) => matchesQuery(t, '93333')).map((t) => t.name)).toEqual(['Arun']);
  expect(all.filter((t) => matchesQuery(t, '')).length).toBe(4);
});

test('forwarding sends a copy to each chosen chat (at most 5), marked "Forwarded", shown there at once', async () => {
  const targets = [
    { id: 'grp_family', name: 'Family', is_group: true },
    { id: '+919222222222', phone_number: '+919222222222', name: 'Zara' },
  ];
  const payload = { text: '📄 report.pdf', metadata: { type: 'document', media_url: 'https://api.test/uploads/documents/d.pdf', forwarded: true } };
  const sent = await forwardMessage(targets, payload);
  expect(sent.map((s) => s.chatId)).toEqual(['grp_family', '+919222222222']);
  expect(outbox.enqueueMessage).toHaveBeenCalledTimes(2);
  const call = outbox.enqueueMessage.mock.calls[0][0];
  expect(call).toMatchObject({ peerId: 'grp_family', text: '📄 report.pdf', metadata: { forwarded: true, type: 'document' } });
  expect(call.media).toBeUndefined(); // already on the server: nothing is uploaded again
  expect(localStorageService.appendMessageLocal.mock.calls[0][1]).toMatchObject({ sender: 'me', status: 'queued', text: '📄 report.pdf' });

  outbox.enqueueMessage.mockClear();
  await forwardMessage(Array.from({ length: 8 }, (_, i) => ({ id: `+91900000000${i}` })), payload);
  expect(outbox.enqueueMessage).toHaveBeenCalledTimes(MAX_FORWARD_TARGETS);
});

test('what can be forwarded, and what a copy carries', () => {
  const photo = { id: 's1', sender: 'them', status: 'read', text: '📷 Photo', metadata: { type: 'image', media_url: '/uploads/images/p.jpg', caption: 'hi', local_preview: 'x' } };
  expect(canForward(photo)).toBe(true);
  expect(forwardPayload(photo)).toEqual({
    text: '📷 Photo',
    metadata: { type: 'image', media_url: 'https://api.test/uploads/images/p.jpg', caption: 'hi', forwarded: true },
  });
  expect(canForward({ id: 's2', sender: 'me', status: 'read', text: 'plain' })).toBe(true);
  expect(forwardPayload({ text: 'plain' })).toEqual({ text: 'plain', metadata: { forwarded: true } });

  // Not yet sent / still a file on this phone / view-once / split bill / system
  expect(canForward({ id: 'temp_1', sender: 'me', status: 'queued', text: 'x' })).toBe(false);
  expect(canForward({ id: 's3', sender: 'me', status: 'sent', text: '📄 a', metadata: { type: 'document', media_url: 'file:///cache/a.pdf' } })).toBe(false);
  expect(canForward({ id: 's4', sender: 'them', status: 'read', text: '⚡', metadata: { is_flash: true } })).toBe(false);
  expect(canForward({ id: 's5', sender: 'them', status: 'read', text: 'bill', metadata: { is_split: true } })).toBe(false);
  expect(canForward({ id: 's6', sender: 'system', text: 'Amma joined' })).toBe(false);
});

test('a sticker shared from another app goes out as a new message, not marked "Forwarded"', async () => {
  outbox.enqueueMessage.mockClear();
  const metadata = { type: 'sticker', sticker_id: 'c_1', media_url: 'https://api.test/uploads/s.png' };
  await forwardMessage([{ id: '+919111111111', phone_number: '+919111111111' }], { text: '✨ Sticker', metadata, forwarded: false });
  expect(outbox.enqueueMessage).toHaveBeenCalledWith(expect.objectContaining({ peerId: '+919111111111', metadata }));
  expect(outbox.enqueueMessage.mock.calls[0][0].metadata.forwarded).toBeUndefined();
});
