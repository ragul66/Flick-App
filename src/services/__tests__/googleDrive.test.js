// Google sign-in and the Drive requests behind chat backup (services/googleDrive.js), on Android.
jest.mock('react-native/Libraries/Utilities/Platform', () => ({
  __esModule: true,
  default: { OS: 'android', select: (o) => o.android ?? o.default, Version: 34 },
}));

jest.mock('@dr.pogodin/react-native-fs', () => ({
  CachesDirectoryPath: '/cache',
  stat: jest.fn(async () => ({ size: 2048 })),
  uploadFiles: jest.fn(),
  downloadFile: jest.fn(),
}));

const RNFS = require('@dr.pogodin/react-native-fs');
const { GoogleSignin } = require('@react-native-google-signin/google-signin');
const drive = require('../googleDrive');

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const signedInUser = (scopes = [SCOPE]) => ({
  user: { email: 'priya@example.com', name: 'Priya', photo: null },
  scopes,
});
const jsonResponse = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
});

beforeEach(() => {
  jest.clearAllMocks();
  GoogleSignin.getCurrentUser.mockReturnValue(signedInUser());
  GoogleSignin.getTokens.mockResolvedValue({ accessToken: 'token-1', idToken: null });
  global.fetch = jest.fn();
});

test('only Android gets Drive backup for now', () => {
  expect(drive.driveBackupSupported).toBe(true);
});

test('sign-in asks for the hidden app folder only, and returns the account', async () => {
  GoogleSignin.signIn.mockResolvedValueOnce({ type: 'success', data: signedInUser() });
  await expect(drive.signInToGoogle()).resolves.toEqual({ email: 'priya@example.com', name: 'Priya', photo: null });
  expect(GoogleSignin.configure).toHaveBeenCalledWith({ webClientId: drive.WEB_CLIENT_ID, scopes: [SCOPE] });
});

test('backing out of sign-in is not an error', async () => {
  GoogleSignin.signIn.mockResolvedValueOnce({ type: 'cancelled', data: null });
  await expect(drive.signInToGoogle()).resolves.toBe(null);
});

test('signing in without allowing Drive access asks again, and signs out if still refused', async () => {
  GoogleSignin.signIn.mockResolvedValueOnce({ type: 'success', data: signedInUser(['email']) });
  GoogleSignin.addScopes.mockResolvedValueOnce(null);
  await expect(drive.signInToGoogle()).rejects.toMatchObject({ code: 'no_permission' });
  expect(GoogleSignin.addScopes).toHaveBeenCalledWith({ scopes: [SCOPE] });
  expect(GoogleSignin.signOut).toHaveBeenCalled();
});

test('a build whose signing key isn’t registered gets a clear message', async () => {
  GoogleSignin.signIn.mockRejectedValueOnce(Object.assign(new Error('DEVELOPER_ERROR'), { code: '10' }));
  await expect(drive.signInToGoogle()).rejects.toMatchObject({ code: 'not_set_up' });
});

test('upload: starts a resumable upload into appDataFolder, then streams the file with PUT', async () => {
  fetch.mockResolvedValueOnce(jsonResponse(200, {}, { location: 'https://upload.example/session-1' }));
  RNFS.uploadFiles.mockReturnValueOnce({
    jobId: 1,
    promise: Promise.resolve({ statusCode: 200, body: JSON.stringify({ id: 'f1', name: 'flick-chats.sqlite' }) }),
  });

  const file = await drive.uploadAppFile('/cache/b.sqlite', { name: 'flick-chats.sqlite', appProperties: { kind: 'flick-chats' } });
  expect(file).toEqual({ id: 'f1', name: 'flick-chats.sqlite' });

  const [url, init] = fetch.mock.calls[0];
  expect(url).toMatch(/^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?uploadType=resumable/);
  expect(init.method).toBe('POST');
  expect(init.headers).toEqual(
    expect.objectContaining({ Authorization: 'Bearer token-1', 'X-Upload-Content-Length': '2048' })
  );
  expect(JSON.parse(init.body)).toEqual(
    expect.objectContaining({ name: 'flick-chats.sqlite', parents: ['appDataFolder'], appProperties: { kind: 'flick-chats' } })
  );
  expect(RNFS.uploadFiles).toHaveBeenCalledWith(
    expect.objectContaining({ toUrl: 'https://upload.example/session-1', method: 'PUT', binaryStreamOnly: true })
  );
});

test('an expired token is dropped and the request tried once more', async () => {
  GoogleSignin.getTokens
    .mockResolvedValueOnce({ accessToken: 'old' })
    .mockResolvedValueOnce({ accessToken: 'new' });
  fetch
    .mockResolvedValueOnce(jsonResponse(401, {}))
    .mockResolvedValueOnce(jsonResponse(200, { files: [{ id: 'f1' }] }));

  await expect(drive.listAppFiles()).resolves.toEqual([{ id: 'f1' }]);
  expect(GoogleSignin.clearCachedAccessToken).toHaveBeenCalledWith('old');
  expect(fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer new');
  expect(fetch.mock.calls[0][0]).toContain('spaces=appDataFolder');
});

test('in the background: signs in silently first; no saved Google sign-in means "sign in again"', async () => {
  GoogleSignin.getCurrentUser.mockReturnValue(null);
  GoogleSignin.hasPreviousSignIn.mockReturnValueOnce(true);
  GoogleSignin.signInSilently.mockResolvedValueOnce({ type: 'success', data: signedInUser() });
  fetch.mockResolvedValueOnce(jsonResponse(200, { files: [] }));
  await expect(drive.listAppFiles()).resolves.toEqual([]);
  expect(GoogleSignin.signInSilently).toHaveBeenCalled();

  GoogleSignin.hasPreviousSignIn.mockReturnValueOnce(false);
  await expect(drive.listAppFiles()).rejects.toMatchObject({ code: 'needs_sign_in' });
});

test('a full Drive gets a message that says so', async () => {
  fetch.mockResolvedValueOnce(jsonResponse(403, { error: { message: 'The user’s Drive storage quota has been exceeded.' } }));
  await expect(drive.listAppFiles()).rejects.toMatchObject({ code: 'drive_full', message: expect.stringContaining('Your Google Drive is full') });
});

test('no connection gets a message that says so', async () => {
  fetch.mockRejectedValueOnce(new TypeError('Network request failed'));
  await expect(drive.deleteAppFile('f1')).rejects.toMatchObject({ code: 'network' });
});

test('download sends the token and fails clearly on an error', async () => {
  RNFS.downloadFile.mockReturnValueOnce({ jobId: 1, promise: Promise.resolve({ statusCode: 200, bytesWritten: 10 }) });
  await drive.downloadAppFile('f1', '/cache/r.sqlite');
  expect(RNFS.downloadFile).toHaveBeenCalledWith(
    expect.objectContaining({
      fromUrl: 'https://www.googleapis.com/drive/v3/files/f1?alt=media',
      headers: { Authorization: 'Bearer token-1' },
    })
  );

  RNFS.downloadFile.mockReturnValueOnce({ jobId: 2, promise: Promise.resolve({ statusCode: 404 }) });
  await expect(drive.downloadAppFile('gone', '/cache/r.sqlite')).rejects.toMatchObject({ code: 'drive', status: 404 });
});
