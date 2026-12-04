/**
 * Firebase Cloud Messaging (FCM) Service for Pocket Messenger.
 * Fully compatible with @react-native-firebase/messaging v26+ Modular & Classic APIs.
 * Supports Android 8.0+ High-Priority Channels, Foreground/Background Handlers,
 * and Notification Tap Deep Linking for Chat and Voice Calls.
 */

import { Platform, PermissionsAndroid, Vibration } from 'react-native';
import {
  getMessaging,
  getToken,
  requestPermission,
  onTokenRefresh,
  onMessage,
  onNotificationOpenedApp,
  getInitialNotification,
  setBackgroundMessageHandler,
} from '@react-native-firebase/messaging';
import { markDeliveredApi, updateFcmTokenApi } from './api';
import { chatSocket } from './chatSocket';
import { clearChatNotifications, clearNotificationKeys } from './notificationTray';

// Read on another of my devices while this app is open: that chat's notification goes too
chatSocket.addListener((frame) => {
  if (frame?.type === 'read_sync' && frame.data?.peer_id) clearChatNotifications(frame.data.peer_id);
});

let cachedMessagingInstance = null;
// Listeners are registered once per app launch; later calls (e.g. after re-login) only re-send the token
let listenersRegistered = false;
let notificationTapHandler = null;

function getSafeMessagingInstance() {
  if (cachedMessagingInstance) return cachedMessagingInstance;
  try {
    if (typeof getMessaging === 'function') {
      cachedMessagingInstance = getMessaging();
    }
  } catch (e) {
    console.log('[FCM] Modular getMessaging() catch:', e?.message || e);
  }

  if (!cachedMessagingInstance) {
    try {
      const messagingModule = require('@react-native-firebase/messaging');
      const defaultExport = messagingModule.default || messagingModule;
      if (typeof defaultExport === 'function') {
        cachedMessagingInstance = defaultExport();
      }
    } catch (e) {
      console.log('[FCM] Classic messaging() catch:', e?.message || e);
    }
  }

  return cachedMessagingInstance;
}

/** A chat push arrived: tell the server the message was delivered (see markDeliveredApi). */
export function acknowledgePushDelivery(data) {
  if (!data) return Promise.resolve(false);
  if (data.type === 'chat_message' && data.message_id) {
    return markDeliveredApi({ messageIds: [data.message_id] });
  }
  if (data.type === 'group_message' && data.group_id) {
    return markDeliveredApi({ groupIds: [data.group_id] });
  }
  return Promise.resolve(false);
}

// Background Message Handler (Runs when app is in background or quit)
const handleBackgroundPayload = async (remoteMessage) => {
  console.log('[FCM] Background push message received:', remoteMessage?.data || remoteMessage);
  const type = remoteMessage?.data?.type;
  if (type === 'chat_read') {
    // Read on another device (Flick Web): remove that chat's notification, silently
    await clearNotificationKeys([remoteMessage.data.thread]);
    return;
  }
  // The message reached this phone: grey double ticks for its sender now, not when the app opens
  await acknowledgePushDelivery(remoteMessage?.data);
  if (type === 'incoming_call') {
    try {
      Vibration.vibrate([0, 800, 600, 800, 600, 800]);
    } catch (_) {}
  } else {
    try {
      Vibration.vibrate(200);
    } catch (_) {}
  }
};

try {
  const instance = getSafeMessagingInstance();
  if (instance) {
    if (typeof setBackgroundMessageHandler === 'function') {
      setBackgroundMessageHandler(instance, handleBackgroundPayload);
    } else if (typeof instance.setBackgroundMessageHandler === 'function') {
      instance.setBackgroundMessageHandler(handleBackgroundPayload);
    }
  }
} catch (e) {
  console.log('[FCM] Background handler registration notice:', e?.message || e);
}

/**
 * Main Setup Function: Requests permissions, retrieves FCM token,
 * listens to token refreshes, and pushes token to Pocket Backend.
 * @param {((remoteMessage: any) => void) | null} [onNotificationTap]
 * @returns {Promise<string | null>}
 */
export async function setupPushNotifications(onNotificationTap = null) {
  if (typeof onNotificationTap === 'function') notificationTapHandler = onNotificationTap;
  try {
    const messagingInstance = getSafeMessagingInstance();

    if (!messagingInstance) {
      console.log('[FCM] Firebase native messaging module is not initialized.');
      return null;
    }

    // 1. Android 13+ (API 33+) explicit POST_NOTIFICATIONS runtime permission
    if (Platform.OS === 'android' && Platform.Version >= 33) {
      try {
        const postGranted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
        );
        console.log('[FCM] Android 13+ POST_NOTIFICATIONS result:', postGranted);
      } catch (pErr) {
        console.warn('[FCM] POST_NOTIFICATIONS error:', pErr);
      }
    }

    // 2. Request FCM native permission (iOS & Android)
    try {
      if (typeof requestPermission === 'function') {
        await requestPermission(messagingInstance);
      } else if (typeof messagingInstance.requestPermission === 'function') {
        await messagingInstance.requestPermission();
      }
    } catch (permErr) {
      console.log('[FCM] Permission request notice:', permErr?.message || permErr);
    }

    // 3. Fetch unique device push token
    let fcmToken = null;
    try {
      if (typeof getToken === 'function') {
        fcmToken = await getToken(messagingInstance);
      } else if (typeof messagingInstance.getToken === 'function') {
        fcmToken = await messagingInstance.getToken();
      }
    } catch (tokErr) {
      console.warn('[FCM] getToken error:', tokErr?.message || tokErr);
    }

    if (fcmToken) {
      console.log('[FCM] Device token acquired');
      await updateFcmTokenApi(fcmToken);
    }

    if (listenersRegistered) return fcmToken;
    listenersRegistered = true;

    // 4. Listen for token refresh events
    const handleTokenRefresh = async (newToken) => {
      console.log('[FCM] Token refreshed');
      await updateFcmTokenApi(newToken);
    };

    if (typeof onTokenRefresh === 'function') {
      onTokenRefresh(messagingInstance, handleTokenRefresh);
    } else if (typeof messagingInstance.onTokenRefresh === 'function') {
      messagingInstance.onTokenRefresh(handleTokenRefresh);
    }

    // 5. Handle Notification Tapped when app was in Background
    const handleOpenedNotification = (remoteMessage) => {
      console.log('[FCM] Notification opened from background:', remoteMessage);
      if (remoteMessage && typeof notificationTapHandler === 'function') {
        notificationTapHandler(remoteMessage);
      }
    };

    if (typeof onNotificationOpenedApp === 'function') {
      onNotificationOpenedApp(messagingInstance, handleOpenedNotification);
    } else if (typeof messagingInstance.onNotificationOpenedApp === 'function') {
      messagingInstance.onNotificationOpenedApp(handleOpenedNotification);
    }

    // 6. Handle Notification Tapped when app was in Quit State (Killed)
    try {
      let initialMsg = null;
      if (typeof getInitialNotification === 'function') {
        initialMsg = await getInitialNotification(messagingInstance);
      } else if (typeof messagingInstance.getInitialNotification === 'function') {
        initialMsg = await messagingInstance.getInitialNotification();
      }
      if (initialMsg) {
        console.log('[FCM] App opened from initial quit notification:', initialMsg);
        if (typeof notificationTapHandler === 'function') {
          setTimeout(() => {
            notificationTapHandler(initialMsg);
          }, 600);
        }
      }
    } catch (initErr) {
      console.log('[FCM] Initial notification check notice:', initErr?.message || initErr);
    }

    // 7. Handle Foreground Messages (when app is open)
    const handleForegroundMessage = (remoteMessage) => {
      console.log('[FCM] Foreground push message received:', remoteMessage);
      const data = remoteMessage?.data;
      if (!data) return;
      if (data.type === 'chat_read') {
        clearNotificationKeys([data.thread]);
        return;
      }
      if (
        data.type === 'call_answered' ||
        data.type === 'call_answer' ||
        data.type === 'call_ended' ||
        data.type === 'call_end' ||
        data.type === 'call_rejected' ||
        data.type === 'call_reject' ||
        data.type === 'call_offer' ||
        data.type === 'incoming_call'
      ) {
        const canonicalType =
          data.type === 'call_answered' ? 'call_answer' :
          data.type === 'call_ended' ? 'call_end' :
          data.type === 'call_rejected' ? 'call_reject' :
          data.type === 'incoming_call' ? 'call_offer' : data.type;

        chatSocket.notifyListeners({ type: canonicalType, data });
        if (canonicalType !== data.type) {
          chatSocket.notifyListeners({ type: data.type, data });
        }
      } else if ((data.type === 'chat_message' || data.type === 'group_message') && !chatSocket.isConnected()) {
        // Arrived by push, not over the socket (which confirms delivery by itself)
        acknowledgePushDelivery(data);
      }
      if (data.type === 'chat_message' && !chatSocket.isConnected()) {
        // Only when the live connection is down: otherwise the same message already came over
        // the socket, and announcing it again would count it twice in the chat list
        let meta = null;
        if (data.metadata) {
          try {
            meta = typeof data.metadata === 'string' ? JSON.parse(data.metadata) : data.metadata;
          } catch (_) {}
        }
        chatSocket.notifyListeners({
          type: 'chat_message',
          data: {
            message_id: data.message_id,
            sender_id: data.sender_id,
            content: remoteMessage?.notification?.body || data.content || '',
            timestamp: Date.now(),
            metadata: meta,
          },
        });
      }
    };

    if (typeof onMessage === 'function') {
      onMessage(messagingInstance, handleForegroundMessage);
    } else if (typeof messagingInstance.onMessage === 'function') {
      messagingInstance.onMessage(handleForegroundMessage);
    }

    return fcmToken;
  } catch (error) {
    console.warn('[FCM] Push notification setup warning:', error?.message || error);
    return null;
  }
}
