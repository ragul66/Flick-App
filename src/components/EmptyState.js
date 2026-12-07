/**
 * Empty, error and "nothing here yet" states: an icon (or emoji), a title, a line of text and an
 * optional button. Fades in once.
 *
 *   <EmptyState icon="message-square" title="No chats yet" text="…" actionLabel="Start a chat" onAction={…} />
 *   <EmptyState tone="danger" icon="wifi-off" title="Couldn't load your chats" actionLabel="Try again" … />
 *
 * `colors` ({ title, text }) overrides the text colours, e.g. on a chat wallpaper.
 * `children` go between the text and the button (a small note).
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import CustomIcon from './CustomIcon';
import { FadeIn, PressScale } from './motion';
import { useThemedStyles, useTheme } from '../theme/ThemeProvider';
import { FW, RADIUS, SIZE, SPACE, TYPE } from '../theme/theme';

export default function EmptyState({
  icon,
  emoji,
  title,
  text,
  actionLabel,
  actionIcon,
  onAction,
  tone = 'brand', // 'brand' | 'danger'
  colors,
  compact = false,
  style,
  children,
}) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const danger = tone === 'danger';
  return (
    <FadeIn style={[styles.wrap, compact && styles.wrapCompact, style]}>
      {emoji ? (
        <Text style={styles.emoji} accessibilityElementsHidden importantForAccessibility="no">
          {emoji}
        </Text>
      ) : icon ? (
        <View style={[styles.iconCircle, danger && styles.iconCircleDanger]}>
          <CustomIcon name={icon} size={30} color={danger ? theme.danger : theme.brand} />
        </View>
      ) : null}
      {!!title && (
        <Text style={[styles.title, colors?.title && { color: colors.title }]} accessibilityRole="header">
          {title}
        </Text>
      )}
      {!!text && <Text style={[styles.text, colors?.text && { color: colors.text }]}>{text}</Text>}
      {children}
      {!!actionLabel && !!onAction && (
        <PressScale style={styles.button} onPress={onAction} accessibilityRole="button" accessibilityLabel={actionLabel}>
          {!!actionIcon && <CustomIcon name={actionIcon} size={SIZE.iconSm + 2} color={theme.brandText} style={styles.buttonIcon} />}
          <Text style={styles.buttonText}>{actionLabel}</Text>
        </PressScale>
      )}
    </FadeIn>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    wrap: { alignItems: 'center', paddingHorizontal: SPACE.xxl, paddingTop: SPACE.xxl + SPACE.lg },
    wrapCompact: { paddingTop: SPACE.xl },
    emoji: { fontSize: 44, lineHeight: 54, marginBottom: SPACE.md },
    iconCircle: {
      width: 76,
      height: 76,
      borderRadius: RADIUS.pill,
      backgroundColor: t.brandSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: SPACE.lg,
    },
    iconCircleDanger: { backgroundColor: t.dangerSoft },
    title: { ...TYPE.title, color: t.text, textAlign: 'center' },
    text: { ...TYPE.subhead, color: t.muted, textAlign: 'center', marginTop: SPACE.sm, maxWidth: 300 },
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: SIZE.hit,
      marginTop: SPACE.xl,
      paddingHorizontal: SPACE.xl,
      borderRadius: RADIUS.pill,
      backgroundColor: t.brand,
    },
    buttonIcon: { marginRight: SPACE.sm },
    buttonText: { ...TYPE.subhead, ...FW.heavy, color: t.brandText },
  });
