// The socket says which device it is, and confirms every message this phone stores (devices.py).
let sockets;
class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  constructor(url, protocols, options) {
    this.url = url;
    this.options = options;
    this.readyState = FakeSocket.OPEN;
    this.sent = [];
    sockets.push(this);
  }
  send(text) {
    this.sent.push(JSON.parse(text));
  }
  close() {}
}

jest.mock('../api', () => ({
  WS_BASE_URL: 'wss://api.test',
  getAuthSession: () => ({ token: 'tok', user: { id: '+919800000001' } }),
  getDeviceKey: () => 'phtestdevicekey000000000001',
  expireSession: jest.fn(),
}));

beforeEach(() => {
  sockets = [];
  global.WebSocket = FakeSocket;
});

test('connects with the device key and confirms each message it gets', () => {
  const { chatSocket } = require('../chatSocket');
  chatSocket.connect('+919800000001');
  const ws = sockets[0];
  expect(ws.url).toBe('wss://api.test/ws/%2B919800000001?device=phtestdevicekey000000000001');
  expect(ws.options.headers['X-Flick-Device']).toBe('phtestdevicekey000000000001');
  ws.onopen?.();

  const deliver = (frame) => ws.onmessage({ data: JSON.stringify(frame) });
  deliver({ type: 'chat_message', data: { message_id: 'm1', sender_id: '+919800000002' } });
  deliver({ type: 'group_message', data: { message_id: 'g1', group_id: 'grp_x', sender_id: '+919800000002' } });
  deliver({ type: 'message_sent_sync', data: { message_id: 'mine1', sender_id: '+919800000001' } }); // sent from my browser
  deliver({ type: 'message_sent_sync', data: { message_id: 'temp_123' } }); // not stored yet: no ack
  deliver({ type: 'presence_update', data: { user_id: 'x' } });

  const acks = ws.sent.filter((f) => f.type === 'device_ack').map((f) => f.data.message_ids[0]);
  expect(acks).toEqual(['m1', 'g1', 'mine1']);
  expect(ws.sent).toEqual(
    expect.arrayContaining([
      { type: 'ack_delivered', data: { message_id: 'm1', sender_id: '+919800000002' } },
      { type: 'ack_group_delivered', data: { group_id: 'grp_x', message_id: 'g1' } },
    ])
  );
  chatSocket.disconnect?.();
});
