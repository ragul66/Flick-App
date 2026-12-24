// The Us tab, rendered with the server mocked: not paired shows "Find your person" with my code and
// joins with theirs; paired shows our days and sends today's answer to my person.
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const ME = '+919800000001';
const PEER = '+919800000002';

let mockServer = {};
const mockApi = jest.fn(async (path, opts = {}) => {
  const key = `${opts.method || 'GET'} ${path}`;
  const body = mockServer[key];
  const status = body?.__status || 200;
  return { ok: status < 400, status, json: async () => body };
});
jest.mock('../../services/api', () => ({
  apiRequest: (...a) => mockApi(...a),
  getAuthSession: () => ({ token: 't', user: { id: '+919800000001', username: 'Meera' } }),
  getResolvedAvatarUrl: (u) => u,
  addAuthListener: () => () => {},
  BASE_URL: 'https://api.test',
}));
jest.mock('../../services/chatSocket', () => ({
  chatSocket: { addListener: jest.fn(() => () => {}), queryPresence: jest.fn() },
}));
const mockEnqueue = jest.fn(async () => {});
jest.mock('../../services/outbox', () => ({
  outbox: { enqueueMessage: (...a) => mockEnqueue(...a) },
  OUTBOX_STATUS: { QUEUED: 'queued' },
}));
jest.mock('../../services/localStorage', () => ({
  localStorageService: { appendMessageLocal: jest.fn(async () => {}), getMessagesLocal: jest.fn(async () => []) },
}));
jest.mock('../../services/loveSignals', () => ({ loveSignals: { burst: jest.fn() } }));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const { useEffect } = require('react');
  return { ...actual, useFocusEffect: (cb) => useEffect(cb, [cb]) };
});

const UsScreen = require('../UsScreen').default;
const KeyboardAvoider = require('../../components/KeyboardAvoider').default;
const { couple } = require('../../services/couple');
const { PreferencesProvider } = require('../../theme/ThemeProvider');

const navigation = { navigate: jest.fn(), addListener: jest.fn(() => () => {}) };
const mounted = [];
afterEach(async () => {
  while (mounted.length) {
    const t = mounted.pop();
    await act(async () => t.unmount());
  }
});

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function render() {
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <PreferencesProvider>
          <UsScreen navigation={navigation} />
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
    .findAll((n) => typeof n.type === 'string' && n.type === 'Text')
    .map((n) => [].concat(n.props.children).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join(' | ');

const press = async (tree, label) => {
  const node = tree.root.findAll((n) => n.props?.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
  if (!node) throw new Error(`No button "${label}"`);
  await act(async () => node.props.onPress());
};

beforeEach(() => {
  couple.reset();
  mockApi.mockClear();
  mockEnqueue.mockClear();
});

it('not paired: makes my code and shows "Find your person"', async () => {
  mockServer = {
    'GET /api/couple': { status: 'none' },
    'POST /api/couple/invite': { status: 'waiting', code: 'FLK-8Q2M' },
  };
  const tree = await render();
  const all = texts(tree);
  expect(all).toContain('Find your person');
  expect(all).toContain('FLK-8Q2M');
  expect(mockApi).toHaveBeenCalledWith('/api/couple/invite', { method: 'POST' });
});

it('joins with their code', async () => {
  mockServer = {
    'GET /api/couple': { status: 'waiting', code: 'FLK-8Q2M' },
    'POST /api/couple/join': {
      status: 'paired',
      code: 'FLK-4T7P',
      anniversary: null,
      partner: { id: PEER, phone_number: PEER, name: 'Arjun' },
    },
  };
  const tree = await render();
  const input = tree.root.findAll((n) => n.props?.accessibilityLabel === 'Their code' && n.props.onChangeText)[0];
  await act(async () => input.props.onChangeText('flk-4t7p'));
  await press(tree, 'Pair us');
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  expect(mockApi).toHaveBeenCalledWith('/api/couple/join', {
    method: 'POST',
    body: { code: 'FLK-4T7P', anniversary: null, nickname: null },
  });
  expect(texts(tree)).toContain('Arjun is away');
});

it('paired: shows our days and sends today’s answer', async () => {
  const start = new Date();
  start.setDate(start.getDate() - 9);
  mockServer = {
    'GET /api/couple': {
      status: 'paired',
      code: 'FLK-8Q2M',
      anniversary: iso(start),
      partner: { id: PEER, phone_number: PEER, name: 'Arjun' },
      partner_mood: 'Missing you',
      my_mood: null,
    },
    'PATCH /api/couple': { status: 'paired', code: 'FLK-8Q2M', anniversary: iso(start), partner: { id: PEER, name: 'Arjun' } },
    'GET /api/notes': {
      mine: null,
      notes: [{ id: 'n1', user_id: PEER, text: 'miss you', audience: 'partner', user: { id: PEER, name: 'Arjun' }, expires_at: new Date(Date.now() + 3600000).toISOString() }],
    },
  };
  const tree = await render();
  const all = texts(tree);
  expect(all).toContain('10 days');
  expect(all).toContain('Meera & Arjun');
  expect(all).toContain('Mood: 🥺 Missing you');
  expect(all).not.toContain('Send some love');

  // Their note is on our card; tapping it replies to it in the chat
  expect(all).toContain('miss you');
  await press(tree, 'Arjun’s note: miss you. Reply');
  expect(navigation.navigate).toHaveBeenCalledWith(
    'ChatDetail',
    expect.objectContaining({ chat: expect.objectContaining({ id: PEER }), replyNote: { id: 'n1', text: 'miss you' } })
  );

  const answer = tree.root.findAll((n) => n.props?.accessibilityLabel === 'Your answer' && n.props.onChangeText)[0];
  await act(async () => answer.props.onChangeText('Your morning texts'));
  await press(tree, 'Send answer');
  const sent = mockEnqueue.mock.calls[0][0];
  expect(sent.metadata).toMatchObject({ type: 'daily_answer', day: iso(new Date()) });
  expect(sent.text).toContain('Your morning texts');
  expect(texts(tree)).toContain('Arjun hasn\'t answered yet');
});

it('paired without a date: counts from the day we paired, and "+ Add your anniversary" saves above the keyboard', async () => {
  const pairedAt = new Date();
  pairedAt.setDate(pairedAt.getDate() - 2);
  const paired = { status: 'paired', code: 'FLK-8Q2M', anniversary: null, paired_at: pairedAt.toISOString(), partner: { id: PEER, name: 'Arjun' } };
  mockServer = { 'GET /api/couple': paired, 'PATCH /api/couple': { ...paired, anniversary: '2025-02-14' } };
  const tree = await render();
  expect(texts(tree)).toMatch(/3 days \| paired since/);
  const add = tree.root.findAll((n) => n.type === 'Text' && n.props.children === '+ Add your anniversary')[0];
  let button = add;
  while (typeof button.props.onPress !== 'function') button = button.parent;
  await act(async () => button.props.onPress());

  // The sheet sits inside KeyboardAvoider: without it the keyboard hid the date and Save (Android 15+)
  const sheet = tree.root.findAllByType(KeyboardAvoider)[0];
  const input = sheet.findAll((n) => n.props?.accessibilityLabel === 'Anniversary date' && n.props.onChangeText)[0];
  await act(async () => input.props.onChangeText('14022025'));
  const saveText = sheet.findAll((n) => n.type === 'Text' && n.props.children === 'Save')[0];
  let save = saveText;
  while (typeof save.props.onPress !== 'function') save = save.parent;
  await act(async () => save.props.onPress());
  expect(mockApi).toHaveBeenCalledWith('/api/couple', { method: 'PATCH', body: { anniversary: '2025-02-14' } });
  expect(texts(tree)).toContain('together since 14 Feb 2025 | paired on Flick for 3 days');
  expect(texts(tree)).not.toContain('+ Add your anniversary');
});
