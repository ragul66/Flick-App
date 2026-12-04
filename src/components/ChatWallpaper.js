import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Pattern, Rect, Stop } from 'react-native-svg';

/**
 * Chat background: the chat colour, a soft top-to-bottom wash, and a tiled pattern of small
 * Flick doodles (chat bubbles, hearts, sparkles, ticks…). The tile repeats, so it looks the same
 * on every screen size. Drawn once and never re-rendered while you chat.
 *
 *   <ChatWallpaper bg="#ECE5DD" ink="#7A6A4F" dark={false} />
 *   <ChatWallpaper bg="#FBE4EA" ink="#E11D48" dark={false} pattern="love" />   couple themes: hearts
 */
const TILE = 132;

// A heart in a 24 x 24 box (top centre dip at 12,5.7, point at 12,21.2)
const HEART = 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z';

/** A heart of `size` px with its top-left corner at x, y. The outline stays 1.3 px at any size. */
function Heart({ x, y, size, ink, filled = false }) {
  const k = size / 24;
  return (
    <G transform={`translate(${x} ${y}) scale(${k})`}>
      <Path d={HEART} strokeWidth={1.3 / k} fill={filled ? ink : 'none'} />
    </G>
  );
}

/** Hearts, a love letter, an infinity sign and sparkles: the tile of the couple themes. */
function LoveDoodles({ ink }) {
  return (
    <>
      <Heart x={6} y={6} size={22} ink={ink} />
      <Heart x={58} y={12} size={10} ink={ink} filled />
      <Heart x={96} y={34} size={18} ink={ink} />
      {/* two hearts together */}
      <Heart x={22} y={52} size={16} ink={ink} />
      <Heart x={33} y={59} size={13} ink={ink} />
      {/* love letter */}
      <Path d="M74 84 h26 a3 3 0 0 1 3 3 v15 a3 3 0 0 1 -3 3 h-26 a3 3 0 0 1 -3 -3 v-15 a3 3 0 0 1 3 -3 z" />
      <Path d="M72 86 l15 10 15 -10" />
      <Heart x={83.5} y={95} size={7} ink={ink} filled />
      {/* sparkle */}
      <Path d="M14 100 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5 z" />
      {/* infinity */}
      <Path d="M104 118 c0 -4 6 -4 9 0 c3 4 9 4 9 0 c0 -4 -6 -4 -9 0 c-3 4 -9 4 -9 0 z" />
      <Heart x={60} y={60} size={8} ink={ink} filled />
      <Heart x={114} y={6} size={9} ink={ink} />
      {/* small dots for texture */}
      <Circle cx="48" cy="112" r="1.6" fill={ink} />
      <Circle cx="88" cy="20" r="1.2" fill={ink} />
      <Circle cx="6" cy="78" r="1.2" fill={ink} />
    </>
  );
}

function ChatWallpaper({ bg, ink, dark, pattern = 'doodles' }) {
  const love = pattern === 'love';
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: bg }]} pointerEvents="none">
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="chatWash" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={dark ? 0.04 : 0.32} />
            <Stop offset="1" stopColor={dark ? '#000000' : ink} stopOpacity={dark ? 0.22 : 0.07} />
          </LinearGradient>
          <Pattern id="chatDoodles" width={TILE} height={TILE} patternUnits="userSpaceOnUse">
            <G
              stroke={ink}
              strokeWidth={1.3}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={dark ? (love ? 0.16 : 0.09) : love ? 0.18 : 0.14}
            >
              {love ? (
                <LoveDoodles ink={ink} />
              ) : (
                <>
              {/* chat bubble */}
              <Path d="M10 14 h22 a6 6 0 0 1 6 6 v9 a6 6 0 0 1 -6 6 h-12 l-6 5 v-5 h-4 a6 6 0 0 1 -6 -6 v-9 a6 6 0 0 1 6 -6 z" />
              <Path d="M16 24 h14 M16 29 h9" />
              {/* heart */}
              <Path d="M86 14 c-3 -4 -9 -4 -11 1 c-2 -5 -8 -5 -11 -1 c-4 5 1 11 11 17 c10 -6 15 -12 11 -17 z" />
              {/* sparkle */}
              <Path d="M116 44 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5 z" />
              {/* smiley */}
              <Circle cx="48" cy="62" r="10" />
              <Path d="M43 65 q5 5 10 0" />
              <Circle cx="44.5" cy="59" r="0.9" fill={ink} />
              <Circle cx="51.5" cy="59" r="0.9" fill={ink} />
              {/* double tick */}
              <Path d="M6 92 l5 5 9 -10 M14 97 l2 0 9 -10" />
              {/* music note */}
              <Path d="M80 84 v-16 l12 -3 v15" />
              <Circle cx="77" cy="84" r="3" />
              <Circle cx="89" cy="80" r="3" />
              {/* camera */}
              <Rect x="96" y="96" width="24" height="16" rx="4" />
              <Circle cx="108" cy="104" r="4.5" />
              <Path d="M101 96 l2 -4 h7 l2 4" />
              {/* small dots for texture */}
              <Circle cx="64" cy="112" r="1.6" fill={ink} />
              <Circle cx="30" cy="118" r="1.2" fill={ink} />
              <Circle cx="122" cy="10" r="1.2" fill={ink} />
              {/* coffee cup */}
              <Path d="M40 100 h14 v8 a5 5 0 0 1 -5 5 h-4 a5 5 0 0 1 -5 -5 z M54 102 h3 a3 3 0 0 1 0 6 h-3" />
              {/* star */}
              <Path d="M106 72 l1.8 3.8 4.2 .6 -3 2.9 .7 4.2 -3.7 -2 -3.7 2 .7 -4.2 -3 -2.9 4.2 -.6 z" />
                </>
              )}
            </G>
          </Pattern>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#chatWash)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#chatDoodles)" />
      </Svg>
    </View>
  );
}

// Only redraws when the chat theme changes
export default React.memo(ChatWallpaper);
