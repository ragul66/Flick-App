import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import SwipeTabs, { isTabSwipe, swipeTargetIndex } from '../SwipeTabs';

const TABS = ['Chats', 'Updates', 'Calls', 'Meetings', 'Settings'];

describe('isTabSwipe', () => {
  it('counts only clear sideways moves', () => {
    expect(isTabSwipe(30, 4)).toBe(true);
    expect(isTabSwipe(-30, 10)).toBe(true);
    expect(isTabSwipe(8, 0)).toBe(false); // too small: a tap
    expect(isTabSwipe(30, 20)).toBe(false); // diagonal: a scroll
    expect(isTabSwipe(2, 60)).toBe(false); // vertical scroll
  });
});

describe('swipeTargetIndex', () => {
  const width = 400;
  it('swipe left goes to the next tab, swipe right to the previous one', () => {
    expect(swipeTargetIndex({ index: 0, count: 5, dx: -120, vx: 0, width })).toBe(1);
    expect(swipeTargetIndex({ index: 2, count: 5, dx: 120, vx: 0, width })).toBe(1);
  });
  it('a quick flick is enough', () => {
    expect(swipeTargetIndex({ index: 1, count: 5, dx: -50, vx: -0.8, width })).toBe(2);
  });
  it('a short, slow drag stays', () => {
    expect(swipeTargetIndex({ index: 1, count: 5, dx: -50, vx: -0.1, width })).toBeNull();
  });
  it('stops at the first and last tab', () => {
    expect(swipeTargetIndex({ index: 0, count: 5, dx: 200, vx: 1, width })).toBeNull();
    expect(swipeTargetIndex({ index: 4, count: 5, dx: -200, vx: -1, width })).toBeNull();
  });
});

describe('SwipeTabs', () => {
  const setup = (index) => {
    const navigation = {
      navigate: jest.fn(),
      getState: () => ({ index, routes: TABS.map((name) => ({ name, key: name })) }),
    };
    let tree;
    act(() => {
      tree = ReactTestRenderer.create(
        <SwipeTabs navigation={navigation}>
          <Text>page</Text>
        </SwipeTabs>
      );
    });
    const view = tree.root.findAll((n) => typeof n.props.onResponderRelease === 'function')[0];
    // A finger going down, moving dx sideways, and lifting (as PanResponder sees it)
    const swipe = (dx) =>
      act(() => {
        const ev = (h) => ({ nativeEvent: { touches: [], changedTouches: [], timestamp: 0 }, touchHistory: h });
        view.props.onResponderGrant(ev(fakeHistory(0, 0)));
        view.props.onResponderMove(ev(fakeHistory(dx, 100)));
        view.props.onResponderRelease(ev(fakeHistory(dx, 100)));
      });
    return { navigation, view, swipe };
  };

  // PanResponder reads the gesture from touchHistory; build one moving dx sideways
  const fakeHistory = (dx, t) => ({
    numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0,
    mostRecentTimeStamp: t,
    touchBank: [
      {
        touchActive: true,
        startPageX: 200, startPageY: 300, startTimeStamp: 0,
        currentPageX: 200 + dx, currentPageY: 300, currentTimeStamp: t,
        previousPageX: 200, previousPageY: 300, previousTimeStamp: 0,
      },
    ],
  });

  it('wraps the tab page', () => {
    const { view } = setup(0);
    expect(view).toBeTruthy();
  });

  it('a long swipe left on Chats opens Updates', () => {
    const { navigation, swipe } = setup(0);
    swipe(-300);
    expect(navigation.navigate).toHaveBeenCalledWith('Updates');
  });

  it('a swipe right on Chats stays (no tab before it)', () => {
    const { navigation, swipe } = setup(0);
    swipe(300);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('a short drag springs back without switching', () => {
    const { navigation, swipe } = setup(1);
    swipe(-30);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('a swipe right on Meetings goes back to Calls', () => {
    const { navigation, swipe } = setup(3);
    swipe(300);
    expect(navigation.navigate).toHaveBeenCalledWith('Calls');
  });
});
