/**
 * "Liquid glass" building blocks: motion and light that make surfaces feel like soft, curved glass
 * and buttons feel like liquid. Colours come from the theme; these only add movement and sheen.
 *
 *   <LiquidBlob size={260} color="#FFC933" style={{ top: -80, left: -60 }} />   slowly morphing blob
 *   <GlassSheen radius={18} />          highlight on the top edge of a surface (curved-glass look)
 *   <Shine play loop />                 a band of light that sweeps across (buttons, cards)
 *   <LiquidButton title="Send" … />     squashes under the finger, wobbles back, melts into a
 *                                       round spinner while loading
 *
 * Built only on React Native's Animated (native driver where possible) and react-native-svg, both
 * already in the app: no rebuild needed. Loops stop when "Reduce motion" is on.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { prefersReducedMotion } from './motion';
import { FONTS } from '../theme/fonts';

/* ------------------------------ LiquidBlob ----------------------------- */

/**
 * A soft blob with uneven corners that slowly turns, breathes and drifts, so its outline seems to
 * flow. Purely decorative: put it behind content with absolute positioning.
 */
/**
 * @param {{ size?: number, color?: string, opacity?: number, duration?: number, drift?: number,
 *           delay?: number, style?: any }} props
 */
export function LiquidBlob({ size = 240, color = '#FFFFFF', opacity = 0.5, duration = 14000, drift = 14, delay = 0, style }) {
  const spin = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (prefersReducedMotion()) return undefined;
    const turn = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true })
    );
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: duration / 4, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: duration / 4, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    const run = Animated.sequence([Animated.delay(delay), Animated.parallel([turn, pulse])]);
    run.start();
    return () => run.stop();
  }, [spin, breathe, duration, delay]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          width: size,
          height: size,
          backgroundColor: color,
          opacity,
          // Uneven corners: as it turns, the outline looks like it's changing shape
          borderTopLeftRadius: size * 0.62,
          borderTopRightRadius: size * 0.42,
          borderBottomRightRadius: size * 0.58,
          borderBottomLeftRadius: size * 0.38,
        },
        style,
        {
          transform: [
            { translateX: breathe.interpolate({ inputRange: [0, 1], outputRange: [0, drift] }) },
            { translateY: breathe.interpolate({ inputRange: [0, 1], outputRange: [0, -drift * 0.7] }) },
            { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
            { scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) },
          ],
        },
      ]}
    />
  );
}

/* ------------------------------ GlassSheen ----------------------------- */

/**
 * Light falling on curved glass: a bright top edge fading down, and a thin rim that is lit at the
 * top and dark at the bottom. Fill the surface with it (absolute; ignores touches).
 */
/** @param {{ radius?: number, strength?: number, rim?: boolean, style?: any }} props */
export function GlassSheen({ radius = 16, strength = 0.5, rim = true, style }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="glassSheen" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={strength} />
            <Stop offset="0.42" stopColor="#FFFFFF" stopOpacity={strength * 0.1} />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#glassSheen)" />
      </Svg>
      {rim && (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: radius,
              borderWidth: 1,
              borderTopColor: 'rgba(255,255,255,0.65)',
              borderLeftColor: 'rgba(255,255,255,0.3)',
              borderRightColor: 'rgba(255,255,255,0.3)',
              borderBottomColor: 'rgba(0,0,0,0.06)',
            },
          ]}
        />
      )}
    </View>
  );
}

/* --------------------------------- Shine -------------------------------- */

/**
 * A slanted band of light that sweeps across its parent (which should clip: overflow hidden).
 * `play` sweeps once whenever it turns true; `loop` keeps sweeping every few seconds.
 */
export function Shine({ play = false, loop = false, every = 3200, opacity = 0.55 }) {
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!width || prefersReducedMotion() || (!play && !loop)) return undefined;
    x.setValue(0);
    const sweep = Animated.timing(x, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    const anim = loop
      ? Animated.loop(Animated.sequence([Animated.delay(every - 900), sweep, Animated.timing(x, { toValue: 0, duration: 0, useNativeDriver: true })]))
      : sweep;
    anim.start();
    return () => anim.stop();
  }, [play, loop, width, every, x]);

  const band = 70;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && (
        <Animated.View
          style={{
            position: 'absolute',
            top: -20,
            bottom: -20,
            width: band,
            opacity,
            transform: [
              { translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-band * 1.5, width + band * 0.5] }) },
              { rotate: '18deg' },
            ],
          }}
        >
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id="shineBand" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
                <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0.9} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#shineBand)" />
          </Svg>
        </Animated.View>
      )}
    </View>
  );
}

/* ------------------------------ LiquidButton ----------------------------- */

const SQUASH = { damping: 12, stiffness: 420, mass: 0.6, useNativeDriver: true };
const WOBBLE = { damping: 6, stiffness: 260, mass: 0.7, useNativeDriver: true };

/**
 * The main call-to-action. Pressing squashes it like a drop of liquid, releasing makes it wobble
 * back; when it becomes available it pops and a light sweeps over it; while `loading` it melts
 * into a round spinner and flows back out afterwards.
 */
export function LiquidButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  color,
  textColor,
  height = 56,
  radius = 18,
  shadowColor = '#000000',
}) {
  const sx = useRef(new Animated.Value(1)).current;
  const sy = useRef(new Animated.Value(1)).current;
  const [fullWidth, setFullWidth] = useState(0);
  const width = useRef(new Animated.Value(0)).current; // layout: JS-driven, on its own view
  const corner = useRef(new Animated.Value(radius)).current;
  const [justEnabled, setJustEnabled] = useState(false);
  const wasDisabled = useRef(disabled);

  // Becoming available: a little pop and a sweep of light
  useEffect(() => {
    if (wasDisabled.current && !disabled && !prefersReducedMotion()) {
      sx.setValue(0.94);
      sy.setValue(0.94);
      Animated.parallel([Animated.spring(sx, { toValue: 1, ...WOBBLE }), Animated.spring(sy, { toValue: 1, ...WOBBLE })]).start();
      setJustEnabled(true);
      const t = setTimeout(() => setJustEnabled(false), 950);
      wasDisabled.current = disabled;
      return () => clearTimeout(t);
    }
    wasDisabled.current = disabled;
    return undefined;
  }, [disabled, sx, sy]);

  // Loading: melt into a circle; done: flow back to full width
  useEffect(() => {
    if (!fullWidth) return;
    const to = loading ? height : fullWidth;
    if (prefersReducedMotion()) {
      width.setValue(to);
      corner.setValue(loading ? height / 2 : radius);
      return;
    }
    Animated.parallel([
      Animated.spring(width, { toValue: to, damping: 16, stiffness: 170, mass: 0.9, useNativeDriver: false }),
      Animated.timing(corner, { toValue: loading ? height / 2 : radius, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
    ]).start();
  }, [loading, fullWidth, height, radius, width, corner]);

  const pressIn = () => {
    if (prefersReducedMotion()) return;
    Animated.parallel([Animated.spring(sx, { toValue: 1.04, ...SQUASH }), Animated.spring(sy, { toValue: 0.9, ...SQUASH })]).start();
  };
  const pressOut = () => {
    Animated.parallel([Animated.spring(sx, { toValue: 1, ...WOBBLE }), Animated.spring(sy, { toValue: 1, ...WOBBLE })]).start();
  };

  const inactive = disabled || loading;
  return (
    // Outer: squash and stretch (native). It spans the row so the shape stays centred.
    <Animated.View
      style={{ alignItems: 'center', transform: [{ scaleX: sx }, { scaleY: sy }] }}
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        if (w && w !== fullWidth) {
          setFullWidth(w);
          if (!loading) width.setValue(w);
        }
      }}
    >
      {/* Inner: width and corners (JS-driven layout), clips the sheen and the shine */}
      <Animated.View
        style={[
          styles.liquidBody,
          {
            width: fullWidth ? width : '100%',
            height,
            borderRadius: corner,
            backgroundColor: color,
            opacity: disabled && !loading ? 0.5 : 1,
            shadowColor,
          },
        ]}
      >
        <Pressable
          onPress={onPress}
          onPressIn={pressIn}
          onPressOut={pressOut}
          disabled={inactive}
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={{ disabled: inactive, busy: loading }}
          style={styles.liquidPress}
        >
          <GlassSheen radius={radius} strength={0.45} />
          <Shine play={justEnabled} />
          {loading ? (
            <ActivityIndicator color={textColor} />
          ) : (
            <Text style={[styles.liquidText, { color: textColor }]} numberOfLines={1}>
              {title}
            </Text>
          )}
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  liquidBody: {
    overflow: 'hidden',
    elevation: 4,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
  },
  liquidPress: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  liquidText: { fontSize: 16.5, fontFamily: FONTS.heavy, letterSpacing: 0.3 },
});
