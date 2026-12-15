// Pinch-to-zoom photos: two fingers zoom in / out, one finger moves a zoomed photo, double-tap
// zooms in and back out.
import React from 'react';
import { Animated, Image, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import ZoomableImage, { clampTranslate, fittedSize, MAX_SCALE, zoomAround } from '../ZoomableImage';

describe('the maths', () => {
  test('a photo is drawn as large as fits, keeping its shape', () => {
    expect(fittedSize({ width: 4000, height: 3000 }, { width: 400, height: 800 })).toEqual({ width: 400, height: 300 });
    expect(fittedSize(null, { width: 400, height: 800 })).toEqual({ width: 400, height: 800 });
  });

  test('zooming keeps the spot under the fingers in place', () => {
    // Zoom 1x -> 2x around a point 100px right of centre: the photo shifts left by 100px
    expect(zoomAround({ x: 0, y: 0 }, 1, 2, { x: 100, y: 0 })).toEqual({ x: -100, y: 0 });
    // Around the centre: no shift
    expect(zoomAround({ x: 0, y: 0 }, 1, 3, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  test('a zoomed photo can\'t be dragged past its edges; at normal size it stays centred', () => {
    const content = { width: 400, height: 300 };
    const box = { width: 400, height: 800 };
    // 2x: 800 wide in a 400 box -> 200px each way; 600 tall in an 800 box -> no vertical room
    expect(clampTranslate({ x: 999, y: 999 }, 2, content, box)).toEqual({ x: 200, y: 0 });
    expect(clampTranslate({ x: -50, y: 10 }, 2, content, box)).toEqual({ x: -50, y: 0 });
    expect(clampTranslate({ x: 30, y: 30 }, 1, content, box)).toEqual({ x: 0, y: 0 });
  });
});

/* -------------------------- gestures on the real component -------------------------- */

// Springs (the photo settling after a gesture) don't play in Jest: jump to where they end
beforeEach(() => {
  jest.spyOn(Animated, 'spring').mockImplementation((value, config) => ({
    start: (done) => {
      value.setValue(config.toValue);
      done && done({ finished: true });
    },
    stop: () => {},
    reset: () => {},
  }));
});
afterEach(() => jest.restoreAllMocks());

let now = 1000;
const touchEvent = (touches) => {
  now += 16;
  const list = touches.map(([x, y], i) => ({ pageX: x, pageY: y, locationX: x, locationY: y, identifier: i, timestamp: now }));
  return {
    nativeEvent: { touches: list, changedTouches: list, pageX: list[0]?.pageX ?? 0, pageY: list[0]?.pageY ?? 0, locationX: list[0]?.pageX ?? 0, locationY: list[0]?.pageY ?? 0, timestamp: now },
    touchHistory: {
      numberActiveTouches: list.length,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: now,
      touchBank: list.map((t) => ({
        touchActive: true,
        startPageX: t.pageX,
        startPageY: t.pageY,
        startTimeStamp: now,
        currentPageX: t.pageX,
        currentPageY: t.pageY,
        currentTimeStamp: now,
        previousPageX: t.pageX,
        previousPageY: t.pageY,
        previousTimeStamp: now,
      })),
    },
  };
};

async function setup() {
  jest.spyOn(Image, 'getSize').mockImplementation((uri, ok) => ok(400, 800)); // fills a 400x800 screen
  const zoom = [];
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<ZoomableImage uri="https://x/p.jpg" testID="z" onZoomChange={(z) => zoom.push(z)} />);
  });
  const surface = tree.root.find((n) => n.props.testID === 'z' && n.props.onResponderGrant);
  await act(async () => surface.props.onLayout({ nativeEvent: { layout: { width: 400, height: 800 } } }));
  const image = () => tree.root.find((n) => Array.isArray(n.props.style) && n.props.style.some((s) => s && s.transform));
  const transform = () => {
    const t = image().props.style.find((s) => s && s.transform).transform;
    const v = (k) => t.find((x) => k in x)[k].__getValue();
    return { x: v('translateX'), y: v('translateY'), scale: v('scale') };
  };
  const h = surface.props;
  const fire = (name, touches) => act(async () => h[name](touchEvent(touches)));
  return { tree, h, fire, transform, zoom };
}

const waitForSprings = () => act(async () => new Promise((r) => setTimeout(r, 0)));

test('two fingers apart zoom in around the point between them; together zooms back out', async () => {
  const { fire, transform, zoom, tree } = await setup();
  // Fingers 100px apart around the centre (200, 400), spread to 300px: 3x
  await fire('onResponderGrant', [[150, 400], [250, 400]]);
  await fire('onResponderMove', [[50, 400], [350, 400]]);
  expect(transform()).toEqual({ x: 0, y: 0, scale: 3 });
  expect(zoom).toEqual([true]);
  // Even further apart: never past the maximum
  await fire('onResponderMove', [[-1000, 400], [1400, 400]]);
  expect(transform().scale).toBe(MAX_SCALE);
  // Pinch closed past normal size: springs back to 1x, centred
  await fire('onResponderMove', [[195, 400], [205, 400]]);
  await fire('onResponderRelease', []);
  await waitForSprings();
  expect(transform()).toEqual({ x: 0, y: 0, scale: 1 });
  expect(zoom).toEqual([true, false]);
  await act(async () => tree.unmount());
});

test('double-tap zooms in, double-tap again zooms back out', async () => {
  const { fire, transform, zoom, tree } = await setup();
  for (let i = 0; i < 2; i++) {
    await fire('onResponderGrant', [[200, 400]]);
    await fire('onResponderRelease', []);
  }
  await waitForSprings();
  expect(transform().scale).toBeCloseTo(2.5);
  expect(zoom).toEqual([true]);
  now += 1000; // a while later
  for (let i = 0; i < 2; i++) {
    await fire('onResponderGrant', [[200, 400]]);
    await fire('onResponderRelease', []);
  }
  await waitForSprings();
  expect(transform()).toEqual({ x: 0, y: 0, scale: 1 });
  expect(zoom).toEqual([true, false]);
  await act(async () => tree.unmount());
});

test('one finger moves a zoomed photo, but never past its edges', async () => {
  const { fire, transform, tree } = await setup();
  await fire('onResponderGrant', [[150, 400], [250, 400]]);
  await fire('onResponderMove', [[100, 400], [300, 400]]); // 2x
  await fire('onResponderRelease', []);
  await waitForSprings();
  expect(transform().scale).toBe(2);
  // Drag far right: at 2x a 400px-wide photo can move 200px each way
  await fire('onResponderGrant', [[100, 400]]);
  await fire('onResponderMove', [[900, 400]]);
  await fire('onResponderRelease', []);
  await waitForSprings();
  expect(transform().x).toBeCloseTo(200);
  await act(async () => tree.unmount());
});

test('at normal size a one-finger drag does nothing (the photo stays put)', async () => {
  const { fire, transform, tree } = await setup();
  await fire('onResponderGrant', [[200, 400]]);
  await fire('onResponderMove', [[350, 600]]);
  await fire('onResponderRelease', []);
  await waitForSprings();
  expect(transform()).toEqual({ x: 0, y: 0, scale: 1 });
  await act(async () => tree.unmount());
});

test('the photo takes no touches itself, so a zoomed photo is still measured from the screen', async () => {
  const { tree } = await setup();
  const photo = tree.root.find((n) => Array.isArray(n.props.style) && n.props.style.some((s) => s && s.transform));
  expect(photo.props.pointerEvents).toBe('none');
  await act(async () => tree.unmount());
});

test('can zoom something that is not a photo', async () => {
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <ZoomableImage testID="z">
        <Text>PR</Text>
      </ZoomableImage>
    );
  });
  expect(tree.root.findByType(Text).props.children).toBe('PR');
  expect(tree.root.findAllByType(Image)).toHaveLength(0);
  await act(async () => tree.unmount());
});
