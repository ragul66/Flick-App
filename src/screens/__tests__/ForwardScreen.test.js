// The "Forward to…" screen: pick chats / contacts (or anyone on Flick by number) and send.
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockChats = [
  { id: '+919111111111', phone_number: '+919111111111', name: 'Sadha', time: '2026-11-08T09:00:00Z' },
  { id: 'grp_family', name: 'Family', is_group: true, time: '2026-11-08T10:00:00Z' },
];
jest.mock('../../services/localStorage', () => ({
  localStorageService: { getConversationListLocal: jest.fn(async () => mockChats) },
}));
jest.mock('../../services/contactSync', () => ({
  getCachedContactsOnFlick: jest.fn(async () => [{ id: '+919222222222', phone_number: '+919222222222', contact_name: 'Zara' }]),
  displayName: (u) => u?.contact_name || u?.name || u?.username || u?.phone_number || 'Flick user',
  normalizePhone: (raw) => {
    const d = String(raw || '').replace(/\D/g, '');
    return d.length === 10 ? `+91${d}` : d.length >= 11 ? `+${d}` : null;
  },
}));
const mockForward = jest.fn(async () => []);
jest.mock('../../services/forward', () => ({
  ...jest.requireActual('../../services/forward'),
  forwardMessage: (...a) => mockForward(...a),
}));
const mockCheck = jest.fn();
jest.mock('../../services/api', () => ({
  getAuthSession: () => ({ user: { id: '+919000000000', phone_number: '+919000000000' } }),
  checkNumbersOnFlickApi: (...a) => mockCheck(...a),
  BASE_URL: 'https://api.test',
}));

const ForwardScreen = require('../ForwardScreen').default;
const { PreferencesProvider } = require('../../theme/ThemeProvider');

const message = { text: '📄 report.pdf', metadata: { type: 'document', file_name: 'report.pdf', media_url: 'https://x/d.pdf', forwarded: true } };

async function render(navigation) {
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <PreferencesProvider>
          <ForwardScreen route={{ params: { message } }} navigation={navigation} />
        </PreferencesProvider>
      </SafeAreaProvider>
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return tree;
}

const texts = (tree) =>
  tree.root.findAll((n) => n.type === 'Text').map((n) => [].concat(n.props.children).filter((c) => typeof c === 'string').join(''));
const pressRow = (tree, label) =>
  act(async () => {
    tree.root.find((n) => n.props?.accessibilityLabel === label && typeof n.props.onPress === 'function').props.onPress();
  });

test('lists chats and contacts on Flick, and sends to the ones picked', async () => {
  const navigation = { goBack: jest.fn(), replace: jest.fn() };
  const tree = await render(navigation);
  const shown = texts(tree);
  expect(shown).toEqual(expect.arrayContaining(['Forward to…', '📄 report.pdf', 'Recent chats', 'Family', 'Sadha', 'Contacts on Flick', 'Zara']));

  await pressRow(tree, 'Family');
  await pressRow(tree, 'Zara');
  expect(texts(tree)).toContain('2 of 5 selected');
  await act(async () => {
    tree.root.find((n) => n.props?.accessibilityLabel === 'Forward to 2 chats' && n.props.onPress).props.onPress();
  });
  expect(mockForward).toHaveBeenCalledWith([expect.objectContaining({ id: 'grp_family' }), expect.objectContaining({ id: '+919222222222' })], message);
  expect(navigation.goBack).toHaveBeenCalled(); // several chats: back to the chat
  await act(async () => tree.unmount());
});

test('anyone on Flick can be found by number, even without a chat; one chat opens after sending', async () => {
  mockForward.mockClear();
  mockCheck.mockResolvedValueOnce([{ id: '+919444444444', phone_number: '+919444444444', username: 'Ravi' }]);
  const navigation = { goBack: jest.fn(), replace: jest.fn() };
  const tree = await render(navigation);
  await act(async () => {
    tree.root.find((n) => n.props?.placeholder === 'Search name or number').props.onChangeText('94444 44444');
  });
  expect(texts(tree)).toContain('Find +919444444444 on Flick');
  await act(async () => {
    tree.root.find((n) => typeof n.props?.onPress === 'function' && texts({ root: n }).includes('Find +919444444444 on Flick')).props.onPress();
  });
  expect(mockCheck).toHaveBeenCalledWith(['+919444444444']);
  await act(async () => {
    tree.root.find((n) => n.props?.accessibilityLabel === 'Forward to 1 chat' && n.props.onPress).props.onPress();
  });
  expect(mockForward.mock.calls[0][0][0]).toMatchObject({ id: '+919444444444', name: 'Ravi' });
  expect(navigation.replace).toHaveBeenCalledWith('ChatDetail', { chat: expect.objectContaining({ id: '+919444444444', name: 'Ravi' }) });
  await act(async () => tree.unmount());
});
