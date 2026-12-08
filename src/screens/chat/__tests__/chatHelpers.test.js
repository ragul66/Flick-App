import { findQuotedMessage } from '../chatHelpers';

const list = [
  { id: 'srv-1', text: 'hello', sender: 'them' },
  { id: 'srv-2', text: '**intha** photova', sender: 'me', localKey: 'temp_1' }, // my message, sent from here
  { id: 'srv-3', text: 'ok', sender: 'them', clientMsgId: 'temp_9' }, // their message, from the server
  { id: 'srv-4', text: 'ok', sender: 'me' },
];

test('finds a quote by server id, temporary id (sender side or server copy), or unique text', () => {
  expect(findQuotedMessage(list, 'srv-1')).toBe(0);
  expect(findQuotedMessage(list, { id: 'temp_1' })).toBe(1);
  expect(findQuotedMessage(list, { id: 'temp_9' })).toBe(2);
  expect(findQuotedMessage(list, { id: 'unknown', text: 'intha photova' })).toBe(1);
});

test('text is only used when exactly one message has it', () => {
  expect(findQuotedMessage(list, { id: 'unknown', text: 'ok' })).toBe(-1);
  expect(findQuotedMessage(list, { text: 'nothing like it' })).toBe(-1);
  expect(findQuotedMessage(list, null)).toBe(-1);
});

describe('videos and view once', () => {
  const { canForward, isVideoAsset } = require('../chatHelpers');
  const sent = (metadata, text = '🎥 Video') => ({ id: 's9', text, sender: 'me', status: 'sent', metadata });

  test('a picked item is a video by its type, or by its file name when the picker gives no type', () => {
    expect(isVideoAsset({ type: 'video/mp4', uri: 'file:///a' })).toBe(true);
    expect(isVideoAsset({ type: 'video/quicktime', uri: 'file:///a' })).toBe(true);
    expect(isVideoAsset({ uri: 'file:///cache/clip.MOV' })).toBe(true);
    expect(isVideoAsset({ type: 'image/jpeg', uri: 'file:///cache/p.jpg', base64: 'AA' })).toBe(false);
    expect(isVideoAsset(null)).toBe(false);
  });

  test('videos on the server can be forwarded; view-once photos and videos never', () => {
    expect(canForward(sent({ type: 'video', media_url: 'https://api.test/uploads/videos/video_1.mp4' }))).toBe(true);
    expect(canForward(sent({ type: 'video', media_url: 'file:///cache/clip.mp4' }))).toBe(false); // still uploading
    expect(canForward(sent({ type: 'video', media_url: 'https://x/uploads/videos/once_1.mp4', view_once: true }))).toBe(false);
    expect(canForward(sent({ type: 'image', media_url: 'https://x/uploads/images/once_2.jpg', view_once: true }, '📷 Photo'))).toBe(false);
  });
});
