/**
 * View-once photos / videos I opened: the server has to hear about each one, so it deletes the
 * file and shows "Opened" to the sender. Each open is remembered on the phone until the server
 * has it, so one that happened offline (or just before the app was closed) is still reported.
 *
 *   await rememberViewOnceOpened(id)   the moment it's opened (before anything can go wrong)
 *   await reportViewOnceOpened(id)     when the viewer closes: tells the server (true = done)
 *   retryPendingViewOnce()             when a chat opens: reports the ones still waiting
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { markViewOnceOpenedApi } from './api';

const KEY = '@flick_view_once_opened_v1';
const MAX_KEPT = 200;

async function load() {
  try {
    const ids = JSON.parse((await AsyncStorage.getItem(KEY)) || '[]');
    return Array.isArray(ids) ? ids.map(String) : [];
  } catch (_) {
    return [];
  }
}

async function save(ids) {
  await AsyncStorage.setItem(KEY, JSON.stringify(ids.slice(-MAX_KEPT))).catch(() => {});
}

export async function pendingViewOnce() {
  return load();
}

export async function rememberViewOnceOpened(id) {
  const key = String(id);
  const ids = await load();
  if (!ids.includes(key)) await save([...ids, key]);
}

export async function reportViewOnceOpened(id) {
  const key = String(id);
  await rememberViewOnceOpened(key);
  const done = await markViewOnceOpenedApi(key);
  if (done) await save((await load()).filter((x) => x !== key));
  return done;
}

/** Reports every open still waiting; stops at the first failure (offline: try again later). */
export async function retryPendingViewOnce() {
  for (const id of await load()) {
    if (!(await reportViewOnceOpened(id))) return false;
  }
  return true;
}
