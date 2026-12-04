// Moments and Me & Us render paired and not paired, and Me & Us switches the look.
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const PEER = '+919800000002';
let mockCouple = { status: 'none' };
jest.mock('../../services/api', () => ({
  apiRequest: jest.fn(async () => ({ ok: true, status: 200, json: async () => mockCouple })),
  getAuthSession: () => ({ token: 't', user: { id: '+919800000001', username: 'Meera' } }),
  getResolvedAvatarUrl: (u) => u,
  addAuthListener: () => () => {},
  syncPreferencesApi: jest.fn(async () => true),
  BASE_URL: 'https://api.test',
}));
jest.mock('../../services/chatSocket', () => ({ chatSocket: { addListener: jest.fn(() => () => {}), queryPresence: jest.fn() } }));
jest.mock('../../services/outbox', () => ({ outbox: { enqueueMessage: jest.fn() }, OUTBOX_STATUS: { QUEUED: 'queued' } }));
jest.mock('../../services/localStorage', () => ({
  localStorageService: {
    appendMessageLocal: jest.fn(async () => {}),
    getMessagesLocal: jest.fn(async () => mockSaved()),
    getMediaMessagesLocal: jest.fn(async () => mockSaved()),
  },
}));
const mockSaved = () => [
  { id: 'p1', sender: 'them', ts: Date.now() - 1000, metadata: { type: 'image', media_url: '/uploads/images/a.jpg', caption: 'chai' } },
  { id: 't1', sender: 'me', ts: Date.now(), text: 'hi', metadata: null },
];
// Moments fills in the chat's history from the server now and then (services/historyFill.js)
jest.mock('../../services/historyFill', () => ({ fillChatHistorySometimes: jest.fn(async () => null) }));
jest.mock('../../services/dialog', () => ({ appAlert: jest.fn(), DialogHost: () => null }));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const { useEffect } = require('react');
  return { ...actual, useFocusEffect: (cb) => useEffect(cb, [cb]) };
});

const MomentsScreen = require('../MomentsScreen').default;
const MeScreen = require('../MeScreen').default;
const { couple } = require('../../services/couple');
const { PreferencesProvider, getPreferences } = require('../../theme/ThemeProvider');

const navigation = { navigate: jest.fn(), addListener: jest.fn(() => () => {}) };
const mounted = [];
afterEach(async () => {
  while (mounted.length) {
    const t = mounted.pop();
    await act(async () => t.unmount());
  }
});
beforeEach(() => couple.reset());

async function render(Screen) {
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <PreferencesProvider>
          <Screen navigation={navigation} />
        </PreferencesProvider>
      </SafeAreaProvider>
    );
  });
  mounted.push(tree);
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return tree;
}
const texts = (tree) =>
  tree.root
    .findAll((n) => n.type === 'Text')
    .map((n) => [].concat(n.props.children).filter((c) => typeof c === 'string').join(''))
    .join(' | ');

const PAIRED = {
  status: 'paired',
  anniversary: '2025-10-10',
  paired_at: '2025-10-12T10:00:00+00:00',
  nickname: 'Kutty',
  their_nickname: 'Babe',
  milestones: [{ id: 'm1', title: 'First trip', date: '2026-02-14', note: 'Ooty' }],
  partner: { id: PEER, phone_number: PEER, name: 'Arjun' },
};

it('Moments: asks to pair first', async () => {
  mockCouple = { status: 'none' };
  expect(texts(await render(MomentsScreen))).toContain('Your story starts here');
});

it('Moments: our story and shared photos', async () => {
  mockCouple = PAIRED;
  const all = texts(await render(MomentsScreen));
  expect(all).toContain('Our first day');
  expect(all).toContain('First trip');
  expect(all).toContain('Paired on Flick');
  expect(all).toContain('Our latest photo');
});

it('Me & Us: our details, and the look switches to Midnight love', async () => {
  mockCouple = PAIRED;
  const tree = await render(MeScreen);
  const all = texts(tree);
  expect(all).toContain('Meera & Arjun');
  expect(all).toContain('Kutty');
  expect(all).toContain('Babe');
  const night = tree.root.findAll((n) => typeof n.props?.onPress === 'function' && texts({ root: n }) === 'Midnight love')[0];
  await act(async () => night.props.onPress());
  expect(getPreferences().appearance).toBe('dark');
});
