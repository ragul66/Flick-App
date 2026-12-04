/**
 * Google sign-in and the few Google Drive calls chat backup needs (services/backup.js).
 * Android only for now: on iPhone `driveBackupSupported` is false and nothing here is loaded.
 *
 * Backups live in Drive's hidden app folder (appDataFolder, scope drive.appdata): only Flick can
 * read it, the person doesn't see a file in their Drive, and Flick can't see their other files.
 *
 * Setup (Google Cloud project "pocket" → Google Auth Platform → Clients):
 * - an Android client for package com.Pocket with the SHA-1 of the key the app is signed with.
 *   A build signed with another key (a release keystore, Play App Signing) needs its own Android
 *   client with that key's SHA-1, or sign-in fails with DEVELOPER_ERROR.
 * - a Web client: its id is WEB_CLIENT_ID below.
 * - while the consent screen is in "Testing", only its test users can sign in.
 */
import { Platform } from 'react-native';
import * as RNFS from '@dr.pogodin/react-native-fs';

export const WEB_CLIENT_ID = '1061075655304-52jddm6iu3vpbf00tuluek71rrlibslt.apps.googleusercontent.com';
export const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const driveBackupSupported = Platform.OS === 'android';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const FILE_FIELDS = 'id,name,size,modifiedTime,appProperties';
const BACKUP_MIME = 'application/x-sqlite3';

/**
 * A failure with a message that can be shown as it is. `code`:
 * cancelled · needs_sign_in · no_permission · no_play_services · not_set_up · network · drive_full · drive
 */
export class DriveError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'DriveError';
    this.code = code;
    this.status = status;
  }
}

const NEEDS_SIGN_IN = () =>
  new DriveError('needs_sign_in', 'Sign in to Google again to keep backing up your chats.');
const NETWORK = () => new DriveError('network', 'Couldn’t reach Google Drive. Check your connection and try again.');
const DRIVE_FULL = (status) => new DriveError('drive_full', 'Your Google Drive is full. Free up space and try again.', status);
const isQuotaMessage = (text) => /storage|quota/i.test(String(text || ''));

// Loaded only when used: the native module isn't in the iPhone build, and requiring it there throws
const signinModule = () => require('@react-native-google-signin/google-signin');

let configured = false;
function google() {
  if (!driveBackupSupported) throw new DriveError('not_set_up', 'Google Drive backup is available on Android only.');
  const mod = signinModule();
  if (!configured) {
    mod.GoogleSignin.configure({ webClientId: WEB_CLIENT_ID, scopes: [DRIVE_APPDATA_SCOPE] });
    configured = true;
  }
  return mod;
}

const toAccount = (user) =>
  user?.user ? { email: user.user.email || '', name: user.user.name || user.user.email || '', photo: user.user.photo || null } : null;

/** A sign-in library error → DriveError (passes DriveErrors and unknown errors through). */
function fromSignInError(e) {
  if (e instanceof DriveError) return e;
  const { isErrorWithCode, statusCodes } = signinModule();
  if (isErrorWithCode(e)) {
    if (e.code === statusCodes.SIGN_IN_CANCELLED) return new DriveError('cancelled', 'Sign-in cancelled.');
    if (e.code === statusCodes.IN_PROGRESS) return new DriveError('cancelled', 'Google sign-in is already open.');
    if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      return new DriveError('no_play_services', 'Google Play services is needed to back up to Google Drive.');
    }
    if (e.code === statusCodes.SIGN_IN_REQUIRED) return NEEDS_SIGN_IN();
    if (String(e.code) === '10') {
      // DEVELOPER_ERROR: this build's package or signing key isn't registered (see the note at the top)
      return new DriveError('not_set_up', 'Google sign-in isn’t set up for this version of Flick yet.');
    }
    if (String(e.code) === '7') return NETWORK(); // NETWORK_ERROR
  }
  return new DriveError('drive', e?.message || 'Something went wrong with Google sign-in.');
}

/** Opens Google sign-in. Returns { email, name, photo }, or null if the person backed out. */
export async function signInToGoogle() {
  const { GoogleSignin } = google();
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const res = await GoogleSignin.signIn();
    if (res?.type !== 'success') return null;
    let user = res.data;
    if (!user?.scopes?.includes(DRIVE_APPDATA_SCOPE)) {
      // They signed in but didn't tick "See, create and delete its own configuration data in your Google Drive"
      const more = await GoogleSignin.addScopes({ scopes: [DRIVE_APPDATA_SCOPE] });
      user = more?.type === 'success' ? more.data : null;
      if (!user?.scopes?.includes(DRIVE_APPDATA_SCOPE)) {
        await GoogleSignin.signOut().catch(() => {});
        throw new DriveError('no_permission', 'Flick needs permission to keep its backup in your Google Drive.');
      }
    }
    return toAccount(user);
  } catch (e) {
    const err = fromSignInError(e);
    if (err.code === 'cancelled') return null;
    throw err;
  }
}

/** Signs out of Google in Flick (the backup in Drive stays). */
export async function signOutOfGoogle() {
  if (!driveBackupSupported) return;
  try {
    await google().GoogleSignin.signOut();
  } catch (_) {
    // Already signed out
  }
}

/** A fresh access token, signing in again silently if needed (works in the background too). */
async function accessToken() {
  const { GoogleSignin } = google();
  try {
    if (!GoogleSignin.getCurrentUser()) {
      if (!GoogleSignin.hasPreviousSignIn()) throw NEEDS_SIGN_IN();
      const res = await GoogleSignin.signInSilently();
      if (res?.type !== 'success') throw NEEDS_SIGN_IN();
    }
    const { accessToken: token } = await GoogleSignin.getTokens();
    if (!token) throw NEEDS_SIGN_IN();
    return token;
  } catch (e) {
    const err = fromSignInError(e);
    // getTokens failing outside a network problem means access was taken away (or needs a new consent)
    throw err.code === 'drive' ? NEEDS_SIGN_IN() : err;
  }
}

/** fetch with the Google token; a stale token (401) is dropped and the call tried once more. */
async function driveFetch(url, init = {}) {
  const send = async (token) => {
    try {
      return await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
    } catch (_) {
      throw NETWORK();
    }
  };
  const token = await accessToken();
  let res = await send(token);
  if (res.status === 401) {
    await google().GoogleSignin.clearCachedAccessToken(token).catch(() => {});
    res = await send(await accessToken());
  }
  return res;
}

async function driveFailure(res, what) {
  let detail = '';
  try {
    detail = (await res.json())?.error?.message || '';
  } catch (_) {}
  if (res.status === 401) return NEEDS_SIGN_IN();
  if (res.status === 403 && isQuotaMessage(detail)) return DRIVE_FULL(403);
  if (res.status === 403 && /insufficient|scope|permission/i.test(detail)) {
    return new DriveError('no_permission', 'Flick no longer has permission to use your Google Drive. Sign in again.', 403);
  }
  return new DriveError('drive', `Couldn’t ${what} (Google Drive error ${res.status}).`, res.status);
}

/** Every file Flick keeps in this Google account's hidden app folder, newest first. */
export async function listAppFiles() {
  const params = [
    'spaces=appDataFolder',
    `orderBy=${encodeURIComponent('modifiedTime desc')}`,
    'pageSize=100',
    `fields=${encodeURIComponent(`files(${FILE_FIELDS})`)}`,
  ].join('&');
  const res = await driveFetch(`${DRIVE_API}/files?${params}`);
  if (!res.ok) throw await driveFailure(res, 'read your backups');
  return (await res.json())?.files || [];
}

/**
 * Uploads the file at `localPath` to the hidden app folder as a new file (resumable upload: the
 * file is streamed from disk, never loaded into memory). `onProgress(0..1)`. Returns the file.
 */
export async function uploadAppFile(localPath, { name, appProperties = {}, onProgress } = {}) {
  const { size } = await RNFS.stat(localPath);
  const start = await driveFetch(`${UPLOAD_API}/files?uploadType=resumable&fields=${encodeURIComponent(FILE_FIELDS)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': BACKUP_MIME,
      'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify({ name, parents: ['appDataFolder'], mimeType: BACKUP_MIME, appProperties }),
  });
  if (!start.ok) throw await driveFailure(start, 'start the backup');
  const session = start.headers.get('location');
  if (!session) throw new DriveError('drive', 'Google Drive didn’t accept the backup. Try again.');

  let result;
  try {
    result = await RNFS.uploadFiles({
      toUrl: session,
      method: 'PUT',
      binaryStreamOnly: true, // the body is the file itself, as Drive expects
      files: [{ name: 'file', filename: name, filepath: localPath, filetype: BACKUP_MIME }],
      headers: { 'Content-Type': BACKUP_MIME },
      progress: onProgress
        ? (p) => onProgress(Math.min(1, p.totalBytesSent / Math.max(1, p.totalBytesExpectedToSend)))
        : undefined,
    }).promise;
  } catch (e) {
    const status = e?.result?.statusCode;
    if (!status) throw NETWORK();
    if (status === 403 && isQuotaMessage(e.result.body)) throw DRIVE_FULL(403);
    throw new DriveError('drive', `Couldn’t upload the backup (Google Drive error ${status}).`, status);
  }
  let file = null;
  try {
    file = JSON.parse(result?.body || '{}');
  } catch (_) {}
  if (!file?.id) throw new DriveError('drive', 'Google Drive didn’t confirm the backup. Try again.');
  return file;
}

/** Downloads an app-folder file to `toPath`. */
export async function downloadAppFile(fileId, toPath, { onProgress } = {}) {
  const token = await accessToken();
  let res;
  try {
    res = await RNFS.downloadFile({
      fromUrl: `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`,
      toFile: toPath,
      headers: { Authorization: `Bearer ${token}` },
      progressDivider: 5,
      progress: onProgress ? (p) => onProgress(Math.min(1, p.bytesWritten / Math.max(1, p.contentLength))) : undefined,
    }).promise;
  } catch (_) {
    throw NETWORK();
  }
  if (res.statusCode === 401) throw NEEDS_SIGN_IN();
  if (res.statusCode !== 200) {
    throw new DriveError('drive', `Couldn’t download the backup (Google Drive error ${res.statusCode}).`, res.statusCode);
  }
}

/** Deletes an app-folder file (already gone counts as done). */
export async function deleteAppFile(fileId) {
  const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw await driveFailure(res, 'remove an old backup');
}
