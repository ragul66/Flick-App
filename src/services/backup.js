/**
 * Chat backup to Google Drive (Android).
 *
 * What's backed up: every message of every chat, as one SQLite file in the person's hidden Flick
 * folder in Drive (services/googleDrive.js). First the history the phone hasn't saved yet is
 * fetched from the server (services/historyFill.js), so the backup is the whole history, not only
 * what was scrolled to on this phone; then the phone's SQLite chat history (messageStore.ts) is
 * copied. Photos and voice notes aren't in it: messages point to them on Flick's server.
 * The message count shown is the total in the newest backup (each backup is complete; it is not
 * "messages since the last backup").
 *
 * - Settings → Chat backup: sign in with Google, "Back up now", how often, restore.
 * - Automatic backups (weekly by default) run when they're due:
 *     · whenever Flick opens or comes back to the screen (App.tsx), and
 *     · in the background about twice a day (react-native-background-fetch, also after the app
 *       is closed or the phone restarts); each run backs up only if a backup is due.
 * - A new backup replaces the previous one: the old file is deleted only once the new one is up.
 * - Each backup is labelled with the Flick account it came from, and is only ever restored into
 *   that account. Restoring adds the messages the phone doesn't have; nothing is overwritten.
 * - Signing out of Flick (or the session ending) stops backups and signs out of Google here.
 *   The backup stays in Drive for the next time this account signs in.
 * - When automatic backups stop and need the person (Google sign-in expired, Drive full, or failing
 *   for twice the backup interval), backupProblem() says so: the Settings row turns red and one
 *   notification is shown (tapping it opens Chat backup). A backup that works clears both.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as RNFS from '@dr.pogodin/react-native-fs';
import { localStorageService } from './localStorage';
import { fillAllChats } from './historyFill';
import { clearNotificationKeys, showAppAlert } from './notificationTray';
import {
  DriveError,
  deleteAppFile,
  downloadAppFile,
  driveBackupSupported,
  listAppFiles,
  signInToGoogle,
  signOutOfGoogle,
  uploadAppFile,
} from './googleDrive';

export { driveBackupSupported };

const STATE_KEY = 'flick_chat_backup';
const BACKUP_NAME = 'flick-chats.sqlite';
const BACKUP_FORMAT = '1';
const DAY_MS = 24 * 60 * 60 * 1000;
// A backup that failed isn't tried again for this long (the app opening, background runs…)
export const RETRY_AFTER_FAILURE_MS = 6 * 60 * 60 * 1000;
// "Weekly" counts as due a little early, so a backup made at about the same time each week isn't
// pushed back a whole background cycle because it's a few minutes short of 7 days
const DUE_SLACK_MS = 2 * 60 * 60 * 1000;

export const FREQUENCIES = [
  { value: 'daily', label: 'Daily', days: 1 },
  { value: 'weekly', label: 'Weekly', days: 7, description: 'Recommended' },
  { value: 'monthly', label: 'Monthly', days: 30 },
  { value: 'off', label: 'Only when I tap “Back up”', days: 0 },
];

export const DEFAULT_BACKUP_STATE = Object.freeze({
  frequency: 'weekly',
  account: null, // the Google account backups go to: { email, name, photo }
  flickAccount: null, // the Flick account (user id) these backups belong to
  lastBackupAt: null,
  lastSize: null, // bytes
  lastMessages: null,
  lastAttemptAt: null,
  lastError: null, // { code, message, at } of the last automatic or manual backup that failed
  // Id of a backup found in Drive when signing in that hasn't been restored or skipped yet.
  // While set, automatic backups wait: they'd replace it with this phone's (maybe empty) chats.
  pendingRestore: null,
  connectedAt: null, // when backups to this Google account were turned on
  notifiedProblem: null, // code of the backupProblem() a notification was shown for
});

// The one notification about a backup problem (a newer one replaces it); opens Chat backup
const PROBLEM_NOTIFICATION = 'flick_backup_problem';
export const CHAT_BACKUP_LINK = 'flick://chat-backup';

/* ------------------------------ state ------------------------------ */

let cached = null;
const listeners = new Set();
let activity = null; // { kind: 'backup' | 'restore', progress: 0..1 | null } while one is running

function emit() {
  for (const fn of listeners) fn({ state: cached || DEFAULT_BACKUP_STATE, activity });
}

/** Calls `fn({ state, activity })` on every change. Returns the unsubscribe function. */
export function subscribeBackup(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function currentBackupActivity() {
  return activity;
}

function setActivity(next) {
  activity = next;
  emit();
}

export async function getBackupState() {
  if (cached) return cached;
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    cached = raw ? { ...DEFAULT_BACKUP_STATE, ...JSON.parse(raw) } : { ...DEFAULT_BACKUP_STATE };
  } catch (_) {
    cached = { ...DEFAULT_BACKUP_STATE };
  }
  return cached;
}

async function saveState(changes) {
  const next = { ...(await getBackupState()), ...changes };
  cached = next;
  emit();
  try {
    await AsyncStorage.setItem(STATE_KEY, JSON.stringify(next));
  } catch (e) {
    console.warn('[Backup] Could not save backup settings:', e?.message || e);
  }
  return next;
}

const intervalDays = (frequency) => FREQUENCIES.find((f) => f.value === frequency)?.days || 0;

/** True when an automatic backup should run now. */
export function isBackupDue(state, now = Date.now()) {
  const days = intervalDays(state?.frequency);
  if (!days || !state.account || !state.flickAccount || state.pendingRestore) return false;
  if (state.lastError && state.lastAttemptAt && now - state.lastAttemptAt < RETRY_AFTER_FAILURE_MS) return false;
  return !state.lastBackupAt || now - state.lastBackupAt >= days * DAY_MS - DUE_SLACK_MS;
}

/* --------------------------- Google account --------------------------- */

/**
 * Signs in with Google for backups of the Flick account `flickAccountId`. Returns
 * { account, backup } (`backup`: this account's newest backup in that Drive, or null), or null
 * if the person backed out of sign-in.
 */
export async function connectGoogleAccount(flickAccountId) {
  if (!flickAccountId) throw new DriveError('drive', 'Sign in to Flick first.');
  const account = await signInToGoogle();
  if (!account) return null;
  await saveState({
    account,
    flickAccount: String(flickAccountId),
    lastError: null,
    lastAttemptAt: null,
    connectedAt: Date.now(),
    notifiedProblem: null,
  });
  clearProblemNotification();
  let backup = null;
  try {
    backup = await findLatestBackup();
  } catch (_) {
    // Signed in; the backup list can be fetched again from the screen
  }
  // "Last backup" is the one in this Drive; one with messages waits to be restored or skipped
  await saveState({
    lastBackupAt: backup?.at || null,
    lastSize: backup?.size || null,
    lastMessages: backup ? backup.messages : null,
    pendingRestore: backup?.messages ? backup.id : null,
  });
  startBackupSchedule();
  return { account, backup };
}

/** "Skip" on the restore offer: automatic backups may replace that backup from now on. */
export async function skipRestore() {
  return saveState({ pendingRestore: null });
}

/** Stops backing up to this Google account (the backup in Drive stays). */
export async function disconnectGoogleAccount() {
  await signOutOfGoogle();
  await saveState({ account: null, lastError: null, lastAttemptAt: null, notifiedProblem: null });
  clearProblemNotification();
  stopBackupSchedule();
}

export async function setBackupFrequency(frequency) {
  if (!intervalDays(frequency) && frequency !== 'off') return getBackupState();
  const next = await saveState({ frequency });
  if (frequency === 'off') stopBackupSchedule();
  else startBackupSchedule();
  return next;
}

/* ------------------------------ backups ------------------------------ */

const backupInfo = (file) => ({
  id: file.id,
  at: Date.parse(file.modifiedTime) || Number(file.appProperties?.createdAt) || null,
  size: Number(file.size) || null,
  messages: Number(file.appProperties?.messages) || 0,
  flickAccount: file.appProperties?.flickAccount || null,
});

async function ourBackupFiles(flickAccount) {
  const files = await listAppFiles();
  // Backups of other Flick accounts in the same Google account are left alone
  return files.filter((f) => f.appProperties?.kind === 'flick-chats' && f.appProperties?.flickAccount === flickAccount);
}

/** This Flick account's newest backup in the connected Drive, or null. */
export async function findLatestBackup() {
  const state = await getBackupState();
  if (!state.account || !state.flickAccount) return null;
  const files = await ourBackupFiles(state.flickAccount);
  return files.length ? backupInfo(files[0]) : null;
}

const tempPath = (what) => `${RNFS.CachesDirectoryPath}/flick-${what}-${Date.now()}.sqlite`;

let running = null;

/**
 * Backs up now (the button, or an automatic backup that's due). Only one runs at a time: a second
 * call while one is running gets the same result. Resolves to the new state; throws DriveError.
 */
export function backUpNow() {
  if (running) return running;
  running = (async () => {
    const state = await getBackupState();
    if (!state.account || !state.flickAccount) {
      throw new DriveError('needs_sign_in', 'Sign in with Google to back up your chats.');
    }
    const startedAt = Date.now();
    await saveState({ lastAttemptAt: startedAt });
    setActivity({ kind: 'backup', step: 'history', progress: 0 });
    const file = tempPath('backup');
    try {
      // The whole history first: a backup must never hold less than the server has. No connection
      // to Flick: stop here, so a good backup isn't replaced by an incomplete one.
      try {
        await fillAllChats({ onProgress: (p) => setActivity({ kind: 'backup', step: 'history', progress: p }) });
      } catch (e) {
        throw new DriveError('network', e?.message || 'Couldn’t load your chats from Flick. Check your connection.');
      }
      setActivity({ kind: 'backup', step: 'upload', progress: null });
      const { messages } = await localStorageService.exportMessagesForBackup(file);
      const { size } = await RNFS.stat(file);
      const old = await ourBackupFiles(state.flickAccount);
      const uploaded = await uploadAppFile(file, {
        name: BACKUP_NAME,
        appProperties: {
          kind: 'flick-chats',
          format: BACKUP_FORMAT,
          flickAccount: state.flickAccount,
          messages: String(messages),
          createdAt: String(startedAt),
        },
        onProgress: (progress) => setActivity({ kind: 'backup', step: 'upload', progress }),
      });
      // Only now that the new backup is safely up: remove the ones it replaces
      for (const f of old) {
        if (f.id !== uploaded.id) await deleteAppFile(f.id).catch(() => {});
      }
      clearProblemNotification(); // working again
      return await saveState({
        lastBackupAt: Date.now(),
        lastSize: Number(size) || null,
        lastMessages: messages,
        lastError: null,
        pendingRestore: null, // the person chose to back up over it
        notifiedProblem: null,
      });
    } catch (e) {
      const err = e instanceof DriveError ? e : new DriveError('drive', e?.message || 'The backup didn’t finish.');
      await saveState({ lastError: { code: err.code, message: err.message, at: Date.now() } });
      throw err;
    } finally {
      RNFS.unlink(file).catch(() => {});
      setActivity(null);
    }
  })();
  running.then(
    () => (running = null),
    () => (running = null)
  );
  return running;
}

/** Backs up if a backup is due (app opening, background). Never throws. Returns true if it backed up. */
export async function runBackupIfDue() {
  if (!driveBackupSupported) return false;
  try {
    if (!isBackupDue(await getBackupState())) return false;
    await backUpNow();
    return true;
  } catch (e) {
    console.warn('[Backup] Automatic backup failed:', e?.message || e);
    await notifyBackupProblem();
    return false;
  }
}

/* ------------------------------ problems ------------------------------ */

const daysAgo = (ts, now) => Math.max(1, Math.floor((now - ts) / DAY_MS));

/**
 * A backup problem the person needs to know about, or null. Not every failure is one: a backup
 * that fails once (no internet for a while) is tried again and usually works.
 * { code, title, message, short } — `short` fits the Settings row.
 */
export function backupProblem(state, now = Date.now()) {
  if (!state?.account || !state.flickAccount) return null;
  const code = state.lastError?.code;
  if (code === 'needs_sign_in' || code === 'no_permission') {
    return {
      code: 'sign_in',
      title: 'Chat backup paused',
      message: 'Sign in to Google again to keep backing up your chats.',
      short: 'Backup paused · tap to sign in again',
    };
  }
  if (code === 'drive_full') {
    return {
      code: 'drive_full',
      title: 'Your Google Drive is full',
      message: 'Your chats can’t be backed up until there’s space in your Google Drive.',
      short: 'Google Drive is full · backups stopped',
    };
  }
  const days = intervalDays(state.frequency);
  const since = state.lastBackupAt || state.connectedAt;
  if (state.lastError && days && !state.pendingRestore && since && now - since >= 2 * days * DAY_MS) {
    return {
      code: 'failing',
      title: 'Chats not backed up',
      message: `Your chats haven’t been backed up for ${daysAgo(since, now)} days. Tap to see what’s wrong.`,
      short: 'Backups aren’t working · tap to fix',
    };
  }
  return null;
}

/** Shows the notification for the current problem, once per problem. Never throws. */
export async function notifyBackupProblem() {
  try {
    const state = await getBackupState();
    const problem = backupProblem(state);
    if (!problem || state.notifiedProblem === problem.code) return false;
    const shown = await showAppAlert({
      tag: PROBLEM_NOTIFICATION,
      title: problem.title,
      body: problem.message,
      url: CHAT_BACKUP_LINK,
    });
    if (shown) await saveState({ notifiedProblem: problem.code });
    return shown;
  } catch (_) {
    return false;
  }
}

function clearProblemNotification() {
  clearNotificationKeys([PROBLEM_NOTIFICATION]).catch(() => {});
}

/**
 * Restores `backup` (from findLatestBackup): adds its messages to the ones on this phone.
 * Resolves to { added, inBackup }. Refuses a backup of another Flick account.
 */
export async function restoreBackup(backup) {
  const state = await getBackupState();
  if (!backup?.id) throw new DriveError('drive', 'There’s no backup to restore.');
  if (!state.flickAccount || backup.flickAccount !== state.flickAccount) {
    throw new DriveError('drive', 'This backup belongs to a different Flick account.');
  }
  if (activity) throw new DriveError('drive', 'Wait for the current backup to finish.');
  setActivity({ kind: 'restore', progress: null });
  const file = tempPath('restore');
  try {
    await downloadAppFile(backup.id, file, { onProgress: (progress) => setActivity({ kind: 'restore', progress }) });
    setActivity({ kind: 'restore', progress: null });
    const result = await localStorageService.mergeMessagesFromBackup(file);
    await saveState({ pendingRestore: null });
    return result;
  } catch (e) {
    if (e instanceof DriveError) throw e;
    throw new DriveError('drive', e?.message || 'The backup couldn’t be restored.');
  } finally {
    RNFS.unlink(file).catch(() => {});
    setActivity(null);
  }
}

/* ------------------------- background schedule ------------------------- */

// Loaded only on Android: the native module isn't in the iPhone build, and requiring it there throws
const backgroundFetch = () => require('react-native-background-fetch').default;

async function finishBackgroundTask(taskId) {
  try {
    backgroundFetch().finish(taskId);
  } catch (_) {}
}

/** Background runs while the app is open or in the background (the app process is alive). */
async function onBackgroundEvent(taskId) {
  await runBackupIfDue();
  finishBackgroundTask(taskId);
}

/**
 * Background runs after the app was closed (Android starts Flick's JavaScript without a screen).
 * Registered in index.js.
 */
export async function headlessBackupTask(event) {
  if (!event?.timeout) await runBackupIfDue();
  finishBackgroundTask(event?.taskId);
}

/** Starts the background checks if backups are on (on app start, and when they're turned on). */
export async function startBackupSchedule() {
  if (!driveBackupSupported) return;
  const state = await getBackupState();
  if (!state.account || !intervalDays(state.frequency)) return;
  try {
    const BackgroundFetch = backgroundFetch();
    await BackgroundFetch.configure(
      {
        minimumFetchInterval: 12 * 60, // minutes; Android may run it later, never more often
        stopOnTerminate: false, // keep running after the app is closed…
        startOnBoot: true, // …and after the phone restarts
        enableHeadless: true,
        requiredNetworkType: BackgroundFetch.NETWORK_TYPE_ANY,
        requiresBatteryNotLow: true,
      },
      onBackgroundEvent,
      finishBackgroundTask
    );
  } catch (e) {
    console.warn('[Backup] Could not schedule background backups:', e?.message || e);
  }
}

export function stopBackupSchedule() {
  if (!driveBackupSupported) return;
  try {
    backgroundFetch().stop().catch(() => {});
  } catch (_) {}
}

/** Signing out of Flick (or the session ending): stop backups and forget the Google account here. */
export async function resetBackupOnSignOut() {
  if (!driveBackupSupported) return;
  stopBackupSchedule();
  cached = { ...DEFAULT_BACKUP_STATE };
  emit();
  try {
    await AsyncStorage.removeItem(STATE_KEY);
  } catch (_) {}
  clearProblemNotification();
  await signOutOfGoogle();
}
