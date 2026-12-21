/**
 * Pocket Audio Service
 * Native Android/iOS Audio Recorder & Player Engine with Cloud Media Streaming.
 */

import { NativeModules, NativeEventEmitter, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { uploadAudioApi } from './api';

const { AudioModule } = NativeModules;
const audioEmitter = AudioModule ? new NativeEventEmitter(AudioModule) : null;

// How fast voice notes play: tapping the speed goes round these. The choice is kept on this phone.
export const VOICE_SPEEDS = [1, 1.5, 2];
const SPEED_KEY = 'flick_voice_speed';
const PROGRESS_TICK_MS = 100;
// The player says when a note has ended. If it never does, the bubble stops this long after the
// note should have ended (a slow connection can make it play longer than its length)
const END_GRACE_MS = 20000;

class AudioService {
  constructor() {
    this.speed = 1;
    this.speedLoaded = null;
    this.activePlayerListeners = [];
    this.playbackInterval = null;
    this.isNativeAvailable = !!AudioModule;
    this.callAudioListener = null;
    // A voice note is being recorded (short sounds such as the love chime must not play then)
    this.recording = false;
  }

  /**
   * Starts microphone recording to a high quality .m4a AAC file.
   */
  async startRecording() {
    if (!this.isNativeAvailable) {
      console.log('[AudioService] Native AudioModule not available (running in web/mock mode)');
      return { uri: 'mock_audio.m4a', filePath: 'mock_audio.m4a' };
    }
    try {
      this.recording = true;
      return await AudioModule.startRecording();
    } catch (error) {
      this.recording = false;
      console.warn('[AudioService] startRecording error:', error);
      throw error;
    }
  }

  /**
   * Stops recording and returns file path, duration, and Base64 audio payload.
   */
  async stopRecording() {
    if (!this.isNativeAvailable) {
      return { duration: 4, uri: 'mock_audio.m4a', base64: null };
    }
    try {
      return await AudioModule.stopRecording();
    } catch (error) {
      console.warn('[AudioService] stopRecording error:', error);
      throw error;
    } finally {
      this.recording = false;
    }
  }

  /** Can this build change the speed? (Not before the app was updated with the native part.) */
  canChangeSpeed() {
    return this.isNativeAvailable && typeof AudioModule.setPlaybackSpeed === 'function';
  }

  /** The speed voice notes play at, as chosen last time. */
  async loadSpeed() {
    if (!this.speedLoaded) {
      this.speedLoaded = (async () => {
        try {
          const saved = Number(await AsyncStorage.getItem(SPEED_KEY));
          if (VOICE_SPEEDS.includes(saved)) this.speed = saved;
        } catch (_) {}
        if (this.speed !== 1 && this.canChangeSpeed()) await AudioModule.setPlaybackSpeed(this.speed).catch(() => {});
      })();
    }
    await this.speedLoaded;
    return this.speed;
  }

  /** 1 → 1.5 → 2 → 1, also while a note is playing. Returns the new speed. */
  nextSpeed() {
    if (!this.canChangeSpeed()) return this.speed;
    this.speed = VOICE_SPEEDS[(VOICE_SPEEDS.indexOf(this.speed) + 1) % VOICE_SPEEDS.length];
    AudioModule.setPlaybackSpeed(this.speed).catch(() => {});
    AsyncStorage.setItem(SPEED_KEY, String(this.speed)).catch(() => {});
    return this.speed;
  }

  /** True while a voice note plays (or is paused) or is being recorded. */
  isBusy() {
    return this.recording || !!this.playbackInterval || this.activePlayerListeners.length > 0;
  }

  /**
   * Uploads recorded audio to Cloud Backend and returns accessible streaming URL.
   */
  async uploadVoiceNote(audioData, durationSeconds) {
    if (!audioData) return null;
    try {
      const base64Data = audioData.base64 || audioData;
      if (base64Data) {
        const uploadResult = await uploadAudioApi(base64Data, durationSeconds || audioData.duration || 0);
        if (uploadResult?.media_url) {
          return uploadResult.media_url;
        }
      }
      return audioData.uri || null;
    } catch (e) {
      console.warn('[AudioService] uploadVoiceNote error:', e);
      return audioData.uri || null;
    }
  }

  /**
   * Streams and plays audio through device speaker.
   */
  async playAudio(uriOrUrl, onProgress = null, onComplete = null, onError = null) {
    this.stopAudio();

    if (!uriOrUrl) return false;

    if (!this.isNativeAvailable) {
      console.log('[AudioService] Mock playing audio:', uriOrUrl);
      return true;
    }

    try {
      // 1. Listen for native playback completion
      if (audioEmitter) {
        const sub = audioEmitter.addListener('onAudioPlaybackComplete', () => {
          this.cleanupPlayback();
          if (typeof onComplete === 'function') onComplete();
        });
        const errSub = audioEmitter.addListener('onAudioPlaybackError', (err) => {
          this.cleanupPlayback();
          if (typeof onError === 'function') onError(err);
        });
        this.activePlayerListeners.push(sub, errSub);
      }

      // 2. Start native playback (at the chosen speed)
      await this.loadSpeed();
      const playInfo = await AudioModule.playAudio(uriOrUrl);
      const durationMs = Math.max(playInfo?.durationMs || (playInfo?.durationSeconds || 5) * 1000, 500);

      // 3. Track smooth progress updates for waveform animation
      if (typeof onProgress === 'function') {
        let playedMs = 0;
        let last = Date.now();
        clearInterval(this.playbackInterval);
        this.playbackInterval = setInterval(() => {
          const now = Date.now();
          playedMs += (now - last) * (this.canChangeSpeed() ? this.speed : 1);
          last = now;
          if (playedMs >= durationMs + END_GRACE_MS) {
            this.stopAudio();
            if (typeof onComplete === 'function') onComplete();
          } else {
            onProgress(Math.min(playedMs / durationMs, 1));
          }
        }, PROGRESS_TICK_MS);
      }

      return true;
    } catch (error) {
      console.warn('[AudioService] playAudio error:', error);
      this.cleanupPlayback();
      if (typeof onError === 'function') onError(error);
      return false;
    }
  }

  pauseAudio() {
    if (this.isNativeAvailable) {
      AudioModule.pauseAudio().catch(() => {});
    }
    if (this.playbackInterval) {
      clearInterval(this.playbackInterval);
      this.playbackInterval = null;
    }
  }

  resumeAudio() {
    if (this.isNativeAvailable) {
      AudioModule.resumeAudio().catch(() => {});
    }
  }

  stopAudio() {
    this.cleanupPlayback();
    if (this.isNativeAvailable) {
      AudioModule.stopAudio().catch(() => {});
    }
  }

  cleanupPlayback() {
    if (this.playbackInterval) {
      clearInterval(this.playbackInterval);
      this.playbackInterval = null;
    }
    this.activePlayerListeners.forEach((sub) => {
      try {
        sub.remove();
      } catch (_) {}
    });
    this.activePlayerListeners = [];
  }

  // ---------------------------------------------------------------------------
  // Call Ringtones
  // ---------------------------------------------------------------------------
  playRingtone(isOutgoing = true) {
    if (this.isNativeAvailable) {
      AudioModule.playRingtone(isOutgoing).catch(() => {});
    }
  }

  stopRingtone() {
    if (this.isNativeAvailable) {
      AudioModule.stopRingtone().catch(() => {});
    }
  }

  setSpeakerphoneOn(enabled = true) {
    if (this.isNativeAvailable && AudioModule.setSpeakerphoneOn) {
      AudioModule.setSpeakerphoneOn(enabled).catch(() => {});
    }
  }

  setMicrophoneMute(muted = true) {
    if (this.isNativeAvailable && AudioModule.setMicrophoneMute) {
      AudioModule.setMicrophoneMute(muted).catch(() => {});
    }
  }

  // ---------------------------------------------------------------------------
  // Full-Duplex Real-Time Voice Call Audio Streaming
  // ---------------------------------------------------------------------------
  async startCallAudio(onAudioChunk = null) {
    this.stopRingtone();
    if (!this.isNativeAvailable || !AudioModule.startCallAudio) {
      console.log('[AudioService] Call audio mock started (native module not available)');
      return true;
    }

    try {
      if (this.callAudioListener) {
        this.callAudioListener.remove();
        this.callAudioListener = null;
      }

      if (audioEmitter && typeof onAudioChunk === 'function') {
        this.callAudioListener = audioEmitter.addListener('onCallAudioChunk', (event) => {
          if (event?.chunk) {
            onAudioChunk(event.chunk);
          }
        });
      }

      await AudioModule.startCallAudio();
      return true;
    } catch (e) {
      console.warn('[AudioService] startCallAudio error:', e);
      return false;
    }
  }

  playCallAudioChunk(base64Chunk) {
    if (!base64Chunk || !this.isNativeAvailable || !AudioModule.playCallAudioChunk) return;
    try {
      AudioModule.playCallAudioChunk(base64Chunk).catch(() => {});
    } catch (_) {}
  }

  async stopCallAudio() {
    if (this.callAudioListener) {
      try {
        this.callAudioListener.remove();
      } catch (_) {}
      this.callAudioListener = null;
    }

    if (this.isNativeAvailable && AudioModule.stopCallAudio) {
      try {
        await AudioModule.stopCallAudio();
      } catch (_) {}
    }
  }
}

export const audioService = new AudioService();
