// Chat list: the ticks in front of my last message (like WhatsApp), drawn as love letters by
// default, and kept up to date by the receipts that arrive over the socket. And notes, which show
// inside their person's chat.
import React from 'react';
import { Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const ME = '+919800000001';
const PRIYA = '+919800000002';
const ARUN = '+919800000003';
const GROUP = 'grp_friends';

jest.mock('../../services/api', () => ({
  getAuthSession: () => ({ token: 't', user: { id: '+919800000001', username: 'Me' } }),
  logoutApi: jest.fn(),
  archiveChatApi: jest.fn(async () => true),
  muteChatApi: jest.fn(async (peer, duration) => ({ ok: true, data: { peer_id: peer, muted: duration !== 'off', muted_until: null } })),
  apiRequest: jest.fn(async () => ({ ok: true, status: 200, json: async () => mockNotes })),
  getResolvedAvatarUrl: (u) => u,
  BASE_URL: 'https://example.test',
  WS_BASE_URL: 'wss://example.test',
}));

let mockNotes = { mine: null, notes: [] };
const mockSocketListeners = [];
jest.mock('../../services/chatSocket', () => ({
  chatSocket: {
    addListener: jest.fn((fn) => {
      mockSocketListeners.push(fn);
      return () => {};
    }),
    isConnected: jest.fn(() => true),
    requestOnlineSnapshot: jest.fn(),
    notifyListeners: jest.fn((frame) => mockSocketListeners.forEach((fn) => fn(frame))),
  },
}));

jest.mock('../../services/syncEngine', () => {
  const actual = jest.requireActual('../../services/syncEngine');
  return {
    ...actual,
    syncEngine: { syncConversations: jest.fn(async () => ({ success: true })), addListener: jest.fn(() => () => {}) },
  };
});

let mockCouple = { status: 'none' };
jest.mock('../../services/couple', () => ({
  ...jest.requireActual('../../services/couple'),
  useCouple: () => ({ couple: mockCouple, loading: false, refresh: jest.fn() }),
  partnerChat: () => null,
  partnerName: (c) => c.nickname || 'Your person',
}));
jest.mock('../../services/permissions', () => ({ requestAppPermissions: jest.fn(async () => {}) }));
jest.mock('../../services/contactSync', () => ({ refreshContactsIfStale: jest.fn(async () => {}) }));
jest.mock('../../services/dialog', () => ({ appAlert: jest.fn(), DialogHost: () => null }));
jest.mock('@react-navigation/native', () => {
  const R = require('react');
  return { useFocusEffect: (cb) => R.useEffect(cb, [cb]) };
});

const ChatListScreen = require('../ChatListScreen').default;
const LetterTick = require('../../components/LetterTick').default;
const { PreferencesProvider } = require('../../theme/ThemeProvider');
const { localStorageService } = require('../../services/localStorage');
const AsyncStorage = require('@react-native-async-storage/async-storage');

const navigation = { navigate: jest.fn(), addListener: jest.fn(() => () => {}), setOptions: jest.fn() };

const row = (id, name, extra = {}) => ({
  id,
  phone_number: id,
  name,
  avatar: name.slice(0, 2).toUpperCase(),
  avatar_color: '#3B82F6',
  time: new Date().toISOString(),
  unread: 0,
  ...extra,
});

const CHATS = [
  row(PRIYA, 'Priya', { last_message: 'See you at 7', last_message_id: 'm1', last_from_me: true, last_status: 'sent' }),
  row(ARUN, 'Arun', { last_message: 'ok da', last_message_id: 'm2', last_from_me: false, last_status: null }),
  { ...row(GROUP, 'Friends', { last_message: 'You: hi all', is_group: true, last_from_me: true, last_status: 'sent' }), phone_number: '' },
];

const mounted = [];
afterEach(async () => {
  while (mounted.length) {
    const t = mounted.pop();
    try {
      await act(async () => t.unmount());
    } catch (_) {}
  }
});

async function renderList({ letterTicks = true, chats = CHATS } = {}) {
  await AsyncStorage.setItem('@flick_settings_v1', JSON.stringify({ letterTicks }));
  await localStorageService.saveConversationListLocal(ME, chats);
  mockSocketListeners.length = 0;
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <PreferencesProvider>
          <ChatListScreen navigation={navigation} />
        </PreferencesProvider>
      </SafeAreaProvider>
    );
  });
  mounted.push(tree);
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
  return tree;
}

const letters = (tree) => tree.root.findAllByType(LetterTick).map((n) => n.props.status);
const send = async (frame) => {
  await act(async () => {
    mockSocketListeners.forEach((fn) => fn(frame));
  });
};

test('my last message shows a letter in front of it; theirs and group lines show none', async () => {
  const tree = await renderList();
  // Only Priya's row: Arun wrote last, and groups say "You: …" instead
  expect(letters(tree)).toEqual(['sent']);
});

test('the letter is sealed when it reaches their phone, and turns into 💌 when they read it', async () => {
  const tree = await renderList();
  await send({ type: 'ack_delivered', data: { message_id: 'some-older-message', receiver_id: PRIYA } });
  expect(letters(tree)).toEqual(['sent']); // not the last message: no change

  await send({ type: 'ack_delivered', data: { message_id: 'm1', receiver_id: PRIYA } });
  expect(letters(tree)).toEqual(['delivered']);

  await send({ type: 'ack_read', data: { reader_id: PRIYA, sender_id: ME, message_ids: ['m1'], read_at: new Date().toISOString() } });
  expect(letters(tree)).toEqual(['read']);
});

test('read receipts for other messages (receipts were off for the last one) leave it at two ticks', async () => {
  const tree = await renderList({
    chats: [row(PRIYA, 'Priya', { last_message: 'hi', last_message_id: 'm9', last_from_me: true, last_status: 'delivered' })],
  });
  await send({ type: 'ack_read', data: { reader_id: PRIYA, sender_id: ME, message_ids: ['m8'] } });
  expect(letters(tree)).toEqual(['delivered']);
});

test('a new message from them replaces my ticks', async () => {
  const tree = await renderList();
  await send({ type: 'chat_message', data: { message_id: 'm3', sender_id: PRIYA, receiver_id: ME, content: 'on my way', timestamp: new Date().toISOString() } });
  expect(letters(tree)).toEqual([]);
});

test('with love-letter ticks off it shows ✓ / ✓✓ like WhatsApp', async () => {
  const tree = await renderList({ letterTicks: false });
  const ticks = () =>
    tree.root
      .findAllByType(Text)
      .map((n) => n.props.children)
      .filter((c) => c === '✓' || c === '✓✓');
  expect(letters(tree)).toEqual([]);
  expect(ticks()).toEqual(['✓']);
  await send({ type: 'ack_read', data: { reader_id: PRIYA, sender_id: ME, message_ids: ['m1'] } });
  expect(ticks()).toEqual(['✓✓']);
});

test('a note shows inside its person’s chat: my person’s on the pinned card, a friend’s in their row', async () => {
  const note = (id, text) => ({
    id: `n-${text}`,
    user_id: id,
    text,
    audience: 'everyone',
    user: { id, phone_number: id, name: text },
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  });
  mockNotes = { mine: null, notes: [note(PRIYA, 'exam tomorrow'), note(ARUN, 'miss you')] };
  mockCouple = { status: 'paired', nickname: 'Kutty', partner: { id: ARUN, phone_number: ARUN, name: 'Arun' } };
  navigation.navigate.mockClear();
  try {
    const tree = await renderList();
    const find = (label) => tree.root.findAll((n) => n.props?.accessibilityLabel === label && typeof n.props.onPress === 'function');
    expect(find('Share a note').length).toBeGreaterThan(0); // mine: my photo in the header
    expect(find('Kutty’s note: miss you. Reply').length).toBeGreaterThan(0);

    await act(async () => find('Priya’s note: exam tomorrow. Reply')[0].props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('ChatDetail', {
      chat: expect.objectContaining({ id: PRIYA }),
      replyNote: { id: 'n-exam tomorrow', text: 'exam tomorrow' },
    });
  } finally {
    mockNotes = { mine: null, notes: [] };
    mockCouple = { status: 'none' };
  }
});

test('the Groups filter shows only groups', async () => {
  const tree = await renderList();
  const names = () => tree.root.findAll((n) => n.type === 'Text').map((n) => n.props.children).filter((c) => ['Priya', 'Arun', 'Friends'].includes(c));
  expect(names()).toEqual(expect.arrayContaining(['Priya', 'Arun', 'Friends']));
  const chip = tree.root.findAll((n) => n.props?.accessibilityLabel === 'Groups' && typeof n.props.onPress === 'function')[0];
  await act(async () => chip.props.onPress());
  expect([...new Set(names())]).toEqual(['Friends']);
});

// What each row says (its words joined), and whether the bell-off icon is on it
const lines = (tree) => tree.root.findAllByType(Text).map((n) => [].concat(n.props.children).filter((c) => typeof c === 'string').join(''));
const mutedIcons = (tree) => tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Muted').length;

test('a message typed but not sent shows as "Draft", but unread messages come first', async () => {
  const { drafts } = require('../../services/drafts');
  await drafts.load();
  await act(async () => drafts.set(PRIYA, 'Naalaiku\nvaren'));
  const tree = await renderList();
  await act(async () => new Promise((r) => setTimeout(r, 350)));
  expect(lines(tree)).toContain('Draft: ');
  expect(letters(tree)).toEqual([]); // no ticks in front of a draft
  expect(lines(tree)).not.toContain('See you at 7');

  await send({ type: 'chat_message', data: { message_id: 'm4', sender_id: PRIYA, receiver_id: ME, content: 'on my way', timestamp: new Date().toISOString() } });
  expect(lines(tree)).not.toContain('Draft: ');
  expect(lines(tree)).toContain('on my way');
  await act(async () => drafts.set(PRIYA, ''));
});

test('a muted chat shows the bell-off icon; muting works for selected chats and from another device', async () => {
  const { appAlert } = require('../../services/dialog');
  const { muteChatApi } = require('../../services/api');
  const tree = await renderList();
  expect(mutedIcons(tree)).toBe(0);
  // on Flick Web
  await send({ type: 'chat_muted', data: { peer_id: GROUP, muted: true, muted_until: null } });
  expect(mutedIcons(tree)).toBe(1);
  await send({ type: 'chat_muted', data: { peer_id: GROUP, muted: true, muted_until: new Date(Date.now() - 1000).toISOString() } });
  expect(mutedIcons(tree)).toBe(0); // its time is over

  // here: long-press a chat, then the bell in the header
  const rowOf = () => tree.root.findAll((n) => typeof n.props?.onLongPress === 'function' && n.findAllByType(Text).some((t) => t.props.children === 'Arun')).pop();
  await act(async () => rowOf().props.onLongPress());
  const press = (label) => act(async () => tree.root.findAll((n) => n.props?.accessibilityLabel === label && n.props.onPress)[0].props.onPress());
  await press('Mute');
  await act(async () => appAlert.mock.calls.pop()[2].find((b) => b.text === '8 hours').onPress());
  expect(muteChatApi).toHaveBeenCalledWith(ARUN, '8h');
  expect(mutedIcons(tree)).toBe(1);
  expect(lines(tree)).toContain('1 chat muted');
  await act(async () => rowOf().props.onLongPress());
  await press('Unmute');
  expect(mutedIcons(tree)).toBe(0);
});

test('my person has my nickname in every list and in search, and everyone else keeps their name', async () => {
  mockCouple = { status: 'paired', nickname: 'Kutty', partner: { id: ARUN, phone_number: ARUN, name: 'Arun' } };
  try {
    const tree = await renderList({
      chats: [row(ARUN, 'Arun', { last_message: 'ok da', unread: 2 }), row(PRIYA, 'Priya', { last_message: 'hi', unread: 1 })],
    });
    const chip = tree.root.findAll((n) => n.props?.accessibilityLabel === 'Unread' && typeof n.props.onPress === 'function')[0];
    await act(async () => chip.props.onPress()); // no pinned card here: their ordinary row
    expect(lines(tree)).toEqual(expect.arrayContaining(['Kutty', 'Priya']));
    expect(lines(tree)).not.toContain('Arun');

    const search = tree.root.findAll((n) => typeof n.props?.onChangeText === 'function')[0];
    await act(async () => search.props.onChangeText('kutt'));
    expect(lines(tree)).toContain('Kutty');
    expect(lines(tree)).not.toContain('Priya');
  } finally {
    mockCouple = { status: 'none' };
  }
});
