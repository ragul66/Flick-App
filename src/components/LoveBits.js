/**
 * Small pieces shared by the lovers' screens (Us, Moments, Me & Us, Chats): the heartbeat dot,
 * the couple's overlapping avatars, a day field (DD/MM/YYYY) and a bottom sheet.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MiniAvatar } from './GroupBits';
import { prefersReducedMotion, useSheetMotion } from './motion';
import { getResolvedAvatarUrl } from '../services/api';
import { useTheme } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';

export const HEART_PATH =
  'M12 21s-7.5-4.7-9.6-9.4C.9 8.2 3 4.5 6.6 4.5c2.2 0 3.8 1.2 5.4 3.1 1.6-1.9 3.2-3.1 5.4-3.1 3.6 0 5.7 3.7 4.2 7.1C19.5 16.3 12 21 12 21z';

export function Heart({ size = 16, color = '#E11D48', stroke = null, strokeWidth = 1.5 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={HEART_PATH} fill={color} stroke={stroke || 'none'} strokeWidth={stroke ? strokeWidth : 0} />
    </Svg>
  );
}

/** A dot that beats like a heart (online partner). Still when "Reduce motion" is on. */
export function HeartbeatDot({ color, size = 10, beating = true }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!beating || prefersReducedMotion()) return undefined;
    const beat = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 160, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0.7, duration: 130, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 200, useNativeDriver: true }),
        Animated.delay(900),
      ])
    );
    beat.start();
    return () => beat.stop();
  }, [v, beating]);
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] });
  return <Animated.View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, transform: [{ scale }] }} />;
}

/** Me and my partner, overlapping, with a little heart where they meet. */
export function CoupleAvatars({ me, partner, size = 64 }) {
  const theme = useTheme();
  const overlap = size * 0.32;
  const ring = theme.surface;
  const badge = Math.round(size * 0.44);
  return (
    <View style={{ width: size * 2 - overlap, height: size }}>
      <MiniAvatar
        name={me?.name}
        color={me?.color || theme.brand}
        url={me?.url ? getResolvedAvatarUrl(me.url) : null}
        size={size}
        ring={ring}
        style={{ position: 'absolute', left: 0, top: 0 }}
      />
      <MiniAvatar
        name={partner?.name}
        color={partner?.color || '#7C3AED'}
        url={partner?.url ? getResolvedAvatarUrl(partner.url) : null}
        size={size}
        ring={ring}
        style={{ position: 'absolute', left: size - overlap, top: 0 }}
      />
      <View
        style={{
          position: 'absolute',
          left: size - overlap / 2 - badge / 2,
          top: size - badge * 0.8,
          width: badge,
          height: badge,
          borderRadius: badge / 2,
          backgroundColor: theme.brand,
          borderWidth: 2,
          borderColor: ring,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Heart size={badge * 0.5} color={theme.brandText} />
      </View>
    </View>
  );
}

/* ------------------------------ day field ------------------------------ */

const toIso = (text) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};
const fromIso = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

/** Typing "10102025" shows "10/10/2025"; onChange gets 'YYYY-MM-DD', or null while incomplete. */
export function DateField({ value, onChange, style, placeholder = 'DD/MM/YYYY', ...rest }) {
  const theme = useTheme();
  const [text, setText] = useState(fromIso(value));
  useEffect(() => {
    if (value && toIso(text) !== value) setText(fromIso(value));
    // only when the value changes from outside
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const onText = (raw) => {
    const digits = raw.replace(/\D/g, '').slice(0, 8);
    let out = digits;
    if (digits.length > 4) out = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    else if (digits.length > 2) out = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    setText(out);
    onChange?.(toIso(out));
  };
  return (
    <TextInput
      value={text}
      onChangeText={onText}
      placeholder={placeholder}
      placeholderTextColor={theme.placeholder}
      keyboardType="number-pad"
      maxLength={10}
      style={style}
      {...rest}
    />
  );
}

/* ------------------------------ bottom sheet ------------------------------ */

/** A simple bottom sheet with a title; closes on the backdrop or Android back. */
export function LoveSheet({ visible, title, onClose, children }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const motion = useSheetMotion(visible);
  if (!motion.mounted) return null;
  return (
    <Modal transparent visible onShow={motion.onShow} onRequestClose={onClose} statusBarTranslucent animationType="none">
      <KeyboardAvoidingView style={sheetStyles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.overlay }, motion.backdrop]}>
          <Pressable style={sheetStyles.fill} onPress={onClose} accessibilityLabel="Close" />
        </Animated.View>
        <Animated.View
          style={[
            sheetStyles.sheet,
            { backgroundColor: theme.elevated, paddingBottom: Math.max(insets.bottom, 16) + 8 },
            motion.sheet,
          ]}
        >
          <View style={[sheetStyles.grabber, { backgroundColor: theme.track }]} />
          {!!title && <Text style={[sheetStyles.title, { color: theme.text }]}>{title}</Text>}
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const sheetStyles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 12 },
  title: { fontFamily: FONTS.heavy, fontSize: 20, marginBottom: 14 },
});
