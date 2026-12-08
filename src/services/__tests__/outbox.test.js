const mockStorage = new Map();

jest.mock('@react-native-async-storage/async-storage', () => ({
  setItem: jest.fn(async (k, v) => mockStorage.set(k, String(v))),
  getItem: jest.fn(async (k) => (mockStorage.has(k) ? mockStorage.get(k) : null)),
  removeItem: jest.fn(async (k) => mockStorage.delete(k)),
  multiRemove: jest.fn(async (keys) => keys.forEach((k) => mockStorage.delete(k))),
}));

const mockSocketListeners = new Set();
jest.mock('../chatSocket', () => ({
  chatSocket: {
    connected: false,
    isConnected() {
      return this.connected;
    },
    sendMessage: jest.fn(() => false),
    hurry: jest.fn(),
    addListener: (fn) => {
      mockSocketListeners.add(fn);
      return () => mockSocketListeners.delete(fn);
    },
  },
}));

jest.mock('../api', () => ({
  apiRequest: jest.fn(),
  apiUploadFile: jest.fn(),
  uploadTimeoutFor: (bytes = 0) => Math.round(Math.min(600000, Math.max(60000, 30000 + bytes * 0.4))),
  base64Bytes: (b64) => Math.floor((String(b64 || '').length * 3) / 4),
  MAX_DOCUMENT_BYTES: 50 * 1024 * 1024,
  MAX_DOCUMENT_LABEL: '50 MB',
  MAX_VIDEO_BYTES: 100 * 1024 * 1024,
  MAX_VIDEO_LABEL: '100 MB',
  BASE_URL: 'https://api.test',
}));

jest.mock('../localStorage', () => ({
  localStorageService: {
    getMessagesLocal: jest.fn(async () => []),
    saveMessagesLocal: jest.fn(async () => {}),
    addMeetingLocal: jest.fn(async () => {}),
  },
}));

const { apiRequest, apiUploadFile } = require('../api');
const { chatSocket } = require('../chatSocket');
const { outbox, OUTBOX_STATUS } = require('../outbox');

const response = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const networkDown = () => Promise.reject(new TypeError('Network request failed'));
const settle = () => new Promise((r) => setImmediate(r));
const flushAll = async () => {
  for (let i = 0; i < 10; i++) await settle();
};

let events;
beforeEach(async () => {
  await outbox.reset();
  mockStorage.clear();
  apiRequest.mockReset();
  apiUploadFile.mockReset();
  chatSocket.sendMessage.mockReset().mockReturnValue(false);
  chatSocket.hurry.mockReset();
  chatSocket.connected = false;
  events = [];
  outbox.listeners.clear();
  outbox.addListener((e) => events.push(e));
  await outbox.init('me');
});

test('offline: the message stays queued (and saved) instead of failing', async () => {
  apiRequest.mockImplementation(networkDown);
  await outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'hi' });
  await flushAll();

  expect(outbox.get('t1').state).toBe(OUTBOX_STATUS.QUEUED);
  expect(outbox.pendingCount()).toBe(1);
  expect(JSON.parse(mockStorage.get('@flick_outbox_v1:me'))[0].tempId).toBe('t1');
  expect(events.some((e) => e.type === 'status' && e.status === OUTBOX_STATUS.FAILED)).toBe(false);
});

test('back online: queued messages are sent in order with their client ids', async () => {
  apiRequest.mockImplementation(networkDown);
  await outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'first' });
  await outbox.enqueueMessage({ peerId: 'bob', tempId: 't2', text: 'second' });
  await flushAll();
  expect(outbox.pendingCount()).toBe(2);

  const sent = [];
  apiRequest.mockImplementation(async (path, { body }) => {
    sent.push(body.temp_msg_id);
    return response(200, { message_id: `srv_${body.temp_msg_id}`, status: 'SENT' });
  });
  outbox.flushNow(); // what a socket reconnect triggers
  await flushAll();

  expect(sent).toEqual(['t1', 't2']);
  expect(outbox.pendingCount()).toBe(0);
  const sentEvents = events.filter((e) => e.type === 'sent');
  expect(sentEvents.map((e) => e.messageId)).toEqual(['srv_t1', 'srv_t2']);
});

test('a permanent error marks only that message failed; the rest still send', async () => {
  apiRequest
    .mockResolvedValueOnce(response(400, { detail: 'Message too long' }))
    .mockResolvedValueOnce(response(200, { message_id: 'srv_t2' }));
  await outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'x' });
  await outbox.enqueueMessage({ peerId: 'bob', tempId: 't2', text: 'y' });
  await flushAll();

  expect(outbox.get('t1').state).toBe(OUTBOX_STATUS.FAILED);
  expect(outbox.get('t1').error).toBe('Message too long');
  expect(outbox.has('t2')).toBe(false);
});

test('server errors and rate limits are retried, not failed', async () => {
  apiRequest.mockResolvedValue(response(503));
  await outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'x' });
  await flushAll();
  expect(outbox.get('t1').state).toBe(OUTBOX_STATUS.QUEUED);

  apiRequest.mockResolvedValue(response(429));
  outbox.flushNow();
  await flushAll();
  expect(outbox.get('t1').state).toBe(OUTBOX_STATUS.QUEUED);
});

test('queued messages survive an app restart', async () => {
  apiRequest.mockImplementation(networkDown);
  await outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'hi' });
  await flushAll();

  // Simulate a cold start: drop memory, reload from storage
  outbox.userId = null;
  outbox.items = [];
  apiRequest.mockResolvedValue(response(200, { message_id: 'srv_t1' }));
  await outbox.init('me');
  await flushAll();

  expect(apiRequest).toHaveBeenLastCalledWith('/api/messages/send', expect.anything());
  expect(outbox.pendingCount()).toBe(0);
});

test('live socket: sent over the socket and confirmed by ack, no REST call', async () => {
  chatSocket.connected = true;
  chatSocket.sendMessage.mockImplementation((peer, text, tempId) => {
    setImmediate(() =>
      mockSocketListeners.forEach((l) =>
        l({ type: 'ack_sent', data: { temp_msg_id: tempId, message_id: 'srv_ws', status: 'DELIVERED' } })
      )
    );
    return true;
  });
  await outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'hi' });
  await flushAll();

  expect(apiRequest).not.toHaveBeenCalled();
  expect(events.find((e) => e.type === 'sent')).toMatchObject({ messageId: 'srv_ws', status: 'delivered' });
});

test('socket looks open but never acks (slow network): falls back to REST', async () => {
  jest.useFakeTimers();
  try {
    chatSocket.connected = true;
    chatSocket.sendMessage.mockReturnValue(true); // accepted, but no ack ever comes back
    apiRequest.mockResolvedValue(response(200, { message_id: 'srv_rest' }));
    const done = outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'hi' });
    await jest.advanceTimersByTimeAsync(8000);
    await done;
    await jest.advanceTimersByTimeAsync(10);

    expect(apiRequest).toHaveBeenCalledWith('/api/messages/send', expect.objectContaining({
      body: expect.objectContaining({ temp_msg_id: 't1' }),
    }));
    expect(outbox.pendingCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

/* ---- weak signal (a theatre): both ways at once, quick retries, send the moment it's back ---- */

const socketAck = (tempId, messageId) =>
  mockSocketListeners.forEach((fn) => fn({ type: 'ack_sent', data: { temp_msg_id: tempId, message_id: messageId, status: 'sent' } }));

test('no socket ack within ~2.5 s: HTTPS goes out too (not after 7-20 s)', async () => {
  jest.useFakeTimers();
  try {
    chatSocket.connected = true;
    chatSocket.sendMessage.mockReturnValue(true); // accepted, but no ack yet
    apiRequest.mockResolvedValue(response(200, { message_id: 'srv_rest' }));
    outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'hi' });
    await jest.advanceTimersByTimeAsync(2000);
    expect(apiRequest).not.toHaveBeenCalled(); // the socket gets its moment first
    await jest.advanceTimersByTimeAsync(700);
    expect(apiRequest).toHaveBeenCalledWith('/api/messages/send', expect.anything());
    await jest.advanceTimersByTimeAsync(10);
    expect(outbox.pendingCount()).toBe(0);
    expect(events.filter((e) => e.type === 'sent').map((e) => e.messageId)).toEqual(['srv_rest']);
  } finally {
    jest.useRealTimers();
  }
});

test('the socket ack can still win while the HTTPS request is stuck', async () => {
  jest.useFakeTimers();
  try {
    chatSocket.connected = true;
    chatSocket.sendMessage.mockReturnValue(true);
    apiRequest.mockImplementation(() => new Promise(() => {})); // HTTPS hangs (weak signal)
    outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'hi' });
    await jest.advanceTimersByTimeAsync(3000); // both are out now
    expect(apiRequest).toHaveBeenCalled();
    socketAck('t1', 'srv_ws');
    await jest.advanceTimersByTimeAsync(10);
    expect(outbox.pendingCount()).toBe(0);
    expect(events.filter((e) => e.type === 'sent').map((e) => e.messageId)).toEqual(['srv_ws']);
  } finally {
    jest.useRealTimers();
  }
});

test('retries come quickly (1, 2, 4, 8, then every 10 s) and ask the socket to redial', async () => {
  jest.useFakeTimers();
  try {
    apiRequest.mockImplementation(networkDown);
    outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'hi' });
    // No socket: HTTPS straight away (no point waiting for a socket that isn't there)
    await jest.advanceTimersByTimeAsync(50);
    const tries = () => apiRequest.mock.calls.length;
    expect(tries()).toBe(1);
    expect(chatSocket.hurry).toHaveBeenCalled();
    // Then at 1, 3, 7, 15, 25, 35, 45, 55 s: never more than 10 s apart (it was up to 30 s)
    await jest.advanceTimersByTimeAsync(60000);
    expect(tries()).toBeGreaterThanOrEqual(8);
  } finally {
    jest.useRealTimers();
  }
});

test('the moment anything arrives on the socket, waiting messages go out (no waiting for the timer)', async () => {
  jest.useFakeTimers();
  try {
    apiRequest.mockImplementation(networkDown);
    outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'hi' });
    // Several failures: the back-off is now 8-10 s
    await jest.advanceTimersByTimeAsync(25000);
    const before = apiRequest.mock.calls.length;
    apiRequest.mockResolvedValue(response(200, { message_id: 'srv_1' }));
    await jest.advanceTimersByTimeAsync(2000); // signal is back: a pong / any frame arrives
    mockSocketListeners.forEach((fn) => fn({ type: 'pong', data: {} }));
    await jest.advanceTimersByTimeAsync(2600); // hedge, then HTTPS
    expect(apiRequest.mock.calls.length).toBeGreaterThan(before);
    expect(outbox.pendingCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test('photos upload first; a failed upload keeps the photo queued', async () => {
  apiRequest.mockImplementation(networkDown);
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'p1',
    text: '📷 Photo',
    metadata: { type: 'image', media_url: 'file:///local.jpg' },
    media: { kind: 'image', base64: 'AAAA', ext: 'jpeg' },
  });
  await flushAll();
  expect(outbox.get('p1').state).toBe(OUTBOX_STATUS.QUEUED);
  expect(mockStorage.get('@flick_outbox_media_v1:p1')).toBe('AAAA');

  apiRequest.mockImplementation(async (path) =>
    path === '/api/upload/image'
      ? response(200, { media_url: '/uploads/images/p1.jpeg' })
      : response(200, { message_id: 'srv_p1' })
  );
  outbox.flushNow();
  await flushAll();

  const sendCall = apiRequest.mock.calls.find(([path]) => path === '/api/messages/send');
  expect(sendCall[1].body.metadata.media_url).toBe('https://api.test/uploads/images/p1.jpeg');
  expect(mockStorage.has('@flick_outbox_media_v1:p1')).toBe(false);
});

test('AI agent questions saved by an older version are dropped (there is no AI agent any more)', async () => {
  apiRequest.mockImplementation(networkDown);
  outbox.suspend();
  mockStorage.set(
    '@flick_outbox_v1:me',
    JSON.stringify([
      { kind: 'agent', peerId: 'ai_assistant', tempId: 'a1', text: 'What is on today?', state: 'queued', attempts: 0 },
      { kind: 'message', peerId: 'bob', tempId: 't5', text: 'hi', state: 'queued', attempts: 0 },
    ])
  );
  await outbox.init('me');
  await flushAll();
  expect(outbox.get('a1')).toBeFalsy();
  expect(outbox.get('t5')).toBeTruthy();
  expect(apiRequest.mock.calls.some(([path]) => path === '/api/agent/chat')).toBe(false);
});

test('logout discards the queue', async () => {
  apiRequest.mockImplementation(networkDown);
  await outbox.enqueueMessage({ peerId: 'bob', tempId: 't1', text: 'hi' });
  await flushAll();
  await outbox.reset();

  expect(outbox.pendingCount()).toBe(0);
  expect(mockStorage.has('@flick_outbox_v1:me')).toBe(false);
});

test('session expired: the queue is kept on the phone and resumes after logging back in', async () => {
  apiRequest.mockImplementation(networkDown);
  await outbox.enqueueMessage({ peerId: 'bob', tempId: 't9', text: 'still here?' });
  await flushAll();

  outbox.suspend(); // expired, not a real log-out
  expect(outbox.pendingCount()).toBe(0);
  expect(JSON.parse(mockStorage.get('@flick_outbox_v1:me'))[0].tempId).toBe('t9');

  // another account on this phone never sees it
  await outbox.init('someone_else');
  expect(outbox.get('t9')).toBeFalsy();
  outbox.suspend();

  // the same account logs back in: it's queued again
  await outbox.init('me');
  expect(outbox.get('t9')).toBeTruthy();
});

// No retry timer may outlive the tests
afterAll(async () => {
  await outbox.reset();
});

test('documents upload as a file (no base64) first, then the message carries the server URL', async () => {
  apiUploadFile.mockResolvedValueOnce(
    response(200, { media_url: '/uploads/documents/doc_x_report.pdf', file_name: 'report.pdf', size: 1234 })
  );
  const sentBodies = [];
  apiRequest.mockImplementation(async (path, { body }) => {
    sentBodies.push({ path, body });
    return response(200, { message_id: 'srv_doc', status: 'SENT' });
  });
  const meta = { type: 'document', file_name: 'report.pdf', size: 1234, mime_type: 'application/pdf', media_url: 'file:///cache/report.pdf' };
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'td',
    text: '📄 report.pdf',
    metadata: meta,
    media: { kind: 'document', uri: 'file:///cache/report.pdf', name: 'report.pdf', type: 'application/pdf', size: 1234 },
  });
  await flushAll();

  expect(apiUploadFile).toHaveBeenCalledWith(
    '/api/upload/document',
    { uri: 'file:///cache/report.pdf', name: 'report.pdf', type: 'application/pdf' },
    { timeoutMs: expect.any(Number) }
  );
  const send = sentBodies.find((b) => b.path === '/api/messages/send');
  expect(send.body.metadata).toEqual({ ...meta, media_url: 'https://api.test/uploads/documents/doc_x_report.pdf', uri: 'https://api.test/uploads/documents/doc_x_report.pdf' });
  expect(events.some((e) => e.type === 'sent' && e.tempId === 'td')).toBe(true);
});

test('a document over 50 MB fails for good (not retried forever); a failed connection is retried', async () => {
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'big',
    text: '📄 big.zip',
    media: { kind: 'document', uri: 'file:///cache/big.zip', name: 'big.zip', type: 'application/zip', size: 51 * 1024 * 1024 },
  });
  await flushAll();
  expect(apiUploadFile).not.toHaveBeenCalled();
  expect(outbox.get('big').state).toBe(OUTBOX_STATUS.FAILED);

  apiUploadFile.mockRejectedValue(new TypeError('Network request failed'));
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'small',
    text: '📄 a.txt',
    media: { kind: 'document', uri: 'file:///cache/a.txt', name: 'a.txt', type: 'text/plain', size: 10 },
  });
  await flushAll();
  expect(outbox.get('small').state).toBe(OUTBOX_STATUS.QUEUED);

  // The server refuses it as too large: failed, with the server's reason
  apiUploadFile.mockReset().mockResolvedValue(response(413, { detail: 'Documents can be up to 50 MB' }));
  await outbox.flush();
  await flushAll();
  expect(outbox.get('small').state).toBe(OUTBOX_STATUS.FAILED);
});

test('videos go up as a file to the video endpoint, with time for a big file on a slow network', async () => {
  apiUploadFile.mockResolvedValueOnce(response(200, { media_url: '/uploads/videos/video_x.mp4', size: 80 * 1024 * 1024 }));
  const sentBodies = [];
  apiRequest.mockImplementation(async (path, { body }) => {
    sentBodies.push({ path, body });
    return response(200, { message_id: 'srv_vid', status: 'SENT' });
  });
  const size = 80 * 1024 * 1024;
  const meta = { type: 'video', media_url: 'file:///cache/clip.mp4', duration: 42, size };
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'tv',
    text: '🎥 Video',
    metadata: meta,
    media: { kind: 'video', uri: 'file:///cache/clip.mp4', name: 'clip.mp4', type: 'video/mp4', size },
  });
  await flushAll();

  const [path, file, options] = apiUploadFile.mock.calls[0];
  expect(path).toBe('/api/upload/video');
  expect(file).toEqual({ uri: 'file:///cache/clip.mp4', name: 'clip.mp4', type: 'video/mp4' });
  expect(options.fields).toBeUndefined();
  // 80 MB at ~30 KB/s: well over the 10 minutes a photo gets, under an hour
  expect(options.timeoutMs).toBeGreaterThan(40 * 60 * 1000);
  expect(options.timeoutMs).toBeLessThanOrEqual(60 * 60 * 1000);
  const send = sentBodies.find((b) => b.path === '/api/messages/send');
  expect(send.body.metadata.media_url).toBe('https://api.test/uploads/videos/video_x.mp4');
});

test('view once: the photo or video upload says so (the server never caches it and deletes it once opened)', async () => {
  apiUploadFile.mockResolvedValue(response(200, { media_url: '/uploads/images/once_1.jpg' }));
  apiRequest.mockResolvedValue(response(200, { message_id: 'srv_once' }));
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'once1',
    text: '📷 Photo',
    metadata: { type: 'image', view_once: true },
    media: { kind: 'image', base64: 'AAAA', ext: 'jpg', fileUri: 'file:///cache/p.jpg', viewOnce: true },
  });
  await flushAll();
  expect(apiUploadFile.mock.calls[0][2].fields).toEqual({ ext: 'jpg', view_once: '1' });

  apiUploadFile.mockReset().mockResolvedValue(response(200, { media_url: '/uploads/videos/once_2.mp4' }));
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'once2',
    text: '🎥 Video',
    metadata: { type: 'video', view_once: true },
    media: { kind: 'video', uri: 'file:///cache/v.mp4', name: 'v.mp4', type: 'video/mp4', size: 1000, viewOnce: true },
  });
  await flushAll();
  expect(apiUploadFile.mock.calls[0][2].fields).toEqual({ view_once: '1' });
});

test('a video over 100 MB fails for good instead of uploading', async () => {
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'bigv',
    text: '🎥 Video',
    media: { kind: 'video', uri: 'file:///cache/long.mp4', name: 'long.mp4', type: 'video/mp4', size: 101 * 1024 * 1024 },
  });
  await flushAll();
  expect(apiUploadFile).not.toHaveBeenCalled();
  expect(outbox.get('bigv').state).toBe(OUTBOX_STATUS.FAILED);
  expect(outbox.get('bigv').error).toContain('100 MB');
});

test('each has its own limit: a 70 MB PDF is refused (documents: 50 MB), a 70 MB video is sent (videos: 100 MB)', async () => {
  const size = 70 * 1024 * 1024;
  apiUploadFile.mockResolvedValue(response(200, { media_url: '/uploads/videos/video_70.mp4', size }));
  apiRequest.mockResolvedValue(response(200, { message_id: 'srv_70', status: 'SENT' }));
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'pdf70',
    text: '📄 notes.pdf',
    media: { kind: 'document', uri: 'file:///cache/notes.pdf', name: 'notes.pdf', type: 'application/pdf', size },
  });
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'vid70',
    text: '🎥 Video',
    metadata: { type: 'video', size },
    media: { kind: 'video', uri: 'file:///cache/clip.mp4', name: 'clip.mp4', type: 'video/mp4', size },
  });
  await flushAll();

  expect(outbox.get('pdf70').state).toBe(OUTBOX_STATUS.FAILED);
  expect(outbox.get('pdf70').error).toBe('Documents can be up to 50 MB');
  expect(apiUploadFile).toHaveBeenCalledTimes(1);
  expect(apiUploadFile.mock.calls[0][0]).toBe('/api/upload/video');
  expect(outbox.get('vid70')).toBeFalsy(); // sent, so it left the outbox
});

test('photos go up as a file (smaller than base64) with a timeout sized to the photo', async () => {
  apiUploadFile.mockResolvedValue(response(200, { media_url: '/uploads/images/f1.jpg' }));
  apiRequest.mockResolvedValue(response(200, { message_id: 'srv_f1' }));
  const base64 = 'A'.repeat(400000); // ~300 KB photo
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'f1',
    text: '📷 Photo',
    metadata: { type: 'image', media_url: 'file:///pic.jpg' },
    media: { kind: 'image', base64, ext: 'jpg', fileUri: 'file:///pic.jpg' },
  });
  await flushAll();

  const [path, file, opts] = apiUploadFile.mock.calls[0];
  expect(path).toBe('/api/upload/image');
  expect(file).toEqual({ uri: 'file:///pic.jpg', name: 'photo.jpg', type: 'image/jpeg' });
  expect(opts.fields).toEqual({ ext: 'jpg' });
  expect(opts.timeoutMs).toBeGreaterThan(90000); // more than the old fixed 90 s for a slow line
  expect(apiRequest.mock.calls.some(([p]) => p === '/api/upload/image')).toBe(false); // no base64 sent
  const send = apiRequest.mock.calls.find(([p]) => p === '/api/messages/send');
  expect(send[1].body.metadata.media_url).toBe('https://api.test/uploads/images/f1.jpg');
  expect(mockStorage.has('@flick_outbox_media_v1:f1')).toBe(false);
});

test('a refused file upload (old server / file gone) falls back to the saved base64 copy', async () => {
  apiUploadFile.mockResolvedValue(response(422, { detail: 'Unprocessable' }));
  apiRequest.mockImplementation(async (path) =>
    path === '/api/upload/audio'
      ? response(200, { media_url: '/uploads/audio/v1.m4a' })
      : response(200, { message_id: 'srv_v1' })
  );
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'v1',
    text: '🎙️ Voice message',
    metadata: { type: 'audio' },
    media: { kind: 'audio', base64: 'BBBB', seconds: 4, fileUri: '/data/voice.m4a' },
  });
  await flushAll();

  expect(apiUploadFile.mock.calls[0][2].fields).toEqual({ duration: 4 });
  const b64 = apiRequest.mock.calls.find(([p]) => p === '/api/upload/audio');
  expect(b64[1].body).toEqual({ audio_base64: 'BBBB', duration: 4 });
  expect(outbox.pendingCount()).toBe(0);
});

test('a file upload cut off by the network stays queued and is retried', async () => {
  apiUploadFile.mockImplementation(networkDown);
  await outbox.enqueueMessage({
    peerId: 'bob',
    tempId: 'f2',
    text: '📷 Photo',
    metadata: { type: 'image' },
    media: { kind: 'image', base64: 'CCCC', ext: 'jpg', fileUri: 'file:///pic2.jpg' },
  });
  await flushAll();
  expect(outbox.get('f2').state).toBe(OUTBOX_STATUS.QUEUED);
  expect(outbox.get('f2').media.fileTries).toBe(1);
  expect(mockStorage.get('@flick_outbox_media_v1:f2')).toBe('CCCC');
});

test('the socket ack wait grows with a slow round trip (fewer double sends on 2G)', () => {
  const { wsAckTimeoutMs } = require('../outbox');
  chatSocket.getRoundTripMs = () => 0;
  expect(wsAckTimeoutMs()).toBe(7000);
  chatSocket.getRoundTripMs = () => 2500;
  expect(wsAckTimeoutMs()).toBe(15000);
  chatSocket.getRoundTripMs = () => 10000;
  expect(wsAckTimeoutMs()).toBe(20000);
  delete chatSocket.getRoundTripMs;
});
