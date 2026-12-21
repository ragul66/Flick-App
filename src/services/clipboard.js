/**
 * Copying text to the phone's clipboard, so it can be pasted anywhere (Flick or another app).
 *
 * Uses the clipboard that ships inside React Native, so there is nothing native to add. React
 * Native plans to drop it one day (it prints a warning in development builds); when it does, install
 * @react-native-clipboard/clipboard and change the import here. Nothing else touches the clipboard.
 */

import { Clipboard, Platform } from 'react-native';

/** Android 13 and newer show their own "copied" pop-up, so ours would only repeat it. */
export const phoneShowsCopied = () => Platform.OS === 'android' && Number(Platform.Version) >= 33;

/** Puts the text on the clipboard. True when it worked. */
export function copyText(text) {
  const value = String(text || '');
  if (!value) return false;
  try {
    Clipboard.setString(value);
    return true;
  } catch (_) {
    return false;
  }
}
