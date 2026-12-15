// Lovers' features: "Thinking of you" signals and shared chat themes.
jest.mock('../chatSocket', () => ({ chatSocket: { addListener: jest.fn(() => () => {}) } }));
jest.mock('../api', () => ({ getAuthSession: () => ({ user: { id: '+919800000001' } }), BASE_URL: 'https://api.test' }));

const { Platform, Vibration } = require('react-native');
const { loveSignals } = require('../loveSignals');
const { latestThemeMessage, themeKeyOf } = require('../chatThemes');
const { isIncomingThinkingOfYou } = require('../../components/LoveBurst');
const { chatThemeNotice, vibeBubbleMe, vibeById, AMBIENT_VIBES } = require('../../screens/chat/chatHelpers');

beforeEach(() => {
  loveSignals._reset();
  jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test('a received "Thinking of you" bursts and vibrates softly; a sent one only bursts', () => {
  const seen = [];
  const off = loveSignals.subscribe((e) => seen.push(e.kind));
  expect(loveSignals.burst('received')).toBe(true);
  expect(Vibration.vibrate).toHaveBeenCalledTimes(1);
  if (Platform.OS === 'android') expect(Vibration.vibrate).toHaveBeenCalledWith([0, 35, 110, 55]);

  loveSignals._reset();
  loveSignals.burst('sent');
  expect(Vibration.vibrate).toHaveBeenCalledTimes(1);
  expect(seen).toEqual(['received', 'sent']);
  off();
});

test('several arriving together give one burst, not a storm', () => {
  const fn = jest.fn();
  const off = loveSignals.subscribe(fn);
  loveSignals.burst('received');
  loveSignals.burst('received');
  loveSignals.burst('received');
  expect(fn).toHaveBeenCalledTimes(1);
  off();
});

test('only someone else\'s "Thinking of you" counts as incoming (metadata as object or JSON text)', () => {
  const me = '+919800000001';
  const frame = (sender, metadata) => ({ type: 'chat_message', data: { sender_id: sender, metadata } });
  expect(isIncomingThinkingOfYou(frame('+919800000002', { type: 'thinking_of_you' }), me)).toBe(true);
  expect(isIncomingThinkingOfYou(frame('+919800000002', '{"type":"thinking_of_you"}'), me)).toBe(true);
  expect(isIncomingThinkingOfYou(frame(me, { type: 'thinking_of_you' }), me)).toBe(false);
  expect(isIncomingThinkingOfYou(frame('+919800000002', { type: 'image' }), me)).toBe(false);
  expect(isIncomingThinkingOfYou({ type: 'typing_start', data: {} }, me)).toBe(false);
});

test('the newest theme message wins, identified by its theme key across id changes', () => {
  const list = [
    { id: 'a', ts: 1, metadata: { type: 'chat_theme', vibe_id: 'love', theme_key: 'k1' } },
    { id: 'b', ts: 2, text: 'hi' },
    { id: 'c', ts: 3, metadata: { type: 'chat_theme', vibe_id: 'midnight', theme_key: 'k2' } },
    { id: 'd', ts: 4, metadata: { type: 'image' } },
  ];
  expect(latestThemeMessage(list).metadata.vibe_id).toBe('midnight');
  expect(themeKeyOf(list[2])).toBe('k2');
  expect(themeKeyOf({ id: 'srv1', localKey: 'temp_1', metadata: { type: 'chat_theme' } })).toBe('temp_1');
  expect(latestThemeMessage([{ id: 'x', text: 'no themes' }])).toBeNull();
});

test('couple themes: hearts wallpaper, rose bubbles readable in light and dark mode, clear notices', () => {
  const couple = AMBIENT_VIBES.filter((v) => v.couple).map((v) => v.id);
  expect(couple).toEqual(['love', 'blush', 'midnight']);
  expect(vibeById('love').pattern).toBe('love');
  expect(vibeBubbleMe(vibeById('love'), { dark: false })).toBe('#FFD3E0');
  expect(vibeBubbleMe(vibeById('love'), { dark: true })).toBe('#6E2342');
  expect(vibeBubbleMe(vibeById('coffee'), { dark: false })).toBeNull();
  const msg = (sender) => ({ sender, metadata: { type: 'chat_theme', vibe_id: 'love' } });
  expect(chatThemeNotice(msg('me'))).toBe('You changed the chat theme to In love 💕');
  expect(chatThemeNotice(msg('them'))).toBe('Chat theme changed to In love 💕');
});

/* ---------------- love signals, love reactions, love sound ---------------- */

const { incomingLoveSignal, isLoveReactionToMe, makeParticles } = require('../../components/LoveBurst');
const { loveSignalOf, loveSignalMetadata, LOVE_SIGNAL_ORDER, LOVE_SIGNALS } = require('../../screens/chat/chatHelpers');

test('each love signal round-trips through its message metadata ("Thinking of you" keeps its old type)', () => {
  expect(loveSignalMetadata('thinking')).toEqual({ type: 'thinking_of_you' });
  expect(loveSignalMetadata('hug')).toEqual({ type: 'love_signal', signal: 'hug' });
  for (const id of LOVE_SIGNAL_ORDER) expect(loveSignalOf(loveSignalMetadata(id)).id).toBe(id);
  expect(loveSignalOf({ type: 'love_signal', signal: 'unknown' })).toBeNull();
  expect(loveSignalOf({ type: 'image' })).toBeNull();
  expect(LOVE_SIGNALS.night.motion).toBe('down');
  expect(LOVE_SIGNALS.hug.motion).toBe('hug');
});

test('"I\'m upset" shakes, and its back button answers with a sorry (which answers with a hug)', () => {
  const { loveSignalText } = require('../../screens/chat/chatHelpers');
  expect(LOVE_SIGNAL_ORDER).toEqual(expect.arrayContaining(['angry', 'sorry']));
  expect(loveSignalMetadata('angry')).toEqual({ type: 'love_signal', signal: 'angry' });
  expect(loveSignalText('angry')).toBe('😤 I’m a little upset with you');
  expect(loveSignalText('angry', 'Kutty')).toBe('😤 I’m a little upset with you, Kutty');
  expect(LOVE_SIGNALS.angry.shake).toBe(true);
  expect(LOVE_SIGNALS.angry.backId).toBe('sorry');
  expect(LOVE_SIGNALS[LOVE_SIGNALS.sorry.backId].id).toBe('hug');
  // every "back" target is a real signal
  for (const id of LOVE_SIGNAL_ORDER) expect(LOVE_SIGNALS[LOVE_SIGNALS[id].backId || id]).toBeTruthy();
});

test('a love signal from someone else is spotted in a live frame; my own is not', () => {
  const me = '+919800000001';
  const frame = (sender, metadata) => ({ type: 'chat_message', data: { sender_id: sender, metadata } });
  expect(incomingLoveSignal(frame('+919800000002', { type: 'love_signal', signal: 'kiss' }), me).id).toBe('kiss');
  expect(incomingLoveSignal(frame('+919800000002', '{"type":"love_signal","signal":"night"}'), me).id).toBe('night');
  expect(incomingLoveSignal(frame(me, { type: 'love_signal', signal: 'hug' }), me)).toBeNull();
});

test('hearts float for a love reaction to MY message from someone else, not for other reactions', () => {
  const me = '+919800000001';
  const them = '+919800000002';
  const frame = (emoji, author, reactor) => ({ type: 'message_reaction', data: { message_id: 'm1', emoji, sender_id: author, user_id: reactor } });
  expect(isLoveReactionToMe(frame('❤️', me, them), me)).toBe(true);
  expect(isLoveReactionToMe(frame('😘', me, them), me)).toBe(true);
  expect(isLoveReactionToMe(frame('👍', me, them), me)).toBe(false); // not a love emoji
  expect(isLoveReactionToMe(frame('❤️', them, me), me)).toBe(false); // I reacted to theirs
  expect(isLoveReactionToMe(frame('❤️', them, '+919800000003'), me)).toBe(false); // group: not my message
  expect(isLoveReactionToMe(frame(null, me, them), me)).toBe(false); // reaction removed
});

test('animations: hearts rise, good-night stars fall from the top, a hug bursts out from the middle', () => {
  const up = makeParticles('up', ['❤️'], 400, 800);
  const down = makeParticles('down', ['⭐'], 400, 800);
  const hug = makeParticles('hug', ['💛'], 400, 800);
  expect(up.every((p) => p.y0 > 800 && p.dy < 0)).toBe(true);
  expect(down.every((p) => p.y0 < 0 && p.dy > 0)).toBe(true);
  expect(hug.every((p) => p.x0 === 184 && p.y0 === 384)).toBe(true);
  expect(new Set(hug.map((p) => Math.sign(p.dx))).size).toBeGreaterThan(1); // in every direction
});

describe('love sound', () => {
  const { loveSoundSamples, wavBytes, toBase64 } = require('../loveSound');
  const { Buffer } = require('buffer');

  test('is a short, soft, valid WAV (no clipping, no click at the end)', () => {
    const samples = loveSoundSamples();
    expect(samples.length).toBeGreaterThan(15000);
    const peak = Math.max(...Array.from(samples, Math.abs));
    expect(peak).toBeLessThan(0.9);
    expect(peak).toBeGreaterThan(0.2);
    expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.001);
    const wav = wavBytes(samples);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect(wav.length).toBe(44 + samples.length * 2);
    expect(Buffer.from(toBase64(wav), 'base64').equals(Buffer.from(wav))).toBe(true);
  });

  test('plays only on Android, in the app, with sounds on, and never over a voice note or call', () => {
    jest.isolateModules(() => {
      const RN = require('react-native');
      RN.NativeModules.AudioModule = { playAudio: jest.fn(() => Promise.resolve()) };
      const prefs = { sound: true, loveSounds: true };
      jest.doMock('../../theme/ThemeProvider', () => ({ getPreferences: () => prefs }));
      const busy = { value: false };
      jest.doMock('../audioService', () => ({ audioService: { isBusy: () => busy.value } }));
      const call = { value: false };
      // The file-level fake connection is the one loveSound gets: give it a call state
      require('../chatSocket').chatSocket.inCall = () => call.value;
      const osDesc = Object.getOwnPropertyDescriptor(RN.Platform, 'OS');
      let os = 'android';
      Object.defineProperty(RN.Platform, 'OS', { get: () => os, configurable: true });
      const state = RN.AppState.currentState;
      try {
        RN.AppState.currentState = 'active';
        const { canPlayLoveSound, playLoveSound } = require('../loveSound');
        expect(canPlayLoveSound()).toBe(true);
        expect(playLoveSound()).toBe(true);
        expect(RN.NativeModules.AudioModule.playAudio).toHaveBeenCalledWith(expect.stringMatching(/^data:audio\/wav;base64,UklGR/));
        busy.value = true;
        expect(canPlayLoveSound()).toBe(false);
        busy.value = false;
        call.value = true;
        expect(canPlayLoveSound()).toBe(false);
        call.value = false;
        prefs.loveSounds = false;
        expect(canPlayLoveSound()).toBe(false);
        prefs.loveSounds = true;
        os = 'ios';
        expect(canPlayLoveSound()).toBe(false);
      } finally {
        if (osDesc) Object.defineProperty(RN.Platform, 'OS', osDesc);
        RN.AppState.currentState = state;
        delete RN.NativeModules.AudioModule;
      }
    });
  });
});
