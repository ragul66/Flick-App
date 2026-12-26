// Photos sent before the server moved still load, and grids ask for small previews.
jest.mock('../api', () => ({ BASE_URL: 'https://now.test' }));

const { liveMediaUrl, photoSources } = require('../mediaUrl');
const { resolveImageUrl, resolveAudioUrl } = require('../../screens/chat/chatHelpers');

const GONE = 'https://pocket-backend-production-e8ee10fd.up.railway.app';
const OLD = 'https://pocket-backend-production-0fa43272.up.railway.app';
const PHOTO = '/uploads/images/photo_1.jpg';

it('points files on the server that is gone at today’s server', () => {
  expect(liveMediaUrl(GONE + PHOTO)).toBe(`https://now.test${PHOTO}`);
  expect(resolveImageUrl(GONE + PHOTO)).toBe(`https://now.test${PHOTO}`);
  expect(resolveAudioUrl(`${GONE}/uploads/audio/voice_1.m4a`)).toBe('https://now.test/uploads/audio/voice_1.m4a');
});

it('leaves every other address alone', () => {
  for (const url of [OLD + PHOTO, `https://now.test${PHOTO}`, `https://example.com${PHOTO}`, 'file:///a.jpg', 'data:image/png;base64,AA', `${GONE}/other`]) {
    expect(liveMediaUrl(url)).toBe(url);
  }
});

it('grids get the small preview from today’s server', () => {
  expect(photoSources(`https://now.test${PHOTO}`, { thumb: true })).toEqual([`https://now.test${PHOTO}?thumb=1`]);
  expect(photoSources(GONE + PHOTO, { thumb: true })).toEqual([`https://now.test${PHOTO}?thumb=1`]);
  expect(photoSources(`https://now.test${PHOTO}`)).toEqual([`https://now.test${PHOTO}`]);
});

it('a photo from the older server that still answers can also come from there', () => {
  expect(photoSources(OLD + PHOTO, { thumb: true })).toEqual([`https://now.test${PHOTO}?thumb=1`, OLD + PHOTO]);
});

it('photos that aren’t on our server have no preview', () => {
  expect(photoSources('file:///a.jpg', { thumb: true })).toEqual(['file:///a.jpg']);
  expect(photoSources('data:image/png;base64,AA', { thumb: true })).toEqual(['data:image/png;base64,AA']);
  expect(photoSources(null)).toEqual([]);
});
