import React from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { RTCView } from '@stream-io/react-native-webrtc';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Avatar from '../../components/Avatar';
import CustomIcon from '../../components/CustomIcon';
import { DARK, FIXED, FW, RADIUS, SIZE, SPACE, TYPE } from '../../theme/theme';

const STRIP_WIDTH = 132; // the faces and buttons next to the movie. A phone is wider than a movie by about this much
const FACE_WIDTH = 120;
const FACE_SHAPE = 4 / 5; // width / height
const MIN_FACE_HEIGHT = 88; // small phone, big text: the faces shrink to this before the movie does

/**
 * The other person shares their screen: the movie big, the two faces small.
 *   Upright: the movie, the faces under it, then the call's usual buttons (`children`).
 *   Sideways: the movie on the left, faces and small round buttons (`actions`) on the right.
 * A face that isn't there (camera off, or an older Flick) is shown as the person's photo.
 */
export default function SharedScreen({
  sideways,
  movie,
  status,
  person,
  me,
  personStream,
  myStream,
  actions,
  onEnd,
  onTurn, // (true | false): the movie sideways, or back. null: this phone turns only by hand
  turned,
  children,
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const picture = (
    <View style={[styles.movie, sideways ? styles.fillRest : { flexBasis: (width * 9) / 16 }]}>
      <RTCView streamURL={movie.toURL()} style={styles.fill} objectFit="contain" zOrder={0} />
      {onTurn && (!sideways || turned) && (
        <TouchableOpacity
          style={styles.turn}
          onPress={() => onTurn(!sideways)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={sideways ? 'Leave full screen' : 'Full screen'}
        >
          <CustomIcon name={sideways ? 'minimize-2' : 'maximize-2'} size={SIZE.icon} color={FIXED.white} />
        </TouchableOpacity>
      )}
    </View>
  );
  const faces = (
    <>
      <Face style={sideways ? styles.faceInStrip : styles.faceInRow} stream={personStream} person={person} label={person.first} />
      <Face style={sideways ? styles.faceInStrip : styles.faceInRow} stream={myStream} person={me} label="You" mirror />
    </>
  );

  if (sideways) {
    return (
      <View style={[styles.sideways, { paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: insets.bottom }]}>
        {picture}
        <View style={styles.strip}>
          {faces}
          <View style={styles.actions}>
            {actions.map((a) => (
              <Round key={a.key} {...a} />
            ))}
            <Round icon="phone-off" label="End call" onPress={onEnd} end />
          </View>
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.upright, { paddingTop: insets.top + SPACE.md, paddingBottom: insets.bottom }]}>
      <View style={styles.badge} accessible>
        <CustomIcon name="lock" size={SIZE.iconSm} color={DARK.textSecondary} />
        <Text style={styles.badgeText}>{status}</Text>
      </View>
      {picture}
      <View style={styles.row}>{faces}</View>
      {children}
    </View>
  );
}

function Face({ stream, person, label, mirror, style }) {
  return (
    <View style={[styles.face, style]} accessible accessibilityLabel={stream ? label : `${label}, camera off`}>
      {stream ? (
        <RTCView streamURL={stream.toURL()} style={styles.fill} objectFit="cover" mirror={!!mirror} zOrder={0} />
      ) : (
        <Avatar name={person?.name} initials={person?.avatar} color={person?.color} url={person?.avatarUrl} size={SIZE.avatarLg} />
      )}
      <Text style={styles.faceName} numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </View>
  );
}

function Round({ icon, label, active, end, onPress }) {
  const color = end ? DARK.brandText : active ? DARK.inkText : DARK.text;
  return (
    <TouchableOpacity
      style={[styles.round, active && styles.roundOn, end && styles.roundEnd]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
    >
      <CustomIcon name={icon} size={SIZE.icon} color={color} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill },
  upright: { flex: 1 },
  sideways: { flex: 1, flexDirection: 'row' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: SPACE.xs,
    maxWidth: '92%',
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    marginBottom: SPACE.md,
    borderRadius: RADIUS.pill,
    backgroundColor: DARK.surfaceAlt,
  },
  badgeText: { ...TYPE.caption, color: DARK.textSecondary, flexShrink: 1 },
  movie: { flexGrow: 1, flexShrink: 1, backgroundColor: FIXED.black },
  fillRest: { flexBasis: 0 },
  turn: {
    position: 'absolute',
    right: SPACE.sm,
    bottom: SPACE.sm,
    width: SIZE.hit,
    height: SIZE.hit,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: FIXED.photoScrim,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: SPACE.md,
    flexBasis: FACE_WIDTH / FACE_SHAPE,
    flexShrink: 100,
    minHeight: MIN_FACE_HEIGHT,
    marginVertical: SPACE.md,
  },
  strip: { width: STRIP_WIDTH, padding: SPACE.sm, gap: SPACE.sm, justifyContent: 'space-between' },
  face: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: RADIUS.md,
    backgroundColor: DARK.surface,
  },
  faceInRow: { height: '100%', aspectRatio: FACE_SHAPE },
  faceInStrip: { flex: 1, maxHeight: FACE_WIDTH },
  faceName: {
    ...TYPE.caption,
    ...FW.bold,
    position: 'absolute',
    left: SPACE.xs,
    bottom: SPACE.xs,
    maxWidth: '90%',
    color: FIXED.white,
    backgroundColor: FIXED.photoScrim,
    paddingHorizontal: SPACE.sm,
    paddingVertical: SPACE.xxs,
    borderRadius: RADIUS.sm,
    overflow: 'hidden',
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', rowGap: SPACE.sm },
  round: {
    width: SIZE.input,
    height: SIZE.input,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: DARK.elevated,
  },
  roundOn: { backgroundColor: DARK.ink },
  roundEnd: { backgroundColor: DARK.danger },
});
