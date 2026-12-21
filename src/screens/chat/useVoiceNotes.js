// Chat screen: recording, sending and playing voice notes.
import { useEffect, useRef, useState } from 'react';
import { Animated, Vibration } from 'react-native';
import { audioService } from '../../services/audioService';
import { appAlert } from '../../services/dialog';
import { requestMicrophonePermission } from '../../services/permissions';
import { fmtDuration, resolveAudioUrl } from './chatHelpers';

// A voice note is sent by itself when it reaches this length. The server takes notes up to 10 MB
// (backend core.py MAX_UPLOAD_BYTES), about 14 minutes at the recorder's 96 kbps, and the phone holds
// a note in memory whole while preparing it, so a much longer one could fail or crash the app.
// The recorder stops itself at the same length (AudioModule.kt MAX_RECORDING_MS).
export const MAX_VOICE_NOTE_SECONDS = 10 * 60;

/**
 * Voice notes for one chat. `sendMessage(text, metadata, media)` is the screen's send function
 * (passed on every render, so the latest one is always used).
 */
export default function useVoiceNotes(sendMessage) {
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [playingAudioId, setPlayingAudioId] = useState(null);
  const [audioPlaybackProgress, setAudioPlaybackProgress] = useState({});
  // How fast notes play (1, 1.5 or 2), kept between chats. 0: this build can't change it
  const [voiceSpeed, setVoiceSpeed] = useState(0);
  const recordingTimerRef = useRef(null);
  const recordStartedAtRef = useRef(0);
  // True from "record" until the note is sent or cancelled, so it's only ever sent once (a tap on
  // send and the length limit can come at the same moment)
  const recordingActiveRef = useRef(false);
  const audioPlayIntervalRef = useRef(null);
  const recordPulseAnim = useRef(new Animated.Value(1)).current;

  // Leaving the chat: stop timers, the pulse and any playing audio
  useEffect(() => {
    return () => {
      if (audioPlayIntervalRef.current) {
        clearInterval(audioPlayIntervalRef.current);
        audioPlayIntervalRef.current = null;
      }
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      recordPulseAnim.stopAnimation();
      try {
        audioService.stopAudio();
      } catch (_) { }
    };
  }, [recordPulseAnim]);

  useEffect(() => {
    let alive = true;
    if (audioService.canChangeSpeed()) audioService.loadSpeed().then((speed) => alive && setVoiceSpeed(speed));
    return () => {
      alive = false;
    };
  }, []);
  const handleNextVoiceSpeed = () => setVoiceSpeed(audioService.nextSpeed());

  const handleStartAudioRecord = async () => {
    const hasMic = await requestMicrophonePermission();
    if (!hasMic) {
      appAlert('Microphone needed', 'Allow microphone access to record and send voice notes.', [{ text: 'OK' }]);
      return;
    }
    try {
      await audioService.startRecording();
    } catch (err) {
      console.warn('Native startRecording error:', err);
    }

    recordingActiveRef.current = true;
    recordStartedAtRef.current = Date.now();
    setIsRecordingAudio(true);
    setRecordingSeconds(0);
    Vibration.vibrate(50);

    Animated.loop(
      Animated.sequence([
        Animated.timing(recordPulseAnim, { toValue: 1.4, duration: 600, useNativeDriver: true }),
        Animated.timing(recordPulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
      ])
    ).start();

    clearInterval(recordingTimerRef.current);
    // From the clock, not by counting ticks: timers pause while the screen is off, recording doesn't
    recordingTimerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
      setRecordingSeconds(Math.min(elapsed, MAX_VOICE_NOTE_SECONDS));
    }, 1000);
  };

  const handleCancelAudioRecord = async () => {
    recordingActiveRef.current = false;
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
    clearInterval(recordingTimerRef.current);
    recordPulseAnim.stopAnimation();
    try {
      await audioService.stopRecording();
    } catch (_) { }
  };

  const finishRecording = async (reachedLimit) => {
    if (!recordingActiveRef.current) return;
    recordingActiveRef.current = false;
    const finalSec = Math.min(recordingSeconds || 1, MAX_VOICE_NOTE_SECONDS);
    const formattedDuration = fmtDuration(finalSec);
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
    clearInterval(recordingTimerRef.current);
    recordPulseAnim.stopAnimation();

    let audioData = null;
    try {
      audioData = await audioService.stopRecording();
    } catch (err) {
      console.warn('Native stopRecording error:', err);
    }

    // Plays from the local file until the outbox has uploaded it
    const localUri = audioData?.uri || null;
    if (!localUri) {
      // Nothing was recorded (or it was too big to prepare): don't send a voice note without sound
      appAlert('Voice note not sent', 'It couldn’t be recorded. Try again.', [{ text: 'OK' }]);
      return;
    }
    sendMessage(
      `🎙️ Voice message (${formattedDuration})`,
      {
        type: 'audio',
        duration: formattedDuration,
        seconds: finalSec,
        media_url: localUri,
        uri: localUri,
      },
      audioData?.base64 ? { kind: 'audio', base64: audioData.base64, seconds: finalSec, fileUri: localUri } : null
    );
    if (reachedLimit) {
      const minutes = MAX_VOICE_NOTE_SECONDS / 60;
      appAlert('Voice note sent', `Voice notes can be up to ${minutes} minutes, so this one was sent when it reached ${fmtDuration(MAX_VOICE_NOTE_SECONDS)}.`, [{ text: 'OK' }]);
    }
  };

  // The send button (its press event isn't a "reached the limit" flag)
  const handleSendAudioRecord = () => finishRecording(false);

  // At the length limit the note is sent as it is (the recorder has stopped by itself by then)
  useEffect(() => {
    if (isRecordingAudio && recordingSeconds >= MAX_VOICE_NOTE_SECONDS) finishRecording(true);
    // only when the time changes; finishRecording is recreated on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecordingAudio, recordingSeconds]);

  const runSimulatedAudioProgress = (msgId, seconds, durationStr) => {
    let totalSec = parseInt(seconds, 10);
    if (isNaN(totalSec) || totalSec <= 0) {
      if (durationStr && typeof durationStr === 'string') {
        const parts = durationStr.split(':');
        if (parts.length === 2) totalSec = parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
      }
    }
    const finalDurationSec = Math.max(totalSec || 5, 2);
    const tickMs = 100;
    const step = 1 / ((finalDurationSec * 1000) / tickMs);

    let current = 0;
    audioPlayIntervalRef.current = setInterval(() => {
      current += step;
      if (current >= 1) {
        clearInterval(audioPlayIntervalRef.current);
        audioPlayIntervalRef.current = null;
        setPlayingAudioId(null);
        setAudioPlaybackProgress((prev) => ({ ...prev, [msgId]: 0 }));
        try {
          Vibration.vibrate(40);
        } catch (_) { }
      } else {
        setAudioPlaybackProgress((prev) => ({ ...prev, [msgId]: current }));
      }
    }, tickMs);
  };

  const handleTogglePlayAudio = (item) => {
    const msgId = item.id;
    const metadata = item.metadata;
    const seconds = metadata?.seconds || 6;
    const durationStr = metadata?.duration || '0:06';
    const mediaUrl = resolveAudioUrl(metadata?.media_url || metadata?.uri || metadata?.base64);

    // tapping the playing note pauses it
    if (playingAudioId === msgId) {
      audioService.stopAudio();
      if (audioPlayIntervalRef.current) {
        clearInterval(audioPlayIntervalRef.current);
        audioPlayIntervalRef.current = null;
      }
      setPlayingAudioId(null);
      try {
        Vibration.vibrate(25);
      } catch (_) { }
      return;
    }

    // stop whatever else was playing
    audioService.stopAudio();
    if (audioPlayIntervalRef.current) {
      clearInterval(audioPlayIntervalRef.current);
      audioPlayIntervalRef.current = null;
    }

    setPlayingAudioId(msgId);
    try {
      Vibration.vibrate(35);
    } catch (_) { }
    setAudioPlaybackProgress((prev) => ({ ...prev, [msgId]: 0 }));

    if (mediaUrl) {
      audioService.playAudio(
        mediaUrl,
        (prog) => setAudioPlaybackProgress((prev) => ({ ...prev, [msgId]: prog })),
        () => {
          setPlayingAudioId(null);
          setAudioPlaybackProgress((prev) => ({ ...prev, [msgId]: 0 }));
          try {
            Vibration.vibrate(40);
          } catch (_) { }
        },
        (err) => {
          console.warn('Audio play error, falling back to simulated playback:', err);
          runSimulatedAudioProgress(msgId, seconds, durationStr);
        }
      );
    } else {
      runSimulatedAudioProgress(msgId, seconds, durationStr);
    }
  };

  return {
    isRecordingAudio,
    recordingSeconds,
    recordPulseAnim,
    playingAudioId,
    audioPlaybackProgress,
    voiceSpeed,
    handleNextVoiceSpeed,
    handleStartAudioRecord,
    handleCancelAudioRecord,
    handleSendAudioRecord,
    handleTogglePlayAudio,
  };
}
