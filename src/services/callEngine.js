/**
 * WebRTC call engine (voice and video).
 *
 * Audio and video go directly between the two phones (peer-to-peer), encrypted with
 * DTLS-SRTP, so they are end-to-end encrypted and never pass through our server. The server
 * only relays the small setup messages (offer, answer, network candidates); a TURN relay, if
 * configured, only ever forwards encrypted packets.
 *
 * One CallConnection per call:
 *   const call = new CallConnection({ callId, peerId, video, onRemoteStream, onState, sendSignal });
 *   await call.openMedia();                    // camera / microphone
 *   const sdp = await call.createOffer();      // caller
 *   const sdp = await call.acceptOffer(offer); // callee
 *   call.setSignalingReady();                  // caller: once the server has the call (sends queued candidates)
 *   await call.applyAnswer(answerSdp);         // caller, when the answer arrives
 *   call.addRemoteCandidate(candidate);        // both, as candidates arrive
 *   call.close();
 *
 * Sharing the screen (startScreenShare) changes nothing about the encryption or the connection:
 * the screen takes the camera's place in the picture that's already being sent, so it stays in
 * step with the sound, and the movie's sound is mixed into the call's own. The camera moves to a
 * second, small picture (the "face slot") that every video call sets up when it starts.
 */

import {
  mediaDevices,
  MediaStream,
  RTCIceCandidate,
  RTCPeerConnection,
  RTCSessionDescription,
} from '@stream-io/react-native-webrtc';
import { getIceServersApi } from './api';
import { screenShare } from './screenShare';

const FALLBACK_ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

// Echo cancellation / noise suppression on; video capped at 720p30 for smooth, low-latency calls
const AUDIO_CONSTRAINTS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const VIDEO_CONSTRAINTS = {
  facingMode: 'user',
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30, max: 30 },
};

// The noise filter takes music for noise, and the volume control makes a movie swell and fade
const MOVIE_AUDIO_CONSTRAINTS = { ...AUDIO_CONSTRAINTS, noiseSuppression: false, autoGainControl: false };

// What each picture and the sound may use. {}: whatever the network allows, as in any call
const CAMERA = {};
const SHARED_SCREEN = { maxBitrate: 3000000, maxFramerate: 30 };
const SMALL_FACE = { maxBitrate: 300000, maxFramerate: 15, scaleResolutionDownBy: 3 };
const VOICE = {};
const VOICE_AND_MOVIE = { maxBitrate: 96000 };

let iceCache = { servers: null, expiresAt: 0 };

// Thrown by a setup step that finishes after the call was hung up
export const CALL_CLOSED = 'Call closed';

/** Switches the microphone / camera of `stream` off. */
function releaseStream(stream) {
  try {
    stream?.getTracks().forEach((t) => t.stop());
    stream?.release?.();
  } catch (_) {}
}

async function limitSender(sender, limits) {
  try {
    const params = sender.getParameters();
    if (!params?.encodings?.length) return;
    Object.assign(params.encodings[0], { maxBitrate: null, maxFramerate: null, scaleResolutionDownBy: null, ...limits });
    // On a weak network a movie gets softer, it doesn't stutter
    if (sender.track?.kind === 'video') params.degradationPreference = 'maintain-framerate';
    await sender.setParameters(params);
  } catch (e) {
    console.warn('[Call] setting limits failed:', e?.message);
  }
}

/** STUN/TURN servers from our backend (TURN credentials are short-lived), cached for the session. */
export async function getIceServers() {
  if (iceCache.servers && Date.now() < iceCache.expiresAt) return iceCache.servers;
  const res = await getIceServersApi();
  if (res?.ice_servers?.length) {
    iceCache = { servers: res.ice_servers, expiresAt: Date.now() + Math.max(60, (res.ttl || 3600) - 300) * 1000 };
    return res.ice_servers;
  }
  return FALLBACK_ICE_SERVERS;
}

export class CallConnection {
  constructor({ callId, peerId, video, sendSignal, onLocalStream, onRemoteStream, onState, onScreenShare, signalingReady = false }) {
    this.callId = callId;
    this.peerId = peerId;
    this.video = !!video;
    this.sendSignal = sendSignal; // (type, data) -> void, over the live socket
    this.onLocalStream = onLocalStream;
    this.onRemoteStream = onRemoteStream;
    this.onState = onState; // 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'closed'
    this.onScreenShare = onScreenShare; // (true | false): this phone's screen is being shared, or no longer
    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
    this.pendingCandidates = [];
    // Our own network candidates wait until the server knows the call: the caller finds them
    // before the offer reaches the server, and candidates for an unknown call are refused
    this.signalingReady = !!signalingReady;
    this.outgoingCandidates = [];
    this.closed = false;
    this.muted = false;
    this.audioSender = null;
    this.videoSender = null; // your camera, or the shared screen
    this.faceSlot = null; // your camera while the screen is shared
    this.remoteFace = null;
    this.screenStream = null;
    this.startingShare = false;
    this.movieSound = false;
    this.shareWork = Promise.resolve();
  }

  /** The server has the call now: send the candidates found so far, and the rest as they come. */
  setSignalingReady() {
    if (this.signalingReady || this.closed) return;
    this.signalingReady = true;
    this.outgoingCandidates.splice(0).forEach((candidate) => this.emitCandidate(candidate));
  }

  emitCandidate(candidate) {
    this.sendSignal('call_ice_candidate', { call_id: this.callId, candidate });
  }

  /** Opens the microphone (and camera for video calls). Throws if permission is denied. */
  async openMedia() {
    if (this.localStream) return this.localStream;
    const stream = await mediaDevices.getUserMedia({
      audio: AUDIO_CONSTRAINTS,
      video: this.video ? VIDEO_CONSTRAINTS : false,
    });
    if (this.closed) {
      // Hung up while the microphone / camera was opening: close() has already run, so switch
      // them off here, or they'd stay on (and the phone's privacy dot lit) until the app is killed
      releaseStream(stream);
      throw new Error(CALL_CLOSED);
    }
    this.localStream = stream;
    this.onLocalStream?.(stream);
    return stream;
  }

  async createPeer() {
    if (this.pc) return this.pc;
    const iceServers = await getIceServers();
    // Hung up while the servers were loading: start no connection and open no microphone
    if (this.closed) throw new Error(CALL_CLOSED);
    const pc = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle', iceCandidatePoolSize: 2 });
    this.pc = pc;

    (await this.openMedia()).getTracks().forEach((track) => {
      const sender = pc.addTrack(track, this.localStream);
      if (track.kind === 'audio') this.audioSender = sender;
      else this.videoSender = sender;
    });

    pc.addEventListener('icecandidate', (e) => {
      // Trickle ICE: send each network path as soon as it's found, for the fastest connect
      if (e.candidate && !this.closed) {
        const candidate = e.candidate.toJSON?.() || e.candidate;
        if (this.signalingReady) this.emitCandidate(candidate);
        else this.outgoingCandidates.push(candidate);
      }
    });
    pc.addEventListener('track', (e) => {
      const stream = e.streams?.[0];
      if (stream && stream !== this.remoteStream) {
        this.remoteStream = stream;
        this.onRemoteStream?.(stream);
      }
    });
    pc.addEventListener('connectionstatechange', () => this.reportState(pc.connectionState));
    pc.addEventListener('iceconnectionstatechange', () => {
      // Some Android builds only report ICE state; map it onto the same states
      const s = pc.iceConnectionState;
      if (s === 'checking') this.reportState('connecting');
      else if (s === 'connected' || s === 'completed') this.reportState('connected');
      else if (s === 'disconnected') this.reportState('disconnected');
      else if (s === 'failed') this.reportState('failed');
    });
    return pc;
  }

  reportState(state) {
    if (this.closed) return;
    const mapped = state === 'disconnected' ? 'reconnecting' : state;
    if (mapped !== this.lastState && ['connecting', 'connected', 'reconnecting', 'failed'].includes(mapped)) {
      this.lastState = mapped;
      this.onState?.(mapped);
    }
  }

  /** Caller: creates the WebRTC offer to send with the call. */
  async createOffer() {
    const pc = await this.createPeer();
    // Empty until someone shares their screen. Without a stream of its own, so that older versions
    // of Flick, which don't know it, leave it alone
    if (this.video) this.faceSlot = pc.addTransceiver('video', { direction: 'sendrecv', streams: [] });
    const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: this.video });
    await pc.setLocalDescription(offer);
    return offer.sdp;
  }

  /** Callee: takes the caller's offer and returns the answer to send back. */
  async acceptOffer(offerSdp) {
    const pc = await this.createPeer();
    await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: offerSdp }));
    await this.flushCandidates();
    if (this.video) {
      this.faceSlot =
        pc.getTransceivers().find((t) => t.receiver?.track?.kind === 'video' && t.sender?.id !== this.videoSender?.id) || null;
      if (this.faceSlot) this.faceSlot.direction = 'sendrecv';
    }
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    return answer.sdp;
  }

  /** Caller: applies the callee's answer. */
  async applyAnswer(answerSdp) {
    if (!this.pc || this.pc.remoteDescription) return;
    await this.pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: answerSdp }));
    await this.flushCandidates();
  }

  /** Network candidates can arrive before the other side's description; queue them until then. */
  async addRemoteCandidate(candidate) {
    if (!candidate || this.closed) return;
    if (!this.pc || !this.pc.remoteDescription) {
      this.pendingCandidates.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (e) {
      console.warn('[Call] addIceCandidate failed:', e?.message);
    }
  }

  async flushCandidates() {
    const queued = this.pendingCandidates.splice(0);
    for (const c of queued) await this.addRemoteCandidate(c);
  }

  async setMuted(muted) {
    this.muted = !!muted;
    await this.applyMute();
  }

  async applyMute() {
    const setTrack = (on) =>
      this.localStream?.getAudioTracks().forEach((t) => {
        t.enabled = on;
      });
    // While a movie's sound is shared, only the microphone goes silent. Always the microphone
    // first: nobody may hear a word between the two steps
    if (this.movieSound && (await screenShare.setMicMuted(this.muted))) setTrack(true);
    else setTrack(!this.muted);
  }

  setCameraOff(off) {
    this.localStream?.getVideoTracks().forEach((t) => {
      t.enabled = !off;
    });
  }

  switchCamera() {
    const track = this.localStream?.getVideoTracks()[0];
    try {
      track?._switchCamera();
    } catch (e) {
      console.warn('[Call] switch camera failed:', e?.message);
    }
  }

  /* -------------------------- sharing the screen -------------------------- */

  /** Both phones know the face slot, so faces stay in view next to the movie. */
  get facesWithMovie() {
    return this.faceSlot?.currentDirection === 'sendrecv';
  }

  /** The other person's face while they share their screen (null: their Flick doesn't send one). */
  getRemoteFace() {
    const track = this.facesWithMovie ? this.faceSlot.receiver?.track : null;
    if (track && !this.remoteFace) this.remoteFace = new MediaStream([track]);
    return this.remoteFace;
  }

  /** Starting and stopping never overlap, whoever asks for it. */
  inShareOrder(work) {
    this.shareWork = this.shareWork.then(work).catch((e) => console.warn('[Call] screen sharing:', e?.message));
    return this.shareWork;
  }

  /**
   * Shares this phone's screen: `wholeScreen`, or one app. The phone asks for a confirmation first,
   * every time. Resolves 'on', 'cancelled' (the person said no) or 'failed'.
   */
  async startScreenShare({ sound, wholeScreen, name }) {
    if (this.closed || !this.videoSender || this.screenStream || this.startingShare) return 'cancelled';
    this.startingShare = true;
    let stream = null;
    let result = 'failed';
    try {
      if (await screenShare.prepare(name)) stream = await mediaDevices.getDisplayMedia(screenShare.constraints({ wholeScreen }));
    } catch (e) {
      if (/NotAllowed/.test(`${e?.name} ${e?.message}`)) result = 'cancelled';
      else console.warn('[Call] screen sharing failed:', e?.message);
    }
    if (stream && (this.closed || !this.startingShare)) {
      // Hung up, or the other person started sharing, while the phone was asking
      releaseStream(stream);
      stream = null;
      result = 'cancelled';
    }
    this.startingShare = false;
    if (!stream) {
      await screenShare.stop();
      return result;
    }

    const [track] = stream.getVideoTracks();
    this.screenStream = stream;
    // Ended by the notification's Stop button, by Android's own, or by locking the phone
    track.addEventListener('ended', () => this.stopScreenShare());
    await this.inShareOrder(async () => {
      if (this.screenStream !== stream) return;
      this.movieSound = await screenShare.attach(track.id, sound);
      if (this.movieSound) {
        await this.applyMute();
        await this.useMicrophone(MOVIE_AUDIO_CONSTRAINTS, VOICE_AND_MOVIE);
      }
      if (this.closed) return;
      await this.videoSender.replaceTrack(track);
      await limitSender(this.videoSender, SHARED_SCREEN);
      if (this.facesWithMovie) {
        await this.faceSlot.sender.replaceTrack(this.localStream?.getVideoTracks()[0] || null);
        await limitSender(this.faceSlot.sender, SMALL_FACE);
      }
      this.onScreenShare?.(true);
    });
    return this.screenStream === stream ? 'on' : 'cancelled';
  }

  /** The phone may still be asking for the confirmation: then nothing is shared once it's given. */
  stopScreenShare() {
    this.startingShare = false;
    return this.inShareOrder(async () => {
      const stream = this.screenStream;
      if (!stream || this.closed) return;
      this.screenStream = null;
      await this.videoSender.replaceTrack(this.localStream?.getVideoTracks()[0] || null);
      await this.faceSlot?.sender.replaceTrack(null);
      releaseStream(stream);
      await limitSender(this.videoSender, CAMERA);
      if (this.movieSound) {
        this.movieSound = false;
        await this.applyMute(); // muted as in any call, before the microphone itself is switched on again
        await this.useMicrophone(AUDIO_CONSTRAINTS, VOICE);
      }
      await screenShare.stop();
      this.onScreenShare?.(false);
    });
  }

  /** The same microphone with other filters: they can only be chosen when it's opened. */
  async useMicrophone(constraints, limits) {
    try {
      const fresh = await mediaDevices.getUserMedia({ audio: constraints, video: false });
      const [track] = fresh.getAudioTracks();
      fresh.release(false); // only the wrapper: the track joins the call's own stream
      const [old] = this.localStream?.getAudioTracks() || [];
      if (this.closed || !old) {
        track.stop();
        track.release();
        return;
      }
      track.enabled = old.enabled;
      await this.audioSender.replaceTrack(track);
      this.localStream?.removeTrack(old);
      this.localStream?.addTrack(track);
      old.stop();
      old.release();
    } catch (e) {
      console.warn('[Call] microphone settings not changed:', e?.message);
    }
    await limitSender(this.audioSender, limits);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.onState?.('closed');
    if (this.screenStream || this.startingShare) screenShare.stop();
    this.startingShare = false;
    releaseStream(this.screenStream);
    this.screenStream = null;
    this.remoteFace?.release(false);
    this.remoteFace = null;
    releaseStream(this.localStream);
    try {
      this.pc?.close();
    } catch (_) {}
    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
  }
}
