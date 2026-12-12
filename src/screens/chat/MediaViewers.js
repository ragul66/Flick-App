/**
 * Full-screen viewers on a black canvas, like the photo viewer:
 *
 *   <VideoViewer uri={...} onClose={...} />
 *       a video with the player's own controls (play / pause / seek)
 *   <ViewOnceViewer media={{ kind: 'image' | 'video', uri, caption }} onClose={...} />
 *       a view-once photo or video: nothing to save or share, and closing it is what uses up the
 *       one view (the caller tells the server, which then deletes the file)
 *
 * Videos play in the app's own player (components/VideoPlayer). On a phone still running a build from
 * before the player was added, the viewer says so, and an ordinary video can be opened in another app.
 */

import React, { useState } from 'react';
import { Linking, Modal, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import CustomIcon from '../../components/CustomIcon';
import VideoPlayer, { videoPlayerAvailable } from '../../components/VideoPlayer';
import ZoomableImage from '../../components/ZoomableImage';
import { useThemedStyles } from '../../theme/ThemeProvider';
import { FIXED, FW, RADIUS, SIZE, SPACE, TYPE } from '../../theme/theme';

function Stage({ kind, uri, allowOutside }) {
  const styles = useThemedStyles(makeStyles);
  const [failed, setFailed] = useState(false);

  if (kind === 'image') return <ZoomableImage key={uri} uri={uri} testID="view-once-photo" />;

  if (!videoPlayerAvailable() || failed) {
    return (
      <View style={styles.notice}>
        <CustomIcon name="film" size={34} color={FIXED.white} />
        <Text style={styles.noticeText}>
          {failed ? 'Couldn’t play this video' : 'Videos play inside Flick after the next app update'}
        </Text>
        {allowOutside && /^https?:\/\//.test(uri) && (
          <TouchableOpacity
            style={styles.noticeBtn}
            onPress={() => Linking.openURL(uri).catch(() => {})}
            accessibilityRole="button"
            accessibilityLabel="Open the video in another app"
          >
            <Text style={styles.noticeBtnText}>Open in another app</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }
  return (
    <VideoPlayer
      source={{ uri }}
      style={StyleSheet.absoluteFill}
      controls
      resizeMode="contain"
      onError={() => setFailed(true)}
      testID="video-player"
    />
  );
}

function ViewerFrame({ visible, onClose, closeLabel, badge, caption, children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose}>
      <SafeAreaProvider>
        <View style={styles.container}>
          <StatusBar backgroundColor={FIXED.black} barStyle="light-content" />
          <View style={styles.canvas}>{children}</View>
          <SafeAreaView edges={['top']} style={styles.top}>
            <TouchableOpacity onPress={onClose} style={styles.btn} accessibilityRole="button" accessibilityLabel={closeLabel}>
              <CustomIcon name="x" size={22} color={FIXED.white} />
            </TouchableOpacity>
            {badge}
          </SafeAreaView>
          {!!caption && (
            <SafeAreaView edges={['bottom']} style={styles.captionBar}>
              <Text style={styles.caption}>{caption}</Text>
            </SafeAreaView>
          )}
        </View>
      </SafeAreaProvider>
    </Modal>
  );
}

export function VideoViewer({ uri, onClose }) {
  return (
    <ViewerFrame visible={!!uri} onClose={onClose} closeLabel="Close video">
      {!!uri && <Stage kind="video" uri={uri} allowOutside />}
    </ViewerFrame>
  );
}

/** The "1" of view once: a circle with a 1 in it. `dim` once it has been opened. */
export function ViewOnceMark({ size = 20, color = FIXED.white, dim = false }) {
  const ring = { width: size, height: size, borderRadius: size / 2, borderColor: color };
  const digit = { fontSize: size * 0.55, lineHeight: size * 0.7, color };
  return (
    <View
      style={[markStyles.ring, ring, dim && markStyles.dim]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={[markStyles.digit, digit]}>1</Text>
    </View>
  );
}

const markStyles = StyleSheet.create({
  ring: { borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  dim: { borderStyle: 'dashed', opacity: 0.7 },
  digit: { ...TYPE.caption, ...FW.heavy },
});

export function ViewOnceViewer({ media, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const isVideo = media?.kind === 'video';
  return (
    <ViewerFrame
      visible={!!media}
      onClose={onClose}
      closeLabel={isVideo ? 'Close view-once video' : 'Close view-once photo'}
      caption={media?.caption}
      badge={
        <View style={styles.badge}>
          <ViewOnceMark size={18} />
          <Text style={styles.badgeText}>{isVideo ? 'View-once video' : 'View-once photo'}</Text>
        </View>
      }
    >
      {!!media && <Stage kind={isVideo ? 'video' : 'image'} uri={media.uri} allowOutside={false} />}
    </ViewerFrame>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: FIXED.black },
    canvas: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center' },
    top: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: SPACE.md,
      paddingTop: SPACE.sm,
    },
    btn: { width: SIZE.hit, height: SIZE.hit, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: FIXED.photoScrim },
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACE.sm,
      paddingHorizontal: SPACE.md,
      paddingVertical: SPACE.xs + SPACE.xxs,
      borderRadius: RADIUS.pill,
      backgroundColor: FIXED.photoScrim,
    },
    badgeText: { ...TYPE.footnote, ...FW.bold, color: FIXED.white },
    captionBar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: FIXED.photoScrim },
    caption: { ...TYPE.subhead, color: FIXED.white, paddingHorizontal: SPACE.lg, paddingVertical: SPACE.md, textAlign: 'center' },
    notice: { alignItems: 'center', paddingHorizontal: SPACE.xl, gap: SPACE.md },
    noticeText: { ...TYPE.subhead, ...FW.semibold, color: FIXED.white, textAlign: 'center' },
    noticeBtn: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm, borderRadius: RADIUS.pill, backgroundColor: FIXED.white },
    noticeBtnText: { ...TYPE.subhead, ...FW.bold, color: FIXED.black },
  });
