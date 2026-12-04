import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text, TouchableOpacity } from 'react-native';

jest.mock('../CustomIcon', () => () => null);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

const { DialogHost, appAlert } = require('../../services/dialog');
const AppDialog = require('../AppDialog').default;

const texts = (tree) => tree.root.findAllByType(Text).map((t) => [].concat(t.props.children).join(''));
const tapButton = (tree, label) =>
  act(() => {
    const btn = tree.root
      .findAllByType(TouchableOpacity)
      .find((b) => b.findAllByType(Text).some((t) => [].concat(t.props.children).join('') === label));
    btn.props.onPress();
  });

describe('appAlert (themed replacement for Alert.alert)', () => {
  let tree;
  beforeEach(async () => {
    await act(async () => {
      tree = renderer.create(<DialogHost />);
    });
  });
  afterEach(() => act(() => tree.unmount()));

  test('shows title, message and buttons; a button runs its action and closes', () => {
    const onReset = jest.fn();
    act(() =>
      appAlert('Reset settings?', 'Theme and notifications go back to defaults.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset', style: 'destructive', onPress: onReset },
      ])
    );
    expect(texts(tree)).toEqual(expect.arrayContaining(['Reset settings?', 'Cancel', 'Reset']));
    tapButton(tree, 'Reset');
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(texts(tree)).not.toContain('Reset settings?');
  });

  test('tapping outside closes it and runs the Cancel action', () => {
    const onCancel = jest.fn();
    act(() => appAlert('Log out?', null, [{ text: 'Cancel', style: 'cancel', onPress: onCancel }, { text: 'Log out' }]));
    act(() => tree.root.findAll((n) => n.props.accessibilityLabel === 'Close' && n.props.onPress)[0].props.onPress());
    expect(onCancel).toHaveBeenCalled();
    expect(texts(tree)).not.toContain('Log out?');
  });

  test('a message with no buttons gets an OK button', () => {
    act(() => appAlert('Account not deleted', 'Please try again.'));
    expect(texts(tree)).toContain('OK');
  });

  test('several requests are shown one after another', () => {
    act(() => {
      appAlert('First');
      appAlert('Second');
    });
    expect(texts(tree)).toContain('First');
    tapButton(tree, 'OK');
    expect(texts(tree)).toContain('Second');
  });
});

test('picker: shows options with descriptions and reports the choice', () => {
  const onSelect = jest.fn();
  const onClose = jest.fn();
  let tree;
  act(() => {
    tree = renderer.create(
      <AppDialog
        visible
        title="Last seen"
        options={[
          { value: 'everyone', label: 'Everyone', description: 'People can see when you were last online' },
          { value: 'nobody', label: 'Nobody' },
        ]}
        selected="everyone"
        onSelect={onSelect}
        onClose={onClose}
      />
    );
  });
  expect(texts(tree)).toEqual(expect.arrayContaining(['Everyone', 'Nobody', 'People can see when you were last online']));
  tapButton(tree, 'Nobody');
  expect(onSelect).toHaveBeenCalledWith('nobody');
  expect(onClose).toHaveBeenCalled();
});
