/**
 * The one avatar used everywhere: the person's photo, or their initials on a soft wash of their
 * colour (avatarTint). Optional `ring` draws a border in that colour (e.g. the list background,
 * so overlapping avatars stay apart).
 *
 *   <Avatar name="Asha Rao" color={chat.avatar_color} url={chat.avatar_url} size={SIZE.avatarLg} />
 */
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { avatarTint, useTheme } from '../theme/ThemeProvider';
import { FW } from '../theme/theme';

/** "Asha Rao" → "AR", "asha" → "A", "" → "?". */
export const initialsOf = (name) => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  return parts
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
};

function Avatar({ name, initials, color, url, size = 40, ring, style, accessibilityLabel }) {
  const theme = useTheme();
  const tint = avatarTint(color || theme.brand, theme.dark);
  const round = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View
      style={[styles.base, round, { backgroundColor: tint.bg }, ring && [styles.ring, { borderColor: ring }], style]}
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel || (name ? `${name}'s photo` : undefined)}
    >
      {url ? (
        <Image source={{ uri: url }} style={round} />
      ) : (
        <Text
          style={[styles.initials, { color: tint.fg, fontSize: Math.max(9, Math.round(size * 0.36)) }]}
          numberOfLines={1}
          // initials must fit their circle whatever the system font size
          allowFontScaling={false}
        >
          {initials || initialsOf(name)}
        </Text>
      )}
    </View>
  );
}

export default React.memo(Avatar);

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  ring: { borderWidth: 2 },
  initials: { ...FW.heavy, includeFontPadding: false },
});
