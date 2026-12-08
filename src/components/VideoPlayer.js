/**
 * The in-app video player: react-native-video (a native package).
 *
 *   <VideoPlayer source={{ uri }} controls resizeMode="contain" style={...} />
 *   videoPlayerAvailable()   false until the package is installed and the app is rebuilt
 *
 * The package is optional on purpose: without it the app still builds and runs, and screens fall
 * back (the video opens in another app instead). Metro bundles an optional require only when it
 * sits in a try / catch (allowOptionalDependencies, on in @react-native/metro-config).
 */

import React from 'react';
import { NativeModules } from 'react-native';

let NativeVideo = null;
try {
  NativeVideo = require('react-native-video').default;
} catch (_) {
  NativeVideo = null;
}

/** Whether videos can play inside the app: the JS package is there and its native side is built in. */
export function videoPlayerAvailable() {
  // The JS alone isn't enough: before a rebuild, drawing the player would crash the screen
  return !!NativeVideo && !!NativeModules.VideoManager;
}

export default function VideoPlayer(props) {
  if (!videoPlayerAvailable()) return null;
  return <NativeVideo {...props} />;
}
