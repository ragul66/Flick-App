// Pictures shared to Flick from other apps (services/shareIntent.js, ShareIntentModule.kt).
const { NativeModules, Platform } = require('react-native');
const { takeSharedImages } = require('../shareIntent');

afterEach(() => {
  delete NativeModules.ShareIntent;
});

test('on Android: the pictures the native side copied, only local files', async () => {
  Platform.OS = 'android';
  NativeModules.ShareIntent = {
    getSharedImages: jest.fn(async () => [
      { uri: 'file:///cache/shared_stickers/a.png', type: 'image/png' },
      { uri: 'content://evil/whatever', type: 'image/png' }, // never handed out by the native side
      null,
    ]),
  };
  expect(await takeSharedImages()).toEqual([{ uri: 'file:///cache/shared_stickers/a.png', type: 'image/png' }]);
});

test('nothing when the native side is missing or fails', async () => {
  Platform.OS = 'android';
  expect(await takeSharedImages()).toEqual([]);
  NativeModules.ShareIntent = { getSharedImages: jest.fn(async () => Promise.reject(new Error('boom'))) };
  expect(await takeSharedImages()).toEqual([]);
});
