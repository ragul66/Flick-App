// Fake WebRTC so the call engine's logic can be tested without a phone
const mockPeers = [];
jest.mock('react-native-webrtc', () => {
  class FakeTrack {
    constructor(kind) {
      this.kind = kind;
      this.enabled = true;
      this.stopped = false;
      this.switched = 0;
    }
    stop() {
      this.stopped = true;
    }
    _switchCamera() {
      this.switched += 1;
    }
  }
  class FakeStream {
    constructor(video) {
      this.tracks = [new FakeTrack('audio'), ...(video ? [new FakeTrack('video')] : [])];
      this.released = false;
    }
    getTracks() {
      return this.tracks;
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
  class FakePC {
    constructor(config) {
      this.config = config;
      this.listeners = {};
      this.added = [];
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
    mediaDevices: { getUserMedia: jest.fn(async ({ video }) => new FakeStream(!!video)) },
  };
});
jest.mock('../api', () => ({
  getIceServersApi: jest.fn(async () => ({
    ice_servers: [{ urls: ['stun:stun.example.org'] }, { urls: ['turn:t.example.org'], username: 'u', credential: 'c' }],
    ttl: 3600,
  })),
}));

const { mediaDevices } = require('react-native-webrtc');
const { CallConnection } = require('../callEngine');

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
