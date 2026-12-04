import { PermissionsAndroid, Platform, Share } from 'react-native';

jest.mock('@dr.pogodin/react-native-fs', () => ({
  CachesDirectoryPath: '/cache',
  ExternalStorageDirectoryPath: '/storage/emulated/0',
  downloadFile: jest.fn(() => ({ promise: Promise.resolve({ statusCode: 200 }) })),
  writeFile: jest.fn(async () => {}),
  copyFile: jest.fn(async () => {}),
  mkdir: jest.fn(async () => {}),
  scanFile: jest.fn(async () => null),
  unlink: jest.fn(async () => {}),
}));

const RNFS = require('@dr.pogodin/react-native-fs');
const { savePhoto, photoExtension } = require('../mediaSave');

const setPlatform = (os, version) => {
  Object.defineProperty(Platform, 'OS', { get: () => os, configurable: true });
  Object.defineProperty(Platform, 'Version', { get: () => version, configurable: true });
};

beforeEach(() => jest.clearAllMocks());

describe('photoExtension', () => {
  it('reads the type from the address', () => {
    expect(photoExtension('https://x/uploads/images/photo_ab.png')).toBe('png');
    expect(photoExtension('https://x/a.JPEG?v=1')).toBe('jpg');
    expect(photoExtension('data:image/webp;base64,AAAA')).toBe('webp');
    expect(photoExtension('content://media/external/images/42')).toBe('jpg');
  });
});

describe('savePhoto on Android', () => {
  beforeEach(() => setPlatform('android', 34));

  it('downloads a server photo into Pictures/Flick and adds it to the gallery', async () => {
    await expect(savePhoto('https://api.example/uploads/images/photo_1.jpg')).resolves.toBe('saved');
    const toFile = RNFS.downloadFile.mock.calls[0][0].toFile;
    expect(toFile).toMatch(/^\/cache\/Flick_\d+\.jpg$/);
    expect(RNFS.mkdir).toHaveBeenCalledWith('/storage/emulated/0/Pictures/Flick');
    const dest = RNFS.copyFile.mock.calls[0][1];
    expect(RNFS.copyFile).toHaveBeenCalledWith(toFile, dest);
    expect(dest).toMatch(/^\/storage\/emulated\/0\/Pictures\/Flick\/Flick_\d+\.jpg$/);
    expect(RNFS.scanFile).toHaveBeenCalledWith(dest);
    expect(RNFS.unlink).toHaveBeenCalledWith(toFile); // cache copy cleaned up
  });

  it('saves embedded (base64) and local photos too', async () => {
    await savePhoto('data:image/png;base64,iVBORw0KGgo=');
    expect(RNFS.writeFile).toHaveBeenCalledWith(expect.stringMatching(/\.png$/), 'iVBORw0KGgo=', 'base64');

    await savePhoto('file:///data/user/0/app/cache/pic%201.jpg');
    expect(RNFS.copyFile).toHaveBeenLastCalledWith('/data/user/0/app/cache/pic 1.jpg', expect.stringContaining('/Pictures/Flick/'));
  });

  it('reports a failed download', async () => {
    RNFS.downloadFile.mockReturnValueOnce({ promise: Promise.resolve({ statusCode: 404 }) });
    await expect(savePhoto('https://api.example/uploads/images/gone.jpg')).rejects.toThrow('Download failed (404)');
    expect(RNFS.copyFile).not.toHaveBeenCalled();
  });

  it('asks for storage access on Android 10 and older, and stops if refused', async () => {
    setPlatform('android', 29);
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    await expect(savePhoto('data:image/jpeg;base64,AAAA')).rejects.toThrow('Allow storage access');
    expect(RNFS.mkdir).not.toHaveBeenCalled();
  });
});

describe('savePhoto on iOS', () => {
  beforeEach(() => setPlatform('ios', '17.0'));

  it('opens the share sheet with the photo file', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
    await expect(savePhoto('https://api.example/uploads/images/photo_1.jpg')).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith({ url: expect.stringMatching(/^file:\/\/\/cache\/Flick_\d+\.jpg$/) });
    expect(RNFS.mkdir).not.toHaveBeenCalled();
  });
});
