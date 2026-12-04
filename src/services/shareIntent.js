/**
 * Pictures shared to Flick from another app's Share menu (Android). Native side:
 * ShareIntentModule.kt, which copies them into the app's cache, sticker-sized, and hands each
 * share over once. Without it (iOS, tests, an older build) there is never anything to take.
 */
import { NativeModules, Platform } from 'react-native';

/** The pictures just shared to Flick ([{ uri: 'file://…', type: 'image/png' }]), or []. */
export async function takeSharedImages() {
  const native = NativeModules.ShareIntent;
  if (Platform.OS !== 'android' || !native?.getSharedImages) return [];
  try {
    const list = await native.getSharedImages();
    return Array.isArray(list) ? list.filter((i) => i && typeof i.uri === 'string' && i.uri.startsWith('file://')) : [];
  } catch (_) {
    return [];
  }
}
