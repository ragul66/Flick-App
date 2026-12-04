/**
 * Swipe between the bottom tabs (Chats ⇄ Updates ⇄ Calls ⇄ Meetings ⇄ Settings).
 *
 *   swipe left  → next tab        swipe right → previous tab
 *
 * The page follows the finger a little while dragging, then the tab switches with the tab bar's
 * slide animation. At the first and last tab it only stretches and springs back.
 * Built on React Native's own touch system (no native library, no rebuild). Horizontal strips inside
 * a tab (status thumbnails, call favourites) keep scrolling: a swipe that starts on them stays theirs.
 */

import React, { useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, useWindowDimensions } from 'react-native';
import { prefersReducedMotion, SPRING_SNAPPY } from './motion';

// Only a clearly sideways move counts as a tab swipe, so scrolling a list never switches tabs
const START_DISTANCE = 14;
const SIDEWAYS_RATIO = 2;

/** Is this move a sideways swipe (rather than a scroll or a tap)? */
export const isTabSwipe = (dx, dy) => Math.abs(dx) > START_DISTANCE && Math.abs(dx) > Math.abs(dy) * SIDEWAYS_RATIO;

/**
 * Which tab a finished swipe goes to, or null to stay. A long drag (a fifth of the screen) or a
 * quick flick both count.
 */
export function swipeTargetIndex({ index, count, dx, vx, width }) {
  const far = Math.abs(dx) > width * 0.2;
  const flick = Math.abs(vx) > 0.35 && Math.abs(dx) > 40;
  if (!far && !flick) return null;
  const target = dx < 0 ? index + 1 : index - 1;
  return target >= 0 && target < count ? target : null;
}

export default function SwipeTabs({ navigation, children }) {
  const { width } = useWindowDimensions();
  const drag = useRef(new Animated.Value(0)).current;
  const widthRef = useRef(width);
  widthRef.current = width;

  const responder = useMemo(() => {
    const tabState = () => {
      const state = navigation.getState();
      return { routes: state.routes, index: state.index };
    };
    const settle = () => Animated.spring(drag, { ...SPRING_SNAPPY, toValue: 0 }).start();

    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => isTabSwipe(g.dx, g.dy),
      onPanResponderMove: (_e, g) => {
        if (prefersReducedMotion()) return;
        const { routes, index } = tabState();
        const atEdge = (g.dx > 0 && index === 0) || (g.dx < 0 && index === routes.length - 1);
        drag.setValue(g.dx * (atEdge ? 0.12 : 0.3)); // a hint of the move; stiff at the ends
      },
      onPanResponderRelease: (_e, g) => {
        const { routes, index } = tabState();
        const target = swipeTargetIndex({ index, count: routes.length, dx: g.dx, vx: g.vx, width: widthRef.current });
        if (target != null) {
          navigation.navigate(routes[target].name);
          Animated.timing(drag, { toValue: 0, duration: 180, useNativeDriver: true }).start();
        } else {
          settle();
        }
      },
      onPanResponderTerminate: settle,
      // Let a horizontal strip or a native scroll take over if it wants the touch
      onPanResponderTerminationRequest: () => true,
    });
  }, [navigation, drag]);

  return (
    <Animated.View style={[styles.fill, { transform: [{ translateX: drag }] }]} {...responder.panHandlers}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
