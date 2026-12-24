// Stickers: the built-in pack and message shape (data/stickers.js), and my own stickers and
// recents kept per account (services/stickers.js).
let mockUserId = 'u_me';
jest.mock('../api', () => ({
  BASE_URL: 'https://flick.test',
  getAuthSession: () => ({ user: mockUserId ? { id: mockUserId } : null }),
  uploadImageApi: jest.fn(),
  uploadStickerVideoApi: jest.fn(),
  MAX_VIDEO_BYTES: 100 * 1024 * 1024,
  MAX_VIDEO_LABEL: '100 MB',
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
  teddiesIn,
  TEDDY_STICKERS,
  builtInSticker,
} = require('../../data/stickers');
const { teddyArt, TEDDY_IDS } = require('../../data/teddyArt');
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

  test('every tag also comes with a teddy, which has its own drawing', () => {
    expect(TEDDY_STICKERS).toHaveLength(BUILT_IN_STICKERS.length);
    STICKER_CATEGORIES.forEach((c) => expect(teddiesIn(c.key).map((s) => s.caption)).toEqual(stickersIn(c.key).map((s) => s.caption)));
    TEDDY_STICKERS.forEach((s) => expect(teddyArt(s.teddy)).toBeTruthy());
    // moods and love messages point at drawings that exist
    const { MOODS } = require('../loveContent');
    const { LOVE_SIGNALS } = require('../../screens/chat/chatHelpers');
    [...MOODS, ...Object.values(LOVE_SIGNALS)].forEach((x) => expect(TEDDY_IDS).toContain(x.teddy));
  });

  test('a teddy sticker still carries its emoji and caption, for apps from before the teddies', () => {
    const meta = stickerMetadata({ id: 'teddy_love_hugs' });
    expect(meta).toMatchObject({ type: 'sticker', sticker_id: 'teddy_love_hugs', teddy: 'love_hugs', emoji: '🤗', caption: 'Hugs' });
    expect(stickerText(meta)).toBe('🤗 Sticker');
    expect(stickerFromMetadata(meta)).toEqual({ id: 'teddy_love_hugs' });
    expect(builtInSticker('teddy_love_hugs').caption).toBe('Hugs');
    expect(stickerMetadata({ id: 'love_hugs' }).teddy).toBeUndefined(); // the emoji one stays an emoji
  });

  test('only our own drawing names are looked up (a message can carry anything)', () => {
    ['constructor', '__proto__', 'nope', '', null, 5, {}].forEach((id) => expect(teddyArt(id)).toBeNull());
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

  // The first bytes of each kind of picture, as the photo picker's base64
  const { Buffer } = require('buffer');
  const b64 =(bytes) => Buffer.from(bytes).toString('base64');
  const GIF = b64([...Buffer.from('GIF89a'), 1, 0, 1, 0, 0x80, 0, 0, 0]);
  const WEBP = b64([...Buffer.from('RIFF'), 0x1a, 0, 0, 0, ...Buffer.from('WEBPVP8X')]);
  const JPEG = b64([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, ...Buffer.from('JFIF'), 0, 1, 1, 0]);
  const PNG = b64([0x89, ...Buffer.from('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0, 0]);

  test('a picture is known by its first bytes, not by what the picker calls it', () => {
    expect(stickers.imageKindOf(GIF)).toBe('gif');
    expect(stickers.imageKindOf(WEBP)).toBe('webp');
    expect(stickers.imageKindOf(JPEG)).toBe('jpg');
    expect(stickers.imageKindOf(PNG)).toBe('png');
    expect(stickers.imageKindOf('AAAA')).toBeNull(); // too short to tell
    expect(stickers.imageKindOf(b64(Buffer.from('not a picture!')))).toBeNull();
    expect(stickers.imageKindOf(undefined)).toBeNull();
  });

  test('a moving GIF or WebP is uploaded as it is, also when the picker calls it a JPEG', async () => {
    api.uploadImageApi.mockResolvedValue({ media_url: 'https://x/uploads/m.gif' });
    expect((await stickers.addStickerFromAsset({ uri: 'file:///m.gif', base64: GIF, type: 'image/gif' })).ok).toBe(true);
    expect(api.uploadImageApi).toHaveBeenLastCalledWith(GIF, 'gif', { fileUri: 'file:///m.gif' });

    // An iPhone reports a WebP as "image/jpg"
    api.uploadImageApi.mockResolvedValue({ media_url: 'https://x/uploads/w.webp' });
    expect((await stickers.addStickerFromAsset({ uri: 'file:///w.jpg', base64: WEBP, type: 'image/jpg' })).ok).toBe(true);
    expect(api.uploadImageApi).toHaveBeenLastCalledWith(WEBP, 'webp', { fileUri: 'file:///w.jpg' });
  });

  test('a GIF or WebP the picker turned into a still picture is refused, saying why', async () => {
    for (const type of ['image/gif', 'image/webp']) {
      const res = await stickers.addStickerFromAsset({ uri: 'file:///big', base64: JPEG, type });
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/512 × 512 px.*stop moving/);
    }
    expect(api.uploadImageApi).not.toHaveBeenCalled();
    expect(stickers.getStickers().mine).toEqual([]);
  });

  test('a still photo shrunk by the picker is still added', async () => {
    api.uploadImageApi.mockResolvedValue({ media_url: 'https://x/uploads/p.jpg' });
    expect((await stickers.addStickerFromAsset({ uri: 'file:///p.jpg', base64: JPEG, type: 'image/jpeg' })).ok).toBe(true);
    expect(api.uploadImageApi).toHaveBeenLastCalledWith(JPEG, 'jpg', { fileUri: 'file:///p.jpg' });
  });

  test('a video from the picker is told apart from a picture', () => {
    expect(stickers.isVideoAsset({ type: 'video/mp4', duration: 4 })).toBe(true);
    expect(stickers.isVideoAsset({ type: 'video/quicktime' })).toBe(true); // iPhone
    expect(stickers.isVideoAsset({ uri: 'file:///c.mp4', duration: 3 })).toBe(true); // no type given
    expect(stickers.isVideoAsset({ type: 'image/gif', base64: GIF })).toBe(false);
    expect(stickers.isVideoAsset({ type: 'image/jpeg', base64: JPEG })).toBe(false);
  });

  const CLIP = { uri: 'file:///cache/funny.mp4', type: 'video/mp4', fileName: 'funny.mp4', fileSize: 3000000, duration: 4 };

  test('a short video becomes a moving sticker: the GIF the server made is kept', async () => {
    api.uploadStickerVideoApi.mockResolvedValue({ ok: true, media_url: 'https://x/uploads/images/sticker_1.gif' });
    const res = await stickers.addStickerFromVideo(CLIP);
    expect(res.ok).toBe(true);
    expect(api.uploadStickerVideoApi).toHaveBeenCalledWith(CLIP);
    expect(stickers.getStickers().mine.map((s) => s.url)).toEqual(['https://x/uploads/images/sticker_1.gif']);
  });

  test('a long or huge video is refused before uploading, saying what to choose', async () => {
    const long = await stickers.addStickerFromVideo({ ...CLIP, duration: 16.2 });
    expect(long.ok).toBe(false);
    expect(long.error).toMatch(/up to 15 seconds.*first 5 seconds/);
    // 15 seconds is still fine: it goes up
    api.uploadStickerVideoApi.mockResolvedValue({ ok: true, media_url: 'https://x/uploads/images/sticker_15.gif' });
    expect((await stickers.addStickerFromVideo({ ...CLIP, duration: 15 })).ok).toBe(true);
    const huge = await stickers.addStickerFromVideo({ ...CLIP, fileSize: 101 * 1024 * 1024 });
    expect(huge.error).toMatch(/100 MB/);
    expect(api.uploadStickerVideoApi).toHaveBeenCalledTimes(1); // only the 15-second one went up
  });

  test('when the server can’t make the sticker, its reason is shown and nothing is added', async () => {
    api.uploadStickerVideoApi.mockResolvedValue({ ok: false, error: 'That video couldn’t be read. Try another clip.' });
    expect(await stickers.addStickerFromVideo(CLIP)).toEqual({ ok: false, error: 'That video couldn’t be read. Try another clip.' });
    expect(stickers.getStickers().mine).toEqual([]);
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
