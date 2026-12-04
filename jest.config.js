module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: ['<rootDir>/jest.setup.js'],
  // These packages ship modern JavaScript (ESM): let Babel transform them for Jest
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native[^/]*|@react-native[^/]*|@react-navigation|@shopify/flash-list|@op-engineering|@dr.pogodin)/)',
  ],
};
