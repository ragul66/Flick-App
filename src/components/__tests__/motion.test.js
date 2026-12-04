import React from 'react';
import { Modal, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { FadeIn, PopIn, PressScale, useSheetMotion } from '../motion';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

const { BRAND, DARK, LIGHT, avatarTint, onColor } = require('../../theme/ThemeProvider');

jest.useFakeTimers();

describe('onColor', () => {
  it('puts dark text on gold and light pastels, white on strong colours', () => {
    expect(onColor(BRAND)).toBe('#FFFFFF'); // Flick rose
    expect(onColor('#FFB800')).toBe('#16171B'); // avatars saved with the old gold
    expect(onColor('#FFF2C6')).toBe('#16171B');
    expect(onColor('#3B82F6')).toBe('#FFFFFF');
    expect(onColor('#10B981')).toBe('#FFFFFF');
    expect(onColor('#EC4899')).toBe('#FFFFFF');
    expect(onColor('#000')).toBe('#FFFFFF');
  });

  it('falls back to white for anything that is not a hex colour', () => {
    expect(onColor(undefined)).toBe('#FFFFFF');
    expect(onColor('rgba(0,0,0,0.5)')).toBe('#FFFFFF');
  });
});

describe('avatarTint', () => {
  it('gives a light wash with deep initials in light mode, the reverse in dark mode', () => {
    expect(avatarTint('#10B981', false)).toEqual({ bg: '#cff1e6', fg: '#096b4b' });
    expect(avatarTint('#10B981', true)).toEqual({ bg: '#144438', fg: '#64d2ad' });
  });

  it('falls back to Flick yellow for a missing colour', () => {
    expect(avatarTint(undefined)).toEqual(avatarTint(BRAND));
  });
});

describe('themes', () => {
  it('give both modes the same tokens', () => {
    expect(Object.keys(DARK).sort()).toEqual(Object.keys(LIGHT).sort());
  });
});

describe('PressScale', () => {
  it('calls onPress and passes pressed state to style and children', () => {
    const onPress = jest.fn();
    const style = jest.fn(() => ({ padding: 4 }));
    let tree;
    act(() => {
      tree = ReactTestRenderer.create(
        <PressScale onPress={onPress} style={style}>
          {({ pressed }) => <Text>{pressed ? 'down' : 'up'}</Text>}
        </PressScale>
      );
    });
    const button = tree.root.findAll((n) => typeof n.props.onPressIn === 'function')[0];
    act(() => button.props.onPressIn({}));
    expect(tree.root.findByType(Text).props.children).toBe('down');
    act(() => button.props.onPressOut({}));
    act(() => button.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(style).toHaveBeenCalledWith({ pressed: false });
    expect(style).toHaveBeenCalledWith({ pressed: true });
  });
});

describe('FadeIn and PopIn', () => {
  it('render their children, animated or not', () => {
    let tree;
    act(() => {
      tree = ReactTestRenderer.create(
        <>
          <FadeIn>
            <Text>a</Text>
          </FadeIn>
          <FadeIn enabled={false}>
            <Text>b</Text>
          </FadeIn>
          <PopIn from="right" animKey="1">
            <Text>c</Text>
          </PopIn>
          <PopIn enabled={false} animKey="2">
            <Text>d</Text>
          </PopIn>
        </>
      );
    });
    act(() => jest.runAllTimers());
    expect(tree.root.findAllByType(Text).map((t) => t.props.children)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('useSheetMotion', () => {
  function Sheet({ visible }) {
    const sheet = useSheetMotion(visible);
    return (
      <Modal visible={sheet.mounted} transparent animationType="none" onShow={sheet.onShow}>
        <Text>sheet</Text>
      </Modal>
    );
  }

  it('stays mounted while closing, then unmounts', () => {
    let tree;
    act(() => {
      tree = ReactTestRenderer.create(<Sheet visible={false} />);
    });
    expect(tree.root.findByType(Modal).props.visible).toBe(false);

    act(() => tree.update(<Sheet visible />));
    expect(tree.root.findByType(Modal).props.visible).toBe(true);

    // closed right away, before its opening frame: the late open must not bring it back
    act(() => tree.update(<Sheet visible={false} />));
    act(() => jest.runAllTimers());
    expect(tree.root.findByType(Modal).props.visible).toBe(false);

    act(() => tree.update(<Sheet visible />));
    act(() => jest.runAllTimers());
    expect(tree.root.findByType(Modal).props.visible).toBe(true);

    act(() => tree.update(<Sheet visible={false} />));
    // still shown while it slides away
    expect(tree.root.findByType(Modal).props.visible).toBe(true);
    act(() => jest.runAllTimers());
    expect(tree.root.findByType(Modal).props.visible).toBe(false);
  });
});
