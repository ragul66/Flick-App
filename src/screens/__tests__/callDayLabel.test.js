// Section titles in the call log: Today / Yesterday / weekday / date
jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../components/CustomIcon', () => 'CustomIcon');
jest.mock('../../components/GlassBackdrop', () => 'GlassBackdrop');
jest.mock('../../components/KeyboardAvoider', () => 'KeyboardAvoider');
jest.mock('../../services/contactSync', () => ({}));
jest.mock('../../services/api', () => ({}));
jest.mock('../../services/localStorage', () => ({ localStorageService: {} }));
jest.mock('../../theme/ThemeProvider', () => ({ BRAND: '#FFB800' }));
jest.mock('../../services/dialog', () => ({ appAlert: jest.fn() }));

const { callDayLabel } = require('../CallsScreen');

const now = new Date(2026, 10, 5, 9, 30); // Thu, Nov 5 2026, 9:30
const at = (y, m, d, h = 12) => ({ timestamp: new Date(y, m, d, h).getTime() });

test('today and yesterday', () => {
  expect(callDayLabel(at(2026, 10, 5, 0), now)).toBe('Today');
  expect(callDayLabel(at(2026, 10, 4, 23), now)).toBe('Yesterday');
});

test('the rest of the last week shows the weekday', () => {
  expect(callDayLabel(at(2026, 10, 3), now)).toBe(new Date(2026, 10, 3).toLocaleDateString([], { weekday: 'long' }));
  expect(callDayLabel(at(2026, 9, 30), now)).toBe(new Date(2026, 9, 30).toLocaleDateString([], { weekday: 'long' }));
});

test('older calls show the date, with the year only for other years', () => {
  expect(callDayLabel(at(2026, 9, 29), now)).toBe(
    new Date(2026, 9, 29).toLocaleDateString([], { month: 'short', day: 'numeric' })
  );
  expect(callDayLabel(at(2025, 11, 31), now)).toBe(
    new Date(2025, 11, 31).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
  );
});

test('records without a timestamp keep their saved date', () => {
  expect(callDayLabel({ date: 'Nov 1, 2026' }, now)).toBe('Nov 1, 2026');
  expect(callDayLabel({}, now)).toBe('Earlier');
});
