// Chat screen: small controls (send / mic button, scroll-down button, typing dots, swipe-to-reply, sheets).

import React, { useRef, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Modal,
  Animated,
  Vibration,
  PanResponder,
  Pressable,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import CustomIcon from '../../components/CustomIcon';

import KeyboardAvoider from '../../components/KeyboardAvoider';

import { useTheme, useThemedStyles } from '../../theme/ThemeProvider';
import { PressScale, useAppear, useSheetMotion } from '../../components/motion';
import { makeStyles } from './chatStyles';
import { SIZE, SPACE } from '../../theme/theme';



/** One round button: a mic while the box is empty, turning into send as soon as there's text. */
export function SendMicButton({ canSend, onSend, onRecord }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const v = useAppear(canSend);
  const layer = (show) => ({
    position: 'absolute',
    opacity: show ? v : v.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    transform: [
      { scale: v.interpolate({ inputRange: [0, 1], outputRange: show ? [0.5, 1] : [1, 0.5] }) },
      { rotate: v.interpolate({ inputRange: [0, 1], outputRange: show ? ['-60deg', '0deg'] : ['0deg', '60deg'] }) },
    ],
  });
  return (
    <PressScale
      style={({ pressed }) => [styles.sendMicBtn, pressed && { backgroundColor: theme.brandPressed }]}
      scaleTo={0.88}
      onPress={canSend ? onSend : onRecord}
      accessibilityRole="button"
      accessibilityLabel={canSend ? 'Send message' : 'Record voice message'}
    >
      <Animated.View style={layer(false)}>
        <CustomIcon name="mic" size={19} color={theme.brandText} />
      </Animated.View>
      <Animated.View style={layer(true)}>
        <CustomIcon name="send" size={19} color={theme.brandText} />
      </Animated.View>
    </PressScale>
  );
}

/** "Jump to the newest message": springs in when you scroll up, out when you're back down. */
export function ScrollDownButton({ visible, unread, onPress }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const v = useAppear(visible);
  return (
    <Animated.View
      pointerEvents={visible ? 'box-none' : 'none'}
      style={[
        styles.scrollDownWrap,
        {
          opacity: v,
          transform: [
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
            { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
          ],
        },
      ]}
    >
      <PressScale style={styles.scrollDownBtn} scaleTo={0.9} onPress={onPress} accessibilityLabel="Scroll to the newest message">
        <CustomIcon name="chevron-down" size={20} color={theme.text} />
        {unread > 0 && (
          <View style={styles.unreadBadge}>
            <Text style={styles.unreadBadgeText}>{unread}</Text>
          </View>
        )}
      </PressScale>
    </Animated.View>
  );
}

export function TypingDots() {
  const styles = useThemedStyles(makeStyles);
  const anims = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const loops = anims.map((a, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 160),
          Animated.timing(a, { toValue: 1, duration: 300, useNativeDriver: true }),
          Animated.timing(a, { toValue: 0, duration: 300, useNativeDriver: true }),
          Animated.delay(480 - i * 160),
        ])
      )
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [anims]);

  return (
    <View style={styles.typingDots}>
      {anims.map((a, i) => (
        <Animated.View
          key={i}
          style={[
            styles.typingDot,
            {
              opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
              transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }],
            },
          ]}
        />
      ))}
    </View>
  );
}

// drag a message to the right to reply
export function SwipeToReply({ children, onReply }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const tx = useRef(new Animated.Value(0)).current;
  const onReplyRef = useRef(onReply);
  onReplyRef.current = onReply;
  const armed = useRef(false);

  const snapBack = () =>
    Animated.spring(tx, { toValue: 0, friction: 7, useNativeDriver: false }).start();

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dx > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
      onPanResponderMove: (_, g) => {
        const x = Math.max(0, Math.min(g.dx, 72));
        tx.setValue(x);
        if (x >= 56 && !armed.current) {
          armed.current = true;
          try {
            Vibration.vibrate(20);
          } catch (_) { }
        } else if (x < 56) {
          armed.current = false;
        }
      },
      onPanResponderRelease: () => {
        if (armed.current && onReplyRef.current) onReplyRef.current();
        armed.current = false;
        snapBack();
      },
      onPanResponderTerminate: () => {
        armed.current = false;
        snapBack();
      },
    })
  ).current;

  return (
    <View {...pan.panHandlers}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.swipeIcon,
          {
            opacity: tx.interpolate({ inputRange: [0, 56], outputRange: [0, 1], extrapolate: 'clamp' }),
            transform: [{ scale: tx.interpolate({ inputRange: [0, 56], outputRange: [0.5, 1], extrapolate: 'clamp' }) }],
          },
        ]}
      >
        <CustomIcon name="corner-up-left" size={16} color={theme.textSecondary} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: tx }] }}>{children}</Animated.View>
    </View>
  );
}

export function Sheet({ visible, onClose, children, avoidKeyboard }) {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const Wrapper = avoidKeyboard ? KeyboardAvoider : View;
  const motion = useSheetMotion(visible);
  return (
    <Modal visible={motion.mounted} transparent animationType="none" onShow={motion.onShow} onRequestClose={onClose}>
      <Wrapper style={styles.sheetRoot} {...(avoidKeyboard && { bottomInset: insets.bottom })}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose}>
          <Animated.View style={[styles.sheetBackdrop, motion.backdrop]} />
        </Pressable>
        <Animated.View style={[styles.sheet, { paddingBottom: insets.bottom + SPACE.lg }, motion.sheet]}>
          <View style={styles.grabber} />
          {children}
        </Animated.View>
      </Wrapper>
    </Modal>
  );
}

/** One action in a list sheet: label on the left, icon on the right, a hairline above (except `first`). */
export function ActionRow({ icon, label, color: colorProp, onPress, first = false }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const color = colorProp || theme.text;
  return (
    <TouchableOpacity
      style={[styles.actionRow, first && styles.actionRowFirst]}
      activeOpacity={0.6}
      onPress={onPress}
      accessibilityRole="button"
    >
      <Text style={[styles.actionLabel, { color }]}>{label}</Text>
      <CustomIcon name={icon} size={SIZE.icon} color={color} />
    </TouchableOpacity>
  );
}
