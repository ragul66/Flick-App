// Stickers: the built-in pack and message shape (data/stickers.js), and my own stickers and
// recents kept per account (services/stickers.js).
let mockUserId = 'u_me';
jest.mock('../api', () => ({
  BASE_URL: 'https://flick.test',
  getAuthSession: () => ({ user: mockUserId ? { id: mockUserId } : null }),
  uploadImageApi: jest.fn(),
}));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const api = require('../api');
const stickers = require('../stickers');
const {
  BUILT_IN_STICKERS,
  STICKER_CATEGORIES,
  stickerFromMetadata,
  stickerMetadata,
  stickerText,
  stickersIn,
} = require('../../data/stickers');
const { formatServerMessage, canForward, isPlainTextMessage } = require('../../screens/chat/chatHelpers');

beforeEach(async () => {
  mockUserId = 'u_me';
  stickers.__resetStickersForTests();
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

describe('the built-in pack', () => {
  test('every category has stickers, ids are unique, Reactions first', () => {
    STICKER_CATEGORIES.forEach((c) => expect(stickersIn(c.key).length).toBeGreaterThanOrEqual(12));
    expect(stickersIn('react').length).toBeGreaterThanOrEqual(16);
    const ids = BUILT_IN_STICKERS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(100);
    expect(STICKER_CATEGORIES.map((c) => c.key)).toEqual(['react', 'love', 'funny', 'criminal', 'mood', 'cute', 'hello', 'party']);
    // every sticker belongs to a listed category, and captions fit the pill
    const keys = new Set(STICKER_CATEGORIES.map((c) => c.key));
    BUILT_IN_STICKERS.forEach((s) => {
      expect(keys.has(s.category)).toBe(true);
      expect(s.caption.length).toBeLessThanOrEqual(18);
    });
  });

  test('stickers sent before this update still resolve (ids are stable)', () => {
    ['love_love_you', 'funny_lol', 'criminal_busted', 'mood_sleepy', 'hello_gm', 'party_bday'].forEach((id) =>
      expect(stickerMetadata({ id })).not.toBeNull()
    );
  });

  test('a built-in sticker carries everything needed to draw it', () => {
    const meta = stickerMetadata({ id: 'love_love_you' });
    expect(meta).toEqual({
      type: 'sticker',
      sticker_id: 'love_love_you',
      pack: 'flick',
      emoji: '🥰',
      caption: 'Love you',
      color: '#E11D48',
      ink: '#FFFFFF',
    });
    expect(stickerText(meta)).toBe('🥰 Sticker');
    expect(stickerMetadata({ id: 'criminal_busted' }).tape).toBe(true);
    expect(stickerMetadata({ id: 'nope' })).toBeNull();
  });

  test('a picture sticker is just its URL', () => {
    const meta = stickerMetadata({ id: 'c_1', url: 'https://x/uploads/s.png' });
    expect(meta).toEqual({ type: 'sticker', sticker_id: 'c_1', media_url: 'https://x/uploads/s.png' });
    expect(stickerText(meta)).toBe('✨ Sticker');
    expect(stickerFromMetadata(meta)).toEqual({ id: 'c_1', url: 'https://x/uploads/s.png' });
  });

  test('a sticker from the server stays a sticker: not a photo, not text, not forwardable', () => {
    const m = formatServerMessage(
      {
        id: 7,
        sender_id: 'u_them',
        content: '✨ Sticker',
        metadata: JSON.stringify({ type: 'sticker', sticker_id: 'c_1', media_url: '/uploads/images/s.png' }),
        timestamp: '2026-12-02T10:00:00Z',
        status: 'DELIVERED',
      },
      { currentUserId: 'u_me' }
    );
    expect(m.metadata.type).toBe('sticker');
    expect(m.metadata.media_url).toMatch(/^https?:\/\/.*\/uploads\/images\/s\.png$/);
    expect(isPlainTextMessage(m)).toBe(false); // no "Edit" / "Share text"
    expect(canForward(m)).toBe(false);
  });
});

describe('my stickers', () => {
  test('adding a picture uploads it once and keeps its URL, saved between launches', async () => {
    api.uploadImageApi.mockResolvedValue({ media_url: 'https://x/uploads/a.png' });
    const res = await stickers.addStickerFromAsset({ uri: 'file:///a.png', base64: 'AAAA', type: 'image/png' });
    expect(res.ok).toBe(true);
    expect(api.uploadImageApi).toHaveBeenCalledWith('AAAA', 'png', { fileUri: 'file:///a.png' });
    expect(stickers.getStickers().mine.map((s) => s.url)).toEqual(['https://x/uploads/a.png']);

    stickers.__resetStickersForTests(); // app restarted
    await stickers.loadStickers();
    expect(stickers.getStickers().mine.map((s) => s.url)).toEqual(['https://x/uploads/a.png']);
  });

  test('a failed upload adds nothing and says why', async () => {
    api.uploadImageApi.mockResolvedValue(null);
    const res = await stickers.addStickerFromAsset({ uri: 'file:///a.png', type: 'image/png' });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/connection/);
    expect(stickers.getStickers().mine).toEqual([]);
  });

  test('saving a sticker from a chat twice keeps one copy; removing takes it out of recents too', async () => {
    const first = await stickers.saveStickerFromChat({ id: 'x', url: 'https://x/uploads/b.webp' });
    expect(first.ok).toBe(true);
    expect(await stickers.saveStickerFromChat({ id: 'y', url: 'https://x/uploads/b.webp' })).toEqual({
      ok: true,
      existed: true,
      sticker: first.sticker,
    });
    expect(stickers.isInMyStickers('https://x/uploads/b.webp')).toBe(true);

    await stickers.noteRecentSticker(first.sticker);
    await stickers.removeMySticker(first.sticker.id);
    expect(stickers.getStickers()).toEqual({ mine: [], recent: [] });
  });

  test('recents: newest first, no duplicates, at most 16', async () => {
    for (let i = 0; i < 20; i++) await stickers.noteRecentSticker({ id: BUILT_IN_STICKERS[i].id });
    await stickers.noteRecentSticker({ id: BUILT_IN_STICKERS[5].id });
    const recent = stickers.getStickers().recent.map((s) => s.id);
    expect(recent).toHaveLength(stickers.MAX_RECENT_STICKERS);
    expect(recent[0]).toBe(BUILT_IN_STICKERS[5].id);
    expect(new Set(recent).size).toBe(recent.length);
  });

  test('each account on the phone has its own stickers', async () => {
    await stickers.saveStickerFromChat({ url: 'https://x/uploads/mine.png' });
    mockUserId = 'u_other';
    await stickers.loadStickers();
    expect(stickers.getStickers().mine).toEqual([]);
    mockUserId = 'u_me';
    await stickers.loadStickers();
    expect(stickers.getStickers().mine).toHaveLength(1);
  });
});
