import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Image,
  StatusBar,
  Animated,
  Vibration,
  BackHandler,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RTCView } from '@stream-io/react-native-webrtc';
import CustomIcon from '../components/CustomIcon';
import { chatSocket } from '../services/chatSocket';
import {
  sendCallOfferApi,
  sendCallAnswerApi,
  sendCallRejectApi,
  sendCallEndApi,
  getCallStatusApi,
  getUserProfileApi,
  getResolvedAvatarUrl,
  getAuthSession,
} from '../services/api';
import { localStorageService } from '../services/localStorage';
import { requestCameraPermission, requestMicrophonePermission } from '../services/permissions';
import { audioService } from '../services/audioService';
import { CallConnection } from '../services/callEngine';
import { screenShare } from '../services/screenShare';
import { appAlert } from '../services/dialog';
import { getCachedContactsOnFlick } from '../services/contactSync';
import { isMyPerson, nameFor, useCouple } from '../services/couple';
import { initialsOf } from '../components/GroupBits';
import ShareSheet from './call/ShareSheet';
import SharedScreen from './call/SharedScreen';
import { BRAND, onColor, useTheme } from '../theme/ThemeProvider';
import { DARK, FIXED, LIGHT, SHADOW, SPACE, TYPE } from '../theme/theme';
import { FONTS } from '../theme/fonts';

const NO_ANSWER_MS = 45000;
const STATUS_POLL_MS = 1500;
// The other phone's news about its camera and screen is answered with this one's, unless it was sent just now
const MEDIA_STATE_REPLY_MS = 5000;

const newCallId = () => `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

// Phone digit comparator
const isSameUser = (id1, id2) => {
  if (!id1 || !id2) return false;
  const s1 = String(id1).trim();
  const s2 = String(id2).trim();
  if (s1 === s2) return true;
  const d1 = s1.replace(/\D/g, '');
  const d2 = s2.replace(/\D/g, '');
  return d1.length >= 10 && d2.length >= 10 && d1.slice(-10) === d2.slice(-10);
};

const formatTimer = (secs) => {
  const mins = Math.floor(secs / 60);
  const rest = secs % 60;
  return `${mins < 10 ? '0' : ''}${mins}:${rest < 10 ? '0' : ''}${rest}`;
};

const asBool = (v) => v === true || v === 'true' || v === '1' || v === 1;

function Control({ icon, label, active, onPress, styles, palette }) {
  return (
    <TouchableOpacity
      style={styles.controlItem}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
    >
      <View style={[styles.controlBtn, active && styles.controlBtnActive]}>
        <CustomIcon name={icon} size={22} color={active ? palette.inkText : palette.text} />
      </View>
      <Text style={styles.controlLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

/**
 * Voice and video calls over WebRTC: audio/video go straight between the two phones,
 * encrypted (DTLS-SRTP). Route params: { contact, isOutgoing, incomingOffer, video }.
 */
export default function VoiceCallScreen({ route, navigation }) {
  const { contact, isOutgoing = true, incomingOffer = null } = route.params || {};
  const insets = useSafeAreaInsets();
  const isVideo = asBool(route.params?.video ?? incomingOffer?.video);
  const theme = useTheme();
  // Video controls always use the dark media palette over the camera feed.
  const palette = isVideo ? DARK : theme;
  const styles = palette.dark ? darkStyles : lightStyles;
  const otherUserId = contact?.id || contact?.phone_number || incomingOffer?.caller_id;

  const initialName = contact?.name || contact?.username || incomingOffer?.caller_name || 'Flick Contact';
  const [profile, setProfile] = useState({
    name: initialName,
    avatar: contact?.avatar || incomingOffer?.caller_avatar || initialsOf(initialName),
    avatarUrl: getResolvedAvatarUrl(contact?.avatar_url || contact?.avatarUrl || incomingOffer?.caller_avatar_url),
    color: contact?.avatar_color || contact?.avatarColor || incomingOffer?.caller_color || BRAND,
  });
  const [imageError, setImageError] = useState(false);
  // Latest resolved name/photo: the call log is written from callbacks created on the first
  // render, which would otherwise save the placeholder profile instead of the looked-up one
  const profileRef = useRef(profile);
  profileRef.current = profile;
  // My person shows by my nickname for them; the call log keeps their own name (profile.name)
  const { couple } = useCouple({ refresh: false });
  const other = { id: otherUserId, phone_number: contact?.phone_number };
  const shownName = nameFor(couple, other, profile.name);
  const firstName = isMyPerson(couple, other) && couple.nickname ? couple.nickname : shownName.split(' ')[0];
  const firstNameRef = useRef(firstName);
  firstNameRef.current = firstName;

  const [callStatus, setCallStatus] = useState(
    isOutgoing ? 'Calling…' : isVideo ? 'Incoming video call' : 'Incoming voice call'
  );
  const [answered, setAnswered] = useState(false); // the other side picked up
  const [isConnected, setIsConnected] = useState(false); // media is flowing
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaker, setIsSpeaker] = useState(isVideo); // video calls start on speaker, voice on earpiece
  const [cameraOff, setCameraOff] = useState(false);
  const [remoteCameraOff, setRemoteCameraOff] = useState(false);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [sharing, setSharing] = useState(false); // this phone's screen
  const [remoteSharing, setRemoteSharing] = useState(false); // theirs
  const [shareSheet, setShareSheet] = useState(false);
  const [turned, setTurned] = useState(false); // the movie was turned sideways with its button
  const { width, height } = useWindowDimensions();
  const sideways = width > height;
  // What the other phone is told about this one (read from callbacks made on the first render)
  const mediaRef = useRef({ muted: false, cameraOff: false, sharing: false, sentAt: 0 });

  const callIdRef = useRef(incomingOffer?.call_id || newCallId());
  const offerSdpRef = useRef(incomingOffer?.sdp || null);
  const connRef = useRef(null);
  const earlyCandidatesRef = useRef([]); // candidates that arrive before the connection exists
  const callStartTimeRef = useRef(Date.now());
  const timerRef = useRef(null);
  const noAnswerTimeoutRef = useRef(null);
  const pollRef = useRef(null);
  const hasExitedRef = useRef(false);
  const logSavedRef = useRef(false);
  const durationRef = useRef(0);
  durationRef.current = duration;
  const answeredRef = useRef(false);
  answeredRef.current = answered;
  const connectedRef = useRef(false);

  const pulseAnim1 = useRef(new Animated.Value(1)).current;
  const pulseAnim2 = useRef(new Animated.Value(1)).current;

  /* ----------------------------- helpers ----------------------------- */

  const stopRinging = useCallback(() => {
    audioService.stopRingtone();
    try {
      Vibration.cancel();
    } catch (_) {}
  }, []);

  const saveCallLog = (finalStatus) => {
    if (logSavedRef.current) return;
    logSavedRef.current = true;
    try {
      const now = Date.now();
      const start = new Date(callStartTimeRef.current || now);
      const end = new Date(now);
      const clock = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
      const wasConnected = connectedRef.current;
      const elsewhere = finalStatus === 'answered_elsewhere';
      const latest = profileRef.current;
      localStorageService.addCallRecordLocal({
        id: callIdRef.current,
        call_id: callIdRef.current,
        name: latest.name,
        phone_number: otherUserId,
        avatar: latest.avatar,
        avatar_color: latest.color,
        avatar_url: latest.avatarUrl,
        media: isVideo ? 'video' : 'voice',
        type: isOutgoing ? 'outgoing' : wasConnected || elsewhere ? 'incoming' : 'missed',
        status: finalStatus || (wasConnected ? 'connected' : 'declined'),
        duration: wasConnected ? formatTimer(durationRef.current) : elsewhere ? 'Answered elsewhere' : 'Missed',
        duration_seconds: wasConnected ? durationRef.current : 0,
        timestamp: start.getTime(),
        started_at: start.getTime(),
        ended_at: now,
        start_time: clock(start),
        end_time: clock(end),
        time: clock(start),
        date: start.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }),
      });
    } catch (e) {
      console.warn('Error saving call log:', e);
    }
  };

  // Single exit path: stop everything, write the call log, leave the screen
  const finish = (finalStatus, label) => {
    if (hasExitedRef.current) return;
    hasExitedRef.current = true;
    if (label) setCallStatus(label);
    stopRinging();
    clearInterval(timerRef.current);
    clearInterval(pollRef.current);
    clearTimeout(noAnswerTimeoutRef.current);
    connRef.current?.close();
    connRef.current = null;
    audioService.stopCallAudio(); // puts the phone back into normal (non-call) audio mode
    saveCallLog(finalStatus);
    setTimeout(() => {
      if (navigation.canGoBack()) navigation.goBack();
      else navigation.reset({ index: 0, routes: [{ name: 'MainTabs' }] });
    }, 900);
  };

  // While the screen is shared, "video" is the screen and "camera" the small face next to it.
  // Older versions of Flick only know "video", and would hide the movie while your camera is off
  const sendMediaState = () => {
    const mine = mediaRef.current;
    const sent = chatSocket.sendCallSignal('call_media_state', {
      call_id: callIdRef.current,
      audio_enabled: !mine.muted,
      video_enabled: mine.sharing || !mine.cameraOff,
      camera_enabled: !mine.cameraOff,
      screen_sharing: mine.sharing,
    });
    if (sent) mine.sentAt = Date.now();
  };

  const onMediaState = (data) => {
    const theirsOn = data?.screen_sharing === true;
    setRemoteCameraOff((data?.camera_enabled ?? data?.video_enabled) === false);
    const conn = connRef.current;
    if (theirsOn && (mediaRef.current.sharing || conn?.startingShare)) {
      // Both started at the same moment: the one who made the call goes first, on both phones
      if (isOutgoing) return;
      conn.stopScreenShare();
      appAlert(`${firstNameRef.current} started sharing first`, 'You can share your screen when they stop.');
    }
    if (theirsOn) setShareSheet(false);
    setRemoteSharing(theirsOn);
    // One of the two may have missed news while its connection was away
    if (Date.now() - mediaRef.current.sentAt > MEDIA_STATE_REPLY_MS) sendMediaState();
  };

  const onScreenShare = (on) => {
    mediaRef.current.sharing = on;
    if (hasExitedRef.current) return;
    setSharing(on);
    sendMediaState();
  };

  const onConnectionState = (state) => {
    if (hasExitedRef.current) return;
    if (state === 'connected') {
      connectedRef.current = true;
      setIsConnected(true);
      setCallStatus('Connected');
      if (!timerRef.current) timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
    } else if (state === 'reconnecting') {
      setCallStatus('Reconnecting…');
    } else if (state === 'connecting' && !connectedRef.current) {
      setCallStatus('Connecting…');
    } else if (state === 'failed') {
      sendCallEndApi({ call_id: callIdRef.current, duration: durationRef.current });
      finish(connectedRef.current ? 'connected' : 'failed', 'Connection lost');
    }
  };

  const makeConnection = () => {
    const conn = new CallConnection({
      callId: callIdRef.current,
      peerId: otherUserId,
      video: isVideo,
      sendSignal: (type, data) => chatSocket.sendCallSignal(type, data),
      onLocalStream: setLocalStream,
      onRemoteStream: setRemoteStream,
      onState: onConnectionState,
      onScreenShare,
      signalingReady: !isOutgoing, // the callee's call already exists on the server
    });
    conn.pendingCandidates.push(...earlyCandidatesRef.current.splice(0));
    connRef.current = conn;
    return conn;
  };

  const ensurePermissions = async () => {
    const mic = await requestMicrophonePermission();
    const cam = isVideo ? await requestCameraPermission() : true;
    if (!mic || !cam) {
      appAlert(
        isVideo ? 'Camera and microphone needed' : 'Microphone needed',
        `Allow ${isVideo ? 'camera and microphone' : 'microphone'} access in your phone settings to make calls.`
      );
      return false;
    }
    return true;
  };

  const applyAnswer = async (sdp) => {
    if (!sdp || !connRef.current || hasExitedRef.current) return;
    stopRinging();
    clearTimeout(noAnswerTimeoutRef.current);
    answeredRef.current = true;
    setAnswered(true);
    setCallStatus((s) => (connectedRef.current ? s : 'Connecting…'));
    try {
      await connRef.current.applyAnswer(sdp);
    } catch (e) {
      console.warn('[Call] applyAnswer failed:', e?.message);
    }
  };

  /* --------------------------- profile + UI --------------------------- */

  useEffect(() => {
    let alive = true;
    (async () => {
      // Named as saved in your phone contacts when they're there (like the chat list of contacts)
      const saved = (await getCachedContactsOnFlick().catch(() => [])).find((c) => isSameUser(c.id, otherUserId));
      const savedName = saved?.contact_name || null;
      if (savedName && alive) setProfile((p) => ({ ...p, name: savedName }));
      try {
        // Your chats (cached on this phone) also have their name and photo
        const local = await localStorageService.getConversationListLocal(getAuthSession()?.user?.id);
        const found = (local || []).find((c) => isSameUser(c.id || c.phone_number, otherUserId));
        if (found && alive) {
          setProfile((p) => ({
            ...p,
            name: savedName || found.name || p.name,
            avatar: found.avatar || p.avatar,
            avatarUrl: getResolvedAvatarUrl(found.avatar_url || found.avatarUrl) || p.avatarUrl,
            color: found.avatar_color || p.color,
          }));
        }
      } catch (_) {}
      if (!otherUserId) return;
      try {
        const u = await getUserProfileApi(otherUserId);
        if (u && alive) {
          setProfile((p) => ({
            ...p,
            name: savedName || u.username || p.name,
            avatar: u.avatar || (u.username ? initialsOf(u.username) : p.avatar),
            avatarUrl: getResolvedAvatarUrl(u.avatar_url) || p.avatarUrl,
            color: u.avatar_color || p.color,
          }));
        }
      } catch (_) {}
    })();
    return () => {
      alive = false;
    };
  }, [otherUserId]);

  useEffect(() => {
    const pulse = (anim, delay) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, { toValue: 1.8, duration: 2000, useNativeDriver: true }),
          Animated.timing(anim, { toValue: 1, duration: 0, useNativeDriver: true }),
        ])
      );
    const p1 = pulse(pulseAnim1, 0);
    const p2 = pulse(pulseAnim2, 1000);
    p1.start();
    p2.start();
    return () => {
      p1.stop();
      p2.stop();
    };
  }, [pulseAnim1, pulseAnim2]);

  // The screen stays on while you talk or watch
  useEffect(() => {
    if (!isVideo) return undefined;
    audioService.keepAwake(true);
    return () => audioService.keepAwake(false);
  }, [isVideo]);

  // The movie is over: the phone turns back by itself
  const theirMovieOn = isConnected && remoteSharing;
  useEffect(() => {
    if (!theirMovieOn) return undefined;
    return () => {
      setTurned(false);
      screenShare.setSideways(false);
    };
  }, [theirMovieOn]);

  /* ----------------------------- signaling ----------------------------- */

  useEffect(() => {
    const callId = callIdRef.current; // fixed for this screen's lifetime
    const sameCall = (data) => data?.call_id && String(data.call_id) === String(callIdRef.current);

    const off = chatSocket.addListener(({ type, data } = {}) => {
      if (hasExitedRef.current) return;
      if (type === 'connection_status' && data?.connected && connectedRef.current) sendMediaState();
      if (!sameCall(data)) return;
      if (type === 'call_answer' || type === 'call_answered') {
        if (data?.sdp) applyAnswer(data.sdp);
      } else if (type === 'call_ice_candidate') {
        if (connRef.current) connRef.current.addRemoteCandidate(data.candidate);
        else earlyCandidatesRef.current.push(data.candidate);
      } else if (type === 'call_media_state') {
        onMediaState(data);
      } else if (type === 'call_reject' || type === 'call_rejected') {
        finish('declined', data?.reason === 'busy' ? 'User busy' : 'Call declined');
      } else if (type === 'call_end' || type === 'call_ended') {
        finish(connectedRef.current ? 'connected' : 'ended', 'Call ended');
      } else if (type === 'call_claimed') {
        // Picked up or declined on Flick Web: stop ringing here (unless this phone answered it)
        if (isOutgoing || connRef.current) return;
        if (data?.action === 'answered') finish('answered_elsewhere', 'Answered on another device');
        else finish('declined', 'Call declined');
      } else if (type === 'call_error') {
        // A refused network candidate or camera update doesn't end the call; only the call itself failing does
        if (data?.frame && !['call_offer', 'call_answer'].includes(data.frame)) {
          console.warn('[Call] signal refused:', data.frame, data.reason);
          return;
        }
        finish('failed', data?.reason || 'Call failed');
      }
    });

    async function startOutgoing() {
      if (!(await ensurePermissions())) return finish('failed', 'Call failed');
      try {
        const conn = makeConnection();
        audioService.setSpeakerphoneOn(isVideo); // call audio mode; video calls on speaker
        const sdp = await conn.createOffer();
        // Hung up while the call was being set up: never ring the other phone
        if (hasExitedRef.current) return undefined;
        const res = await sendCallOfferApi({ call_id: callIdRef.current, receiver_id: otherUserId, video: isVideo, sdp });
        if (hasExitedRef.current) {
          // Hung up while the offer was on its way: that "end" may have reached the server before the
          // call did (and was refused as an unknown call), so end it again or the other phone rings on
          if (res && !res.refused) sendCallEndApi({ call_id: callIdRef.current, duration: 0 });
          return undefined;
        }
        if (!res) return finish('failed', 'Couldn’t start the call. Check your connection.');
        if (res.refused) {
          // Not a call (nobody was rung): no call-log entry, and the reason stays readable after this screen closes
          logSavedRef.current = true;
          appAlert('Can’t call', res.refused);
          return finish('failed', 'Can’t call');
        }
        conn.setSignalingReady();
      } catch (e) {
        console.warn('[Call] start failed:', e?.message);
        return finish('failed', isVideo ? 'Camera or microphone unavailable' : 'Microphone unavailable');
      }
      if (hasExitedRef.current) return;
      audioService.playRingtone(true);
      setCallStatus('Ringing…');

      // Safety net if a socket message is missed (slow/flaky network)
      pollRef.current = setInterval(async () => {
        if (hasExitedRef.current) return;
        const st = await getCallStatusApi(callIdRef.current);
        if (!st || hasExitedRef.current) return;
        if (st.status === 'answered' && st.sdp && !connRef.current?.pc?.remoteDescription) applyAnswer(st.sdp);
        else if (st.status === 'rejected') finish('declined', 'Call declined');
        else if (st.status === 'ended' || st.status === 'unknown') finish('ended', 'Call ended');
        if (st.status === 'answered') clearInterval(pollRef.current);
      }, STATUS_POLL_MS);

      noAnswerTimeoutRef.current = setTimeout(() => {
        if (connectedRef.current || hasExitedRef.current) return;
        sendCallEndApi({ call_id: callIdRef.current, duration: 0 });
        finish('missed', 'No answer');
      }, NO_ANSWER_MS);
    }

    async function startIncoming() {
      Vibration.vibrate([0, 500, 1000, 500, 1000], true);
      audioService.playRingtone(false);
      // Opened from a push notification: the offer isn't in the notification, fetch it
      if (!offerSdpRef.current) {
        const st = await getCallStatusApi(callIdRef.current);
        if (!st || st.status !== 'ringing' || !st.sdp) return finish('missed', 'Call ended');
        offerSdpRef.current = st.sdp;
      }
      // Caller gave up while we were ringing
      pollRef.current = setInterval(async () => {
        if (hasExitedRef.current || connRef.current) return;
        const st = await getCallStatusApi(callIdRef.current);
        if (st && ['ended', 'rejected', 'unknown'].includes(st.status)) finish('missed', 'Call ended');
      }, STATUS_POLL_MS * 2);
    }

    if (isOutgoing) startOutgoing();
    else startIncoming();

    return () => {
      off();
      // Safety net: the screen went away without hanging up (e.g. a gesture or a navigation
      // reset). Tell the other side and log the call, so their phone doesn't keep ringing.
      if (!hasExitedRef.current) {
        hasExitedRef.current = true;
        if (!isOutgoing && !answeredRef.current) {
          sendCallRejectApi({ call_id: callId, reason: 'declined' });
          saveCallLog('declined');
        } else {
          sendCallEndApi({ call_id: callId, duration: durationRef.current });
          saveCallLog(connectedRef.current ? 'connected' : 'ended');
        }
      }
      stopRinging();
      clearInterval(timerRef.current);
      clearInterval(pollRef.current);
      clearTimeout(noAnswerTimeoutRef.current);
      connRef.current?.close();
      connRef.current = null;
      audioService.stopCallAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------ actions ------------------------------ */

  const handleAccept = async () => {
    stopRinging();
    clearInterval(pollRef.current);
    if (!(await ensurePermissions())) {
      sendCallRejectApi({ call_id: callIdRef.current, reason: 'declined' });
      return finish('declined', 'Call declined');
    }
    answeredRef.current = true;
    setAnswered(true);
    setCallStatus('Connecting…');
    try {
      const conn = makeConnection();
      audioService.setSpeakerphoneOn(isVideo);
      const sdp = await conn.acceptOffer(offerSdpRef.current);
      const res = await sendCallAnswerApi({ call_id: callIdRef.current, sdp });
      if (!res) finish('failed', 'Couldn’t connect the call');
    } catch (e) {
      console.warn('[Call] accept failed:', e?.message);
      sendCallEndApi({ call_id: callIdRef.current, duration: 0 });
      finish('failed', isVideo ? 'Camera or microphone unavailable' : 'Microphone unavailable');
    }
  };

  const handleEndCall = () => {
    if (hasExitedRef.current) return;
    if (!answeredRef.current && !isOutgoing) {
      sendCallRejectApi({ call_id: callIdRef.current, reason: 'declined' });
      finish('declined', 'Call declined');
    } else {
      sendCallEndApi({ call_id: callIdRef.current, duration: durationRef.current });
      finish(connectedRef.current ? 'connected' : 'ended', 'Call ended');
    }
  };

  // Android Back during a call: never just leave the screen (the other phone would keep ringing
  // and no call log would be written). Ask first, then take the same path as the red button.
  const handleEndCallRef = useRef(handleEndCall);
  handleEndCallRef.current = handleEndCall;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (hasExitedRef.current) return true; // already hanging up; the screen closes by itself
      const declining = !isOutgoing && !answeredRef.current;
      appAlert(
        declining ? 'Decline this call?' : 'End this call?',
        declining ? undefined : 'Going back hangs up the call.',
        [
          { text: declining ? 'Keep ringing' : 'Stay on call', style: 'cancel' },
          {
            text: declining ? 'Decline' : 'End call',
            style: 'destructive',
            onPress: () => handleEndCallRef.current(),
          },
        ]
      );
      return true;
    });
    return () => sub.remove();
  }, [isOutgoing]);

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    mediaRef.current.muted = next;
    connRef.current?.setMuted(next);
  };

  const toggleSpeaker = () => {
    const next = !isSpeaker;
    setIsSpeaker(next);
    audioService.setSpeakerphoneOn(next);
  };

  const toggleCamera = () => {
    const next = !cameraOff;
    setCameraOff(next);
    mediaRef.current.cameraOff = next;
    connRef.current?.setCameraOff(next);
    sendMediaState();
  };

  const flipCamera = () => connRef.current?.switchCamera();

  const toggleShare = () => {
    if (sharing) connRef.current?.stopScreenShare();
    else if (remoteSharing) appAlert(`${firstName} is sharing`, 'You can share your screen when they stop.');
    else setShareSheet(true);
  };

  const startSharing = async ({ wholeScreen, sound }) => {
    setShareSheet(false);
    const result = await connRef.current?.startScreenShare({ wholeScreen, sound, name: firstName });
    if (result === 'failed' && !hasExitedRef.current) {
      appAlert('Couldn’t share your screen', 'Your phone didn’t allow it. Try again.');
    }
  };

  const turnMovie = (on) => {
    setTurned(on);
    screenShare.setSideways(on);
  };

  /* ------------------------------- render ------------------------------- */

  const showRemoteVideo = isVideo && isConnected && remoteStream && !remoteCameraOff;
  const showLocalFull = isVideo && !showRemoteVideo && localStream && !cameraOff; // while ringing
  const showLocalPip = isVideo && showRemoteVideo && localStream && !cameraOff;
  const ringing = !isConnected;
  const statusText = isConnected ? (callStatus === 'Reconnecting…' ? callStatus : formatTimer(duration)) : callStatus;
  const watching = isVideo && isConnected && remoteSharing && !!remoteStream;

  const Avatar = (
    <View style={styles.avatarWrapper}>
      {ringing && (
        <>
          {[pulseAnim1, pulseAnim2].map((anim, i) => (
            <Animated.View
              key={i}
              style={[
                styles.radarRing,
                { transform: [{ scale: anim }], opacity: anim.interpolate({ inputRange: [1, 1.8], outputRange: [0.4, 0] }) },
              ]}
            />
          ))}
        </>
      )}
      <View style={[styles.avatarCircle, { backgroundColor: profile.color }]}>
        {profile.avatarUrl && !imageError ? (
          <Image source={{ uri: profile.avatarUrl }} style={styles.avatarImg} onError={() => setImageError(true)} />
        ) : (
          <Text style={[styles.avatarText, { color: onColor(profile.color) }]}>
            {profile.avatar}
          </Text>
        )}
      </View>
    </View>
  );

  const actions = [
    { key: 'mute', icon: isMuted ? 'mic-off' : 'mic', label: isMuted ? 'Muted' : 'Mute', active: isMuted, onPress: toggleMute },
    isVideo && {
      key: 'camera',
      icon: cameraOff ? 'video-off' : 'video',
      label: cameraOff ? 'Camera off' : 'Camera',
      active: cameraOff,
      onPress: toggleCamera,
    },
    isVideo && { key: 'flip', icon: 'refresh-cw', label: 'Flip', onPress: flipCamera },
    { key: 'speaker', icon: isSpeaker ? 'volume-2' : 'volume-1', label: 'Speaker', active: isSpeaker, onPress: toggleSpeaker },
    isVideo &&
      isConnected &&
      screenShare.supported && {
        key: 'share',
        icon: 'monitor',
        label: sharing ? 'Stop sharing' : 'Share',
        active: sharing,
        onPress: toggleShare,
      },
  ].filter(Boolean);

  const callButtons = (
    <>
      <View style={styles.activeToolbar}>
        {actions.map(({ key, ...action }) => (
          <Control key={key} {...action} styles={styles} palette={palette} />
        ))}
      </View>
      <TouchableOpacity
        style={[styles.callBtn, styles.endCallBtn]}
        onPress={handleEndCall}
        activeOpacity={0.8}
        accessibilityLabel="End call"
      >
        <CustomIcon name="phone-off" size={28} color={palette.brandText} />
      </TouchableOpacity>
    </>
  );

  if (watching) {
    const me = getAuthSession()?.user;
    return (
      <View style={styles.root}>
        <StatusBar backgroundColor="transparent" translucent barStyle={palette.statusBar} hidden={sideways} />
        <SharedScreen
          sideways={sideways}
          movie={remoteStream}
          status={`Encrypted · ${firstName} is sharing · ${statusText}`}
          person={{ ...profile, name: shownName, first: firstName }}
          me={{ name: me?.username, avatar: me?.avatar, color: me?.avatar_color, avatarUrl: getResolvedAvatarUrl(me?.avatar_url) }}
          personStream={remoteCameraOff ? null : connRef.current?.getRemoteFace()}
          myStream={cameraOff ? null : localStream}
          actions={actions.filter((a) => ['mute', 'speaker', 'camera'].includes(a.key))}
          onEnd={handleEndCall}
          onTurn={screenShare.sidewaysSupported ? turnMovie : null}
          turned={turned}
        >
          <View style={styles.controlsContainer}>{callButtons}</View>
        </SharedScreen>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar backgroundColor="transparent" translucent barStyle={palette.statusBar} />

      {/* Video layers */}
      {showRemoteVideo && (
        <RTCView streamURL={remoteStream.toURL()} style={StyleSheet.absoluteFill} objectFit="cover" zOrder={0} />
      )}
      {showLocalFull && (
        <RTCView streamURL={localStream.toURL()} style={StyleSheet.absoluteFill} objectFit="cover" mirror zOrder={0} />
      )}
      {(showRemoteVideo || showLocalFull) && <View style={styles.videoScrim} pointerEvents="none" />}

      {/* Insets from the hook: a SafeAreaView inside this full-screen modal gets none on iOS */}
      <View style={[styles.container, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.header}>
          <View style={styles.encryptionBadge}>
            <CustomIcon name="lock" size={13} color={palette.textSecondary} style={{ marginRight: 5 }} />
            <Text style={styles.encryptionText}>{isVideo ? 'Encrypted video call' : 'Encrypted voice call'}</Text>
          </View>
        </View>

        {/* Name + status (big avatar unless the other person's video is showing) */}
        <View style={styles.centerSection}>
          {!showRemoteVideo && !showLocalFull && Avatar}
          <Text style={[styles.callerName, showRemoteVideo && styles.callerNameOnVideo]}>{shownName}</Text>
          <Text style={[styles.callStatus, isConnected && styles.callStatusConnected]}>{statusText}</Text>
          {isVideo && isConnected && remoteCameraOff && (
            <View style={styles.cameraOffPill}>
              <CustomIcon name="video-off" size={14} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.cameraOffText}>{firstName} turned off their camera</Text>
            </View>
          )}
          {sharing && (
            <View style={styles.cameraOffPill}>
              <CustomIcon name="monitor" size={14} color={FIXED.white} style={{ marginRight: 6 }} />
              <Text style={styles.cameraOffText}>You’re sharing with {firstName}</Text>
            </View>
          )}
        </View>

        {/* Self view */}
        {showLocalPip && (
          <View style={[styles.pip, { top: insets.top + 72 }]}>
            <RTCView streamURL={localStream.toURL()} style={styles.pipVideo} objectFit="cover" mirror zOrder={1} />
          </View>
        )}

        <View style={styles.controlsContainer}>
          {!answered && !isOutgoing ? (
            <View style={styles.incomingActionRow}>
              <View style={styles.actionCol}>
                <TouchableOpacity
                  style={[styles.callBtn, styles.declineBtn]}
                  onPress={handleEndCall}
                  activeOpacity={0.8}
                  accessibilityLabel="Decline call"
                >
                  <CustomIcon name="phone-off" size={28} color={palette.brandText} />
                </TouchableOpacity>
                <Text style={styles.actionLabel}>Decline</Text>
              </View>
              <View style={styles.actionCol}>
                <TouchableOpacity
                  style={[styles.callBtn, styles.acceptBtn]}
                  onPress={handleAccept}
                  activeOpacity={0.8}
                  accessibilityLabel={isVideo ? 'Accept video call' : 'Accept call'}
                >
                  <CustomIcon name={isVideo ? 'video' : 'phone'} size={28} color={palette.brandText} />
                </TouchableOpacity>
                <Text style={styles.actionLabel}>Accept</Text>
              </View>
            </View>
          ) : (
            callButtons
          )}
        </View>
      </View>

      {isVideo && (
        <ShareSheet
          visible={shareSheet}
          name={firstName}
          facesToo={!!connRef.current?.facesWithMovie}
          onClose={() => setShareSheet(false)}
          onStart={startSharing}
        />
      )}
    </View>
  );
}

const makeStyles = (t) => StyleSheet.create({
  root: { flex: 1, backgroundColor: t.canvas },
  videoScrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.25)' },
  container: { flex: 1, justifyContent: 'space-between' },
  header: { alignItems: 'center', paddingTop: 10 },
  encryptionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: t.surfaceAlt,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
  },
  encryptionText: { color: t.textSecondary, fontSize: 12, fontFamily: FONTS.semibold },
  centerSection: { alignItems: 'center', justifyContent: 'center' },
  avatarWrapper: { width: 140, height: 140, justifyContent: 'center', alignItems: 'center', marginBottom: 24 },
  radarRing: {
    position: 'absolute',
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 2,
    borderColor: t.brandStrong,
  },
  avatarCircle: {
    width: 120,
    height: 120,
    borderRadius: 60,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    borderWidth: 3,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontSize: 42, fontFamily: FONTS.heavy, color: '#FFFFFF' },
  callerName: { fontSize: 26, fontFamily: FONTS.heavy, color: t.text, marginBottom: 8 },
  callerNameOnVideo: {
    fontSize: 20, fontFamily: FONTS.regular,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 6,
    textShadowOffset: { width: 0, height: 1 },
  },
  callStatus: { fontSize: 16, color: t.brandStrong, fontFamily: FONTS.semibold, letterSpacing: 0.5 },
  callStatusConnected: { fontSize: 18, fontFamily: FONTS.bold },
  cameraOffPill: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
  },
  cameraOffText: { color: '#FFFFFF', fontSize: 13, fontFamily: FONTS.semibold },
  pip: {
    position: 'absolute',
    right: 16,
    width: 108,
    height: 160,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: FIXED.photoOutline,
    backgroundColor: FIXED.black,
    elevation: 6,
  },
  pipVideo: { width: '100%', height: '100%' },
  controlsContainer: { paddingHorizontal: SPACE.md, paddingBottom: 28, alignItems: 'center' },
  incomingActionRow: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', alignSelf: 'stretch' },
  actionCol: { alignItems: 'center' },
  actionLabel: { color: t.text, fontSize: 13, fontFamily: FONTS.semibold, marginTop: 8 },
  activeToolbar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    alignSelf: 'stretch',
    marginBottom: 22,
  },
  controlItem: { alignItems: 'center', flex: 1, maxWidth: 96 },
  callBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOW.md(t),
  },
  declineBtn: { backgroundColor: t.danger },
  endCallBtn: { backgroundColor: t.danger },
  acceptBtn: { backgroundColor: t.success },
  controlBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: t.elevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  controlBtnActive: { backgroundColor: t.ink },
  controlLabel: { ...TYPE.micro, color: t.text, marginTop: 6, textAlign: 'center' },
});

const lightStyles = makeStyles(LIGHT);
const darkStyles = makeStyles(DARK);
