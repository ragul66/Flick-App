import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

/**
 * The glowing background behind a screen's header: the header colour with a soft diagonal sheen
 * and two blurred-looking light spots. The frosted-glass panels on top (search bar, chips, buttons)
 * are see-through, so this glow shows through them, which is what makes them read as glass.
 *
 *   variant="header"  the plain header colour (most screens, both themes): no glow
 *   variant="hero"    the Chats home: glowing blush in light mode, plain plum in dark mode
 *
 * Put it as the first child of the screen's container (it fills it and ignores touches):
 *   <SafeAreaView style={styles.container}><GlassBackdrop />…</SafeAreaView>
 *
 * Drawn with react-native-svg (already in the app), so no new native code is needed.
 */
function GlassBackdrop({ variant = 'header', height = 360, style }) {
  const t = useTheme();
  const bright = variant === 'hero' && !t.dark; // the blush home header
  const bg = variant === 'hero' ? t.hero : t.header;
  const glowA = variant === 'hero' ? t.heroGlowA : t.headerGlowA;
  const glowB = variant === 'hero' ? t.heroGlowB : t.headerGlowB;
  // Other headers are a plain solid colour: the glow is only for the blush Chats header
  if (!bright) return <View style={[styles.wrap, { height, backgroundColor: bg }, style]} pointerEvents="none" />;
  return (
    <View style={[styles.wrap, { height, backgroundColor: bg }, style]} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="sheen" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={bright ? 0.22 : 0.05} />
            <Stop offset="0.55" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="1" stopColor={bright ? glowB : '#000000'} stopOpacity={bright ? 0.14 : 0.25} />
          </LinearGradient>
          <RadialGradient id="spotA" cx="0.1" cy="0.05" rx="0.65" ry="0.55">
            <Stop offset="0" stopColor={glowA} stopOpacity={bright ? 0.75 : 0.26} />
            <Stop offset="1" stopColor={glowA} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="spotB" cx="0.95" cy="0.5" rx="0.55" ry="0.45">
            <Stop offset="0" stopColor={glowB} stopOpacity={bright ? 0.45 : 0.14} />
            <Stop offset="1" stopColor={glowB} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#sheen)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#spotA)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#spotB)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0 },
});

export default React.memo(GlassBackdrop);
