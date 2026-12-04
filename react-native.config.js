// Chat backup to Google Drive is Android only for now (services/backup.js), so these two native
// modules are left out of the iPhone build. To add backup on iPhone later: remove these entries,
// create an iOS client in Google Cloud and set it up as services/googleDrive.js describes.
module.exports = {
  dependencies: {
    '@react-native-google-signin/google-signin': { platforms: { ios: null } },
    'react-native-background-fetch': { platforms: { ios: null } },
  },
};
