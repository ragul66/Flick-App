/**
 * Saving a photo from a chat to the phone.
 *
 *   Android: copied into Pictures/Flick and added to the media index, so it shows up in Gallery /
 *            Google Photos straight away.
 *   iOS:     the share sheet opens with the photo; "Save Image" puts it in Photos (and the person
 *            can also send it to another app).
 *
 * Works for every kind of address a chat photo can have: a server link (https://…), a photo that is
 * still a local file (file://, content://), or one embedded as data:image/…;base64.
 */

import { PermissionsAndroid, Platform, Share } from 'react-native';
import * as RNFS from '@dr.pogodin/react-native-fs';

const EXT_BY_TYPE = { jpeg: 'jpg', jpg: 'jpg', png: 'png', webp: 'webp', gif: 'gif', heic: 'heic' };

/** File extension for a photo address ("jpg" when it can't be told). */
export function photoExtension(url) {
  const s = String(url || '');
  const data = /^data:image\/([a-z0-9]+)[;,]/i.exec(s);
  if (data) return EXT_BY_TYPE[data[1].toLowerCase()] || 'jpg';
  const path = s.split('?')[0].split('#')[0];
  const ext = /\.([a-z0-9]{2,5})$/i.exec(path)?.[1]?.toLowerCase();
  return (ext && EXT_BY_TYPE[ext]) || 'jpg';
}

const stripFileScheme = (s) => (s.startsWith('file://') ? decodeURIComponent(s.slice(7)) : s);

/** Puts the photo in a file of ours (in the cache) and returns its path. */
async function toLocalFile(url, name) {
  const s = String(url || '').trim();
  const target = `${RNFS.CachesDirectoryPath}/${name}`;
  if (/^https?:\/\//i.test(s)) {
    const { promise } = RNFS.downloadFile({ fromUrl: s, toFile: target });
    const res = await promise;
    if (!res || res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(`Download failed (${res?.statusCode || 'no response'})`);
    }
    return target;
  }
  if (s.startsWith('data:')) {
    const base64 = s.slice(s.indexOf(',') + 1);
    await RNFS.writeFile(target, base64, 'base64');
    return target;
  }
  if (s.startsWith('content://')) {
    await RNFS.copyFile(s, target); // Android content URIs (gallery picks) are readable this way
    return target;
  }
  if (s.startsWith('file://') || s.startsWith('/')) return stripFileScheme(s);
  throw new Error('This photo can’t be saved');
}

async function androidCanWrite() {
  // Android 11 and newer: apps may add their own photos to shared folders without a permission.
  // (Android 10 needs the permission plus requestLegacyExternalStorage in AndroidManifest.xml.)
  if (Platform.Version >= 30) return true;
  const perm = PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE;
  if (await PermissionsAndroid.check(perm)) return true;
  const res = await PermissionsAndroid.request(perm, {
    title: 'Save photos',
    message: 'Flick needs access to your storage to save photos to your gallery.',
    buttonPositive: 'Allow',
  });
  return res === PermissionsAndroid.RESULTS.GRANTED;
}

/**
 * Saves the photo at `url`. Resolves to 'saved' (Android, now in the gallery), 'shared' (iOS share
 * sheet was shown) or 'dismissed' (iOS sheet closed without an action). Throws with a readable
 * message when it can't be saved.
 */
export async function savePhoto(url) {
  const name = `Flick_${Date.now()}.${photoExtension(url)}`;
  const local = await toLocalFile(url, name);

  if (Platform.OS === 'ios') {
    const res = await Share.share({ url: `file://${local}` });
    return res?.action === Share.dismissedAction ? 'dismissed' : 'shared';
  }

  if (!(await androidCanWrite())) throw new Error('Allow storage access to save photos.');
  const dir = `${RNFS.ExternalStorageDirectoryPath}/Pictures/Flick`;
  await RNFS.mkdir(dir);
  const dest = `${dir}/${name}`;
  await RNFS.copyFile(local, dest);
  try {
    await RNFS.scanFile(dest); // show it in Gallery right away
  } catch (_) {
    // still saved; it appears after the phone's next media scan
  }
  if (local.startsWith(RNFS.CachesDirectoryPath)) RNFS.unlink(local).catch(() => {});
  return 'saved';
}
