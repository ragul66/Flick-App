// The chat screen, rendered with the server and socket mocked: it shows the saved copy, then the
// server's latest page, and scrolling up asks for the page *before* the oldest message (the way
// a freshly installed app gets old chats back). Also guards refactors of the screen: set
// CHAT_SCREEN_TREE=<file> to write the rendered tree there and compare before / after.
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const ME = '+919800000001';
const PEER = '+919800000002';
const BASE = Date.UTC(2026, 0, 5, 9, 0, 0);

const serverMsg = (i, extra = {}) => ({
  id: `s${i}`,
  message_id: `s${i}`,
  sender_id: i % 2 ? ME : PEER,
  receiver_id: i % 2 ? PEER : ME,
  content: `message ${i}`,
  reply_to: null,
  metadata: null,
  timestamp: new Date(BASE + i * 60000).toISOString(),
  status: 'READ',
  is_edited: false,
  reactions: [],
  ...extra,
});

// 75 messages on the server; pages of 30, newest first, returned oldest first
const ALL = Array.from({ length: 75 }, (_, i) =>
  serverMsg(i, i === 74 ? { reactions: [{ emoji: '👍', user_id: PEER }] } : i === 73 ? { is_edited: true } : {})
);
ALL[72] = serverMsg(72, { reply_to: { id: 's70', text: 'message 70', sender: 'them' } });
ALL[71] = serverMsg(71, { content: '📷 Photo', metadata: { type: 'image', media_url: '/uploads/images/p.jpg' } });

const mockMuteChat = jest.fn(async (peer, duration) => ({ ok: true, data: { peer_id: peer, muted: duration !== 'off', muted_until: null } }));
const mockStar = jest.fn(async () => ({ ok: true, data: {} }));
const mockSetPin = jest.fn(async () => ({ ok: true, data: {} }));
let mockPin = null;
const mockMarkViewOnceOpened = jest.fn(async () => true);

const mockGetMessages = jest.fn(async (peer, limit, offset, before) => {
  let end = ALL.length;
  if (before) end = ALL.findIndex((m) => m.id === before);
  else if (offset) end = ALL.length - offset;
  return ALL.slice(Math.max(0, end - limit), end);
});

jest.mock('../../services/api', () => ({
  getMessagesApi: (...a) => mockGetMessages(...a),
  getAuthSession: () => ({ token: 't', user: { id: '+919800000001', username: 'Me' } }),
  editMessageApi: jest.fn(),
  deleteMessageApi: jest.fn(),
  reactToMessageApi: jest.fn(),
  getUserProfileApi: jest.fn(async () => null),
  getGroupApi: jest.fn(async () => null),
  sendMessageApi: jest.fn(),
  uploadImageApi: jest.fn(),
  uploadAudioApi: jest.fn(),
  markMessagesReadApi: jest.fn(),
  muteChatApi: (...a) => mockMuteChat(...a),
  starMessageApi: (...a) => mockStar(...a),
  starredIdsApi: jest.fn(async () => ({ ok: true, data: { ids: [] } })),
  getPinApi: jest.fn(async () => ({ ok: true, data: { pin: mockPin } })),
  setPinApi: (...a) => mockSetPin(...a),
  markViewOnceOpenedApi: (...a) => mockMarkViewOnceOpened(...a),
  MAX_DOCUMENT_BYTES: 50 * 1024 * 1024,
  MAX_DOCUMENT_LABEL: '50 MB',
  MAX_VIDEO_BYTES: 100 * 1024 * 1024,
  MAX_VIDEO_LABEL: '100 MB',
  BASE_URL: 'https://example.test',
  WS_BASE_URL: 'wss://example.test',
}));

jest.mock('../../services/chatSocket', () => ({
  chatSocket: {
    addListener: jest.fn(() => () => {}),
    isConnected: jest.fn(() => true),
    markConversationAsRead: jest.fn(),
    queryPresence: jest.fn(),
    sendMessage: jest.fn(() => true),
    sendTypingStart: jest.fn(),
    sendTypingStop: jest.fn(),
    notifyListeners: jest.fn(),
  },
}));

const mockAlert = jest.fn();
jest.mock('../../services/dialog', () => ({ appAlert: (...a) => mockAlert(...a), DialogHost: () => null }));

const ChatDetailScreen = require('../ChatDetailScreen').default;
const { PreferencesProvider } = require('../../theme/ThemeProvider');
const { localStorageService } = require('../../services/localStorage');
const { formatLastSeen } = require('../chat/chatHelpers');

const navigation = { navigate: jest.fn(), goBack: jest.fn(), setOptions: jest.fn(), addListener: jest.fn(() => () => {}), canGoBack: () => true };
const route = { params: { chat: { id: PEER, phone_number: PEER, name: 'Priya', online: false } } };

// Every screen rendered by a test is unmounted after it (even when the test fails), so no list
// timer fires after Jest has shut down
const mounted = [];
afterEach(async () => {
  while (mounted.length) {
    const t = mounted.pop();
    try {
      await act(async () => t.unmount());
    } catch (_) {}
  }
});

async function renderScreen(screenRoute = route) {
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <PreferencesProvider>
          <ChatDetailScreen route={screenRoute} navigation={navigation} />
        </PreferencesProvider>
      </SafeAreaProvider>
    );
  });
  mounted.push(tree);
  // let the saved copy and the first server page arrive
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return tree;
}

const texts = (tree) =>
  tree.root
    .findAll((n) => typeof n.type === 'string' && n.type === 'Text')
    .map((n) => [].concat(n.props.children).filter((c) => typeof c === 'string').join(''))
    .filter(Boolean);

afterEach(() => {
  mockGetMessages.mockClear();
});

test('opens with the latest page and scrolls back with "before" the oldest message', async () => {
  // A copy saved on the phone from last time
  await localStorageService.saveMessagesLocal(PEER, [
    { id: 's60', text: 'message 60', ts: BASE + 60 * 60000, sender: 'them', status: 'read' },
  ]);
  const tree = await renderScreen();

  expect(mockGetMessages).toHaveBeenCalledWith(PEER, 30, 0);
  const shown = texts(tree);
  expect(shown).toEqual(expect.arrayContaining(['Priya', 'message 74', 'message 45']));
  expect(shown).not.toContain('message 44'); // not loaded yet

  if (process.env.CHAT_SCREEN_TREE) {
    require('fs').writeFileSync(process.env.CHAT_SCREEN_TREE, JSON.stringify(tree.toJSON(), null, 1));
  }

  // Scroll to the top: the list asks for older messages
  const list = tree.root.find((n) => n.props && typeof n.props.onScroll === 'function' && n.props.data);
  await act(async () => {
    list.props.onScrollBeginDrag(); // only the user's own drag loads older messages
    list.props.onScroll({ nativeEvent: { contentOffset: { y: 0 }, layoutMeasurement: { height: 800 }, contentSize: { height: 3000 } } });
  });
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  expect(mockGetMessages).toHaveBeenLastCalledWith(PEER, 30, 30, 's45');
  expect(texts(tree)).toEqual(expect.arrayContaining(['message 15', 'message 44']));

  // Everything shown is saved on the phone (more than the old 200-message window would ever matter here)
  const saved = await localStorageService.getMessagesLocal(PEER);
  expect(saved.map((m) => m.id)).toEqual(expect.arrayContaining(['s15', 's74']));
});

// ---------------------------------------------------------------------------------------------
// Tapping a reply's quote jumps to the quoted message
// ---------------------------------------------------------------------------------------------
const findQuoteButton = (tree, quotedText) => {
  const label = tree.root.findAll(
    (n) => n.type === 'Text' && [].concat(n.props.children).join('') === quotedText && n.props.numberOfLines === 2
  )[0];
  let node = label;
  while (node && typeof node.props?.onPress !== 'function') node = node.parent;
  return node;
};

const settle = async (n = 8) => {
  for (let i = 0; i < n; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  }
};

test('a quote made before the server id arrived (temporary id) still finds its message', async () => {
  const saved = [ALL[70], ALL[73]];
  // Sent from a phone as "temp_quoted"; the reply quoted it by that id
  ALL[70] = serverMsg(70, { client_msg_id: 'temp_quoted', content: 'intha photova thaan' });
  ALL[73] = serverMsg(73, { content: 'Yendha pht', reply_to: { id: 'temp_quoted', sender: 'You', text: 'intha photova thaan' } });
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    await act(async () => {
      findQuoteButton(tree, 'intha photova thaan').props.onPress();
    });
    await settle(2);
    const shown = texts(tree);
    expect(shown).not.toContain('That message isn’t available anymore');
    expect(shown).not.toContain('That message isn’t loaded yet');
    expect(mockGetMessages).toHaveBeenCalledTimes(1); // found on screen: nothing more to load
    } finally {
    ALL[70] = saved[0];
    ALL[73] = saved[1];
  }
});

test('a quote of an older message loads older pages until it is found', async () => {
  const saved = ALL[74];
  ALL[74] = serverMsg(74, { content: 'about that', reply_to: { id: 's3', sender: 'You', text: 'message 3' } });
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    const count = (t) => texts(t).filter((x) => x === 'message 3').length;
    expect(count(tree)).toBe(1); // only in the quote: the message itself isn't loaded
    await act(async () => {
      findQuoteButton(tree, 'message 3').props.onPress();
    });
    await settle();
    // Two older pages ("before" the oldest each time) brought it in
    expect(mockGetMessages.mock.calls.slice(1).map((c) => c[3])).toEqual(['s45', 's15']);
    expect(count(tree)).toBe(2); // the quote and, now, the message
    expect(texts(tree)).not.toContain('That message isn’t available anymore');
    } finally {
    ALL[74] = saved;
  }
});

test('a quote of a message that no longer exists says so (after loading everything)', async () => {
  const saved = ALL[74];
  ALL[74] = serverMsg(74, { content: 'hmm', reply_to: { id: 'gone', sender: 'You', text: 'a deleted message' } });
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    await act(async () => {
      findQuoteButton(tree, 'a deleted message').props.onPress();
    });
    await settle(12);
    expect(texts(tree)).toContain('That message isn’t available anymore');
    } finally {
    ALL[74] = saved;
  }
});

// ---------------------------------------------------------------------------------------------
// Documents and forwarding
// ---------------------------------------------------------------------------------------------
const { Clipboard, Linking, Platform } = require('react-native');

const pressByText = async (tree, text) => {
  const node = tree.root.find(
    (n) => typeof n.props?.onPress === 'function' && texts({ root: n }).includes(text)
  );
  await act(async () => {
    node.props.onPress();
  });
};

test('a received document shows its name, type and size, and opens when tapped', async () => {
  const saved = ALL[74];
  ALL[74] = serverMsg(74, {
    content: '📄 Trip plan.pdf',
    metadata: { type: 'document', file_name: 'Trip plan.pdf', size: 1258291, mime_type: 'application/pdf', media_url: '/uploads/documents/doc_x_Trip_plan.pdf' },
  });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    const shown = texts(tree);
    expect(shown).toEqual(expect.arrayContaining(['Trip plan.pdf', 'PDF · 1.2 MB']));
    const card = tree.root.find((n) => n.props?.accessibilityLabel === 'Document Trip plan.pdf, PDF · 1.2 MB. Open');
    await act(async () => card.props.onPress());
    expect(open).toHaveBeenCalledWith('https://example.test/uploads/documents/doc_x_Trip_plan.pdf');
    } finally {
    ALL[74] = saved;
    open.mockRestore();
  }
});

test('long-press → Forward opens "Forward to…" with a copy marked forwarded', async () => {
  await localStorageService.saveMessagesLocal(PEER, []);
  const tree = await renderScreen();
  navigation.navigate.mockClear();
  // The bubble itself (the innermost match), which passes its message to the handler
  const bubble = tree.root
    .findAll((n) => typeof n.props?.onLongPress === 'function' && texts({ root: n }).includes('message 74'))
    .pop();
  await act(async () => bubble.props.onLongPress());
  await settle(2); // the sheet slides in
  await pressByText(tree, 'Forward');
  expect(navigation.navigate).toHaveBeenCalledWith('Forward', {
    message: { text: 'message 74', metadata: { forwarded: true } },
    fromChatId: PEER,
  });
});

// Long-press the bubble (or photo) that shows this text, so its action sheet opens
const longPress = async (tree, shownText) => {
  const bubble = tree.root
    .findAll((n) => typeof n.props?.onLongPress === 'function' && texts({ root: n }).includes(shownText))
    .pop();
  await act(async () => bubble.props.onLongPress());
  await settle(2);
};

test('long-press → Copy puts the message on the clipboard and says so', async () => {
  Clipboard.setString.mockClear();
  await localStorageService.saveMessagesLocal(PEER, []);
  const tree = await renderScreen();
  await longPress(tree, 'message 74');
  await pressByText(tree, 'Copy');
  expect(Clipboard.setString).toHaveBeenCalledTimes(1);
  expect(Clipboard.setString).toHaveBeenCalledWith('message 74');
  expect(texts(tree)).toContain('Message copied');
});

test('Copy on Android 13+ leaves the "copied" message to the phone', async () => {
  const { OS, Version } = Platform;
  const set = (os, version) => {
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true, writable: true });
    Object.defineProperty(Platform, 'Version', { value: version, configurable: true, writable: true });
  };
  Clipboard.setString.mockClear();
  await localStorageService.saveMessagesLocal(PEER, []);
  const tree = await renderScreen();
  await longPress(tree, 'message 74');
  try {
    set('android', 34);
    await pressByText(tree, 'Copy');
  } finally {
    set(OS, Version);
  }
  expect(Clipboard.setString).toHaveBeenCalledWith('message 74');
  expect(texts(tree)).not.toContain('Message copied');
});

test('a photo has Copy only for its caption', async () => {
  const saved = ALL[71];
  ALL[71] = serverMsg(71, { content: '📷 Photo', metadata: { type: 'image', media_url: '/uploads/images/p.jpg', caption: 'Beach day' } });
  // The last message is a photo without words
  const last = ALL[74];
  ALL[74] = serverMsg(74, { content: '📷 Photo', metadata: { type: 'image', media_url: '/uploads/images/q.jpg' } });
  Clipboard.setString.mockClear();
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    await longPress(tree, 'Beach day');
    await pressByText(tree, 'Copy');
    expect(Clipboard.setString).toHaveBeenCalledWith('Beach day');

    const photos = tree.root.findAll((n) => n.props?.accessibilityLabel === 'Open photo' && typeof n.props.onPress === 'function');
    let node = photos[photos.length - 1];
    while (node && typeof node.props?.onLongPress !== 'function') node = node.parent;
    await act(async () => node.props.onLongPress());
    await settle(2);
    expect(texts(tree)).toContain('Forward'); // its sheet is open…
    expect(texts(tree)).not.toContain('Copy'); // …without a Copy row
  } finally {
    ALL[71] = saved;
    ALL[74] = last;
  }
});

test('attach → Document: over 50 MB is refused with a clear message; a smaller file is sent', async () => {
  const picker = require('@react-native-documents/picker');
  const { outbox } = require('../../services/outbox');
  const alert = mockAlert;
  alert.mockClear();
  const enqueue = jest.spyOn(outbox, 'enqueueMessage').mockResolvedValue(undefined);
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();

    const openAttachments = async () => {
      let node = tree.root.find((n) => n.props?.name === 'paperclip');
      while (node && typeof node.props?.onPress !== 'function') node = node.parent;
      await act(async () => node.props.onPress());
      await settle(2);
    };
    const pressDocument = () =>
      act(async () => tree.root.find((n) => n.props?.onPress && texts({ root: n }).includes('Document')).props.onPress());

    picker.pick.mockResolvedValueOnce([{ uri: 'content://docs/big.zip', name: 'big.zip', type: 'application/zip', size: 51 * 1024 * 1024 }]);
    await openAttachments();
    await pressDocument();
    expect(alert).toHaveBeenCalledWith('File too large', 'Documents can be up to 50 MB. This one is 51.0 MB.', expect.any(Array));
    expect(enqueue).not.toHaveBeenCalled();

    picker.pick.mockResolvedValueOnce([{ uri: 'content://docs/notes.pdf', name: 'notes.pdf', type: 'application/pdf', size: 2048 }]);
    await settle(2); // the sheet closed after the first pick
    await openAttachments();
    await pressDocument();
    await settle(2);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      peerId: PEER,
      text: '📄 notes.pdf',
      metadata: { type: 'document', file_name: 'notes.pdf', size: 2048, mime_type: 'application/pdf', media_url: 'file:///cache/notes.pdf' },
      media: { kind: 'document', uri: 'file:///cache/notes.pdf', name: 'notes.pdf', type: 'application/pdf', size: 2048 },
    }));
    expect(texts(tree)).toEqual(expect.arrayContaining(['notes.pdf']));
    } finally {
    enqueue.mockRestore();
  }
});

test('tapping a photo opens it full screen, ready to pinch / double-tap zoom', async () => {
  await localStorageService.saveMessagesLocal(PEER, []);
  const tree = await renderScreen();
  expect(tree.root.findAll((n) => n.props?.testID === 'photo-viewer')).toHaveLength(0);
  const photo = tree.root
    .findAll((n) => typeof n.props?.onPress === 'function' && n.findAll((c) => c.props?.source?.uri === 'https://example.test/uploads/images/p.jpg').length > 0)
    .pop();
  await act(async () => photo.props.onPress());
  await settle(2);
  // (the View and its native view both carry the props)
  const viewer = tree.root.findAll((n) => n.props?.testID === 'photo-viewer' && n.props.onResponderGrant);
  expect(viewer.length).toBeGreaterThan(0);
  expect(viewer.pop().props.accessibilityLabel).toBe('Photo. Pinch or double-tap to zoom');
});

/* ---------------- lovers: "Thinking of you" and couple themes ---------------- */

const wallpaper = (tree) => tree.root.find((n) => n.props?.bg && n.props?.ink && 'pattern' in n.props).props;

test('the heart in the header sends "Thinking of you" (never as a reply) with floating hearts', async () => {
  const { outbox } = require('../../services/outbox');
  const { loveSignals } = require('../../services/loveSignals');
  loveSignals._reset();
  const enqueue = jest.spyOn(outbox, 'enqueueMessage').mockResolvedValue(undefined);
  const burst = jest.fn();
  const off = loveSignals.subscribe(burst);
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    const heart = tree.root.find((n) => n.props?.accessibilityLabel === 'Send thinking of you to Priya' && n.props.onPress);
    await act(async () => heart.props.onPress());
    await act(async () => heart.props.onPress()); // a second tap right away is ignored
    await settle(2);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      peerId: PEER,
      text: '💭 You’re always on my mind',
      metadata: { type: 'thinking_of_you' },
      replyTo: null,
    }));
    expect(burst).toHaveBeenCalledWith(expect.objectContaining({ kind: 'sent' }));
    expect(texts(tree)).toEqual(expect.arrayContaining(['You’re always on my mind']));
  } finally {
    off();
    enqueue.mockRestore();
  }
});

test('a received "Thinking of you" shows its card with "Thinking of you too"', async () => {
  const saved = ALL[74];
  ALL[74] = serverMsg(74, { sender_id: PEER, receiver_id: ME, content: '💭 Thinking of you', metadata: { type: 'thinking_of_you' } });
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    expect(texts(tree)).toEqual(expect.arrayContaining(['You’re always on my mind', 'Thinking of you too ❤️']));
  } finally {
    ALL[74] = saved;
  }
});

test('a couple theme they set for both of us switches this chat to the hearts wallpaper', async () => {
  const saved = ALL[74];
  ALL[74] = serverMsg(74, {
    sender_id: PEER,
    receiver_id: ME,
    content: '🎨 Changed the chat theme to In love',
    metadata: { type: 'chat_theme', vibe_id: 'love', theme_key: 'theme_1' },
  });
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    await settle(2);
    expect(wallpaper(tree)).toMatchObject({ pattern: 'love', bg: '#FBE4EA' });
    expect(texts(tree)).toEqual(expect.arrayContaining(['Chat theme changed to In love 💕']));
  } finally {
    ALL[74] = saved;
  }
});

test('choosing a couple theme sends it to them; with "Set it for both of you" off it stays mine', async () => {
  const { outbox } = require('../../services/outbox');
  const enqueue = jest.spyOn(outbox, 'enqueueMessage').mockResolvedValue(undefined);
  try {
    // Start from Classic (an earlier test left this chat on a shared theme)
    await require('@react-native-async-storage/async-storage').removeItem(`@flick_chat_theme_v1:${PEER}`);
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    const openThemes = async () => {
      let node = tree.root.find((n) => n.props?.name === 'paperclip');
      while (node && typeof node.props?.onPress !== 'function') node = node.parent;
      await act(async () => node.props.onPress());
      await settle(2);
      await pressByText(tree, 'Chat vibe');
      await settle(2);
    };

    await openThemes();
    expect(texts(tree)).toEqual(expect.arrayContaining(['Couple themes 💕', 'In love', 'Blush', 'Midnight love']));
    await pressByText(tree, 'In love');
    await settle(2);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      peerId: PEER,
      text: '🎨 Changed the chat theme to In love',
      metadata: expect.objectContaining({ type: 'chat_theme', vibe_id: 'love', theme_key: expect.any(String) }),
    }));
    expect(wallpaper(tree)).toMatchObject({ pattern: 'love' });

    enqueue.mockClear();
    await openThemes();
    const toggle = tree.root.find((n) => n.props?.accessibilityRole === 'switch' && n.props.onPress);
    await act(async () => toggle.props.onPress());
    await pressByText(tree, 'Blush');
    await settle(2);
    expect(enqueue).not.toHaveBeenCalled();
    expect(wallpaper(tree)).toMatchObject({ bg: '#FDECE3' });
  } finally {
    enqueue.mockRestore();
  }
});

test('my messages show love letters instead of ticks; the setting brings classic ticks back', async () => {
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  const labels = (tree) => tree.root.findAll((n) => typeof n.type === 'string' && ['Seen', 'Delivered', 'Sent'].includes(n.props?.accessibilityLabel)).map((n) => n.props.accessibilityLabel);
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    let tree = await renderScreen();
    expect(labels(tree)).toContain('Seen'); // my messages were read: opened letters
    expect(texts(tree)).not.toContain('✓✓');
    await act(async () => tree.unmount());
    mounted.pop();

    await AsyncStorage.setItem('@flick_settings_v1', JSON.stringify({ letterTicks: false }));
    tree = await renderScreen();
    await settle(2);
    expect(labels(tree)).toEqual([]);
    expect(texts(tree)).toContain('✓✓');
  } finally {
    await AsyncStorage.removeItem('@flick_settings_v1');
  }
});

test('letter icons: closed when sent, sealed with a heart when delivered, opened when seen', async () => {
  const LetterTick = require('../../components/LetterTick').default;
  const roots = {};
  for (const status of ['sent', 'delivered', 'read']) {
    let tree;
    await act(async () => {
      tree = ReactTestRenderer.create(<LetterTick status={status} color="#999" />);
    });
    mounted.push(tree);
    roots[status] = tree.root;
  }
  const draw = (status) => roots[status];
  const hearts = (root) => root.findAll((n) => typeof n.props?.d === 'string' && n.props.d.startsWith('M20.84') && n.props.fill).length;
  expect(hearts(draw('sent'))).toBe(0);
  expect(hearts(draw('delivered'))).toBeGreaterThan(0);
  expect(hearts(draw('read'))).toBeGreaterThan(0);
  expect(draw('read').findAll((n) => n.props?.accessibilityLabel === 'Seen').length).toBeGreaterThan(0);
});

test('every message shows its own time, sent and received, and every message I send its own letter', async () => {
  const { MessageRow } = require('../chat/MessageBubble');
  const { AMBIENT_VIBES } = require('../chat/chatHelpers');
  const mine = (i, status) => ({
    id: `r${i}`, localKey: `r${i}`, sender: 'me', text: `run ${i}`, ts: BASE + i * 60000, time: `9:0${i} AM`, status,
  });
  const theirs = (i, more) => ({ ...mine(i, 'read'), sender: 'them', ...more });
  // two runs, each message a minute after the one before
  const run = [
    mine(1, 'read'), mine(2, 'delivered'), mine(3, 'sent'),
    theirs(4), theirs(5, { text: '📷 Photo', metadata: { type: 'image', media_url: 'https://api.test/uploads/images/a.jpg' } }), theirs(6),
  ];
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  try {
    // Love letters on (an earlier test turns them off, and the setting is cached in memory)
    await AsyncStorage.setItem('@flick_settings_v1', JSON.stringify({ letterTicks: true }));
    let tree;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
          <PreferencesProvider>
            {run.map((item, i) => (
              <MessageRow key={item.id} item={item} prev={run[i - 1]} next={run[i + 1]} vibe={AMBIENT_VIBES[0]} myId={ME} navigation={navigation} />
            ))}
          </PreferencesProvider>
        </SafeAreaProvider>
      );
    });
    mounted.push(tree);
    await settle(2);
    const letters = tree.root
      .findAll((n) => typeof n.type === 'string' && ['Seen', 'Delivered', 'Sent'].includes(n.props?.accessibilityLabel))
      .map((n) => n.props.accessibilityLabel);
    expect([...new Set(letters)]).toEqual(['Seen', 'Delivered', 'Sent']); // a letter on each bubble
    const shown = texts(tree);
    for (const m of run) expect(shown.filter((t) => t === m.time)).toHaveLength(1);
  } finally {
    await AsyncStorage.removeItem('@flick_settings_v1');
  }
});

test('opened from a note: the reply quotes it, and tapping the quote goes nowhere', async () => {
  const { outbox } = require('../../services/outbox');
  const enqueue = jest.spyOn(outbox, 'enqueueMessage').mockResolvedValue(undefined);
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen({ ...route, params: { ...route.params, replyNote: { id: 'n1', text: 'exam tomorrow' } } });
    expect(texts(tree)).toEqual(expect.arrayContaining(['📝 Note', 'exam tomorrow']));
    const input = tree.root.findAll((n) => n.props?.onChangeText && n.props.multiline)[0];
    await act(async () => input.props.onChangeText('good luck!'));
    const send = tree.root.find((n) => n.props?.accessibilityLabel === 'Send message' && n.props.onPress);
    await act(async () => send.props.onPress());
    await settle(2);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      peerId: PEER,
      text: 'good luck!',
      replyTo: { id: 'note_n1', sender: '📝 Note', text: 'exam tomorrow' },
    }));
    mockGetMessages.mockClear();
    const quote = tree.root.findAll((n) => /quot|repl/i.test(n.props?.accessibilityLabel || '') && n.props.onPress).pop();
    await act(async () => quote.props.onPress());
    await settle(2);
    expect(mockGetMessages).not.toHaveBeenCalled(); // no hunting through older messages
  } finally {
    enqueue.mockRestore();
  }
});

test('press and hold the heart → "A warm hug" sends a hug (its own message type) with its animation', async () => {
  const { outbox } = require('../../services/outbox');
  const { loveSignals } = require('../../services/loveSignals');
  loveSignals._reset();
  const enqueue = jest.spyOn(outbox, 'enqueueMessage').mockResolvedValue(undefined);
  const burst = jest.fn();
  const off = loveSignals.subscribe(burst);
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    const heart = tree.root.find((n) => n.props?.accessibilityLabel === 'Send thinking of you to Priya' && n.props.onLongPress);
    await act(async () => heart.props.onLongPress());
    await settle(2);
    expect(texts(tree)).toEqual(expect.arrayContaining(['Send some love 💕', 'A warm hug', 'A little kiss', 'Good morning', 'Good night', 'I’m upset', 'I’m sorry']));
    const hug = tree.root.find((n) => n.props?.accessibilityLabel === 'A warm hug' && n.props.onPress);
    await act(async () => hug.props.onPress());
    await settle(2);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      text: '🤗 Wish I could hold you right now',
      metadata: { type: 'love_signal', signal: 'hug' },
      replyTo: null,
    }));
    expect(burst).toHaveBeenCalledWith(expect.objectContaining({ kind: 'sent', signal: 'hug' }));
  } finally {
    off();
    enqueue.mockRestore();
  }
});

test('a received good night shows its card with "Good night 🌙" to send one back', async () => {
  const saved = ALL[74];
  ALL[74] = serverMsg(74, { sender_id: PEER, receiver_id: ME, content: '🌙 Sleep well, my love', metadata: { type: 'love_signal', signal: 'night' } });
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    expect(texts(tree)).toEqual(expect.arrayContaining(['Sleep well, my love', 'Good night 🌙']));
  } finally {
    ALL[74] = saved;
  }
});

test('a photo sent as a polaroid shows in a white frame with its handwritten caption', async () => {
  const saved = ALL[74];
  ALL[74] = serverMsg(74, {
    sender_id: PEER,
    receiver_id: ME,
    content: 'Our first trip',
    metadata: { type: 'image', media_url: '/uploads/images/trip.jpg', caption: 'Our first trip', style: 'polaroid' },
  });
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    expect(tree.root.findAll((n) => n.props?.accessibilityLabel === 'Open polaroid photo').length).toBeGreaterThan(0);
    expect(texts(tree)).toEqual(expect.arrayContaining(['Our first trip', '💖']));
  } finally {
    ALL[74] = saved;
  }
});

test('while they type, a 1:1 chat says "writing you a letter…" instead of "typing…"', async () => {
  const { chatSocket } = require('../../services/chatSocket');
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  // Love-letter style on (an earlier test switched it off)
  await AsyncStorage.setItem('@flick_settings_v1', JSON.stringify({ letterTicks: true }));
  await localStorageService.saveMessagesLocal(PEER, []);
  chatSocket.addListener.mockClear();
  const tree = await renderScreen();
  await settle(2);
  const listeners = chatSocket.addListener.mock.calls.map(([fn]) => fn);
  await act(async () => {
    listeners.forEach((fn) => fn({ type: 'typing_start', data: { sender_id: PEER, receiver_id: ME } }));
  });
  expect(texts(tree)).toContain('writing you a letter…');
  expect(texts(tree)).not.toContain('typing…');
});

test('a reaction to my message, seen as it arrives, counts as read (so no notification keeps it)', async () => {
  const { AppState } = require('react-native');
  const { chatSocket } = require('../../services/chatSocket');
  const before = AppState.currentState;
  chatSocket.addListener.mockClear();
  await renderScreen();
  const listeners = chatSocket.addListener.mock.calls.map(([fn]) => fn);
  const reaction = async (data, appState = 'active') => {
    AppState.currentState = appState;
    chatSocket.markConversationAsRead.mockClear();
    await act(async () => {
      listeners.forEach((fn) =>
        fn({ type: 'message_reaction', data: { message_id: 's1', group_id: null, sender_id: ME, user_id: PEER, emoji: '❤️', reactions: [], ...data } })
      );
    });
    return chatSocket.markConversationAsRead.mock.calls;
  };
  try {
    expect(await reaction({})).toEqual([[PEER]]);
    expect(await reaction({}, 'background')).toEqual([]); // not on screen
    expect(await reaction({ emoji: null })).toEqual([]); // taken back
    expect(await reaction({ sender_id: PEER, user_id: ME })).toEqual([]); // mine, from Flick Web
    expect(await reaction({ user_id: '+919999999999' })).toEqual([]); // another chat
    expect(await reaction({ group_id: 'grp_1' })).toEqual([]); // the same person, in a group
  } finally {
    AppState.currentState = before;
  }
});

describe('last seen under the name', () => {
  // A few minutes ago: "last seen today at 3:42 PM" (or "yesterday at…" just after midnight)
  const minutesAgo = (n) => new Date(Date.now() - n * 60 * 1000).toISOString();
  const expectLastSeen = (tree, iso) => {
    const line = formatLastSeen(iso);
    expect(line).toMatch(/^last seen (today|yesterday) at /);
    expect(texts(tree)).toContain(line);
  };

  async function openAndSend(frame) {
    const { chatSocket } = require('../../services/chatSocket');
    await localStorageService.saveMessagesLocal(PEER, []);
    chatSocket.addListener.mockClear();
    const tree = await renderScreen();
    await settle(2);
    const listeners = chatSocket.addListener.mock.calls.map(([fn]) => fn);
    await act(async () => {
      listeners.forEach((fn) => fn(frame));
    });
    return tree;
  }

  test('shows "last seen today at …" when they go offline', async () => {
    const seen = minutesAgo(5);
    const tree = await openAndSend({ type: 'presence_update', data: { user_id: PEER, is_online: false, last_seen: seen } });
    expectLastSeen(tree, seen);
  });

  test('still arrives when the server names them by account id (their phone number is in aliases)', async () => {
    const seen = minutesAgo(10);
    const tree = await openAndSend({
      type: 'presence_update',
      data: { user_id: 'user-uuid-priya', aliases: ['user-uuid-priya', PEER], is_online: false, last_seen: seen },
    });
    expectLastSeen(tree, seen);
  });
});

describe('view once and videos', () => {
  // deep: false — a TouchableOpacity is a wrapper around an inner one with the same props; count it once
  const tapTargets = (tree, label) =>
    tree.root.findAll((n) => n.props?.accessibilityLabel === label && typeof n.props.onPress === 'function', { deep: false });
  const tap = async (node) => {
    await act(async () => {
      node.props.onPress();
    });
  };

  async function openWith(index, extra) {
    const saved = ALL[index];
    ALL[index] = serverMsg(index, extra);
    await localStorageService.saveMessagesLocal(PEER, []);
    const { chatSocket } = require('../../services/chatSocket');
    chatSocket.addListener.mockClear();
    const tree = await renderScreen();
    await settle(2);
    const restore = () => {
      ALL[index] = saved;
    };
    return { tree, restore, listeners: chatSocket.addListener.mock.calls.map(([fn]) => fn) };
  }

  test('a view-once photo from them shows no picture, opens one time, then says "Opened" and the server is told', async () => {
    mockMarkViewOnceOpened.mockClear();
    const { tree, restore } = await openWith(74, {
      sender_id: PEER,
      receiver_id: ME,
      content: '📷 Photo',
      metadata: { type: 'image', media_url: '/uploads/images/once_abc.jpg', view_once: true },
    });
    try {
      const pictures = () =>
        tree.root.findAll((n) => n.type === 'Image' && String(n.props?.source?.uri || '').includes('once_abc'));
      expect(pictures().length).toBe(0); // nothing of it in the chat

      await tap(tapTargets(tree, 'View-once photo. Open it one time')[0]);
      // It's open (full screen), and already used up in the chat
      expect(tree.root.findAll((n) => n.props?.testID === 'view-once-photo').length).toBeGreaterThan(0);
      expect(tapTargets(tree, 'View-once photo. Open it one time').length).toBe(0);
      expect(texts(tree)).toContain('Opened');
      expect(mockMarkViewOnceOpened).not.toHaveBeenCalled(); // the file is still needed while it's open

      // Closed: the server deletes the file now
      await tap(tapTargets(tree, 'Close view-once photo')[0]);
      await settle(1);
      expect(mockMarkViewOnceOpened).toHaveBeenCalledWith('s74');
      expect(tree.root.findAll((n) => n.props?.testID === 'view-once-photo').length).toBe(0);
    } finally {
      restore();
    }
  });

  test('my own view-once photo can\'t be opened by me, and turns to "Opened" the moment they open it', async () => {
    const { tree, restore, listeners } = await openWith(73, {
      content: '📷 Photo',
      metadata: { type: 'image', media_url: '/uploads/images/once_mine.jpg', view_once: true },
    });
    try {
      const openedBefore = tapTargets(tree, 'View-once photo, opened').length;
      expect(tapTargets(tree, 'View-once photo you sent').length).toBe(1);
      await tap(tapTargets(tree, 'View-once photo you sent')[0]);
      expect(tree.root.findAll((n) => n.props?.testID === 'view-once-photo').length).toBe(0);

      await act(async () => {
        listeners.forEach((fn) => fn({ type: 'view_once_opened', data: { message_id: 's73', opened_at: new Date().toISOString() } }));
      });
      expect(tapTargets(tree, 'View-once photo you sent').length).toBe(0);
      expect(tapTargets(tree, 'View-once photo, opened').length).toBe(openedBefore + 1);
    } finally {
      restore();
    }
  });

  test('a video shows its length and size, and opens full screen (another app until the player is built in)', async () => {
    const { tree, restore } = await openWith(70, {
      content: '🎥 Video',
      metadata: { type: 'video', media_url: '/uploads/videos/video_1.mp4', duration: 42, size: 5 * 1024 * 1024 },
    });
    try {
      const card = tapTargets(tree, 'Video, 0:42 · 5.0 MB. Play');
      expect(card.length).toBe(1);
      await tap(card[0]);
      expect(texts(tree)).toContain('Videos play inside Flick after the next app update');
      expect(tapTargets(tree, 'Open the video in another app').length).toBe(1);
    } finally {
      restore();
    }
  });
});

test.each(['light', 'dark'])('restores the saved couple wallpaper in %s appearance', async (appearance) => {
  const storage = require('@react-native-async-storage/async-storage');
  const peer = appearance === 'dark' ? '+919800000003' : '+919800000004';
  const key = `@flick_chat_theme_v1:${peer}`;
  const saved = JSON.stringify({ id: 'blush', seen: null });
  await storage.setItem(key, saved);
  await storage.setItem('@flick_settings_v1', JSON.stringify({ appearance }));
  try {
    mockGetMessages.mockResolvedValueOnce([]);
    const tree = await renderScreen({ params: { chat: { id: peer, name: 'Vibe test' } } });
    const { Composer } = require('../chat/Composer');
    expect(tree.root.findByType(Composer).props.theme.dark).toBe(appearance === 'dark');
    expect(wallpaper(tree)).toMatchObject({ bg: '#FDECE3', ink: '#F43F5E', pattern: 'love', dark: false });
    expect(await storage.getItem(key)).toBe(saved);
  } finally {
    await storage.removeItem(key);
    await storage.removeItem('@flick_settings_v1');
  }
});

// ---------------------------------------------------------------------------------------------
// Links, drafts, several photos at once, mute
// ---------------------------------------------------------------------------------------------
const byLabel = (tree, label) =>
  tree.root.findAll((n) => n.props?.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const pressLabel = (tree, label) => act(async () => byLabel(tree, label).props.onPress());
const messageBox = (tree) => tree.root.findAll((n) => n.props?.accessibilityLabel === 'Message' && n.props.onChangeText)[0];

test('a link in a message opens on a tap, and a long press on it still opens the menu', async () => {
  const saved = ALL[74];
  ALL[74] = serverMsg(74, { content: '**Trip** plan https://flick.app/t_1.' });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  try {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    const link = tree.root.findAll((n) => n.props?.accessibilityRole === 'link' && typeof n.props.onPress === 'function')[0];
    expect(link.props.children).toBe('https://flick.app/t_1');
    expect(texts(tree)).toContain('Trip');
    await act(async () => link.props.onPress());
    expect(open).toHaveBeenCalledWith('https://flick.app/t_1');
    await act(async () => link.props.onLongPress());
    await settle(2);
    expect(texts(tree)).toContain('Copy');
  } finally {
    ALL[74] = saved;
    open.mockRestore();
  }
});

test('text typed but not sent is still there when the chat is opened again, until it is sent', async () => {
  const { outbox } = require('../../services/outbox');
  const enqueue = jest.spyOn(outbox, 'enqueueMessage').mockResolvedValue(undefined);
  await localStorageService.saveMessagesLocal(PEER, []);
  let tree = await renderScreen();
  await act(async () => messageBox(tree).props.onChangeText('Naalaiku varen'));
  await act(async () => mounted.pop().unmount());

  // another chat doesn't get it
  tree = await renderScreen({ params: { chat: { id: '+919800000077', name: 'Arun' } } });
  expect(messageBox(tree).props.value).toBe('');
  await act(async () => mounted.pop().unmount());

  tree = await renderScreen();
  expect(messageBox(tree).props.value).toBe('Naalaiku varen');
  await pressLabel(tree, 'Send message');
  expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ text: 'Naalaiku varen' }));
  expect(messageBox(tree).props.value).toBe('');
  await act(async () => mounted.pop().unmount());
  tree = await renderScreen();
  expect(messageBox(tree).props.value).toBe('');
  enqueue.mockRestore();
});

describe('several photos at once', () => {
  const picker = require('react-native-image-picker');
  const { outbox } = require('../../services/outbox');
  const photo = (n) => ({ uri: `file:///p${n}.jpg`, base64: `b${n}`, type: 'image/jpeg', fileSize: 1000 });
  const bigVideo = { uri: 'file:///v.mp4', type: 'video/mp4', fileSize: 200 * 1024 * 1024 };
  let enqueue;
  let pick;
  beforeEach(() => {
    enqueue = jest.spyOn(outbox, 'enqueueMessage').mockResolvedValue(undefined);
    picker.launchImageLibrary.mockImplementation((options, cb) => {
      pick = { options, cb };
    });
  });
  afterEach(() => enqueue.mockRestore());

  const openGallery = async (tree) => {
    await pressLabel(tree, 'Attach');
    await settle(2);
    await pressByText(tree, 'Gallery');
  };
  const caption = (tree) => tree.root.findAll((n) => n.props?.placeholder === 'Add a caption…' && n.props.onChangeText)[0];

  test('each keeps its caption, and they are sent in the chosen order', async () => {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    await openGallery(tree);
    expect(pick.options.selectionLimit).toBe(10);
    await act(async () => pick.cb({ assets: [photo(1), photo(2), bigVideo, photo(3)] }));
    expect(texts(tree)).toEqual(expect.arrayContaining(['Send 3 photos', '1 video was left out: videos can be up to 100 MB']));

    await act(async () => caption(tree).props.onChangeText('first'));
    await pressLabel(tree, 'Show photo 3');
    expect(caption(tree).props.value).toBe('');
    await act(async () => caption(tree).props.onChangeText('third'));

    // one more, and photo 2 out again
    await pressLabel(tree, 'Add more photos');
    expect(pick.options.selectionLimit).toBe(7);
    await act(async () => pick.cb({ assets: [photo(4)] }));
    await pressLabel(tree, 'Show photo 2');
    await pressLabel(tree, 'Remove photo 2');
    expect(texts(tree)).toContain('Send 3 photos');

    await pressLabel(tree, 'Send');
    await settle(2);
    expect(enqueue.mock.calls.map(([m]) => [m.media.base64, m.metadata.caption, m.text])).toEqual([
      ['b1', 'first', 'first'],
      ['b3', 'third', 'third'],
      ['b4', '', '📷 Photo'],
    ]);
  });

  test('one photo works as before: swapping it keeps the caption', async () => {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    await openGallery(tree);
    await act(async () => pick.cb({ assets: [photo(1)] }));
    expect(texts(tree)).toContain('Send photo');
    await act(async () => caption(tree).props.onChangeText('hi'));
    await pressLabel(tree, 'Choose another photo or video');
    expect(pick.options.selectionLimit).toBe(1);
    await act(async () => pick.cb({ assets: [photo(2)] }));
    await pressLabel(tree, 'Send');
    await settle(2);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0][0]).toMatchObject({ text: 'hi', media: { base64: 'b2' }, metadata: { caption: 'hi' } });
  });

  test('only the first one answers the quoted message', async () => {
    await localStorageService.saveMessagesLocal(PEER, []);
    const tree = await renderScreen();
    await longPress(tree, 'message 74');
    await pressByText(tree, 'Reply');
    await openGallery(tree);
    await act(async () => pick.cb({ assets: [photo(1), photo(2)] }));
    await pressLabel(tree, 'Send');
    await settle(2);
    expect(enqueue.mock.calls.map(([m]) => m.replyTo?.id ?? null)).toEqual(['s74', null]);
  });
});

test('the contact sheet mutes the chat, and shows it', async () => {
  mockAlert.mockClear();
  await localStorageService.saveMessagesLocal(PEER, []);
  const tree = await renderScreen();
  const { default: Sheet } = require('../chat/ContactProfileSheet');
  expect(tree.root.findByType(Sheet).props).toMatchObject({ muted: false, muteLabel: 'Off' });
  await act(async () => tree.root.findByType(Sheet).props.onToggleMute());
  await act(async () => mockAlert.mock.calls[0][2].find((b) => b.text === '1 week').onPress());
  expect(mockMuteChat).toHaveBeenCalledWith(PEER, '1w');
  expect(tree.root.findByType(Sheet).props).toMatchObject({ muted: true, muteLabel: 'Always' });
  await act(async () => tree.root.findByType(Sheet).props.onToggleMute());
  expect(mockMuteChat).toHaveBeenLastCalledWith(PEER, 'off');
  expect(tree.root.findByType(Sheet).props.muted).toBe(false);
});

describe('star and pin', () => {
  const { stars } = require('../../services/stars');
  const { chatSocket } = require('../../services/chatSocket');
  const PinnedBar = require('../chat/PinnedBar').default;
  const pinOf = (i, by = PEER, name = 'Priya') => ({ message_id: `s${i}`, message: serverMsg(i), pinned_by: by, pinned_by_name: name });
  const bar = (tree) => tree.root.findByType(PinnedBar).props.pinned;
  const starMarks = (tree) => tree.root.findAll((n) => n.type === 'View' && n.props.accessibilityLabel === 'Starred').length;

  beforeEach(async () => {
    mockPin = null;
    mockAlert.mockClear();
    mockSetPin.mockClear();
    await localStorageService.clearChatLocal(PEER); // only the latest page is loaded when it opens
  });

  test('Star marks the message, for me; a second time removes it', async () => {
    const tree = await renderScreen();
    await longPress(tree, 'message 74');
    await pressByText(tree, 'Star');
    expect(mockStar).toHaveBeenLastCalledWith('s74', true);
    expect(stars.has('s74')).toBe(true);
    expect(starMarks(tree)).toBe(1);
    await longPress(tree, 'message 74');
    await pressByText(tree, 'Remove star');
    expect(mockStar).toHaveBeenLastCalledWith('s74', false);
    expect(starMarks(tree)).toBe(0);
  });

  test('the pinned message shows at the top, follows live changes, and jumps to its message', async () => {
    mockPin = pinOf(10); // far back: older pages are loaded to reach it
    const tree = await renderScreen();
    expect(bar(tree)).toEqual({ id: 's10', text: 'message 10', by: 'Priya' });
    const jump = tree.root.findAll((n) => typeof n.props?.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Pinned message') && n.props.onPress)[0];
    mockGetMessages.mockClear();
    await act(async () => jump.props.onPress());
    await settle(12);
    expect(mockGetMessages.mock.calls.length).toBe(2); // 30 were shown, two more pages reach it

    const frame = (f) => act(async () => chatSocket.addListener.mock.calls.forEach(([fn]) => fn(f)));
    await frame({ type: 'message_edited', data: { message_id: 's10', content: 'moved to 7 pm' } });
    expect(bar(tree).text).toBe('moved to 7 pm');
    await frame({ type: 'message_pinned', data: { peer_id: 'someone-else', pin: null } });
    expect(bar(tree).id).toBe('s10');
    await frame({ type: 'message_pinned', data: { peer_id: PEER, pin: pinOf(74, ME, 'Me') } });
    expect(bar(tree)).toEqual({ id: 's74', text: 'message 74', by: 'You' });
    await frame({ type: 'message_deleted', data: { message_id: 's74' } });
    expect(bar(tree)).toBeNull();
  });

  test('pinning asks before it replaces another pin, and is taken back if it fails', async () => {
    const tree = await renderScreen();
    await longPress(tree, 'message 74');
    await pressByText(tree, 'Pin for everyone');
    expect(mockSetPin).toHaveBeenLastCalledWith(PEER, 's74');
    expect(bar(tree)).toMatchObject({ id: 's74', by: 'You' });

    await longPress(tree, 'message 69');
    await pressByText(tree, 'Pin for everyone');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 350));
    });
    expect(mockSetPin).toHaveBeenCalledTimes(1);
    mockSetPin.mockResolvedValueOnce({ ok: false, error: 'No connection' });
    await act(async () => mockAlert.mock.calls[0][2].find((b) => b.text === 'Replace').onPress());
    expect(mockSetPin).toHaveBeenLastCalledWith(PEER, 's69');
    expect(bar(tree).id).toBe('s74');

    await act(async () => tree.root.findByType(PinnedBar).props.onUnpin());
    await act(async () => mockAlert.mock.calls[1][2].find((b) => b.text === 'Unpin').onPress());
    expect(mockSetPin).toHaveBeenLastCalledWith(PEER, undefined);
    expect(bar(tree)).toBeNull();
  });

  test('opened from the starred list: goes to that message', async () => {
    mockGetMessages.mockClear();
    const tree = await renderScreen({ params: { ...route.params, jumpTo: { id: 's20', at: 1 } } });
    await settle(24);
    expect(mockGetMessages.mock.calls.length).toBe(2); // the latest page, and the one before with s20 in it
    const row = tree.root.findAll((n) => n.props?.item?.id === 's20' && 'highlighted' in n.props)[0];
    if (row) expect(row.props.highlighted).toBe(true);
  });
});

describe('the name of my person', () => {
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  const { couple } = require('../../services/couple');
  const pairedAs = (nickname) =>
    AsyncStorage.setItem(
      '@flick_couple_v1:+919800000001',
      JSON.stringify({ status: 'paired', nickname, partner: { id: PEER, phone_number: PEER, name: 'Priya Sharma' } })
    );
  beforeEach(async () => {
    couple.reset(); // so the saved couple is read again
    await localStorageService.saveMessagesLocal(PEER, []);
  });
  afterEach(async () => {
    await AsyncStorage.removeItem('@flick_couple_v1:+919800000001');
    couple.reset();
  });

  test('is my nickname for them, like in the chat list; they still get their own name in a reply', async () => {
    const { outbox } = require('../../services/outbox');
    const enqueue = jest.spyOn(outbox, 'enqueueMessage').mockResolvedValue(undefined);
    try {
      await pairedAs('Kutty');
      const tree = await renderScreen();
      await settle(2);
      expect(texts(tree)).toContain('Kutty');
      expect(texts(tree)).not.toContain('Priya');

      await longPress(tree, 'message 74');
      await pressByText(tree, 'Reply');
      expect(texts(tree).filter((x) => x === 'Priya')).toEqual([]); // the bar above the keyboard
      const input = tree.root.findAll((n) => n.props?.onChangeText && n.props.multiline)[0];
      await act(async () => input.props.onChangeText('seri da'));
      await act(async () => tree.root.find((n) => n.props?.accessibilityLabel === 'Send message' && n.props.onPress).props.onPress());
      await settle(2);
      // My nickname for them never leaves this phone in a quote; on my screen the quote uses it
      expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ replyTo: expect.objectContaining({ id: 's74', sender: 'Priya' }) }));
      expect(texts(tree)).not.toContain('Priya');
    } finally {
      enqueue.mockRestore();
    }
  });

  test('is their Flick name until I name them', async () => {
    await pairedAs(null);
    const tree = await renderScreen();
    await settle(2);
    expect(texts(tree)).toContain('Priya Sharma');
  });
});
