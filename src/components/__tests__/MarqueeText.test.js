import React from 'react';
import { Animated, Text, View } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';

import MarqueeText from '../MarqueeText';

jest.mock('../motion', () => ({ prefersReducedMotion: jest.fn(() => false) }));
const { prefersReducedMotion } = require('../motion');

jest.useFakeTimers();

const LINE = 'last seen yesterday at 11:45 PM';

// The parts the user sees, not the hidden measuring copy (it sits inside a ScrollView)
const visibleTexts = (tree) =>
  tree.root
    .findAllByType(Text)
    .filter((n) => !n.props.onLayout)
    .map((n) => n.props.children);

const isMoving = (tree) => tree.root.findAllByType(Animated.View).length > 0;

// What the phone reports after laying the line out: the space it has, and the whole line's width
async function layout(tree, { box, text }) {
  const boxView = tree.root.findAllByType(View).find((n) => n.props.onLayout);
  const measured = tree.root.findAllByType(Text).find((n) => n.props.onLayout);
  await act(async () => {
    boxView.props.onLayout({ nativeEvent: { layout: { width: box, height: 16 } } });
    measured.props.onLayout({ nativeEvent: { layout: { width: text, height: 16 } } });
  });
}

async function render(text) {
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<MarqueeText text={text} />);
  });
  return tree;
}

afterEach(() => {
  prefersReducedMotion.mockReturnValue(false);
});

test('a line that fits stays still', async () => {
  const tree = await render('online');
  await layout(tree, { box: 200, text: 40 });
  await act(async () => {
    jest.advanceTimersByTime(10000);
  });
  expect(isMoving(tree)).toBe(false);
  expect(visibleTexts(tree)).toEqual(['online']);
});

test('a line that is cut off shows its start first, glides round once, then settles', async () => {
  const tree = await render(LINE);
  await layout(tree, { box: 120, text: 200 });

  // A moment to read the start before it moves
  expect(isMoving(tree)).toBe(false);
  expect(visibleTexts(tree)).toEqual([LINE]);

  await act(async () => {
    jest.advanceTimersByTime(1200);
  });
  expect(isMoving(tree)).toBe(true);
  // the line and the copy that follows it round
  expect(visibleTexts(tree)).toEqual([LINE, LINE]);

  // (200 + 32) dp at 40 dp/s ≈ 5.8 s, then it rests and doesn't start again on its own
  await act(async () => {
    jest.advanceTimersByTime(7000);
  });
  expect(isMoving(tree)).toBe(false);
  expect(visibleTexts(tree)).toEqual([LINE]);
  await act(async () => {
    jest.advanceTimersByTime(20000);
  });
  expect(isMoving(tree)).toBe(false);
});

test('it plays again when the text changes', async () => {
  const tree = await render('last seen today at 1:15 PM');
  await layout(tree, { box: 120, text: 180 });
  await act(async () => {
    jest.advanceTimersByTime(1200);
  });
  expect(isMoving(tree)).toBe(true);
  await act(async () => {
    jest.advanceTimersByTime(7000);
  });
  expect(isMoving(tree)).toBe(false);

  await act(async () => {
    tree.update(<MarqueeText text={LINE} />);
  });
  await layout(tree, { box: 120, text: 200 });
  await act(async () => {
    jest.advanceTimersByTime(1200);
  });
  expect(isMoving(tree)).toBe(true);
});

test('with Reduce motion on it never moves', async () => {
  prefersReducedMotion.mockReturnValue(true);
  const tree = await render(LINE);
  await layout(tree, { box: 120, text: 200 });
  await act(async () => {
    jest.advanceTimersByTime(10000);
  });
  expect(isMoving(tree)).toBe(false);
  expect(visibleTexts(tree)).toEqual([LINE]);
});
