import React from 'react';
import { ActivityIndicator, Text, TextInput } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaView: View,
    SafeAreaProvider: ({ children }) => children,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});
jest.mock('../../services/api', () => ({
  sendOtpApi: jest.fn(async () => ({ dev_otp: '123456' })),
  verifyOtpApi: jest.fn(async () => {
    throw new Error('That code is incorrect.');
  }),
  consumeSessionEndReason: () => null,
  SESSION_END: { EXPIRED: 'expired' },
}));

const { GlassSheen, LiquidBlob, LiquidButton, Shine } = require('../liquid');
const LoginScreen = require('../../screens/LoginScreen').default;

jest.useFakeTimers();

const texts = (tree) => tree.root.findAllByType(Text).map((t) => [].concat(t.props.children).join(''));

describe('liquid pieces', () => {
  it('render without crashing, animated', () => {
    let tree;
    act(() => {
      tree = ReactTestRenderer.create(
        <>
          <LiquidBlob size={120} color="#FFC933" style={{ top: 0 }} />
          <GlassSheen radius={12} />
          <Shine loop />
        </>
      );
    });
    act(() => jest.advanceTimersByTime(5000));
    expect(tree.toJSON()).toBeTruthy();
    act(() => tree.unmount());
  });

  it('LiquidButton presses, and shows a spinner instead of the title while loading', () => {
    const onPress = jest.fn();
    let tree;
    act(() => {
      tree = ReactTestRenderer.create(<LiquidButton title="Send code" onPress={onPress} color="#FFB800" textColor="#000" />);
    });
    const press = tree.root.findAll((n) => n.props.accessibilityRole === 'button' && typeof n.props.onPressIn === 'function')[0];
    act(() => press.props.onPressIn());
    act(() => press.props.onPressOut());
    act(() => press.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(texts(tree)).toContain('Send code');

    act(() => tree.update(<LiquidButton title="Send code" onPress={onPress} loading color="#FFB800" textColor="#000" />));
    act(() => jest.runOnlyPendingTimers());
    expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(1);
    expect(texts(tree)).not.toContain('Send code');
    act(() => tree.unmount());
  });
});

describe('LoginScreen', () => {
  it('runs the entrance, goes to the code step and back, and shakes on a wrong code', async () => {
    let tree;
    act(() => {
      tree = ReactTestRenderer.create(<LoginScreen />);
    });
    act(() => jest.advanceTimersByTime(3000));
    expect(texts(tree)).toContain('Welcome to Flick');

    const phoneInput = tree.root.findAll((n) => n.type === TextInput && n.props.placeholder === 'Mobile number')[0];
    act(() => phoneInput.props.onChangeText('9876543210'));

    const send = tree.root.findAll((n) => n.props.accessibilityLabel === 'Send code' && typeof n.props.onPress === 'function')[0];
    await act(async () => {
      await send.props.onPress();
    });
    act(() => jest.advanceTimersByTime(2000));
    expect(texts(tree)).toContain('Verify your number');

    // typing the full code auto-submits; the mocked server rejects it
    const otpInput = tree.root.findAll((n) => n.type === TextInput && n.props.textContentType === 'oneTimeCode')[0];
    await act(async () => {
      otpInput.props.onChangeText('111111');
    });
    act(() => jest.advanceTimersByTime(2000));
    expect(texts(tree).join(' ')).toContain('That code is incorrect.');

    const back = tree.root.findAll((n) => typeof n.props.onPress === 'function' && texts({ root: n }).includes('← Change phone number'))[0];
    act(() => back.props.onPress());
    act(() => jest.advanceTimersByTime(2000));
    expect(texts(tree)).toContain('Welcome to Flick');
    act(() => tree.unmount());
  });
});
