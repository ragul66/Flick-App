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
 */

import { mediaDevices, RTCIceCandidate, RTCPeerConnection, RTCSessionDescription } from 'react-native-webrtc';
import { getIceServersApi } from './api';

const FALLBACK_ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

// Echo cancellation / noise suppression on; video capped at 720p30 for smooth, low-latency calls
const AUDIO_CONSTRAINTS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const VIDEO_CONSTRAINTS = {
  facingMode: 'user',
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30, max: 30 },
};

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
  constructor({ callId, peerId, video, sendSignal, onLocalStream, onRemoteStream, onState, signalingReady = false }) {
    this.callId = callId;
    this.peerId = peerId;
    this.video = !!video;
    this.sendSignal = sendSignal; // (type, data) -> void, over the live socket
    this.onLocalStream = onLocalStream;
    this.onRemoteStream = onRemoteStream;
    this.onState = onState; // 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'closed'
    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
    this.pendingCandidates = [];
    // Our own network candidates wait until the server knows the call: the caller finds them
    // before the offer reaches the server, and candidates for an unknown call are refused
    this.signalingReady = !!signalingReady;
    this.outgoingCandidates = [];
    this.closed = false;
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

    (await this.openMedia()).getTracks().forEach((track) => pc.addTrack(track, this.localStream));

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
    const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: this.video });
    await pc.setLocalDescription(offer);
    return offer.sdp;
  }

  /** Callee: takes the caller's offer and returns the answer to send back. */
  async acceptOffer(offerSdp) {
    const pc = await this.createPeer();
    await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: offerSdp }));
    await this.flushCandidates();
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

  setMuted(muted) {
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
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

  close() {
    if (this.closed) return;
    this.closed = true;
    this.onState?.('closed');
    releaseStream(this.localStream);
    try {
      this.pc?.close();
    } catch (_) {}
    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
  }
}
