// The bottom bar: its five tabs, the unread number on Chats and the dot on Updates.
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';

let mockChats = [];
let mockFeed = { contact_statuses: [] };
let mockSeen = [];
const mockSync = [];
const mockFrames = [];
jest.mock('../../services/api', () => ({
  getAuthSession: () => ({ user: { id: '+919800000001' } }),
  getStatusFeedApi: jest.fn(async () => mockFeed),
}));
jest.mock('../../services/chatSocket', () => ({ chatSocket: { addListener: (fn) => (mockFrames.push(fn), () => {}) } }));
jest.mock('../../services/syncEngine', () => ({ syncEngine: { addListener: (fn) => (mockSync.push(fn), () => {}) } }));
jest.mock('../../services/localStorage', () => ({
  localStorageService: {
    getConversationListLocal: jest.fn(async () => mockChats),
    getSeenStatusIdsLocal: jest.fn(async () => mockSeen),
  },
}));

const TabBar = require('../TabBar').default;
const { PreferencesProvider } = require('../../theme/ThemeProvider');

const NAMES = ['Chats', 'Updates', 'Us', 'Calls', 'Me'];
const routes = NAMES.map((name) => ({ key: `${name}-1`, name }));
const navigation = { emit: jest.fn(() => ({ defaultPrevented: false })), navigate: jest.fn(), dispatch: jest.fn() };

let tree;
const element = (index) => (
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
    <PreferencesProvider>
      <TabBar state={{ index, routes }} navigation={navigation} />
    </PreferencesProvider>
  </SafeAreaProvider>
);
const wait = (ms = 0) => act(async () => new Promise((r) => setTimeout(r, ms)));
const render = async (index = 0) => {
  await act(async () => {
    tree = ReactTestRenderer.create(element(index));
  });
  await wait();
};
const tabs = () => tree.root.findAll((n) => n.props?.accessibilityRole === 'tab' && typeof n.props.onPress === 'function');
const labels = () => [...new Set(tabs().map((n) => n.props.accessibilityLabel))];

beforeEach(() => {
  mockChats = [];
  mockFeed = { contact_statuses: [] };
  mockSeen = [];
  mockSync.length = 0;
  mockFrames.length = 0;
  navigation.navigate.mockClear();
});
afterEach(() => act(async () => tree.unmount()));

it('has Chats, Updates, Us, Calls and You, in that order', async () => {
  await render();
  expect(labels()).toEqual(['Chats', 'Updates', 'Us', 'Calls', 'You']);
  await act(async () => tabs().find((n) => n.props.accessibilityLabel === 'You').props.onPress());
  expect(navigation.navigate).toHaveBeenCalledWith('Me');
});

it('counts unread chats, without archived ones, as soon as they are synced', async () => {
  await render();
  mockChats = [{ unread: 2 }, { unread: 1 }, { unread: 0 }, { unread: 4, archived: true }];
  mockSync.forEach((fn) => fn(mockChats));
  await wait(500);
  expect(labels()[0]).toBe('Chats, 2 unread');
});

it('shows a dot on Updates until every status has been watched', async () => {
  mockFeed = { contact_statuses: [{ stories: [{ id: 's1' }, { id: 's2' }] }] };
  mockSeen = ['s1'];
  await render();
  expect(labels()[1]).toBe('Updates, new');
  // Watched the last one on the Updates tab, then went to Us
  await act(async () => tree.update(element(1)));
  expect(labels()[1]).toBe('Updates');
  mockSeen = ['s1', 's2'];
  await act(async () => tree.update(element(2)));
  await wait();
  expect(labels()[1]).toBe('Updates');
  // Someone posts another
  mockFeed = { contact_statuses: [{ stories: [{ id: 's1' }, { id: 's2' }, { id: 's3' }] }] };
  mockFrames.forEach((fn) => fn({ type: 'status_update', data: {} }));
  await wait();
  expect(labels()[1]).toBe('Updates, new');
});
