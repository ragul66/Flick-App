// Chat screen: the pinned message, under the header. Tap it to go to the message; the cross unpins it.
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import CustomIcon from '../../components/CustomIcon';
import { useTheme, useThemedStyles } from '../../theme/ThemeProvider';
import { FW, RADIUS, SIZE, SPACE, TYPE } from '../../theme/theme';

export default function PinnedBar({ pinned, onOpen, onUnpin }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  if (!pinned) return null;
  return (
    <View style={styles.bar}>
      <TouchableOpacity
        style={styles.body}
        activeOpacity={0.7}
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`Pinned message: ${pinned.text}`}
        accessibilityHint="Goes to this message in the chat"
      >
        <View style={styles.line} />
        <CustomIcon name="pin" size={SIZE.icon - 2} color={theme.brandStrong} style={styles.icon} />
        <View style={styles.words}>
          <Text style={styles.title} numberOfLines={1}>
            {pinned.by ? `Pinned by ${pinned.by === 'You' ? 'you' : pinned.by}` : 'Pinned message'}
          </Text>
          <Text style={styles.text} numberOfLines={1}>
            {pinned.text}
          </Text>
        </View>
      </TouchableOpacity>
      {!!onUnpin && (
        <TouchableOpacity style={styles.close} onPress={onUnpin} accessibilityRole="button" accessibilityLabel="Unpin message">
          <CustomIcon name="x" size={SIZE.icon - 2} color={theme.muted} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: SIZE.hit + SPACE.sm,
      backgroundColor: t.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.divider,
    },
    body: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: SPACE.md, paddingVertical: SPACE.sm },
    line: { width: SPACE.xs - 1, alignSelf: 'stretch', borderRadius: RADIUS.pill, backgroundColor: t.brand },
    icon: { marginHorizontal: SPACE.md },
    words: { flex: 1 },
    title: { ...TYPE.caption, ...FW.bold, color: t.brandStrong },
    text: { ...t.type.subhead, color: t.text },
    close: { width: SIZE.hit, height: SIZE.hit, alignItems: 'center', justifyContent: 'center' },
  });
