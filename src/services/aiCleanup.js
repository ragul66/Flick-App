/**
 * Flick no longer has on-device AI (smart replies, rewrite, summaries). Phones that downloaded
 * its model (hundreds of MB to over 1 GB, in Documents/models) get it deleted once, with the old
 * setting, so the space comes back. Runs quietly in the background; safe to call on every start.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const DONE_KEY = '@flick_ai_removed_v1';
const OLD_SETTINGS_KEY = '@flick_local_ai_v1';

export async function removeOldAiData() {
  try {
    if (await AsyncStorage.getItem(DONE_KEY)) return;
    const fs = require('@dr.pogodin/react-native-fs');
    const dir = `${fs.DocumentDirectoryPath}/models`;
    if (await fs.exists(dir)) await fs.unlink(dir);
    await AsyncStorage.removeItem(OLD_SETTINGS_KEY);
    await AsyncStorage.setItem(DONE_KEY, '1');
  } catch (_) {
    // Try again on the next start
  }
}
