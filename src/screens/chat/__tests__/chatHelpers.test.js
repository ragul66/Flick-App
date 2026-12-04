import { findQuotedMessage } from '../chatHelpers';

const list = [
  { id: 'srv-1', text: 'hello', sender: 'them' },
  { id: 'srv-2', text: '**intha** photova', sender: 'me', localKey: 'temp_1' }, // my message, sent from here
  { id: 'srv-3', text: 'ok', sender: 'them', clientMsgId: 'temp_9' }, // their message, from the server
  { id: 'srv-4', text: 'ok', sender: 'me' },
];

test('finds a quote by server id, temporary id (sender side or server copy), or unique text', () => {
  expect(findQuotedMessage(list, 'srv-1')).toBe(0);
  expect(findQuotedMessage(list, { id: 'temp_1' })).toBe(1);
  expect(findQuotedMessage(list, { id: 'temp_9' })).toBe(2);
  expect(findQuotedMessage(list, { id: 'unknown', text: 'intha photova' })).toBe(1);
});

test('text is only used when exactly one message has it', () => {
  expect(findQuotedMessage(list, { id: 'unknown', text: 'ok' })).toBe(-1);
  expect(findQuotedMessage(list, { text: 'nothing like it' })).toBe(-1);
  expect(findQuotedMessage(list, null)).toBe(-1);
});
