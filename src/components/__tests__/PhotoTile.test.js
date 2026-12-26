// A photo tile: small preview in grids, a sign while it loads, and new tries when it fails.
import React from 'react';
import { Image } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';

jest.mock('../../services/api', () => ({ BASE_URL: 'https://now.test', syncPreferencesApi: jest.fn(async () => true) }));
jest.mock('../CustomIcon', () => 'CustomIcon');

const PhotoTile = require('../PhotoTile').default;
const { RETRY_MS } = require('../PhotoTile');
const { PreferencesProvider } = require('../../theme/ThemeProvider');

const URL = 'https://now.test/uploads/images/a.jpg';
const OLD = 'https://pocket-backend-production-0fa43272.up.railway.app/uploads/images/a.jpg';

let tree;
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});
const render = (props) =>
  act(async () => {
    tree = ReactTestRenderer.create(<PreferencesProvider><PhotoTile {...props} /></PreferencesProvider>);
  });
const images = () => tree.root.findAllByType(Image);
const uris = () => images().map((i) => i.props.source.uri);
const icon = () => tree.root.findAllByType('CustomIcon').map((i) => i.props.name)[0];
const fail = () => act(() => images()[images().length - 1].props.onError());
const pass = (ms) => act(() => void jest.advanceTimersByTime(ms));

it('a grid photo loads its small preview, with a sign until it is there', async () => {
  await render({ uri: URL, thumb: true });
  expect(uris()).toEqual([`${URL}?thumb=1`]);
  expect(icon()).toBe('image');
  act(() => images()[0].props.onLoad());
  expect(icon()).toBeUndefined();
});

it('a big photo shows its preview until it has loaded', async () => {
  await render({ uri: URL });
  expect(uris()).toEqual([`${URL}?thumb=1`, URL]);
  act(() => images()[1].props.onLoad());
  expect(uris()).toEqual([URL]);
});

it('tries the older server next, then again after a pause', async () => {
  await render({ uri: OLD, thumb: true });
  fail();
  expect(uris()).toEqual([OLD]);
  fail();
  expect(uris()).toEqual([]);
  pass(RETRY_MS[0]);
  expect(uris()).toEqual([`${URL}?thumb=1`]);
  act(() => images()[0].props.onLoad());
  expect(icon()).toBeUndefined();
});

it('says so when a photo can’t be loaded at all', async () => {
  await render({ uri: URL, thumb: true });
  for (const ms of RETRY_MS) {
    fail();
    expect(icon()).toBe('image');
    pass(ms);
  }
  fail();
  expect(uris()).toEqual([]);
  expect(icon()).toBe('alert-circle');
});

it('starts over for another photo', async () => {
  await render({ uri: URL, thumb: true });
  act(() => images()[0].props.onLoad());
  act(() => tree.update(<PreferencesProvider><PhotoTile uri={URL.replace('a.jpg', 'b.jpg')} thumb /></PreferencesProvider>));
  expect(uris()).toEqual([`${URL.replace('a.jpg', 'b.jpg')}?thumb=1`]);
  expect(icon()).toBe('image');
});
