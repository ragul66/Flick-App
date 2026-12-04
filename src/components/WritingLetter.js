/**
 * "✉ writing you a letter…" in a 1:1 chat header while the other person types (with love-letter
 * style on): a small envelope that bobs and tilts as if a letter is being written.
 */

import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import LetterTick from './LetterTick';
import { prefersReducedMotion } from './motion';

export const WRITING_LETTER_TEXT = 'writing you a letter…';

export default function WritingLetter({ color, textStyle, bg }) {
  const t = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (prefersReducedMotion()) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [t]);

  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [1, -2] });
  const rotate = t.interpolate({ inputRange: [0, 1], outputRange: ['-8deg', '8deg'] });

  return (
    <View style={styles.row} accessibilityLabel={WRITING_LETTER_TEXT}>
      <Animated.View style={[styles.icon, { transform: [{ translateY }, { rotate }] }]}>
        <LetterTick status="sent" color={color} bg={bg} size={15} />
      </Animated.View>
      <Text style={textStyle} numberOfLines={1}>
        {WRITING_LETTER_TEXT}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  icon: { marginRight: 5 },
});
