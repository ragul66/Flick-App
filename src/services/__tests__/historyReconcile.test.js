import { reconcileWithServer, oldestTs } from '../historyReconcile';

const msg = (id, ts, extra = {}) => ({ id, ts, sender: 'them', text: `m${id}`, status: 'read', ...extra });
const ids = (list) => list.map((m) => m.id);

describe('reconcileWithServer: the server is the source of truth', () => {
  test('server returns nothing (history deleted): saved messages are removed', () => {
    const saved = [msg('1', 100), msg('2', 200)];
    expect(reconcileWithServer(saved, [], { complete: true })).toEqual([]);
  });

  test('messages deleted on the server inside the page disappear; the rest stay', () => {
    const saved = [msg('1', 100), msg('2', 200), msg('3', 300)];
    const server = [msg('1', 100), msg('3', 300)];
    expect(ids(reconcileWithServer(saved, server, { complete: true }))).toEqual(['1', '3']);
  });

  test('unsent messages (still in the outbox) are never removed', () => {
    const saved = [msg('1', 100), msg('temp_x', 400, { sender: 'me', status: 'queued', text: 'hello' })];
    const out = reconcileWithServer(saved, [], { complete: true });
    expect(ids(out)).toEqual(['temp_x']);
  });

  test('an unsent copy is dropped once the server has the same message', () => {
    const saved = [msg('temp_x', 400, { sender: 'me', status: 'sending', text: 'hello' })];
    const server = [msg('srv_9', 401, { sender: 'me', text: 'hello', status: 'sent' })];
    expect(ids(reconcileWithServer(saved, server, { complete: true }))).toEqual(['srv_9']);
  });

  test('latest page of a long history: older saved messages wait for their own page', () => {
    const saved = [msg('old', 50), msg('2', 200), msg('gone', 250), msg('3', 300)];
    const server = [msg('2', 200), msg('3', 300)]; // a full page; the server has more
    const out = reconcileWithServer(saved, server, { complete: false });
    expect(ids(out)).toEqual(['old', '2', '3']); // 'gone' was inside the page span
  });

  test('older page: checks only its span and keeps already-verified messages', () => {
    const latest = [msg('2', 200), msg('3', 300)];
    const validatedFrom = oldestTs(latest);
    const saved = [msg('a', 10), msg('b', 60), msg('deleted', 80), ...latest];
    const olderPage = [msg('b', 60)]; // server has nothing older than this
    const out = reconcileWithServer(saved, olderPage, { complete: true, validatedFrom });
    expect(ids(out)).toEqual(['b', '2', '3']);
  });

  test('empty older page means nothing older exists on the server', () => {
    const saved = [msg('ancient', 5), msg('2', 200)];
    const out = reconcileWithServer(saved, [], { complete: true, validatedFrom: 200 });
    expect(ids(out)).toEqual(['2']);
  });

  test('local photo preview is kept when the server copy has no metadata yet', () => {
    const saved = [msg('1', 100, { metadata: { type: 'image', media_url: 'file:///x.jpg' } })];
    const out = reconcileWithServer(saved, [msg('1', 100)], { complete: true });
    expect(out[0].metadata.media_url).toBe('file:///x.jpg');
  });
});

describe('unreadDividerAnchor ("N unread messages" divider position)', () => {
  const { unreadDividerAnchor } = require('../historyReconcile');
  const chat = [
    msg('1', 1),
    msg('2', 2, { sender: 'me' }),
    msg('3', 3),
    msg('4', 4),
    msg('5', 5, { sender: 'me' }),
    msg('6', 6),
  ];

  test('goes above the first of the last N messages from the other person', () => {
    expect(unreadDividerAnchor(chat, 1)).toBe('6');
    expect(unreadDividerAnchor(chat, 3)).toBe('3'); // 3, 4, 6 are theirs; my 5 in between doesn't count
  });

  test('no divider when nothing is unread', () => {
    expect(unreadDividerAnchor(chat, 0)).toBeNull();
    expect(unreadDividerAnchor([msg('m', 1, { sender: 'me' })], 2)).toBeNull();
  });

  test('more unread than loaded: divider at the oldest loaded message from them', () => {
    expect(unreadDividerAnchor(chat, 50)).toBe('1');
  });
});

describe('reconcileWithServer: nothing that arrives during the request is lost', () => {
  const NOW = 1_000_000;

  test('a live message newer than the server page stays', () => {
    const saved = [msg('1', NOW - 5000), msg('live', NOW - 1000)];
    const server = [msg('1', NOW - 5000)];
    const out = reconcileWithServer(saved, server, { complete: true, now: NOW });
    expect(ids(out)).toEqual(['1', 'live']);
  });

  test('an old message missing from the server is still removed (deleted there)', () => {
    const saved = [msg('1', NOW - 5000), msg('gone', NOW - 20 * 60 * 1000)];
    const server = [msg('1', NOW - 5000)];
    expect(ids(reconcileWithServer(saved, server, { complete: true, now: NOW }))).toEqual(['1']);
  });

  test('a queued photo is not hidden by an older photo with the same text', () => {
    const saved = [msg('temp_p', NOW - 100, { sender: 'me', status: 'queued', text: '📷 Photo' })];
    const server = [msg('srv_old', NOW - 60000, { sender: 'me', text: '📷 Photo', status: 'read' })];
    const out = reconcileWithServer(saved, server, { complete: true, now: NOW });
    expect(ids(out)).toEqual(['srv_old', 'temp_p']);
  });

  test('a queued message is replaced once the server lists it under its client id', () => {
    const saved = [msg('temp_q', NOW - 100, { sender: 'me', status: 'sending', text: 'ok' })];
    const server = [msg('srv_1', NOW - 50, { sender: 'me', text: 'ok', status: 'sent', clientMsgId: 'temp_q' })];
    expect(ids(reconcileWithServer(saved, server, { complete: true, now: NOW }))).toEqual(['srv_1']);
  });
});

describe('reconcileWithServer: view once', () => {
  const once = (extra = {}) => ({
    id: 's1',
    text: '📷 Photo',
    ts: 1000,
    sender: 'them',
    status: 'delivered',
    metadata: { type: 'image', view_once: true, media_url: 'https://api.test/uploads/images/once_a.jpg', ...extra },
  });

  test('a view-once photo opened on this phone stays opened when an older server copy arrives', () => {
    const local = [once({ opened: true, media_url: null })];
    const [m] = reconcileWithServer(local, [once()], { complete: true });
    expect(m.metadata.opened).toBe(true);
    expect(m.metadata.media_url).toBeNull();
  });

  test('"Opened" from the server (they opened my photo) replaces my copy', () => {
    const [m] = reconcileWithServer([once()], [once({ opened: true, media_url: undefined })], { complete: true });
    expect(m.metadata.opened).toBe(true);
    expect(m.metadata.media_url).toBeUndefined();
  });

  test('an unopened one stays openable', () => {
    const [m] = reconcileWithServer([once()], [once()], { complete: true });
    expect(m.metadata.opened).toBeUndefined();
    expect(m.metadata.media_url).toContain('once_a.jpg');
  });
});
