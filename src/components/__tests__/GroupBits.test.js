jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

const {
  initialsOf,
  isGroupChat,
  systemEventText,
  typingLabel,
} = require('../GroupBits');

test('group icon is the start of its name', () => {
  expect(initialsOf('Office Team')).toBe('OT');
  expect(initialsOf('family')).toBe('F');
  expect(initialsOf('  weekend   trip plans ')).toBe('WT');
  expect(initialsOf('')).toBe('?');
});

test('typing line names who is typing', () => {
  expect(typingLabel([])).toBe('');
  expect(typingLabel([{ id: 'b', name: 'Bob Smith' }])).toBe('Bob is typing…');
  expect(
    typingLabel([
      { id: 'b', name: 'Bob' },
      { id: 'c', name: 'Cara' },
    ]),
  ).toBe('Bob and Cara are typing…');
  expect(
    typingLabel([
      { id: 'b', name: 'Bob' },
      { id: 'c', name: 'Cara' },
      { id: 'd', name: 'Dan' },
    ]),
  ).toBe('Bob and 2 others are typing…');
});

test('group notices are worded for whoever reads them', () => {
  const added = {
    type: 'group_event',
    event: 'added',
    actor_id: 'a',
    actor_name: 'Alice',
    targets: [{ id: 'd', name: 'Dan' }],
  };
  expect(systemEventText(added, 'Alice added Dan', 'b')).toBe(
    'Alice added Dan',
  );
  expect(systemEventText(added, 'Alice added Dan', 'a')).toBe('You added Dan');
  expect(systemEventText(added, 'Alice added Dan', 'd')).toBe(
    'Alice added you',
  );
  const created = {
    type: 'group_event',
    event: 'created',
    actor_id: 'a',
    actor_name: 'Alice',
    targets: [],
  };
  expect(systemEventText(created, 'Alice created the group “Team”', 'a')).toBe(
    'You created the group “Team”',
  );
  expect(
    systemEventText(
      { type: 'group_event', event: 'left', actor_id: 'b', actor_name: 'Bob' },
      'Bob left',
      'a',
    ),
  ).toBe('Bob left');
  expect(systemEventText(null, 'plain', 'a')).toBe('plain');
});

test('group chats are recognised by flag or id', () => {
  expect(isGroupChat({ id: 'grp_abcdefghijklmnopqrstuvwx' })).toBe(true);
  expect(isGroupChat({ id: '+919876543210', is_group: true })).toBe(true);
  expect(isGroupChat({ id: '+919876543210' })).toBe(false);
  expect(isGroupChat(null)).toBe(false);
});
