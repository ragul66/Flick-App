// A chat push reaching the phone while the app is closed: the server is told, so the sender sees
// grey double ticks right away (like WhatsApp), not only when this app is opened.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '');
const TOKEN = `x.${b64({ sub: '+919500000002', phone_number: '+919500000002', exp: 4102444800 })}.y`;

let acknowledgePushDelivery;

beforeEach(async () => {
  jest.resetModules();
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'success' }) }));
  // Saved sign-in, but nothing loaded into memory yet (the push woke a closed app)
  await require('@react-native-async-storage/async-storage').setItem('@pocket_auth_token', TOKEN);
  ({ acknowledgePushDelivery } = require('../notifications'));
});

const sentBody = () => JSON.parse(global.fetch.mock.calls[0][1].body);

test('a one-to-one push reports that message delivered, using the saved sign-in', async () => {
  await expect(acknowledgePushDelivery({ type: 'chat_message', message_id: 'm-1', sender_id: '+919500000001' })).resolves.toBe(true);
  const [url, init] = global.fetch.mock.calls[0];
  expect(url).toMatch(/\/api\/messages\/delivered$/);
  expect(init.method).toBe('POST');
  expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  expect(sentBody()).toEqual({ message_ids: ['m-1'], group_ids: [] });
});

test('a group push reports its group', async () => {
  await acknowledgePushDelivery({ type: 'group_message', group_id: 'grp_abc', message_id: 'g-1' });
  expect(sentBody()).toEqual({ message_ids: [], group_ids: ['grp_abc'] });
});

test('calls, read notices and signed-out phones send nothing', async () => {
  await acknowledgePushDelivery({ type: 'incoming_call', call_id: 'c' });
  await acknowledgePushDelivery({ type: 'chat_read', thread: 'chat_x' });
  await acknowledgePushDelivery(null);
  expect(global.fetch).not.toHaveBeenCalled();
  jest.resetModules(); // a fresh start with no saved sign-in
  ({ acknowledgePushDelivery } = require('../notifications'));
  await expect(acknowledgePushDelivery({ type: 'chat_message', message_id: 'm-2' })).resolves.toBe(false);
  expect(global.fetch).not.toHaveBeenCalled();
});
