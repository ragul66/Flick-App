// View-once opens are remembered on the phone until the server has them (it then deletes the file)
const mockMarkOpened = jest.fn();
jest.mock('../api', () => ({ markViewOnceOpenedApi: (...a) => mockMarkOpened(...a) }));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const { pendingViewOnce, rememberViewOnceOpened, reportViewOnceOpened, retryPendingViewOnce } = require('../viewOnce');

beforeEach(async () => {
  mockMarkOpened.mockReset();
  await AsyncStorage.removeItem('@flick_view_once_opened_v1');
});

test('an open the server confirmed is forgotten', async () => {
  mockMarkOpened.mockResolvedValue(true);
  await rememberViewOnceOpened('m1');
  expect(await pendingViewOnce()).toEqual(['m1']);
  expect(await reportViewOnceOpened('m1')).toBe(true);
  expect(mockMarkOpened).toHaveBeenCalledWith('m1');
  expect(await pendingViewOnce()).toEqual([]);
});

test('an open made offline is kept and reported later, in order', async () => {
  mockMarkOpened.mockResolvedValue(false); // offline
  expect(await reportViewOnceOpened('m1')).toBe(false);
  await rememberViewOnceOpened('m2');
  await rememberViewOnceOpened('m2'); // remembered once
  expect(await pendingViewOnce()).toEqual(['m1', 'm2']);

  // Still offline: stops at the first one, keeps both
  expect(await retryPendingViewOnce()).toBe(false);
  expect(await pendingViewOnce()).toEqual(['m1', 'm2']);

  // Back online: both reported
  mockMarkOpened.mockResolvedValue(true);
  expect(await retryPendingViewOnce()).toBe(true);
  expect(mockMarkOpened.mock.calls.slice(-2)).toEqual([['m1'], ['m2']]);
  expect(await pendingViewOnce()).toEqual([]);
});
