// Chat backup to Google Drive (services/backup.js): a real SQLite chat history (Node's SQLite),
// real backup files on disk, and a pretend Drive that keeps uploaded files in a temp folder.
const fs = require('fs');
const os = require('os');
const path = require('path');

const mockTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flick-backup-test-'));

jest.mock('@dr.pogodin/react-native-fs', () => {
  const nodeFs = require('fs');
  return {
    CachesDirectoryPath: mockTmp,
    DocumentDirectoryPath: mockTmp,
    stat: jest.fn(async (p) => ({ size: nodeFs.statSync(p).size })),
    unlink: jest.fn(async (p) => nodeFs.rmSync(p, { force: true })),
    exists: jest.fn(async (p) => nodeFs.existsSync(p)),
  };
});

// The pretend Drive: files[] like Drive's list (newest first), file bytes in mockTmp/drive-<id>
const mockDrive = { files: [], nextId: 1, failUpload: null, failDelete: false, uploads: 0 };
jest.mock('../googleDrive', () => {
  const nodeFs = require('fs');
  const { DriveError } = jest.requireActual('../googleDrive');
  const bytesOf = (id) => `${mockTmp}/drive-${id}`;
  return {
    DriveError,
    driveBackupSupported: true,
    signInToGoogle: jest.fn(async () => ({ email: 'priya@example.com', name: 'Priya', photo: null })),
    signOutOfGoogle: jest.fn(async () => {}),
    listAppFiles: jest.fn(async () => mockDrive.files.map((f) => ({ ...f }))),
    uploadAppFile: jest.fn(async (localPath, { name, appProperties, onProgress }) => {
      if (mockDrive.failUpload) throw mockDrive.failUpload;
      onProgress?.(0.5);
      onProgress?.(1);
      mockDrive.uploads += 1;
      const id = `file${mockDrive.nextId++}`;
      nodeFs.copyFileSync(localPath, bytesOf(id));
      const file = {
        id,
        name,
        size: String(nodeFs.statSync(localPath).size),
        modifiedTime: new Date(Date.now() + mockDrive.uploads).toISOString(),
        appProperties,
      };
      mockDrive.files.unshift(file);
      return file;
    }),
    downloadAppFile: jest.fn(async (id, toPath) => nodeFs.copyFileSync(bytesOf(id), toPath)),
    deleteAppFile: jest.fn(async (id) => {
      if (mockDrive.failDelete) throw new Error('delete failed');
      mockDrive.files = mockDrive.files.filter((f) => f.id !== id);
    }),
  };
});

// Fetching the whole history from the server before a backup (tested in historyFill.test.js)
const mockFill = { fail: null };
jest.mock('../historyFill', () => ({
  fillAllChats: jest.fn(async ({ onProgress } = {}) => {
    if (mockFill.fail) throw mockFill.fail;
    onProgress?.(1);
    return { chats: 1, added: 0, failed: 0 };
  }),
}));

// Flick's own alert notifications (shown = true unless a test says notifications are off)
jest.mock('../notificationTray', () => ({
  showAppAlert: jest.fn(async () => true),
  clearNotificationKeys: jest.fn(async () => 0),
}));

const { localStorageService } = require('../localStorage');
const notificationTray = require('../notificationTray');
const { memorySqliteDriver } = require('../../test-utils/memorySqlite');
const googleDrive = require('../googleDrive');
const backup = require('../backup');

const ME = 'user-me';
const msg = (id, ts, text = `message ${id}`) => ({ id, ts, text, sender: 'me' });

async function freshPhone() {
  localStorageService._useMessageDriver(memorySqliteDriver());
  await backup.resetBackupOnSignOut(); // no Google account, default settings
}

beforeEach(async () => {
  mockDrive.files = [];
  mockDrive.failUpload = null;
  mockDrive.failDelete = false;
  jest.clearAllMocks();
  await freshPhone();
});

afterAll(() => fs.rmSync(mockTmp, { recursive: true, force: true }));

test('a backup is due weekly once signed in, never while off, and waits after a failure', () => {
  const now = Date.UTC(2026, 10, 30, 12);
  const day = 24 * 60 * 60 * 1000;
  const on = { ...backup.DEFAULT_BACKUP_STATE, account: { email: 'a@b.c' }, flickAccount: ME };

  expect(backup.isBackupDue(backup.DEFAULT_BACKUP_STATE, now)).toBe(false); // not signed in to Google
  expect(backup.isBackupDue(on, now)).toBe(true); // never backed up
  expect(backup.isBackupDue({ ...on, lastBackupAt: now - 3 * day }, now)).toBe(false);
  expect(backup.isBackupDue({ ...on, lastBackupAt: now - 7 * day }, now)).toBe(true);
  // a few minutes short of a week still counts, so the weekly time doesn't drift
  expect(backup.isBackupDue({ ...on, lastBackupAt: now - 7 * day + 10 * 60 * 1000 }, now)).toBe(true);
  expect(backup.isBackupDue({ ...on, frequency: 'daily', lastBackupAt: now - day }, now)).toBe(true);
  expect(backup.isBackupDue({ ...on, frequency: 'monthly', lastBackupAt: now - 8 * day }, now)).toBe(false);
  expect(backup.isBackupDue({ ...on, frequency: 'off' }, now)).toBe(false);
  // failed an hour ago: not again yet; failed 7 hours ago: try again
  const failed = { ...on, lastError: { code: 'network' } };
  expect(backup.isBackupDue({ ...failed, lastAttemptAt: now - 60 * 60 * 1000 }, now)).toBe(false);
  expect(backup.isBackupDue({ ...failed, lastAttemptAt: now - 7 * 60 * 60 * 1000 }, now)).toBe(true);
  // an old backup waiting to be restored blocks automatic backups
  expect(backup.isBackupDue({ ...on, pendingRestore: 'file1' }, now)).toBe(false);
});

test('signing in with nothing in Drive, then backing up, uploads every message labelled with my account', async () => {
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1), msg('b', 2)]);
  await localStorageService.saveMessagesLocal('9800000002', [msg('c', 3)]);

  const res = await backup.connectGoogleAccount(ME);
  expect(res).toEqual({ account: expect.objectContaining({ email: 'priya@example.com' }), backup: null });
  expect((await backup.getBackupState()).pendingRestore).toBe(null);

  const state = await backup.backUpNow();
  expect(state).toEqual(
    expect.objectContaining({ lastMessages: 3, lastError: null, lastSize: expect.any(Number) })
  );
  expect(state.lastBackupAt).toEqual(expect.any(Number));
  expect(mockDrive.files).toHaveLength(1);
  expect(mockDrive.files[0].appProperties).toEqual(
    expect.objectContaining({ kind: 'flick-chats', flickAccount: ME, messages: '3', format: '1' })
  );
  // the temporary copy on the phone is removed afterwards
  expect(fs.readdirSync(mockTmp).filter((f) => f.startsWith('flick-backup-'))).toEqual([]);
});

test('a new backup replaces the old one only after it has uploaded', async () => {
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1)]);
  await backup.connectGoogleAccount(ME);
  await backup.backUpNow();
  const first = mockDrive.files[0].id;

  // Upload fails: the old backup is still there, and the failure is remembered
  mockDrive.failUpload = new googleDrive.DriveError('network', 'Couldn’t reach Google Drive.');
  await expect(backup.backUpNow()).rejects.toThrow('Couldn’t reach Google Drive.');
  expect(mockDrive.files.map((f) => f.id)).toEqual([first]);
  expect((await backup.getBackupState()).lastError).toEqual(expect.objectContaining({ code: 'network' }));

  // Next one works: only the new backup is left
  mockDrive.failUpload = null;
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1), msg('b', 2)]);
  await backup.backUpNow();
  expect(mockDrive.files).toHaveLength(1);
  expect(mockDrive.files[0].id).not.toBe(first);
  expect(mockDrive.files[0].appProperties.messages).toBe('2');
  expect((await backup.getBackupState()).lastError).toBe(null);
});

test('backups of another Flick account in the same Google Drive are never touched', async () => {
  mockDrive.files = [
    { id: 'theirs', name: 'flick-chats.sqlite', size: '10', modifiedTime: new Date().toISOString(), appProperties: { kind: 'flick-chats', flickAccount: 'someone-else', messages: '50' } },
  ];
  const res = await backup.connectGoogleAccount(ME);
  expect(res.backup).toBe(null); // theirs isn't offered to me
  await backup.backUpNow();
  expect(mockDrive.files.map((f) => f.id)).toContain('theirs');

  // …and can't be restored into my account
  await expect(
    backup.restoreBackup({ id: 'theirs', flickAccount: 'someone-else', messages: 50 })
  ).rejects.toThrow('different Flick account');
});

test('on a new phone: the old backup waits to be restored, and restoring adds the missing messages', async () => {
  // Old phone backs up 3 messages
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1), msg('b', 2), msg('c', 3, 'old text')]);
  await backup.connectGoogleAccount(ME);
  await backup.backUpNow();

  // New phone: only the newest message (synced from the server, with an edit), then sign in to Google
  await freshPhone();
  googleDrive.uploadAppFile.mockClear(); // count only the new phone's uploads
  await localStorageService.saveMessagesLocal('9800000001', [msg('c', 3, 'edited text'), msg('d', 4)]);
  const res = await backup.connectGoogleAccount(ME);
  expect(res.backup).toEqual(expect.objectContaining({ messages: 3, flickAccount: ME }));
  const waiting = await backup.getBackupState();
  expect(waiting.pendingRestore).toBe(res.backup.id);
  expect(waiting.lastBackupAt).toEqual(expect.any(Number)); // "Last backup" shows the one in Drive

  // Automatic backups don't replace it while it waits
  expect(await backup.runBackupIfDue()).toBe(false);
  expect(googleDrive.uploadAppFile).not.toHaveBeenCalled();

  const result = await backup.restoreBackup(res.backup);
  expect(result).toEqual({ added: 2, inBackup: 3 });
  const chat = await localStorageService.getMessagesLocal('9800000001');
  expect(chat.map((m) => m.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  expect(chat.find((m) => m.id === 'c').text).toBe('edited text'); // the phone's newer copy is kept
  expect((await backup.getBackupState()).pendingRestore).toBe(null);
});

test('skipping the restore lets automatic backups replace the old backup', async () => {
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1)]);
  await backup.connectGoogleAccount(ME);
  await backup.backUpNow();
  await freshPhone();
  await backup.connectGoogleAccount(ME);
  expect((await backup.getBackupState()).pendingRestore).not.toBe(null);

  await backup.skipRestore();
  // due once the week has passed since the backup in Drive
  const state = await backup.getBackupState();
  expect(backup.isBackupDue(state, state.lastBackupAt + 8 * 24 * 60 * 60 * 1000)).toBe(true);
});

test('only one backup runs at a time', async () => {
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1)]);
  await backup.connectGoogleAccount(ME);
  const [one, two] = await Promise.all([backup.backUpNow(), backup.backUpNow()]);
  expect(one).toBe(two);
  expect(googleDrive.uploadAppFile).toHaveBeenCalledTimes(1);
});

test('progress is reported while backing up, and cleared afterwards', async () => {
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1)]);
  await backup.connectGoogleAccount(ME);
  const seen = [];
  const unsubscribe = backup.subscribeBackup(({ activity }) => seen.push(activity));
  await backup.backUpNow();
  unsubscribe();
  expect(seen).toEqual(
    expect.arrayContaining([
      { kind: 'backup', step: 'history', progress: 0 },
      { kind: 'backup', step: 'history', progress: 1 },
      { kind: 'backup', step: 'upload', progress: 0.5 },
      null,
    ])
  );
  expect(backup.currentBackupActivity()).toBe(null);
});

test('turning automatic backups off stops them; signing out of Flick forgets the Google account', async () => {
  await backup.connectGoogleAccount(ME);
  await backup.setBackupFrequency('off');
  expect(await backup.runBackupIfDue()).toBe(false);
  expect(googleDrive.uploadAppFile).not.toHaveBeenCalled();

  await backup.setBackupFrequency('weekly');
  await backup.resetBackupOnSignOut();
  expect(googleDrive.signOutOfGoogle).toHaveBeenCalled();
  expect(await backup.getBackupState()).toEqual(backup.DEFAULT_BACKUP_STATE);
  expect(await backup.runBackupIfDue()).toBe(false);
});

test('a background run backs up when due and always tells Android it has finished', async () => {
  const BackgroundFetch = require('react-native-background-fetch').default;
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1)]);
  await backup.connectGoogleAccount(ME);

  await backup.headlessBackupTask({ taskId: 'flick', timeout: false });
  expect(googleDrive.uploadAppFile).toHaveBeenCalledTimes(1);
  expect(BackgroundFetch.finish).toHaveBeenCalledWith('flick');

  // Out of time: just finish
  await backup.headlessBackupTask({ taskId: 'flick', timeout: true });
  expect(googleDrive.uploadAppFile).toHaveBeenCalledTimes(1);
  expect(BackgroundFetch.finish).toHaveBeenCalledTimes(2);
});

/* ---------------------- telling the person when backups stop ---------------------- */

test('which failures count as a problem the person needs to hear about', () => {
  const now = Date.UTC(2026, 10, 30, 12);
  const day = 24 * 60 * 60 * 1000;
  const on = { ...backup.DEFAULT_BACKUP_STATE, account: { email: 'a@b.c' }, flickAccount: ME, connectedAt: now - 60 * day };
  const err = (code) => ({ code, message: 'x', at: now });

  expect(backup.backupProblem(on, now)).toBe(null); // nothing wrong
  expect(backup.backupProblem({ ...backup.DEFAULT_BACKUP_STATE, lastError: err('needs_sign_in') }, now)).toBe(null); // backups not on
  // Needs the person straight away
  expect(backup.backupProblem({ ...on, lastBackupAt: now - day, lastError: err('needs_sign_in') }, now)).toMatchObject({ code: 'sign_in' });
  expect(backup.backupProblem({ ...on, lastBackupAt: now - day, lastError: err('no_permission') }, now)).toMatchObject({ code: 'sign_in' });
  expect(backup.backupProblem({ ...on, lastBackupAt: now - day, lastError: err('drive_full') }, now)).toMatchObject({ code: 'drive_full' });
  // Other failures (no internet…) only once backups have failed for twice the interval
  expect(backup.backupProblem({ ...on, lastBackupAt: now - 10 * day, lastError: err('network') }, now)).toBe(null);
  expect(backup.backupProblem({ ...on, lastBackupAt: now - 14 * day, lastError: err('network') }, now)).toMatchObject({
    code: 'failing',
    message: expect.stringContaining('14 days'),
  });
  expect(backup.backupProblem({ ...on, frequency: 'daily', lastBackupAt: now - 2 * day, lastError: err('drive') }, now)).toMatchObject({ code: 'failing' });
  // Old but not failing (last attempt worked, or never tried yet): not a problem
  expect(backup.backupProblem({ ...on, lastBackupAt: now - 30 * day }, now)).toBe(null);
  // Turned off, or waiting for a restore: not a problem
  expect(backup.backupProblem({ ...on, frequency: 'off', lastBackupAt: now - 30 * day, lastError: err('network') }, now)).toBe(null);
  expect(backup.backupProblem({ ...on, pendingRestore: 'f1', lastBackupAt: now - 30 * day, lastError: err('network') }, now)).toBe(null);
});

test('an automatic backup that needs a new Google sign-in notifies once, and a working backup clears it', async () => {
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1)]);
  await backup.connectGoogleAccount(ME);
  notificationTray.clearNotificationKeys.mockClear();

  mockDrive.failUpload = new googleDrive.DriveError('needs_sign_in', 'Sign in to Google again.');
  expect(await backup.runBackupIfDue()).toBe(false);
  expect(notificationTray.showAppAlert).toHaveBeenCalledTimes(1);
  expect(notificationTray.showAppAlert).toHaveBeenCalledWith({
    tag: 'flick_backup_problem',
    title: 'Chat backup paused',
    body: 'Sign in to Google again to keep backing up your chats.',
    url: 'flick://chat-backup',
  });
  expect((await backup.getBackupState()).notifiedProblem).toBe('sign_in');

  // Still broken later: no second notification for the same problem
  expect(await backup.notifyBackupProblem()).toBe(false);
  expect(notificationTray.showAppAlert).toHaveBeenCalledTimes(1);

  // Fixed (signed in again, backed up): the notification goes and the problem is forgotten
  mockDrive.failUpload = null;
  await backup.backUpNow();
  expect(notificationTray.clearNotificationKeys).toHaveBeenCalledWith(['flick_backup_problem']);
  const state = await backup.getBackupState();
  expect(state.notifiedProblem).toBe(null);
  expect(backup.backupProblem(state)).toBe(null);
});

test('a one-off failure (no internet) doesn’t notify', async () => {
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1)]);
  await backup.connectGoogleAccount(ME);
  mockDrive.failUpload = new googleDrive.DriveError('network', 'Couldn’t reach Google Drive.');
  expect(await backup.runBackupIfDue()).toBe(false);
  expect(notificationTray.showAppAlert).not.toHaveBeenCalled();
});

test('with Flick’s notifications turned off, it tries to tell them again next time', async () => {
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1)]);
  await backup.connectGoogleAccount(ME);
  notificationTray.showAppAlert.mockResolvedValueOnce(false); // not shown
  mockDrive.failUpload = new googleDrive.DriveError('drive_full', 'Your Google Drive is full.');
  await backup.runBackupIfDue();
  expect((await backup.getBackupState()).notifiedProblem).toBe(null);

  expect(await backup.notifyBackupProblem()).toBe(true); // shown this time
  expect(notificationTray.showAppAlert).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Your Google Drive is full' }));
});

test('if the history can’t be fetched from Flick, nothing is uploaded and the old backup stays', async () => {
  await freshPhone();
  await localStorageService.saveMessagesLocal('9800000001', [msg('a', 1), msg('b', 2)]);
  await backup.connectGoogleAccount(ME);
  await backup.backUpNow();
  const before = mockDrive.files.map((f) => f.id);
  googleDrive.uploadAppFile.mockClear();

  mockFill.fail = new Error('offline');
  await expect(backup.backUpNow()).rejects.toMatchObject({ code: 'network' });
  mockFill.fail = null;
  expect(googleDrive.uploadAppFile).not.toHaveBeenCalled();
  expect(mockDrive.files.map((f) => f.id)).toEqual(before);
});
