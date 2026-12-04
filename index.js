/**
 * @format
 */

import { AppRegistry, Platform } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import './src/services/notifications';
import { headlessBackupTask } from './src/services/backup';

AppRegistry.registerComponent(appName, () => App);

// Weekly chat backup after the app is closed (Android). The native module isn't in the iPhone build.
if (Platform.OS === 'android') {
  require('react-native-background-fetch').default.registerHeadlessTask(headlessBackupTask);
}
