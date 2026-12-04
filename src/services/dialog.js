/**
 * appAlert(title, message, buttons): drop-in replacement for Alert.alert that shows the app's
 * own themed pop-up (AppDialog) instead of the plain system dialog. Same arguments, so
 * `Alert.alert(...)` calls can switch by name only.
 *
 * <DialogHost /> (mounted once in App.tsx) renders whatever is asked for here; until it
 * mounts, the system alert is used as a fallback.
 */

import React, { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import AppDialog from '../components/AppDialog';

let showInHost = null;

export function appAlert(title, message, buttons) {
  const dialog = { title, message, buttons };
  if (showInHost) showInHost(dialog);
  else Alert.alert(title, message, buttons);
}

/** Renders app dialogs one at a time, in the order they were requested. */
export function DialogHost() {
  const [queue, setQueue] = useState([]);

  useEffect(() => {
    showInHost = (dialog) => setQueue((q) => [...q, dialog]);
    return () => {
      showInHost = null;
    };
  }, []);

  const current = queue[0];
  return (
    <AppDialog
      visible={!!current}
      title={current?.title}
      message={current?.message}
      buttons={current?.buttons}
      onClose={() => setQueue((q) => q.slice(1))}
    />
  );
}
