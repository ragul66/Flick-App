/**
 * Small pieces shared by the group chat screens: member avatars, the stacked "who is typing"
 * avatars, and the typing / system-event wording.
 */
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { avatarTint, useTheme } from '../theme/ThemeProvider';

export const isGroupChat = chat =>
  !!chat &&
  (chat.is_group ||
    chat.isGroup ||
    (typeof chat.id === 'string' && chat.id.startsWith('grp_')));

export const isGroupId = id => typeof id === 'string' && id.startsWith('grp_');

export const GROUP_COLORS = [
  '#3B82F6',
  '#10B981',
  '#8B5CF6',
  '#F97316',
  '#EC4899',
  '#14B8A6',
  '#EF4444',
  '#6366F1',
];

// Each member keeps the same name colour in every group bubble (readable on light and dark)
const NAME_COLORS = [
  '#E5484D',
  '#0EA5E9',
  '#10B981',
  '#F97316',
  '#8B5CF6',
  '#EC4899',
  '#14B8A6',
  '#CA8A04',
];

export const memberColor = id => {
  let h = 0;
  for (const ch of String(id || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return NAME_COLORS[h % NAME_COLORS.length];
};

/** "Office Team" -> "OT", "family" -> "F" */
export const initialsOf = name => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  return parts
    .slice(0, 2)
    .map(p => p[0])
    .join('')
    .toUpperCase();
};

const firstName = name =>
  String(name || 'Someone')
    .trim()
    .split(/\s+/)[0];

/** "Bob is typing…", "Bob and Cara are typing…", "Bob and 2 others are typing…" */
export const typingLabel = typers => {
  if (!typers?.length) return '';
  if (typers.length === 1) return `${firstName(typers[0].name)} is typing…`;
  if (typers.length === 2)
    return `${firstName(typers[0].name)} and ${firstName(
      typers[1].name,
    )} are typing…`;
  return `${firstName(typers[0].name)} and ${
    typers.length - 1
  } others are typing…`;
};

/** Group notices ("Alice added Dan") worded for the viewer: "You added Dan", "Alice added you". */
export const systemEventText = (metadata, fallback, myId) => {
  if (!metadata || metadata.type !== 'group_event') return fallback || '';
  const me = id => !!id && id === myId;
  const actor = me(metadata.actor_id)
    ? 'You'
    : metadata.actor_name || 'Someone';
  const targets = (metadata.targets || [])
    .map(t => (me(t.id) ? 'you' : t.name || 'someone'))
    .join(', ');
  // "Alice created the group “X”" -> "You created the group “X”"
  const asViewer = () => {
    const name = metadata.actor_name || '';
    return me(metadata.actor_id) && name && fallback?.startsWith(name)
      ? `You${fallback.slice(name.length)}`
      : fallback;
  };
  switch (metadata.event) {
    case 'created':
    case 'renamed':
      return asViewer() || '';
    case 'added':
      return `${actor} added ${targets}`;
    case 'removed':
      return `${actor} removed ${targets}`;
    case 'left':
      return `${actor} left`;
    case 'description':
      return `${actor} changed the group description`;
    default:
      return fallback || '';
  }
};

/** Round avatar for a person or group: photo, else initials on their colour. */
export function MiniAvatar({ name, color, url, size = 28, ring, style }) {
  const theme = useTheme();
  const tint = avatarTint(color || theme.info, theme.dark);
  const box = {
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor: tint.bg,
  };
  return (
    <View
      style={[
        styles.avatar,
        box,
        ring && { borderWidth: 2, borderColor: ring },
        style,
      ]}
    >
      {url ? (
        <Image source={{ uri: url }} style={{ width: size, height: size }} />
      ) : (
        <Text
          style={[styles.initials, { color: tint.fg, fontSize: Math.max(9, size * 0.38) }]}
          numberOfLines={1}
        >
          {initialsOf(name)}
        </Text>
      )}
    </View>
  );
}

/** Overlapping avatars of everyone typing right now (up to 3, then "+N"). */
export function TypingAvatars({ typers, size = 24, ring }) {
  const theme = useTheme();
  if (!typers?.length) return null;
  const shown = typers.slice(0, 3);
  const extra = typers.length - shown.length;
  return (
    <View style={styles.stack} accessibilityLabel={typingLabel(typers)}>
      {shown.map((t, i) => (
        <MiniAvatar
          key={t.id}
          name={t.name}
          color={memberColor(t.id)}
          url={t.avatar_url}
          size={size}
          ring={ring || theme.surface}
          style={{ marginLeft: i === 0 ? 0 : -size * 0.35, zIndex: 10 - i }}
        />
      ))}
      {extra > 0 && (
        <View
          style={[
            styles.avatar,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              marginLeft: -size * 0.35,
              backgroundColor: theme.surfaceAlt,
              borderWidth: 2,
              borderColor: ring || theme.surface,
            },
          ]}
        >
          <Text
            style={[
              styles.extra,
              { color: theme.text, fontSize: Math.max(9, size * 0.36) },
            ]}
          >
            +{extra}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initials: { color: '#FFFFFF', fontWeight: '800' },
  stack: { flexDirection: 'row', alignItems: 'center' },
  extra: { fontWeight: '800' },
});
