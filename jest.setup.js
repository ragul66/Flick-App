// Stand-ins for native modules, so whole screens (and the App smoke test) can render in Jest.
// A test that needs other behaviour mocks the module itself (its jest.mock wins over these).

jest.mock('@react-native-async-storage/async-storage', () => {
  const data = {};
  return {
    getItem: jest.fn(async (k) => (k in data ? data[k] : null)),
    setItem: jest.fn(async (k, v) => {
      data[k] = String(v);
    }),
    removeItem: jest.fn(async (k) => {
      delete data[k];
    }),
    getAllKeys: jest.fn(async () => Object.keys(data)),
    multiGet: jest.fn(async (keys) => keys.map((k) => [k, k in data ? data[k] : null])),
    multiSet: jest.fn(async (pairs) => pairs.forEach(([k, v]) => (data[k] = String(v)))),
    multiRemove: jest.fn(async (keys) => keys.forEach((k) => delete data[k])),
    clear: jest.fn(async () => Object.keys(data).forEach((k) => delete data[k])),
  };
});

jest.mock('@react-native-firebase/messaging', () => {
  const messaging = () => ({
    getToken: jest.fn(async () => null),
    requestPermission: jest.fn(async () => 1),
    hasPermission: jest.fn(async () => 1),
    onMessage: jest.fn(() => () => {}),
    onTokenRefresh: jest.fn(() => () => {}),
    onNotificationOpenedApp: jest.fn(() => () => {}),
    getInitialNotification: jest.fn(async () => null),
    setBackgroundMessageHandler: jest.fn(),
    registerDeviceForRemoteMessages: jest.fn(async () => {}),
    isDeviceRegisteredForRemoteMessages: true,
  });
  messaging.AuthorizationStatus = { AUTHORIZED: 1, PROVISIONAL: 2, DENIED: 0, NOT_DETERMINED: -1 };
  const api = { getMessaging: () => messaging(), AuthorizationStatus: messaging.AuthorizationStatus };
  return { __esModule: true, default: messaging, ...api };
});

jest.mock('@stream-io/react-native-webrtc', () => ({
  RTCPeerConnection: jest.fn(),
  RTCIceCandidate: jest.fn(),
  RTCSessionDescription: jest.fn(),
  mediaDevices: { getUserMedia: jest.fn(async () => ({ getTracks: () => [] })) },
  MediaStream: jest.fn(),
  RTCView: 'RTCView',
}));

jest.mock('react-native-contacts', () => ({
  getAll: jest.fn(async () => []),
  checkPermission: jest.fn(async () => 'undefined'),
  requestPermission: jest.fn(async () => 'denied'),
}));

jest.mock('react-native-image-picker', () => ({
  launchImageLibrary: jest.fn(async () => ({ didCancel: true })),
  launchCamera: jest.fn(async () => ({ didCancel: true })),
}));


jest.mock('@dr.pogodin/react-native-fs', () => ({
  DocumentDirectoryPath: '/docs',
  CachesDirectoryPath: '/cache',
  exists: jest.fn(async () => false),
  readFile: jest.fn(async () => ''),
  writeFile: jest.fn(async () => {}),
  unlink: jest.fn(async () => {}),
  mkdir: jest.fn(async () => {}),
  downloadFile: jest.fn(() => ({ promise: Promise.resolve({ statusCode: 200 }) })),
  stat: jest.fn(async () => ({ size: 0 })),
}));

// No native SQLite in Jest: chats stay on (mocked) AsyncStorage unless a test passes a driver
jest.mock('@op-engineering/op-sqlite', () => ({
  open: () => {
    throw new Error('op-sqlite is not available in Jest');
  },
}));

jest.mock('@react-native-documents/picker', () => ({
  pick: jest.fn(async () => {
    const e = new Error('cancelled');
    e.code = 'OPERATION_CANCELED';
    throw e;
  }),
  keepLocalCopy: jest.fn(async ({ files }) => files.map((f) => ({ status: 'success', sourceUri: f.uri, localUri: `file:///cache/${f.fileName}` }))),
  isErrorWithCode: (e) => !!e && typeof e.code === 'string',
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED', IN_PROGRESS: 'ASYNC_OP_IN_PROGRESS' },
  types: { allFiles: '*/*' },
}));

// Google sign-in (chat backup, services/googleDrive.js): signed out until a test says otherwise
jest.mock('@react-native-google-signin/google-signin', () => {
  const statusCodes = {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
    IN_PROGRESS: 'IN_PROGRESS',
    PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
    SIGN_IN_REQUIRED: 'SIGN_IN_REQUIRED',
  };
  return {
    GoogleSignin: {
      configure: jest.fn(),
      hasPlayServices: jest.fn(async () => true),
      signIn: jest.fn(async () => ({ type: 'cancelled', data: null })),
      addScopes: jest.fn(async () => null),
      signInSilently: jest.fn(async () => ({ type: 'noSavedCredentialFound', data: null })),
      signOut: jest.fn(async () => null),
      revokeAccess: jest.fn(async () => null),
      hasPreviousSignIn: jest.fn(() => false),
      getCurrentUser: jest.fn(() => null),
      clearCachedAccessToken: jest.fn(async () => null),
      getTokens: jest.fn(async () => ({ accessToken: 'test-access-token', idToken: null })),
    },
    statusCodes,
    isErrorWithCode: (e) => !!e && typeof e.code === 'string',
  };
});

jest.mock('react-native-background-fetch', () => ({
  __esModule: true,
  default: {
    NETWORK_TYPE_ANY: 1,
    NETWORK_TYPE_UNMETERED: 2,
    configure: jest.fn(async () => 2),
    registerHeadlessTask: jest.fn(),
    start: jest.fn(async () => 2),
    stop: jest.fn(async () => true),
    finish: jest.fn(),
    status: jest.fn(async () => 2),
  },
}));
