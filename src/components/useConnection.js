/**
 * Whether the app can reach the server right now, for "Connecting…" hints in the UI.
 *
 *   const online = useConnection();   // true / false
 *
 * Short blips are ignored: it only reports offline after the socket has been down for a moment
 * while the app is on screen (in the background the socket is closed on purpose).
 */

import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { chatSocket } from '../services/chatSocket';

const GRACE_MS = 2500;

export default function useConnection() {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    let timer = null;
    const update = () => {
      clearTimeout(timer);
      if (chatSocket.isConnected() || AppState.currentState !== 'active') {
        setOnline(true);
        return;
      }
      timer = setTimeout(() => {
        if (!chatSocket.isConnected() && AppState.currentState === 'active') setOnline(false);
      }, GRACE_MS);
    };
    update();
    const off = chatSocket.addListener((frame) => {
      if (frame?.type === 'connection_status' || frame?.type === 'app_active') update();
    });
    const sub = AppState.addEventListener('change', update);
    return () => {
      clearTimeout(timer);
      off();
      sub.remove();
    };
  }, []);

  return online;
}
