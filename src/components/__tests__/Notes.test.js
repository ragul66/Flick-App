// My note (the photo in the Chats header): writing, who can see it, deleting. And someone's note bubble.
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const ARJUN = '+919800000002';
let mockNotes;
const mockRequest = jest.fn(async (path, opts = {}) => {
  if (path !== '/api/notes') return { ok: true, status: 200, json: async () => ({ status: 'none' }) };
  if (opts.method === 'PUT') {
    if (mockNotes.refuse) return { ok: false, status: 400, json: async () => ({ detail: mockNotes.refuse }) };
    mockNotes = { ...mockNotes, mine: { ...opts.body, id: 'mine', ...mockTimes() } };
  }
  if (opts.method === 'DELETE') mockNotes = { ...mockNotes, mine: null };
  return { ok: true, status: 200, json: async () => mockNotes };
});
const mockTimes = () => ({
  created_at: new Date(Date.now() - 2 * 3600000).toISOString(),
  expires_at: new Date(Date.now() + 3600000).toISOString(),
});
jest.mock('../../services/api', () => ({
  apiRequest: (...a) => mockRequest(...a),
  getAuthSession: () => ({ token: 't', user: { id: '+919800000001', username: 'Meera' } }),
  getResolvedAvatarUrl: (u) => u,
  addAuthListener: () => () => {},
  BASE_URL: 'https://api.test',
}));
jest.mock('../../services/chatSocket', () => ({ chatSocket: { addListener: jest.fn(() => () => {}) } }));

const { MyNoteButton, NoteBubble } = require('../Notes');
const { notes, useNotes } = require('../../services/notes');
const { PreferencesProvider } = require('../../theme/ThemeProvider');

const PAIRED = { status: 'paired', nickname: 'Kutty', partner: { id: ARJUN, phone_number: ARJUN, name: 'Arjun Kumar' } };
const from = (id, name, text, audience = 'everyone') => ({ id: `n-${name}`, user_id: id, text, audience, user: { id, name }, ...mockTimes() });

const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
let tree;
const Mine = ({ couple = PAIRED }) => <MyNoteButton couple={couple} mine={useNotes().mine} />;
async function render(element = <Mine />) {
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <PreferencesProvider>
          {element}
        </PreferencesProvider>
      </SafeAreaProvider>
    );
  });
  await settle();
}
const labels = () => [...new Set(tree.root.findAll((n) => n.props?.accessibilityLabel && n.props.onPress).map((n) => n.props.accessibilityLabel))];
const texts = () =>
  tree.root
    .findAll((n) => n.type === 'Text')
    .map((n) => [].concat(n.props.children).filter((c) => ['string', 'number'].includes(typeof c)).join(''));
const button = (name) =>
  tree.root.findAll((n) => typeof n.props?.onPress === 'function' && (n.props.accessibilityLabel === name || (!n.props.accessibilityLabel && n.findAll((c) => c.type === 'Text' && c.props.children === name).length)))[0];
const press = async (name) => {
  await act(async () => button(name).props.onPress());
  await settle();
};
const type = async (value) => {
  const input = tree.root.findAll((n) => n.props?.accessibilityLabel === 'Your note' && n.props.onChangeText)[0];
  await act(async () => input.props.onChangeText(value));
};

beforeEach(() => {
  notes.reset();
  mockRequest.mockClear();
  mockNotes = { mine: null, notes: [] };
});
afterEach(async () => act(async () => tree.unmount()));

it('someone’s note: says it all, and tapping it replies', async () => {
  const onPress = jest.fn();
  const private_ = from(ARJUN, 'Arjun Kumar', 'miss you', 'partner');
  await render(<NoteBubble note={private_} name="Kutty" love onPress={onPress} />);
  expect(texts()).toEqual(expect.arrayContaining(['miss you', '  only\u00A0you\u00A0♥']));
  await press('Kutty’s note: miss you. Reply');
  expect(onPress).toHaveBeenCalled();
});

it('shares a note only with my person, then deletes it', async () => {
  await render();
  await press('Share a note');
  expect(button('Share note').props.disabled).toBe(true); // nothing written yet
  await type('love\nyou ');
  await press('Only Kutty ♥');
  await press('Share note');
  expect(mockRequest).toHaveBeenCalledWith('/api/notes', { method: 'PUT', body: { text: 'love you', audience: 'partner' } });
  expect(labels()).toContain('Your note: love you. Change it');

  await press('Your note: love you. Change it');
  await press('Delete note');
  expect(labels()).toContain('Share a note');
});

it('keeps what I wrote when sharing fails, and says why', async () => {
  mockNotes.refuse = 'You’ve changed your note a lot. Try again in 5 minutes.';
  await render();
  await press('Share a note');
  await type('hello');
  await press('Share note');
  expect(texts()).toEqual(expect.arrayContaining([mockNotes.refuse, '5/60']));
});

it('not paired: no “only my person” choice, and an old private note isn’t offered again', async () => {
  mockNotes.mine = { id: 'mine', text: 'for my love', audience: 'partner', ...mockTimes() };
  await render(<Mine couple={{ status: 'none' }} />);
  await press('Your note: for my love. Change it');
  expect(labels()).not.toContain('Everyone I chat with');
  expect(texts()).toContain('0/60');
});
