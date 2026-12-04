// The SQLite chat history (messageStore.ts), run against a real SQLite database (node:sqlite).
// The rule that matters most: saving what's on screen never loses older saved messages, and the
// chats saved by older app versions (AsyncStorage) are carried over on first start.
import { MessageStore } from '../messageStore';

import { memorySqliteDriver as memoryDriver } from '../../test-utils/memorySqlite';

const msg = (i, extra = {}) => ({ id: `m${i}`, text: `hello ${i}`, ts: 1_000_000 + i * 1000, sender: i % 2 ? 'me' : 'them', status: 'read', ...extra });
const range = (a, b) => Array.from({ length: b - a }, (_, k) => msg(a + k));
const ids = (list) => list.map((m) => m.id);

describe('MessageStore', () => {
  test('keeps every message (no 200 limit) and reads the newest first page', async () => {
    const store = new MessageStore(memoryDriver());
    await store.replace('chat', range(0, 500));
    expect(await store.count('chat')).toBe(500);
    expect(ids(await store.latest('chat', 200))).toEqual(ids(range(300, 500)));
  });

  test('saving the loaded part of a chat never removes older saved messages', async () => {
    const store = new MessageStore(memoryDriver());
    await store.replace('chat', range(0, 500));
    // The screen loaded the newest 200 and a new message arrived
    const onScreen = [...(await store.latest('chat', 200)), msg(500)];
    await store.replace('chat', onScreen);
    expect(await store.count('chat')).toBe(501);
    expect(ids(await store.older('chat', msg(300).ts, 30))).toEqual(ids(range(270, 300)));
  });

  test('a message deleted inside the loaded span is removed, outside it is kept', async () => {
    const store = new MessageStore(memoryDriver());
    await store.replace('chat', range(0, 100));
    const onScreen = range(50, 100).filter((m) => m.id !== 'm60');
    await store.replace('chat', onScreen);
    const all = ids(await store.latest('chat', 1000));
    expect(all).not.toContain('m60');
    expect(all).toContain('m10');
    expect(all).toHaveLength(99);
  });

  test('fromStart: the list is the whole history, older leftovers go', async () => {
    const store = new MessageStore(memoryDriver());
    await store.replace('chat', range(0, 10));
    await store.replace('chat', range(5, 10), { fromStart: true });
    expect(ids(await store.latest('chat'))).toEqual(ids(range(5, 10)));
  });

  test('saving an empty list never wipes the chat (a screen that hasn’t loaded yet)', async () => {
    // A read receipt or tick handled just as a chat opens saved the screen's still-empty list,
    // and that deleted every saved message of the chat
    const store = new MessageStore(memoryDriver());
    await store.replace('chat', range(0, 500));
    await store.replace('chat', []);
    expect(await store.count('chat')).toBe(500);
    // Only the server saying the whole history is empty does
    await store.replace('chat', [], { fromStart: true });
    expect(await store.count('chat')).toBe(0);
  });

  test('clearChat, remove, addMany and withMedia', async () => {
    const store = new MessageStore(memoryDriver());
    await store.replace('chat', range(0, 10));
    await store.remove('chat', ['m3', 'm4']);
    expect(await store.count('chat')).toBe(8);
    // History from the server: only the missing ones are added, saved copies stay as they are
    const fromServer = [msg(5, { text: 'server copy' }), msg(3), msg(20)];
    expect(await store.addMany('chat', fromServer)).toBe(2);
    expect((await store.latest('chat', 100)).find((m) => m.id === 'm5').text).toBe('hello 5');
    await store.addMany('chat', [msg(30, { metadata: { type: 'image', media_url: '/uploads/a.jpg' } })]);
    expect(ids(await store.withMedia('chat'))).toEqual(['m30']);
    await store.clearChat('chat');
    expect(await store.count('chat')).toBe(0);
  });

  test('only changed rows are written', async () => {
    const driver = memoryDriver();
    const batches = [];
    const spy = { ...driver, executeBatch: async (c) => (batches.push(c.length), driver.executeBatch(c)) };
    const store = new MessageStore(spy);
    const list = range(0, 300);
    await store.replace('chat', list);
    await store.replace('chat', list.map((m) => (m.id === 'm299' ? { ...m, status: 'read', text: 'edited' } : m)));
    expect(batches).toEqual([300, 1]);
  });

  test('chats are separate', async () => {
    const store = new MessageStore(memoryDriver());
    await store.replace('a', range(0, 3));
    await store.replace('b', [msg(7)]);
    await store.replace('a', []);
    expect(ids(await store.latest('b'))).toEqual(['m7']);
  });

  test('upsert replaces a sending copy by its temporary id, patch only touches saved messages', async () => {
    const store = new MessageStore(memoryDriver());
    await store.replace('chat', [msg(1), { ...msg(2), id: 'temp_1', status: 'sending' }]);
    await store.upsert('chat', { ...msg(2), id: 'srv-2', status: 'sent' }, ['temp_1']);
    let all = await store.latest('chat');
    expect(ids(all)).toEqual(['m1', 'srv-2']);
    await store.patch('chat', 'srv-2', { status: 'read' });
    await store.patch('chat', 'nope', { status: 'read' }); // not saved: nothing is created
    all = await store.latest('chat');
    expect(all.map((m) => m.status)).toEqual(['read', 'read']);
    expect(all).toHaveLength(2);
  });

  test('chats saved by older app versions (AsyncStorage) are imported once, damaged ones skipped', async () => {
    const driver = memoryDriver();
    let reads = 0;
    const legacy = {
      async entries() {
        reads += 1;
        return [
          ['9876543210', JSON.stringify(range(0, 200))],
          ['old_chat', JSON.stringify([msg(1), msg(1), { text: 'no id' }])],
          ['broken', '{not json'],
          ['empty', null],
        ];
      },
    };
    const store = new MessageStore(driver, legacy);
    expect(await store.count('9876543210')).toBe(200);
    expect(ids(await store.latest('old_chat'))).toEqual(['m1']);

    // Later starts don't import again (a chat cleared since stays cleared)
    await store.clearChat('9876543210');
    const again = new MessageStore(driver, legacy);
    expect(await again.count('9876543210')).toBe(0);
    expect(reads).toBe(1);
  });

  test('pruneExcept and clearAll', async () => {
    const store = new MessageStore(memoryDriver());
    await store.replace('keep', [msg(1)]);
    await store.replace('gone', [msg(2)]);
    expect(await store.pruneExcept(new Set(['keep']))).toBe(1);
    expect(await store.count('gone')).toBe(0);
    await store.clearAll();
    expect(await store.count('keep')).toBe(0);
  });

  test('writes happen in the order they were asked for', async () => {
    const store = new MessageStore(memoryDriver());
    store.replace('chat', range(0, 5));
    store.replace('chat', range(0, 6));
    await store.replace('chat', range(0, 7));
    expect(await store.count('chat')).toBe(7);
  });
});
