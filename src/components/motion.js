/**
 * Shared motion for the whole app, so every screen moves the same way.
 *
 *   <PressScale onPress={...} style={...}>      shrinks a little under the finger, springs back
 *   <FadeIn delay={40}>…</FadeIn>               fades and rises in once, when it first appears
 *   <PopIn from="right">…</PopIn>               a new chat bubble: grows in from its side
 *   useAppear(visible)                          0 → 1 spring for anything that shows / hides
 *
 * Only React Native's own Animated with the native driver (smooth even while JS is busy), so no
 * extra native library or app rebuild is needed. When the phone's "Reduce motion" accessibility
 * setting is on, everything appears instantly instead.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable } from 'react-native';

import { MOTION } from '../theme/theme';

/* ---------------------------- Reduce motion ---------------------------- */

let reduceMotion = false;
try {
  AccessibilityInfo.isReduceMotionEnabled?.()
    .then((v) => {
      reduceMotion = !!v;
    })
    .catch(() => {});
  AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => {
    reduceMotion = !!v;
  });
} catch (_) {}

export const prefersReducedMotion = () => reduceMotion;

/* ------------------------------- Presets ------------------------------- */

/** Fast start, soft landing: feels quicker than a plain ease at the same length. */
export const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1);

export const DURATION = MOTION; // { fast: 160, base: 220, slow: 320 }, from theme.ts

/** Snappy but not bouncy: buttons, chips, badges. */
export const SPRING_SNAPPY = { damping: 16, stiffness: 320, mass: 0.6, useNativeDriver: true };
/** Softer, with a hint of overshoot: things arriving on screen. */
export const SPRING_SOFT = { damping: 15, stiffness: 190, mass: 0.8, useNativeDriver: true };

/* ------------------------------ PressScale ----------------------------- */

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A Pressable that shrinks slightly while held. `style` may be a function of { pressed },
 * like Pressable's own.
 */
export function PressScale({ scaleTo = 0.96, style, onPressIn, onPressOut, children, ...rest }) {
  const scale = useRef(new Animated.Value(1)).current;
  const [pressed, setPressed] = useState(false);

  const springTo = (toValue) => Animated.spring(scale, { toValue, ...SPRING_SNAPPY }).start();

  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        setPressed(true);
        if (!reduceMotion) springTo(scaleTo);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setPressed(false);
        springTo(1);
        onPressOut?.(e);
      }}
      style={[typeof style === 'function' ? style({ pressed }) : style, { transform: [{ scale }] }]}
    >
      {typeof children === 'function' ? children({ pressed }) : children}
    </AnimatedPressable>
  );
}

/* -------------------------------- FadeIn ------------------------------- */

/** Fades and rises into place once, on first mount. `enabled={false}` renders it in place. */
export function FadeIn({ delay = 0, duration = DURATION.base, offset = 10, enabled = true, style, children }) {
  const animate = enabled && !reduceMotion;
  const v = useRef(new Animated.Value(animate ? 0 : 1)).current;

  useEffect(() => {
    if (!animate) return undefined;
    const anim = Animated.timing(v, { toValue: 1, duration, delay, easing: EASE_OUT, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
    // only on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!animate) return style ? <Animated.View style={style}>{children}</Animated.View> : children;
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: v,
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [offset, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/* -------------------------------- PopIn -------------------------------- */

/**
 * A new chat bubble: fades in while growing from its own side (right for mine, left for theirs).
 * Lists reuse rows for other messages, so it plays again whenever `animKey` changes while
 * `enabled` is true, and snaps into place otherwise.
 */
export function PopIn({ from = 'left', enabled = true, animKey, style, children }) {
  const v = useRef(new Animated.Value(enabled && !reduceMotion ? 0 : 1)).current;

  // Before the frame is drawn, so a reused row never flashes at full size first
  useLayoutEffect(() => {
    if (!enabled || reduceMotion) {
      v.setValue(1);
      return undefined;
    }
    v.setValue(0);
    const anim = Animated.spring(v, { toValue: 1, ...SPRING_SOFT });
    anim.start();
    return () => {
      anim.stop();
      v.setValue(1);
    };
    // replay only for a different message
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animKey]);

  const shift = from === 'right' ? 18 : -18;
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
          transform: [
            { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [shift, 0] }) },
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
            { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/* ---------------------------- useSheetMotion --------------------------- */

/**
 * Bottom sheets: the dim background fades while the sheet springs up from below, and both
 * reverse on close (the Modal stays mounted until the sheet is out of sight).
 *
 *   const sheet = useSheetMotion(visible);
 *   <Modal visible={sheet.mounted} transparent animationType="none" onShow={sheet.onShow} …>
 *     <Animated.View style={[styles.backdrop, sheet.backdrop]} />
 *     <Animated.View style={[styles.sheet, sheet.sheet]}>…</Animated.View>
 *   </Modal>
 */
export function useSheetMotion(visible, distance = 640) {
  const v = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const open = useCallback(() => {
    // A late onShow / frame callback must not reopen a sheet that was closed in the meantime
    if (!visibleRef.current) return;
    if (reduceMotion) {
      v.setValue(1);
      return;
    }
    Animated.spring(v, { toValue: 1, damping: 22, stiffness: 240, mass: 0.9, useNativeDriver: true }).start();
  }, [v]);

  useEffect(() => {
    if (visible) {
      if (mountedRef.current) {
        open(); // reopened while closing: turn around
      } else {
        setMounted(true);
        // onShow starts it too; this covers devices where onShow doesn't fire
        requestAnimationFrame(() => requestAnimationFrame(open));
      }
      return;
    }
    if (!mountedRef.current) return;
    if (reduceMotion) {
      v.setValue(0);
      setMounted(false);
      return;
    }
    Animated.timing(v, { toValue: 0, duration: 190, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(
      ({ finished }) => {
        if (finished) setMounted(false);
      }
    );
  }, [visible, v, open]);

  return {
    mounted,
    onShow: open,
    backdrop: { opacity: v },
    sheet: { transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] },
  };
}

/* ------------------------------ useAppear ------------------------------ */

/**
 * An Animated.Value that springs to 1 while `visible` and back to 0 when not.
 * Use it for opacity / scale of buttons that come and go (send button, scroll-to-bottom).
 */
export function useAppear(visible, { spring = SPRING_SNAPPY } = {}) {
  const v = useRef(new Animated.Value(visible ? 1 : 0)).current;
  useEffect(() => {
    if (reduceMotion) {
      v.setValue(visible ? 1 : 0);
      return;
    }
    Animated.spring(v, { toValue: visible ? 1 : 0, ...spring }).start();
  }, [visible, v, spring]);
  return v;
}
