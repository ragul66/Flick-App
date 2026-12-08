// Chat list: the ticks in front of my last message (like WhatsApp), drawn as love letters by
// default, and kept up to date by the receipts that arrive over the socket.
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
  getResolvedAvatarUrl: (u) => u,
  BASE_URL: 'https://example.test',
  WS_BASE_URL: 'wss://example.test',
}));

const mockSocketListeners = [];
jest.mock('../../services/chatSocket', () => ({
  chatSocket: {
    addListener: jest.fn((fn) => {
      mockSocketListeners.push(fn);
      return () => {};
    }),
    isConnected: jest.fn(() => true),
    requestOnlineSnapshot: jest.fn(),
  },
}));

jest.mock('../../services/syncEngine', () => {
  const actual = jest.requireActual('../../services/syncEngine');
  return {
    ...actual,
    syncEngine: { syncConversations: jest.fn(async () => ({ success: true })), addListener: jest.fn(() => () => {}) },
  };
});

jest.mock('../../services/couple', () => ({
  useCouple: () => ({ couple: { status: 'none' }, loading: false, refresh: jest.fn() }),
  partnerChat: () => null,
  partnerName: () => 'Your person',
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
