/**
 * Runtime permissions (Android), each asked when it's first needed, so the reason is obvious:
 * - notifications: when the app opens (Android 13+), so messages and calls can ring;
 * - microphone: on the first call or voice note;
 * - camera: on the first video call or "take photo" (askForCamera);
 * - contacts: on the "Select contact" screen (services/contactSync).
 *
 * Photos are picked with the system photo picker (react-native-image-picker), which needs no
 * permission: Google Play allows the whole-library permission (READ_MEDIA_IMAGES/VIDEO) only for
 * gallery-type apps, so Flick doesn't ask for it (see AndroidManifest.xml).
 */

import { Linking, PermissionsAndroid, Platform } from 'react-native';
import { appAlert } from './dialog';

/** On app start: only notifications (Android 13+). */
export async function requestAppPermissions() {
  if (Platform.OS !== 'android' || Platform.Version < 33) return { notifications: true };
  try {
    const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    return { notifications: res === PermissionsAndroid.RESULTS.GRANTED };
  } catch (err) {
    console.warn('Notification permission request error:', err);
    return { notifications: false };
  }
}

export async function requestMicrophonePermission() {
  if (Platform.OS !== 'android') return true;
  try {
    const check = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    if (check) return true;

    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      {
        title: 'Microphone Permission',
        message: 'Flick needs access to your microphone for HD voice calls and voice audio notes.',
        buttonPositive: 'Allow',
        buttonNegative: 'Deny',
      }
    );
    return granted === PermissionsAndroid.RESULTS.GRANTED;
  } catch (err) {
    console.warn('Microphone permission request error:', err);
    return false;
  }
}

export async function requestCameraPermission() {
  if (Platform.OS !== 'android') return true; // iOS asks when the camera opens
  try {
    const check = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA);
    if (check) return true;

    const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
      title: 'Camera Permission',
      message: 'Flick uses your camera to take photos and for video calls.',
      buttonPositive: 'Allow',
      buttonNegative: 'Deny',
    });
    return granted === PermissionsAndroid.RESULTS.GRANTED;
  } catch (err) {
    console.warn('Camera permission request error:', err);
    return false;
  }
}

/**
 * Before opening the camera to take a photo. Resolves true when the camera may open; if access was
 * turned off for good ("Don't allow" twice), explains and offers the phone's settings.
 */
export async function askForCamera() {
  if (Platform.OS !== 'android') return true;
  const perm = PermissionsAndroid.PERMISSIONS.CAMERA;
  try {
    if (await PermissionsAndroid.check(perm)) return true;
    const res = await PermissionsAndroid.request(perm, {
      title: 'Camera Permission',
      message: 'Flick uses your camera to take photos and for video calls.',
      buttonPositive: 'Allow',
      buttonNegative: 'Deny',
    });
    if (res === PermissionsAndroid.RESULTS.GRANTED) return true;
    if (res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
      appAlert('Camera is off for Flick', 'To take photos, allow the camera for Flick in your phone’s settings.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => Linking.openSettings().catch(() => {}) },
      ]);
    }
    return false;
  } catch (err) {
    console.warn('Camera permission request error:', err);
    return false;
  }
}
