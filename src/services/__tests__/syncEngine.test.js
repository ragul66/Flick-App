/**
 * Unit tests for Delta Sync Engine apply-delta logic.
 */

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = {};
  return {
    getItem: jest.fn((k) => Promise.resolve(store[k] ?? null)),
    setItem: jest.fn((k, v) => {
      store[k] = String(v);
      return Promise.resolve(null);
    }),
    removeItem: jest.fn((k) => {
      delete store[k];
      return Promise.resolve(null);
    }),
    multiGet: jest.fn((keys) => Promise.resolve(keys.map((k) => [k, store[k] ?? null]))),
    multiRemove: jest.fn((keys) => {
      keys.forEach((k) => delete store[k]);
      return Promise.resolve(null);
    }),
  };
});

import { applyConversationDelta, isSameUser, isRemovedAgentChat } from '../syncEngine';

describe('Delta Sync Engine - applyConversationDelta', () => {
  const agentChat = {
    id: 'ai_assistant',
    phone_number: '+00000000000',
    name: 'Flick AI Agent',
    isAgent: true,
    online: true,
  };

  const initialList = [
    agentChat,
    {
      id: 'user_1',
      phone_number: '+919876543210',
      name: 'Alice',
      last_message: 'Hi there',
      unread: 0,
      online: true, // Live presence over WebSocket
      version: 1,
    },
    {
      id: 'user_2',
      phone_number: '+919876543211',
      name: 'Bob',
      last_message: 'See you tomorrow',
      unread: 2,
      online: false,
      version: 1,
    },
  ];

  test('full_sync replaces list while preserving active WebSocket presence, and drops the old AI agent chat', () => {
    const page = {
      full_sync: true,
      created: [
        {
          id: 'user_1',
          phone_number: '+919876543210',
          name: 'Alice Updated',
          last_message: 'Fresh snapshot',
          unread: 0,
          online: false, // Server snapshot doesn't have live presence
          version: 5,
        },
        {
          id: 'user_3',
          phone_number: '+919876543212',
          name: 'Charlie',
          last_message: 'New user',
          unread: 1,
          online: false,
          version: 5,
        },
      ],
      updated: [],
      deleted: [],
    };

    const result = applyConversationDelta(initialList, page);

    // Flick has no AI agent any more: an old saved agent chat is dropped
    expect(result.some((c) => c.id === 'ai_assistant')).toBe(false);

    // Alice should be updated with new fields, BUT preserve her live 'online: true' status
    const alice = result.find((c) => c.id === 'user_1');
    expect(alice).toBeDefined();
    expect(alice.name).toBe('Alice Updated');
    expect(alice.last_message).toBe('Fresh snapshot');
    expect(alice.online).toBe(true); // Preserved!

    // Charlie should be present
    const charlie = result.find((c) => c.id === 'user_3');
    expect(charlie).toBeDefined();

    // Bob was not in the full_sync payload, so he is removed from cache
    expect(result.some((c) => c.id === 'user_2')).toBe(false);
  });

  test('delta create: appends new conversation', () => {
    const page = {
      full_sync: false,
      created: [
        {
          id: 'user_4',
          phone_number: '+919876543214',
          name: 'Diana',
          last_message: 'Welcome!',
          unread: 1,
          version: 2,
        },
      ],
      updated: [],
      deleted: [],
    };

    const result = applyConversationDelta(initialList, page);
    expect(result.length).toBe(3); // the old agent chat is dropped, Diana added
    const diana = result.find((c) => c.id === 'user_4');
    expect(diana).toBeDefined();
    expect(diana.name).toBe('Diana');
  });

  test('delta update: updates existing conversation without destroying live presence', () => {
    const page = {
      full_sync: false,
      created: [],
      updated: [
        {
          id: 'user_1',
          phone_number: '+919876543210',
          name: 'Alice',
          last_message: 'Got your message!',
          unread: 3,
          time: '10:45 AM',
          version: 2,
        },
      ],
      deleted: [],
    };

    const result = applyConversationDelta(initialList, page);
    expect(result.length).toBe(2);
    const alice = result.find((c) => c.id === 'user_1');
    expect(alice.last_message).toBe('Got your message!');
    expect(alice.unread).toBe(3);
    expect(alice.online).toBe(true); // Socket online status preserved
  });

  test('delta delete: removes conversation by id or phone number', () => {
    const page = {
      full_sync: false,
      created: [],
      updated: [],
      deleted: ['user_2'],
    };

    const result = applyConversationDelta(initialList, page);
    expect(result.length).toBe(1);
    expect(result.some((c) => c.id === 'user_2')).toBe(false);
  });

  test('idempotency: applying the same delta page twice produces the exact same result', () => {
    const page = {
      full_sync: false,
      created: [
        {
          id: 'user_5',
          phone_number: '+919876543215',
          name: 'Evan',
          last_message: 'Hi',
          unread: 0,
          version: 3,
        },
      ],
      updated: [
        {
          id: 'user_1',
          phone_number: '+919876543210',
          last_message: 'Updated text',
          unread: 0,
          version: 3,
        },
      ],
      deleted: ['user_2'],
    };

    const firstRun = applyConversationDelta(initialList, page);
    const secondRun = applyConversationDelta(firstRun, page);

    expect(secondRun).toEqual(firstRun);
    expect(secondRun.filter((c) => c.id === 'user_5').length).toBe(1); // No duplicates!
  });

  test('out-of-order or overlapping pages do not duplicate items', () => {
    const pageA = {
      full_sync: false,
      created: [
        { id: 'user_6', phone_number: '+919876543216', name: 'Frank', last_message: 'Msg 1', version: 4 },
      ],
      updated: [],
      deleted: [],
    };

    const pageB = {
      full_sync: false,
      created: [],
      updated: [
        { id: 'user_6', phone_number: '+919876543216', name: 'Frank', last_message: 'Msg 2', version: 5 },
      ],
      deleted: [],
    };

    // Apply A then B
    const step1 = applyConversationDelta(initialList, pageA);
    const step2 = applyConversationDelta(step1, pageB);

    // Apply A again (overlapping replay)
    const step3 = applyConversationDelta(step2, pageA);

    expect(step3.filter((c) => c.id === 'user_6').length).toBe(1);
  });
});

test('the old AI agent chat is recognised in every spelling', () => {
  expect(isRemovedAgentChat({ id: 'ai_assistant' })).toBe(true);
  expect(isRemovedAgentChat({ id: 'x', is_agent: true })).toBe(true);
  expect(isRemovedAgentChat({ id: '+919876543210', name: 'Alice' })).toBe(false);
});
