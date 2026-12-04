// Slow networks: the socket measures the ping round trip and is only as patient as the network needs.
let sockets;
class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  constructor(url) {
    this.url = url;
    this.readyState = FakeSocket.OPEN;
    this.sent = [];
    this.closed = false;
    sockets.push(this);
  }
  send(text) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
  }
}

jest.mock('../api', () => ({
  WS_BASE_URL: 'wss://api.test',
  getAuthSession: () => ({ token: 'tok', user: { id: 'me' } }),
  getDeviceKey: () => null,
  expireSession: jest.fn(),
}));

beforeEach(() => {
  sockets = [];
  global.WebSocket = FakeSocket;
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

const loadSocket = () => {
  let chatSocket;
  jest.isolateModules(() => {
    ({ chatSocket } = require('../chatSocket'));
  });
  return chatSocket;
};

test('a fast network keeps the 25 s dead-connection limit; a slow one gets more time (max 38 s)', () => {
  const chatSocket = loadSocket();
  chatSocket.connect('me');
  const ws = sockets[0];
  ws.onopen();
  expect(chatSocket.getRoundTripMs()).toBe(0);
  expect(chatSocket.deadAfterMs()).toBe(25000);

  // A ping answered after 3 s (weak signal)
  jest.advanceTimersByTime(10000); // heartbeat sends a ping
  expect(ws.sent.some((f) => f.type === 'ping')).toBe(true);
  jest.advanceTimersByTime(3000);
  ws.onmessage({ data: JSON.stringify({ type: 'pong' }) });
  expect(chatSocket.getRoundTripMs()).toBe(3000);
  expect(chatSocket.deadAfterMs()).toBe(30000);

  chatSocket.rttMs = 9000;
  expect(chatSocket.deadAfterMs()).toBe(38000);
  chatSocket.disconnect();
});

test('a socket that looks open but no longer answers is redialled soon after returning to the app', () => {
  const chatSocket = loadSocket();
  chatSocket.mayConnect = () => true; // the app is on screen
  chatSocket.connect('me');
  const ws = sockets[0];
  ws.onopen();
  chatSocket.probeConnection();
  expect(ws.sent.some((f) => f.type === 'ping')).toBe(true);

  // No answer within the probe window: dropped and dialled again
  jest.advanceTimersByTime(5000);
  expect(ws.closed).toBe(true);
  jest.advanceTimersByTime(1500);
  expect(sockets.length).toBe(2);
  chatSocket.disconnect();
});

test('an answered probe keeps the connection', () => {
  const chatSocket = loadSocket();
  chatSocket.connect('me');
  const ws = sockets[0];
  ws.onopen();
  chatSocket.probeConnection();
  jest.advanceTimersByTime(800);
  ws.onmessage({ data: JSON.stringify({ type: 'pong' }) });
  jest.advanceTimersByTime(10000);
  expect(ws.closed).toBe(false);
  expect(sockets.length).toBe(1);
  chatSocket.disconnect();
});

test('in the background a dead socket is not redialled (that would show us online)', () => {
  const chatSocket = loadSocket();
  chatSocket.mayConnect = () => false; // app in the background, no call
  chatSocket.connect('me');
  sockets[0].onopen();
  chatSocket.forceReconnect();
  jest.advanceTimersByTime(5000);
  expect(sockets.length).toBe(1);
  chatSocket.disconnect();
});

test('messages waiting (weak signal): hurry() redials at once instead of sitting out the back-off', () => {
  const chatSocket = loadSocket();
  chatSocket.mayConnect = () => true;
  chatSocket.connect('me');
  const ws = sockets[0];
  ws.onopen();
  // The connection drops; the back-off has grown to 15 s after several failures
  chatSocket.reconnectDelay = 15000;
  ws.readyState = 3;
  ws.onclose({ code: 1006 });
  expect(sockets).toHaveLength(1);

  chatSocket.hurry();
  expect(sockets).toHaveLength(2); // dialled right away
  expect(chatSocket.reconnectDelay).toBe(1000); // and the back-off is short again

  // Not more than every 3 s, and never while one is open / connecting
  sockets[1].readyState = 3;
  chatSocket.hurry();
  expect(sockets).toHaveLength(2);
  jest.advanceTimersByTime(3100);
  sockets[1].onclose?.({ code: 1006 });
  chatSocket.hurry();
  expect(sockets.length).toBeGreaterThanOrEqual(3);
});

test('hurry() never dials from the background or after signing out', () => {
  const chatSocket = loadSocket();
  chatSocket.mayConnect = () => false;
  chatSocket.userId = 'me';
  chatSocket.hurry();
  expect(sockets).toHaveLength(0);
  chatSocket.mayConnect = () => true;
  chatSocket.isExplicitDisconnect = true;
  chatSocket.hurry();
  expect(sockets).toHaveLength(0);
});
