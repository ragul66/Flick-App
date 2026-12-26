/**
 * A photo from the server that never just stays blank ("Our story").
 *
 *   <PhotoTile uri={photo.uri} style={styles.gridImg} thumb />          a small preview, for grids
 *   <PhotoTile uri={photo.uri} style={styles.big} resizeMode="contain" />  the photo itself; its
 *                                                       small preview shows while it loads
 *
 * While it loads there's a small picture sign. If it can't be loaded it's tried again by itself
 * a few times (after RETRY_MS), from each place it can be (services/mediaUrl.js); after that the sign
 * says so, and it's tried again the next time the photo comes on screen.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import CustomIcon from './CustomIcon';
import { useTheme } from '../theme/ThemeProvider';
import { photoSources } from '../services/mediaUrl';

export const RETRY_MS = [2000, 6000, 15000];

export default function PhotoTile({ uri, style, thumb = false, resizeMode = 'cover', iconColor }) {
  const theme = useTheme();
  const sources = useMemo(() => photoSources(uri, { thumb }), [uri, thumb]);
  const preview = useMemo(() => (thumb ? null : photoSources(uri, { thumb: true })[0]), [uri, thumb]);
  const [loaded, setLoaded] = useState(false);
  const [previewShown, setPreviewShown] = useState(false);
  const [attempt, setAttempt] = useState(0); // counts every source of every round
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setPreviewShown(false);
    setAttempt(0);
    setWaiting(false);
  }, [uri, thumb]);

  const count = Math.max(1, sources.length);
  const round = Math.floor(attempt / count);
  const failed = round > RETRY_MS.length;
  const source = sources[attempt % count];

  const onError = () => {
    if ((attempt + 1) % count === 0) setWaiting(true); // tried everywhere: a pause first
    else setAttempt(attempt + 1);
  };
  useEffect(() => {
    if (!waiting) return undefined;
    const next = () => {
      setWaiting(false);
      setAttempt((a) => a + 1);
    };
    const delay = RETRY_MS[round];
    if (delay === undefined) {
      next(); // the last round: failed
      return undefined;
    }
    const t = setTimeout(next, delay);
    return () => clearTimeout(t);
  }, [waiting, round]);

  const showPreview = !!preview && preview !== sources[0] && !loaded;
  return (
    <View style={[style, styles.box]}>
      {!loaded && !previewShown && (
        <CustomIcon name={failed || !source ? 'alert-circle' : 'image'} size={22} color={iconColor || theme.muted} />
      )}
      {showPreview && (
        <Image source={{ uri: preview }} style={StyleSheet.absoluteFill} resizeMode={resizeMode} fadeDuration={0} onLoad={() => setPreviewShown(true)} />
      )}
      {!!source && !failed && !waiting && (
        <Image
          key={attempt}
          source={{ uri: source }}
          style={StyleSheet.absoluteFill}
          resizeMode={resizeMode}
          // Android: unpacked at the size it's shown, so a long grid doesn't run out of memory
          resizeMethod={thumb ? 'resize' : 'auto'}
          fadeDuration={150}
          onLoad={() => setLoaded(true)}
          onError={onError}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
