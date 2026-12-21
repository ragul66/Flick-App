/**
 * WebSocket manager for React Native client.
 * Manages socket lifecycle, auto-reconnection, heartbeats, and real-time message dispatching.
 */

import { AppState } from 'react-native';
import { appLock } from './appLock';
import { clearChatNotifications } from './notificationTray';
import { WS_BASE_URL, getAuthSession, getDeviceKey, expireSession } from './api';

// Close code the server uses when the session token is missing, invalid or expired
const WS_CLOSE_UNAUTHORIZED = 4401;
const PING_INTERVAL_MS = 10000;
// No frame for this long means the connection is dead even if it still looks open. It grows with
// the measured round trip (see deadAfterMs): a fast network notices a dead socket in 25 s, a 2G /
// weak-signal one gets up to 38 s, so a slow but working connection isn't dropped and redialled
// (the server waits 40 s, gateway.py WS_IDLE_TIMEOUT_SECONDS).
const PONG_TIMEOUT_MIN_MS = 25000;
const PONG_TIMEOUT_MAX_MS = 38000;
// Coming back to the app: if the socket still looks open, a ping must be answered within this
// (plus the round trip) or the connection is redialled straight away instead of waiting 25 s+
const RESUME_PROBE_MIN_MS = 5000;
const RESUME_PROBE_MAX_MS = 12000;
// After going to the background the socket stays open this long, so switching to another app
// for a moment (camera, a reply from a notification, a quick look elsewhere) doesn't cost a full
// reconnect on return, which takes several seconds on a weak network. You're shown as offline
// at once either way (presence_offline), and pushes are still sent while away.
const BACKGROUND_CLOSE_MS = 45000;
const RECONNECT_MIN_MS = 1000;
// While typing, re-send "typing" at most this often (not on every keystroke)
const TYPING_THROTTLE_MS = 2000;
const RECONNECT_MAX_MS = 15000;
// Call messages queued while offline are only useful for a short time: an old "call_offer" sent
// minutes later would make the other phone ring for a call that's long over
const CALL_SIGNAL_MAX_AGE_MS = 30000;
// How long a call keeps the socket open in the background if no "end" is ever seen (safety net)
const CALL_KEEPALIVE_MS = 3 * 60 * 60 * 1000;
const CALL_START_TYPES = new Set(['call_offer', 'call_answer']);
const CALL_STOP_TYPES = new Set(['call_end', 'call_reject']);

class ChatSocketClient {
  constructor() {
    this.socket = null;
    this.userId = null;
    this.listeners = new Set();
    this.pingInterval = null;
    this.reconnectTimer = null;
    this.isExplicitDisconnect = false;
    this.outQueue = [];
    this.lastPongAt = 0;
    // Round trip of the last pings (smoothed), to size timeouts to the network we're on
    this.pingSentAt = 0;
    this.rttMs = 0;
    this.probeTimer = null;
    this.framesReceived = 0; // counts every frame, so a probe can tell if anything came back
    this.reconnectDelay = RECONNECT_MIN_MS;
    this.typingSentAt = {};
    // While a call is ringing or running the socket must stay open even in the background
    this.callActiveUntil = 0;

    // Ensure instant socket reconnection when user brings app back to foreground
    // and debounced disconnection when user genuinely leaves the app
    this.backgroundTimer = null;
    if (typeof AppState?.addEventListener === 'function') {
      AppState.addEventListener('change', (nextAppState) => {
        if (nextAppState === 'active' && this.userId) {
          if (this.backgroundTimer) {
            clearTimeout(this.backgroundTimer);
            this.backgroundTimer = null;
          }
          console.log('[WebSocket] App foregrounded, active connection for:', this.userId);
          this.isExplicitDisconnect = false;
          this.reconnectDelay = RECONNECT_MIN_MS;
          if (this.isConnected()) {
            // Socket survived the background stay: tell everyone we're back right away, and make
            // sure it really still works (the phone may have cut it off without telling us)
            this.send({ type: 'presence_online', data: { user_id: this.userId } });
            this.probeConnection();
          } else {
            this.connect(this.userId);
          }
          // Notify local screens that app became active to refresh UI & presence
          this.notifyListeners({ type: 'app_active', data: { user_id: this.userId } });
        } else if (nextAppState === 'background' && this.userId) {
          // Show as offline immediately; the socket itself stays a few seconds longer so quick
          // app switches, the camera picker or an ongoing call don't drop the connection
          if (this.isConnected()) {
            this.send({ type: 'presence_offline', data: { user_id: this.userId } });
          }
          if (this.backgroundTimer) clearTimeout(this.backgroundTimer);
          this.backgroundTimer = setTimeout(() => {
            this.backgroundTimer = null;
            // A call in progress (or ringing) needs the socket for hang-up and network changes
            if (this.inCall()) return;
            if (AppState?.currentState === 'active') return; // came back meanwhile
            console.log('[WebSocket] Still in the background, closing socket');
            this.closeForBackground();
          }, BACKGROUND_CLOSE_MS);
        }
      });
    }
    // Unlocked (App lock): what's on screen is seen now, as when coming back to the app
    appLock.onChange((locked) => {
      if (!locked && this.userId) this.notifyListeners({ type: 'app_active', data: { user_id: this.userId } });
    });
  }

  closeForBackground() {
    this.stopHeartbeat();
    this.clearProbe();
    clearTimeout(this.reconnectTimer);
    if (this.socket) {
      try {
        if (this.socket.readyState === WebSocket.OPEN) {
          try {
            this.socket.send(JSON.stringify({ type: 'presence_offline', data: { user_id: this.userId } }));
          } catch (_) {}
        }
        this.socket.onopen = null;
        this.socket.onmessage = null;
        this.socket.onerror = null;
        this.socket.onclose = null;
        this.socket.close();
      } catch (e) {}
      this.socket = null;
    }
  }

  connect(userId) {
    if (!userId) return;
    const token = getAuthSession()?.token;
    if (!token) return; // signed out: never open an anonymous socket

    // Avoid redundant connections if already open or connecting for the same user
    if (
      this.userId === userId &&
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.userId = userId;
    this.isExplicitDisconnect = false;
    clearTimeout(this.reconnectTimer);

    if (this.socket) {
      try {
        this.socket.onopen = null;
        this.socket.onmessage = null;
        this.socket.onerror = null;
        this.socket.onclose = null;
        this.socket.close();
      } catch (e) {}
      this.socket = null;
    }

    // Which of my devices this is (backend devices.py): header, and ?device= as a fallback
    const deviceKey = getDeviceKey();
    const wsUrl = `${WS_BASE_URL}/ws/${encodeURIComponent(userId)}${deviceKey ? `?device=${encodeURIComponent(deviceKey)}` : ''}`;
    console.log('[WebSocket] Connecting as:', userId);

    try {
      // Token goes in a header, not the URL, so it never ends up in server access logs
      const socketInstance = new WebSocket(wsUrl, null, {
        headers: { Authorization: `Bearer ${token}`, ...(deviceKey ? { 'X-Flick-Device': deviceKey } : {}) },
      });
      this.socket = socketInstance;

      // Half-open TCP guard: if socket stays CONNECTING >30s, force-close and retry
      const connectTimeoutHandle = setTimeout(() => {
        if (socketInstance.readyState === WebSocket.CONNECTING) {
          console.warn('[WebSocket] Handshake timeout — forcing reconnect');
          try { socketInstance.close(); } catch (_) {}
        }
      }, 30000);

      socketInstance.onopen = () => {
        clearTimeout(connectTimeoutHandle);
        if (this.socket !== socketInstance) return;
        console.log('[WebSocket] Connected as:', userId);
        this.reconnectDelay = RECONNECT_MIN_MS;
        this.lastPongAt = Date.now();
        this.pingSentAt = 0;
        this.startHeartbeat();
        // Immediately announce presence to all peers so they see "online"
        try {
          this.socket.send(JSON.stringify({ type: 'presence_online', data: { user_id: userId } }));
        } catch (_) {}
        this.notifyListeners({ type: 'connection_status', data: { connected: true, user_id: userId } });

        // Auto-flush queued outgoing messages (safe flush — re-queues on failure)
        const now = Date.now();
        // Stale call messages are dropped (see CALL_SIGNAL_MAX_AGE_MS); everything else is sent
        const queueSnapshot = this.outQueue.filter(
          (q) => !String(q.payload?.type || '').startsWith('call_') || now - q.at <= CALL_SIGNAL_MAX_AGE_MS
        );
        this.outQueue = [];
        for (let i = 0; i < queueSnapshot.length; i++) {
          let sent = false;
          if (this.socket && this.socket.readyState === WebSocket.OPEN) {
            try {
              this.socket.send(JSON.stringify(queueSnapshot[i].payload));
              sent = true;
            } catch (e) {}
          }
          if (!sent) {
            // Socket closed mid-flush: keep this item and every one after it for the next reconnect
            this.outQueue = queueSnapshot.slice(i);
            break;
          }
        }
      };

      socketInstance.onmessage = (event) => {
        if (this.socket !== socketInstance) return;
        try {
          const frame = JSON.parse(event.data);
          // Any frame proves the connection is alive
          this.lastPongAt = Date.now();
          this.framesReceived += 1;
          if (frame?.type === 'pong') this.recordRoundTrip();
          this.trackCall(frame?.type);

          // Auto-respond with delivery receipt (Double Tick) for all incoming chat messages
          if (frame?.type === 'chat_message' && frame.data) {
            const senderId = frame.data.sender_id;
            const messageId = frame.data.message_id || frame.data.id;
            if (senderId && senderId !== this.userId && messageId) {
              this.sendDeliveryReceipt(messageId, senderId);
            }
          }
          // Group messages too (also while the app is in the background with the socket open)
          if (frame?.type === 'group_message' && frame.data?.group_id && frame.data.sender_id !== this.userId) {
            this.send({
              type: 'ack_group_delivered',
              data: { group_id: frame.data.group_id, message_id: frame.data.message_id || frame.data.id },
            });
          }
          // This phone now has the message (received, from a group, or sent from my other device):
          // the server records it per device (devices.py). No ticks change because of this.
          if (
            (frame?.type === 'chat_message' || frame?.type === 'group_message' || frame?.type === 'message_sent_sync') &&
            frame.data
          ) {
            const id = String(frame.data.message_id || frame.data.id || '');
            if (id && !id.startsWith('temp')) this.send({ type: 'device_ack', data: { message_ids: [id] } });
          }

          this.notifyListeners(frame);
        } catch (err) {
          console.warn('[WebSocket] Error parsing frame:', err);
        }
      };

      socketInstance.onerror = (err) => {
        if (this.socket !== socketInstance) return;
        console.warn('[WebSocket] Error:', err?.message || err);
      };

      socketInstance.onclose = (event) => {
        if (this.socket !== socketInstance) return;
        console.log('[WebSocket] Disconnected', event?.code);

        // Server rejected the session: stop retrying and sign the user out
        if (event?.code === WS_CLOSE_UNAUTHORIZED) {
          this.disconnect();
          this.notifyListeners({ type: 'connection_status', data: { connected: false } });
          expireSession();
          return;
        }
        this.stopHeartbeat();
        this.notifyListeners({ type: 'connection_status', data: { connected: false } });

        if (!this.isExplicitDisconnect) {
          clearTimeout(this.reconnectTimer);
          // Back off while the network is down so we don't drain the battery
          const delay = this.reconnectDelay;
          this.reconnectDelay = Math.min(RECONNECT_MAX_MS, this.reconnectDelay * 2);
          this.reconnectTimer = setTimeout(() => {
            // In the background we wait: coming back to the app reconnects straight away
            if (!this.mayConnect()) return;
            console.log('[WebSocket] Attempting auto-reconnect...');
            this.connect(this.userId);
          }, delay + Math.round(Math.random() * Math.min(1000, delay / 2))); // jitter: not every phone at once
        }
      };
    } catch (e) {
      console.warn('[WebSocket] Setup exception:', e);
    }
  }

  // Full sign-out disconnect: forgets the user so foregrounding the app can't reconnect as them
  disconnect() {
    this.isExplicitDisconnect = true;
    this.userId = null;
    this.outQueue = [];
    this.stopHeartbeat();
    this.clearProbe();
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.backgroundTimer);
    this.backgroundTimer = null;
    if (this.socket) {
      try {
        this.socket.onopen = null;
        this.socket.onmessage = null;
        this.socket.onerror = null;
        this.socket.onclose = null;
        this.socket.close();
      } catch (e) {}
      this.socket = null;
    }
  }

  isConnected() {
    return !!(this.socket && this.socket.readyState === WebSocket.OPEN);
  }

  /**
   * Messages are waiting to go out (outbox): on a weak signal (a theatre, a lift) don't sit out a
   * long back-off. Dial again right away and keep the back-off short, so the connection is back
   * the moment the signal is. At most every 3 s; never from the background or after sign-out.
   */
  hurry() {
    if (!this.userId || this.isExplicitDisconnect || !this.mayConnect()) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) return;
    const now = Date.now();
    if (now - (this.hurriedAt || 0) < 3000) return;
    this.hurriedAt = now;
    this.reconnectDelay = RECONNECT_MIN_MS;
    clearTimeout(this.reconnectTimer);
    this.connect(this.userId);
  }

  /** True while a call is ringing or running (keeps the socket open in the background). */
  inCall() {
    return Date.now() < this.callActiveUntil;
  }

  trackCall(type) {
    if (CALL_START_TYPES.has(type)) this.callActiveUntil = Date.now() + CALL_KEEPALIVE_MS;
    else if (CALL_STOP_TYPES.has(type)) this.callActiveUntil = 0;
  }

  /** The app is on screen (or a call needs the connection): only then may we (re)connect. */
  mayConnect() {
    const state = AppState?.currentState;
    return !state || state === 'active' || this.inCall();
  }

  send(payload) {
    this.trackCall(payload?.type);
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(JSON.stringify(payload));
        return true;
      } catch (e) {
        console.warn('[WebSocket] Send exception:', e);
      }
    }
    // Buffer payload if socket is temporarily connecting or closed.
    // Chat messages are not buffered here: the outbox stores and retries them (and survives app restarts).
    if (payload && (
      payload.type === 'mark_read' ||
      payload.type === 'ack_read' ||
      payload.type === 'call_offer' ||
      payload.type === 'call_answer' ||
      payload.type === 'call_reject' ||
      payload.type === 'call_end' ||
      payload.type === 'call_ice_candidate'
    )) {
      // The quick retry of call messages would otherwise queue the same message twice
      const key = JSON.stringify(payload);
      if (!this.outQueue.some((q) => JSON.stringify(q.payload) === key)) {
        if (this.outQueue.length >= 50) {
          console.warn('[WebSocket] outQueue full (50), dropping oldest message to make room');
          this.outQueue.shift(); // drop oldest
        }
        this.outQueue.push({ payload, at: Date.now() });
      }
    }
    // Reconnect if needed, but never from the background: that would show the user as online and
    // mark messages read while the app isn't even on screen (it reconnects when it comes back)
    if (this.userId && this.mayConnect() && (!this.socket || this.socket.readyState !== WebSocket.OPEN)) {
      this.connect(this.userId);
    }
    return false;
  }

  sendMessage(receiverId, content, tempMsgId, replyTo = null, metadata = null) {
    return this.send({
      type: 'chat_message',
      data: {
        temp_msg_id: tempMsgId || `temp_${Date.now()}`,
        receiver_id: receiverId,
        content: content,
        reply_to: replyTo || null,
        metadata: metadata || null,
      },
    });
  }

  sendTypingStart(receiverId) {
    const now = Date.now();
    if (now - (this.typingSentAt[receiverId] || 0) < TYPING_THROTTLE_MS) return true;
    this.typingSentAt[receiverId] = now;
    return this.send({
      type: 'typing_start',
      data: { receiver_id: receiverId },
    });
  }

  sendTypingStop(receiverId) {
    if (!this.typingSentAt[receiverId]) return true; // never said we were typing
    delete this.typingSentAt[receiverId];
    return this.send({
      type: 'typing_stop',
      data: { receiver_id: receiverId },
    });
  }

  sendDeliveryReceipt(messageId, senderId) {
    if (!messageId || !senderId) return false;
    return this.send({
      type: 'ack_delivered',
      data: {
        message_id: messageId,
        sender_id: senderId,
      },
    });
  }

  sendReadReceipt(messageId, senderId) {
    if (!messageId || !senderId) return false;
    return this.send({
      type: 'ack_read',
      data: {
        message_id: messageId,
        sender_id: senderId,
      },
    });
  }

  markConversationAsRead(senderId) {
    // Behind the lock screen nobody has read it yet. Once unlocked, the open chat asks again (app_active)
    if (appLock.isLocked()) return false;
    // Read here: its notification goes at once (even before the server hears of it)
    clearChatNotifications(senderId);
    return this.send({
      type: 'mark_read',
      data: {
        sender_id: senderId,
      },
    });
  }

  // Asks the server for everyone who is online right now (answered with online_users_snapshot)
  requestOnlineSnapshot() {
    if (!this.isConnected()) return false;
    return this.send({ type: 'query_online_snapshot' });
  }

  queryPresence(targetUserId) {
    if (!targetUserId) return false;
    return this.send({
      type: 'query_presence',
      data: {
        user_id: targetUserId,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Voice Calling WebRTC Signaling
  // ---------------------------------------------------------------------------
  startCall(receiverId, callerDetails, callId) {
    return this.send({
      type: 'call_offer',
      data: {
        call_id: callId || `call_${Date.now()}`,
        receiver_id: receiverId,
        caller_id: this.userId,
        sender_id: this.userId,
        caller_name: callerDetails?.username || 'Flick User',
        caller_avatar: callerDetails?.avatar || 'FK',
        caller_avatar_url: callerDetails?.avatar_url || null,
        caller_color: callerDetails?.avatar_color || '#FFB800',
      },
    });
  }

  answerCall(callerId, callId, sdp) {
    const payload = {
      type: 'call_answer',
      data: {
        call_id: callId,
        receiver_id: callerId,
        caller_id: callerId,
        sender_id: this.userId,
        sdp: sdp || null,
      },
    };
    const sent = this.send(payload);
    // Fast duplicate retry after 350ms to guarantee delivery over transient cellular blips
    setTimeout(() => {
      this.send(payload);
    }, 350);
    return sent;
  }

  rejectCall(callerId, callId, reason = 'declined') {
    const payload = {
      type: 'call_reject',
      data: {
        call_id: callId,
        receiver_id: callerId,
        caller_id: callerId,
        sender_id: this.userId,
        reason,
      },
    };
    const sent = this.send(payload);
    setTimeout(() => {
      this.send(payload);
    }, 350);
    return sent;
  }

  endCall(otherUserId, callId, duration = 0) {
    const payload = {
      type: 'call_end',
      data: {
        call_id: callId,
        receiver_id: otherUserId,
        caller_id: this.userId,
        sender_id: this.userId,
        duration,
      },
    };
    const sent = this.send(payload);
    setTimeout(() => {
      this.send(payload);
    }, 350);
    return sent;
  }

  sendIceCandidate(otherUserId, callId, candidate) {
    return this.send({
      type: 'call_ice_candidate',
      data: {
        call_id: callId,
        receiver_id: otherUserId,
        sender_id: this.userId,
        candidate,
      },
    });
  }

  // Call setup messages that must arrive fast (network candidates, camera on/off). The server
  // forwards them only to the other participant of that call.
  sendCallSignal(type, data) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    try {
      this.socket.send(JSON.stringify({ type, data }));
      return true;
    } catch (_) {
      return false;
    }
  }

  sendCallAudioChunk(receiverId, callId, chunk) {
    if (!receiverId || !chunk) return false;
    // Send directly over open socket without buffering stale audio
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(
          JSON.stringify({
            type: 'call_audio_chunk',
            data: {
              call_id: callId,
              receiver_id: receiverId,
              sender_id: this.userId,
              chunk,
            },
          })
        );
        return true;
      } catch (e) {
        return false;
      }
    }
    return false;
  }

  startHeartbeat() {
    this.stopHeartbeat();
    // WebSocket keep-alive ping frame (the server keeps itself awake with its own self-ping)
    this.pingInterval = setInterval(() => {
      if (this.socket && Date.now() - this.lastPongAt > this.deadAfterMs()) {
        this.forceReconnect();
        return;
      }
      this.sendPing();
    }, PING_INTERVAL_MS);
  }

  sendPing() {
    const now = Date.now();
    // Time the oldest unanswered ping; one whose pong got lost stops counting after 30 s
    if (this.send({ type: 'ping' }) && (!this.pingSentAt || now - this.pingSentAt > 30000)) this.pingSentAt = now;
  }

  /** A pong came back: update the smoothed round-trip time. */
  recordRoundTrip() {
    if (!this.pingSentAt) return;
    const sample = Date.now() - this.pingSentAt;
    this.pingSentAt = 0;
    if (sample < 0 || sample > 60000) return;
    this.rttMs = this.rttMs ? Math.round(this.rttMs * 0.75 + sample * 0.25) : sample;
  }

  /** Smoothed time a ping takes to come back (0 until measured). Used to size timeouts. */
  getRoundTripMs() {
    return this.rttMs;
  }

  /** How long without any frame before the connection counts as dead, for this network. */
  deadAfterMs() {
    return Math.min(PONG_TIMEOUT_MAX_MS, Math.max(PONG_TIMEOUT_MIN_MS, 15000 + 5 * this.rttMs));
  }

  /**
   * Checks quickly that a socket which looks open still works (after the app was in the
   * background, where the phone may have cut it off silently). No answer: redial now.
   */
  probeConnection() {
    if (!this.isConnected()) return;
    this.clearProbe();
    const framesBefore = this.framesReceived;
    this.pingSentAt = 0;
    this.sendPing();
    const wait = Math.min(RESUME_PROBE_MAX_MS, Math.max(RESUME_PROBE_MIN_MS, 4000 + 3 * this.rttMs));
    this.probeTimer = setTimeout(() => {
      this.probeTimer = null;
      if (this.socket && this.isConnected() && this.framesReceived === framesBefore) this.forceReconnect();
    }, wait);
  }

  clearProbe() {
    if (this.probeTimer) {
      clearTimeout(this.probeTimer);
      this.probeTimer = null;
    }
  }

  // The connection looks open but nothing comes back (typical on a slow or switching network).
  // Drop it without waiting for a close handshake that may never arrive, and dial again.
  forceReconnect() {
    console.warn('[WebSocket] No response from server, reconnecting');
    this.stopHeartbeat();
    this.clearProbe();
    this.pingSentAt = 0;
    const dead = this.socket;
    this.socket = null;
    if (dead) {
      dead.onopen = null;
      dead.onmessage = null;
      dead.onerror = null;
      dead.onclose = null;
      try {
        dead.close();
      } catch (_) {}
    }
    this.notifyListeners({ type: 'connection_status', data: { connected: false } });
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      // Never redial from the background (it would show us online): returning to the app does it
      if (this.mayConnect()) this.connect(this.userId);
    }, RECONNECT_MIN_MS);
  }

  stopHeartbeat() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  addListener(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notifyListeners(frame) {
    this.listeners.forEach((callback) => {
      try {
        callback(frame);
      } catch (err) {
        console.warn('Listener error:', err);
      }
    });
  }
}

export const chatSocket = new ChatSocketClient();
