// Permissions are asked when they're needed, not all at once on start (services/permissions.js).
jest.mock('../dialog', () => ({ appAlert: jest.fn() }));

const { PermissionsAndroid, Platform, Linking } = require('react-native');
const { appAlert } = require('../dialog');
const { requestAppPermissions, askForCamera } = require('../permissions');

const { CAMERA, POST_NOTIFICATIONS } = PermissionsAndroid.PERMISSIONS;
const { GRANTED, DENIED, NEVER_ASK_AGAIN } = PermissionsAndroid.RESULTS;

beforeEach(() => {
  jest.restoreAllMocks();
  appAlert.mockClear();
  Platform.OS = 'android';
  Object.defineProperty(Platform, 'Version', { get: () => 34, configurable: true });
});

test('on app start only notifications are asked for — no camera, microphone or photo library', async () => {
  const request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(GRANTED);
  const requestMultiple = jest.spyOn(PermissionsAndroid, 'requestMultiple');
  expect(await requestAppPermissions()).toEqual({ notifications: true });
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(POST_NOTIFICATIONS);
  expect(requestMultiple).not.toHaveBeenCalled();
});

test('before Android 13 nothing is asked on start (notifications need no permission there)', async () => {
  Object.defineProperty(Platform, 'Version', { get: () => 31, configurable: true });
  const request = jest.spyOn(PermissionsAndroid, 'request');
  expect(await requestAppPermissions()).toEqual({ notifications: true });
  expect(request).not.toHaveBeenCalled();
});

test('the camera opens straight away when it’s already allowed', async () => {
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
  const request = jest.spyOn(PermissionsAndroid, 'request');
  expect(await askForCamera()).toBe(true);
  expect(request).not.toHaveBeenCalled();
});

test('“Take photo” asks for the camera first and opens it when allowed', async () => {
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(GRANTED);
  expect(await askForCamera()).toBe(true);
  expect(PermissionsAndroid.request).toHaveBeenCalledWith(CAMERA, expect.objectContaining({ message: expect.stringContaining('photos') }));
});

test('“Don’t allow” once: the camera stays closed, no extra message', async () => {
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(DENIED);
  expect(await askForCamera()).toBe(false);
  expect(appAlert).not.toHaveBeenCalled();
});

test('camera turned off for good: explains, and “Open settings” opens the phone’s settings', async () => {
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(NEVER_ASK_AGAIN);
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  expect(await askForCamera()).toBe(false);
  expect(appAlert).toHaveBeenCalledWith('Camera is off for Flick', expect.any(String), expect.any(Array));
  const buttons = appAlert.mock.calls[0][2];
  buttons.find((b) => b.text === 'Open settings').onPress();
  expect(openSettings).toHaveBeenCalled();
});
