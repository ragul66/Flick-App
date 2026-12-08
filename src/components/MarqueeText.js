/**
 * One line of text that, when it doesn't fit, glides left once to show the rest and comes back
 * round to its start, then settles (like "last seen today at 1:15 PM" under a name in WhatsApp).
 * It plays again whenever the text changes. Text that fits never moves. With the phone's
 * "Reduce motion" setting on it never moves either: the end is cut with "…".
 *
 *   <MarqueeText text="last seen today at 1:15 PM" style={styles.headerStatus} />
 */

import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';

import { SPACE } from '../theme/theme';
import { prefersReducedMotion } from './motion';

const START_DELAY = 1200; // ms on screen before it moves, so the start is read first
const SPEED = 40; // dp per second: slow enough to read while it moves
const GAP = SPACE.xxl; // between the end of the text and the copy that follows it round

export default function MarqueeText({ text, style }) {
  const [boxW, setBoxW] = useState(0);
  const [textW, setTextW] = useState(0);
  const [moving, setMoving] = useState(false);
  const x = useRef(new Animated.Value(0)).current;

  const overflows = boxW > 0 && textW > boxW + 0.5;

  // New text (or it starts / stops fitting): show its start, then move once if it's cut off
  useEffect(() => {
    setMoving(false);
    if (!overflows || prefersReducedMotion()) return undefined;
    const timer = setTimeout(() => setMoving(true), START_DELAY);
    return () => clearTimeout(timer);
  }, [text, overflows, textW]);

  // Runs once the moving row is on screen: one full lap, ending where it started
  useEffect(() => {
    if (!moving) return undefined;
    const distance = textW + GAP;
    x.setValue(0);
    const anim = Animated.timing(x, {
      toValue: -distance,
      duration: Math.round((distance / SPEED) * 1000),
      easing: Easing.linear,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setMoving(false);
    });
    return () => anim.stop();
  }, [moving, textW, x]);

  return (
    <View style={styles.box} onLayout={(e) => setBoxW(e.nativeEvent.layout.width)}>
      {/* Measures the whole line: a horizontal scroll view never squeezes its content */}
      <View
        style={styles.measure}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false}>
          <Text style={style} onLayout={(e) => setTextW(e.nativeEvent.layout.width)}>
            {text}
          </Text>
        </ScrollView>
      </View>

      {moving ? (
        // The text and a copy right behind it: when the copy reaches the start, the lap is over
        <Animated.View style={[styles.row, { width: Math.ceil(textW) * 2 + GAP + 2, transform: [{ translateX: x }] }]}>
          <Text style={style} numberOfLines={1}>
            {text}
          </Text>
          <Text
            style={[style, styles.copy]}
            numberOfLines={1}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {text}
          </Text>
        </Animated.View>
      ) : (
        <Text style={style} numberOfLines={1}>
          {text}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden' },
  measure: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 },
  row: { flexDirection: 'row' },
  copy: { marginLeft: GAP },
});
