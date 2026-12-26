// Fake WebRTC so the call engine's logic can be tested without a phone
const mockPeers = [];
jest.mock('@stream-io/react-native-webrtc', () => {
  class FakeTrack {
    constructor(kind) {
      this.kind = kind;
      this.enabled = true;
      this.stopped = false;
      this.switched = 0;
      this.id = `${kind}-${(FakeTrack.count = (FakeTrack.count || 0) + 1)}`;
      this.listeners = {};
    }
    addEventListener(name, fn) {
      this.listeners[name] = fn;
    }
    stop() {
      this.stopped = true;
    }
    release() {
      this.released = true;
    }
    _switchCamera() {
      this.switched += 1;
    }
  }
  class FakeStream {
    constructor(video, audio = true) {
      this.tracks = Array.isArray(video)
        ? video
        : [...(audio ? [new FakeTrack('audio')] : []), ...(video ? [new FakeTrack('video')] : [])];
      this.released = false;
    }
    getTracks() {
      return this.tracks;
    }
    addTrack(track) {
      this.tracks = [...this.tracks, track];
    }
    removeTrack(track) {
      this.tracks = this.tracks.filter((t) => t !== track);
    }
    getAudioTracks() {
      return this.tracks.filter((t) => t.kind === 'audio');
    }
    getVideoTracks() {
      return this.tracks.filter((t) => t.kind === 'video');
    }
    release() {
      this.released = true;
    }
  }
  class FakeSender {
    constructor(track) {
      this.track = track;
      this.id = `sender-${(FakeSender.count = (FakeSender.count || 0) + 1)}`;
      this.params = { encodings: [{ active: true }] };
    }
    async replaceTrack(track) {
      this.track = track;
    }
    getParameters() {
      return this.params;
    }
    async setParameters(params) {
      this.params = params;
    }
  }
  const transceiver = (kind, track, direction) => ({
    sender: new FakeSender(track),
    receiver: { track: new FakeTrack(kind) },
    direction,
    currentDirection: null,
  });
  class FakePC {
    constructor(config) {
      this.config = config;
      this.listeners = {};
      this.added = [];
      this.transceivers = [];
      this.candidates = [];
      this.remoteDescription = null;
      this.localDescription = null;
      this.closed = false;
      mockPeers.push(this);
    }
    addEventListener(name, fn) {
      (this.listeners[name] = this.listeners[name] || []).push(fn);
    }
    emit(name, ev) {
      (this.listeners[name] || []).forEach((fn) => fn(ev));
    }
    addTrack(track) {
      this.added.push(track.kind);
      this.transceivers.push(transceiver(track.kind, track, 'sendrecv'));
      return this.transceivers[this.transceivers.length - 1].sender;
    }
    addTransceiver(kind, init) {
      this.transceivers.push({ ...transceiver(kind, null, init.direction), init });
      return this.transceivers[this.transceivers.length - 1];
    }
    getTransceivers() {
      return this.transceivers;
    }
    async createOffer(opts) {
      this.offerOpts = opts;
      return { type: 'offer', sdp: 'OFFER' };
    }
    async createAnswer() {
      return { type: 'answer', sdp: 'ANSWER' };
    }
    async setLocalDescription(d) {
      this.localDescription = d;
    }
    async setRemoteDescription(d) {
      this.remoteDescription = d;
      // The caller's Flick set up a place for small faces: it arrives as a picture we only receive
      if (d.sdp === 'OFFER-WITH-FACES') this.transceivers.push(transceiver('video', null, 'recvonly'));
    }
    async addIceCandidate(c) {
      this.candidates.push(c);
    }
    close() {
      this.closed = true;
    }
  }
  return {
    RTCPeerConnection: FakePC,
    RTCSessionDescription: function (d) {
      return d;
    },
    RTCIceCandidate: function (c) {
      return c;
    },
    MediaStream: FakeStream,
    mediaDevices: {
      getUserMedia: jest.fn(async ({ video }) => new FakeStream(!!video)),
      getDisplayMedia: jest.fn(async () => new FakeStream(true, false)),
    },
  };
});
jest.mock('../api', () => ({
  getIceServersApi: jest.fn(async () => ({
    ice_servers: [{ urls: ['stun:stun.example.org'] }, { urls: ['turn:t.example.org'], username: 'u', credential: 'c' }],
    ttl: 3600,
  })),
}));

jest.mock('../screenShare', () => ({
  screenShare: {
    prepare: jest.fn(async () => true),
    constraints: jest.fn(() => ({})),
    attach: jest.fn(async (id, sound) => sound),
    setMicMuted: jest.fn(async () => true),
    stop: jest.fn(async () => {}),
  },
}));

const { mediaDevices } = require('@stream-io/react-native-webrtc');
const { CallConnection } = require('../callEngine');
const { screenShare } = require('../screenShare');

const make = (opts = {}) => {
  const signals = [];
  const states = [];
  const conn = new CallConnection({
    callId: 'call_test_1',
    peerId: 'bob',
    video: true,
    sendSignal: (type, data) => signals.push({ type, data }),
    onState: (s) => states.push(s),
    ...opts,
  });
  return { conn, signals, states };
};

beforeEach(() => {
  mockPeers.length = 0;
  mediaDevices.getUserMedia.mockClear();
  mediaDevices.getDisplayMedia.mockClear();
  Object.values(screenShare).forEach((fn) => fn.mockClear());
});

test('caller: video call asks for camera + mic, uses our TURN servers, offers to receive video', async () => {
  const { conn } = make();
  const sdp = await conn.createOffer();
  expect(sdp).toBe('OFFER');
  expect(mediaDevices.getUserMedia).toHaveBeenCalledWith(
    expect.objectContaining({ audio: expect.any(Object), video: expect.objectContaining({ facingMode: 'user' }) })
  );
  const pc = mockPeers[0];
  expect(pc.config.iceServers.some((s) => s.username === 'u')).toBe(true);
  expect(pc.added).toEqual(['audio', 'video']);
  expect(pc.offerOpts).toEqual({ offerToReceiveAudio: true, offerToReceiveVideo: true });
});

test('voice call: microphone only, no video', async () => {
  const { conn } = make({ video: false });
  await conn.createOffer();
  expect(mediaDevices.getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ video: false }));
  expect(mockPeers[0].added).toEqual(['audio']);
});

test('network candidates that arrive before the answer are queued, then applied', async () => {
  const { conn } = make();
  await conn.createOffer();
  await conn.addRemoteCandidate({ candidate: 'early-1' });
  expect(mockPeers[0].candidates).toEqual([]); // no remote description yet
  await conn.applyAnswer('ANSWER-SDP');
  expect(mockPeers[0].remoteDescription).toEqual({ type: 'answer', sdp: 'ANSWER-SDP' });
  expect(mockPeers[0].candidates).toEqual([{ candidate: 'early-1' }]);
  await conn.addRemoteCandidate({ candidate: 'late-2' });
  expect(mockPeers[0].candidates).toHaveLength(2);
});

test('callee: answers the offer; own candidates are sent to the other side', async () => {
  const { conn, signals } = make({ signalingReady: true });
  const answer = await conn.acceptOffer('OFFER-SDP');
  expect(answer).toBe('ANSWER');
  expect(mockPeers[0].remoteDescription).toEqual({ type: 'offer', sdp: 'OFFER-SDP' });
  mockPeers[0].emit('icecandidate', { candidate: { candidate: 'mine' } });
  expect(signals).toEqual([{ type: 'call_ice_candidate', data: { call_id: 'call_test_1', candidate: { candidate: 'mine' } } }]);
});

test('remote video arrives and connection state is reported', async () => {
  const onRemoteStream = jest.fn();
  const { conn, states } = make({ onRemoteStream });
  await conn.createOffer();
  const remote = { id: 'remote' };
  mockPeers[0].emit('track', { streams: [remote] });
  expect(onRemoteStream).toHaveBeenCalledWith(remote);
  mockPeers[0].connectionState = 'connected';
  mockPeers[0].emit('connectionstatechange');
  mockPeers[0].connectionState = 'disconnected';
  mockPeers[0].emit('connectionstatechange');
  expect(states).toEqual(['connected', 'reconnecting']);
});

test('mute, camera off and flip only touch the right tracks', async () => {
  const { conn } = make();
  await conn.createOffer();
  const [audio, video] = conn.localStream.getTracks();
  conn.setMuted(true);
  expect(audio.enabled).toBe(false);
  expect(video.enabled).toBe(true);
  conn.setCameraOff(true);
  expect(video.enabled).toBe(false);
  conn.switchCamera();
  expect(video.switched).toBe(1);
});

test('hanging up stops the camera and microphone and closes the connection', async () => {
  const { conn, states } = make();
  await conn.createOffer();
  const tracks = conn.localStream.getTracks();
  const stream = conn.localStream;
  const pc = mockPeers[0];
  conn.close();
  expect(tracks.every((t) => t.stopped)).toBe(true);
  expect(stream.released).toBe(true);
  expect(pc.closed).toBe(true);
  expect(states).toContain('closed');
  await conn.addRemoteCandidate({ candidate: 'after-close' }); // ignored, no crash
});

test('caller: candidates found before the server has the call wait, then go out in order', async () => {
  // They used to be sent before the offer reached the server, which refused them and the
  // call screen hung up straight away
  const { conn, signals } = make();
  await conn.createOffer();
  mockPeers[0].emit('icecandidate', { candidate: { candidate: 'c1' } });
  mockPeers[0].emit('icecandidate', { candidate: { candidate: 'c2' } });
  expect(signals).toEqual([]);
  conn.setSignalingReady();
  mockPeers[0].emit('icecandidate', { candidate: { candidate: 'c3' } });
  expect(signals.map((x) => x.data.candidate.candidate)).toEqual(['c1', 'c2', 'c3']);
  conn.setSignalingReady(); // calling it again doesn't resend
  expect(signals).toHaveLength(3);
});

test('hanging up before the call is set up opens no microphone, camera or connection', async () => {
  const { conn } = make();
  const offer = conn.createOffer();
  conn.close(); // the red button while the servers are still loading
  await expect(offer).rejects.toThrow('Call closed');
  expect(mediaDevices.getUserMedia).not.toHaveBeenCalled();
  expect(mockPeers).toHaveLength(0);
});

test('hanging up while the camera is opening switches it straight off again', async () => {
  const realGetUserMedia = mediaDevices.getUserMedia.getMockImplementation();
  let finishOpening;
  mediaDevices.getUserMedia.mockImplementationOnce(
    (constraints) => new Promise((resolve) => {
      finishOpening = () => resolve(realGetUserMedia(constraints));
    })
  );
  const localStreams = [];
  const { conn } = make({ onLocalStream: (s) => localStreams.push(s) });
  const offer = conn.createOffer();
  await new Promise((r) => setTimeout(r, 0)); // servers loaded, camera opening
  expect(mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);

  conn.close();
  finishOpening();
  await expect(offer).rejects.toThrow('Call closed');

  const stream = await mediaDevices.getUserMedia.mock.results[0].value;
  expect(stream.getTracks().every((t) => t.stopped)).toBe(true);
  expect(stream.released).toBe(true);
  expect(mockPeers[0].closed).toBe(true);
  expect(conn.localStream).toBeNull();
  expect(localStreams).toEqual([]); // the screen never shows the preview of a call that's over
});

test('callee: the caller hanging up while the call is being answered leaves nothing open', async () => {
  const { conn } = make({ signalingReady: true });
  const answer = conn.acceptOffer('OFFER');
  conn.close();
  await expect(answer).rejects.toThrow('Call closed');
  expect(mediaDevices.getUserMedia).not.toHaveBeenCalled();
});

/* --------------------------- sharing the screen --------------------------- */

// A connected video call whose other side also knows small faces next to a movie
async function connected({ faces = true, ...opts } = {}) {
  const shared = [];
  const { conn } = make({ onScreenShare: (on) => shared.push(on), ...opts });
  await conn.createOffer();
  await conn.applyAnswer('ANSWER-SDP');
  conn.faceSlot.currentDirection = faces ? 'sendrecv' : 'sendonly';
  const [mic, camera] = conn.localStream.getTracks();
  return { conn, shared, mic, camera };
}

test('every video call offers a second picture for small faces, without a stream of its own', async () => {
  const { conn } = make();
  await conn.createOffer();
  expect(conn.faceSlot.init).toEqual({ direction: 'sendrecv', streams: [] });
  const voice = make({ video: false }).conn;
  await voice.createOffer();
  expect(voice.faceSlot).toBeNull();
});

test('callee: agrees to the faces picture, and manages without it when the caller has an older Flick', async () => {
  const { conn } = make({ signalingReady: true });
  await conn.acceptOffer('OFFER-WITH-FACES');
  expect(conn.faceSlot.direction).toBe('sendrecv');
  expect(conn.faceSlot.sender).not.toBe(conn.videoSender);
  const old = make({ signalingReady: true }).conn;
  await old.acceptOffer('OFFER-SDP');
  expect(old.faceSlot).toBeNull();
  expect(old.getRemoteFace()).toBeNull();
});

test('sharing: the screen takes the camera’s place, the camera becomes the small face, and back again', async () => {
  const { conn, shared, mic, camera } = await connected();
  expect(await conn.startScreenShare({ sound: true, name: 'Maya' })).toBe('on');
  const screen = conn.screenStream.getVideoTracks()[0];
  expect(conn.videoSender.track).toBe(screen);
  expect(conn.faceSlot.sender.track).toBe(camera);
  // The movie's sound needs a microphone without the noise filter
  expect(conn.audioSender.track).not.toBe(mic);
  expect(mic.stopped).toBe(true);
  expect(mediaDevices.getUserMedia.mock.calls[1][0].audio.noiseSuppression).toBe(false);
  expect(conn.audioSender.params.encodings[0].maxBitrate).toBe(96000);
  expect(shared).toEqual([true]);

  await conn.stopScreenShare();
  expect(conn.videoSender.track).toBe(camera);
  expect(conn.videoSender.params.encodings[0].maxBitrate).toBeNull();
  expect(conn.faceSlot.sender.track).toBeNull();
  expect(screen.stopped).toBe(true);
  expect(mediaDevices.getUserMedia.mock.calls[2][0].audio.noiseSuppression).toBe(true);
  expect(camera.stopped).toBe(false);
  expect(screenShare.stop).toHaveBeenCalled();
  expect(shared).toEqual([true, false]);
});

test('older Flick on the other side: it gets the movie, and no face it can’t show', async () => {
  const { conn } = await connected({ faces: false });
  await conn.startScreenShare({ sound: false, name: 'Maya' });
  expect(conn.videoSender.track).toBe(conn.screenStream.getVideoTracks()[0]);
  expect(conn.faceSlot.sender.track).toBeNull();
  expect(conn.getRemoteFace()).toBeNull();
});

test('muting while the movie plays: only the voice goes, and it stays muted when the sharing stops', async () => {
  const { conn } = await connected();
  await conn.startScreenShare({ sound: true, name: 'Maya' });
  await conn.setMuted(true);
  expect(screenShare.setMicMuted).toHaveBeenLastCalledWith(true);
  expect(conn.audioSender.track.enabled).toBe(true); // the movie goes on
  await conn.stopScreenShare();
  expect(conn.audioSender.track.enabled).toBe(false);
  expect(conn.localStream.getAudioTracks()).toEqual([conn.audioSender.track]);
});

test('already muted when the sharing starts: the microphone is silenced before the sound goes on', async () => {
  const { conn, mic } = await connected();
  await conn.setMuted(true);
  let voiceHeard = null;
  screenShare.setMicMuted.mockImplementationOnce(async () => {
    voiceHeard = mic.enabled;
    return true;
  });
  await conn.startScreenShare({ sound: true, name: 'Maya' });
  expect(voiceHeard).toBe(false);
  expect(conn.audioSender.track.enabled).toBe(true);
});

test('the phone can’t silence just the voice: the whole sound goes, never an open microphone', async () => {
  const { conn } = await connected();
  await conn.startScreenShare({ sound: true, name: 'Maya' });
  screenShare.setMicMuted.mockResolvedValueOnce(false);
  await conn.setMuted(true);
  expect(conn.audioSender.track.enabled).toBe(false);
});

test('saying no to the phone’s question shares nothing and leaves the call as it was', async () => {
  const { conn, shared, camera } = await connected();
  mediaDevices.getDisplayMedia.mockRejectedValueOnce(new Error('NotAllowedError'));
  expect(await conn.startScreenShare({ sound: true, name: 'Maya' })).toBe('cancelled');
  mediaDevices.getDisplayMedia.mockRejectedValueOnce(new Error('No current Activity.'));
  expect(await conn.startScreenShare({ sound: true, name: 'Maya' })).toBe('failed');
  screenShare.prepare.mockResolvedValueOnce(false);
  expect(await conn.startScreenShare({ sound: true, name: 'Maya' })).toBe('failed');
  expect(mediaDevices.getDisplayMedia).toHaveBeenCalledTimes(2);
  expect(conn.videoSender.track).toBe(camera);
  expect(screenShare.stop).toHaveBeenCalledTimes(3);
  expect(shared).toEqual([]);
});

test('stopped by the phone itself (its Stop button, or the screen was locked): the camera is back', async () => {
  const { conn, shared, camera } = await connected();
  await conn.startScreenShare({ sound: true, name: 'Maya' });
  conn.screenStream.getVideoTracks()[0].listeners.ended();
  await conn.shareWork;
  expect(conn.videoSender.track).toBe(camera);
  expect(shared).toEqual([true, false]);
});

test('hanging up, or the other person going first, while the phone is asking: the screen is never sent', async () => {
  for (const interrupt of ['close', 'stopScreenShare']) {
    const { conn, shared } = await connected();
    let allow;
    const real = mediaDevices.getDisplayMedia.getMockImplementation();
    mediaDevices.getDisplayMedia.mockImplementationOnce(() => new Promise((r) => { allow = r; }));
    const videoSender = conn.videoSender;
    const result = conn.startScreenShare({ sound: true, name: 'Maya' });
    await new Promise((r) => setTimeout(r, 0));
    conn[interrupt]();
    const screen = await real();
    allow(screen);
    expect(await result).toBe('cancelled');
    expect(screen.released).toBe(true);
    expect(videoSender.track).not.toBe(screen.getVideoTracks()[0]);
    expect(shared).toEqual([]);
  }
});

test('hanging up while sharing switches everything off', async () => {
  const { conn } = await connected();
  await conn.startScreenShare({ sound: true, name: 'Maya' });
  const screen = conn.screenStream;
  const local = conn.localStream;
  conn.close();
  expect(screen.released).toBe(true);
  expect(local.released).toBe(true);
  expect(screenShare.stop).toHaveBeenCalled();
});
