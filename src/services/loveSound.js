/**
 * The soft "love" sound for hugs, kisses, "Thinking of you" and love reactions: a gentle heartbeat
 * (ba-dum) followed by a two-note chime, about 0.9 s. It's generated here as a small WAV, so no
 * sound file has to be added to the app, and played by the app's own audio player.
 *
 * Android only. On iOS that player switches the phone to media playback, which would stop the
 * person's music and ignore the silent switch, so iPhones get the soft vibration only.
 *
 * Never plays while a voice note plays or records, during a call, in the background, or when
 * Settings → Notifications → "Love sounds" (or "Notification sound") is off.
 */

import { AppState, NativeModules, Platform } from 'react-native';
import { getPreferences } from '../theme/ThemeProvider';
import { audioService } from './audioService';
import { chatSocket } from './chatSocket';

const SAMPLE_RATE = 22050;
const DURATION_S = 0.95;
let cachedUri = null;

/** The sound's samples, -1…1. Exported for tests. */
export function loveSoundSamples() {
  const n = Math.round(SAMPLE_RATE * DURATION_S);
  const out = new Float32Array(n);
  const add = (start, length, fn) => {
    const s0 = Math.round(start * SAMPLE_RATE);
    const len = Math.round(length * SAMPLE_RATE);
    for (let i = 0; i < len && s0 + i < n; i++) out[s0 + i] += fn(i / SAMPLE_RATE);
  };
  const TAU = Math.PI * 2;
  // Heartbeat: two soft, round thumps (audible on phone speakers: 160-320 Hz)
  const thump = (gain) => (t) => gain * Math.exp(-t * 38) * (Math.sin(TAU * 160 * t) + 0.45 * Math.sin(TAU * 320 * t));
  add(0, 0.16, thump(0.42));
  add(0.17, 0.16, thump(0.32));
  // Chime: two bell-like notes with a gentle attack (C6, then G6)
  const bell = (freq, gain) => (t) =>
    gain * Math.min(1, t * 120) * Math.exp(-t * 6) * (Math.sin(TAU * freq * t) + 0.25 * Math.sin(TAU * freq * 2 * t));
  add(0.36, 0.55, bell(1046.5, 0.2));
  add(0.5, 0.45, bell(1568, 0.16));
  // Fade the very end so it never clicks
  const tail = Math.round(0.04 * SAMPLE_RATE);
  for (let i = 0; i < tail; i++) out[n - 1 - i] *= i / tail;
  return out;
}

/** 16-bit mono PCM WAV bytes for the samples. */
export function wavBytes(samples, sampleRate = SAMPLE_RATE) {
  const dataBytes = samples.length * 2;
  const buf = new Uint8Array(44 + dataBytes);
  const view = new DataView(buf.buffer);
  const ascii = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(v * 32767), true);
  }
  return buf;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64[(triple >> 18) & 63] + B64[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[triple & 63] : '=';
  }
  return out;
}

const soundUri = () => {
  if (!cachedUri) cachedUri = `data:audio/wav;base64,${toBase64(wavBytes(loveSoundSamples()))}`;
  return cachedUri;
};

/** Whether the love sound may play right now. */
export function canPlayLoveSound() {
  const prefs = getPreferences() || {};
  return (
    Platform.OS === 'android' &&
    !!NativeModules.AudioModule &&
    prefs.sound !== false &&
    prefs.loveSounds !== false &&
    AppState.currentState === 'active' &&
    !audioService.isBusy() &&
    !(typeof chatSocket.inCall === 'function' && chatSocket.inCall())
  );
}

export function playLoveSound() {
  if (!canPlayLoveSound()) return false;
  try {
    NativeModules.AudioModule.playAudio(soundUri()).catch(() => {});
    return true;
  } catch (_) {
    return false;
  }
}
