/**
 * Draws one sticker: a built-in one (a big emoji or Flick's teddies, with its caption on a tilted,
 * white-edged pill, like a die-cut sticker) or a picture. `sticker` is a message's sticker metadata or
 * a tray entry: built-in { emoji, caption, color, ink, tape, teddy } (looked up from the pack by id
 * when missing), picture { media_url } or { url }. `play`: a teddy moves when it appears (Teddy.js).
 */
import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import CustomIcon from './CustomIcon';
import Teddy from './Teddy';
import { builtInSticker } from '../data/stickers';
import { teddyArt } from '../data/teddyArt';
import { FONTS } from '../theme/fonts';

const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : null);

export default function StickerArt({ sticker, size = 140, tilt = -6, placeholderColor = '#9CA3AF', play = false, playKey }) {
  const [failed, setFailed] = useState(false);
  const url = sticker?.media_url || sticker?.url || null;

  if (url) {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        {failed ? (
          <CustomIcon name="image" size={Math.round(size * 0.3)} color={placeholderColor} />
        ) : (
          <Image
            source={{ uri: url }}
            style={{ width: size, height: size }}
            resizeMode="contain"
            onError={() => setFailed(true)}
            accessibilityIgnoresInvertColors
          />
        )}
      </View>
    );
  }

  // Built-in: what the message carries, else the pack's own (older messages, tray entries)
  const known = builtInSticker(sticker?.sticker_id || sticker?.id) || {};
  const emoji = sticker?.emoji || known.emoji || '✨';
  const caption = sticker?.caption ?? known.caption ?? '';
  // Colours come from the sender's message: plain hex only
  const color = hex(sticker?.color) || known.color || '#E11D48';
  const ink = hex(sticker?.ink) || known.ink || '#FFFFFF';
  const tape = sticker?.tape ?? known.tape;
  // A teddy this version doesn't have yet (sent from a newer one) shows as its emoji
  const teddy = [sticker?.teddy, known.teddy].find(teddyArt);

  return (
    // Room under a teddy, so the corner of its tilted caption stays off the next message
    <View style={{ width: size, minHeight: size, alignItems: 'center', justifyContent: 'center', paddingBottom: teddy ? Math.round(size * 0.05) : 0 }}>
      {teddy ? (
        <Teddy id={teddy} size={Math.round(size * 0.86)} play={play} playKey={playKey} />
      ) : (
        <Text
          style={[styles.emoji, { fontSize: Math.round(size * 0.48), lineHeight: Math.round(size * 0.62) }]}
          allowFontScaling={false}
        >
          {String(emoji).slice(0, 16)}
        </Text>
      )}
      {!!caption && (
        <View
          style={[
            styles.pill,
            {
              backgroundColor: color,
              borderColor: tape ? '#111827' : '#FFFFFF',
              borderWidth: Math.max(2, Math.round(size * 0.022)),
              paddingHorizontal: Math.round(size * 0.07),
              paddingVertical: Math.round(size * 0.025),
              marginTop: -Math.round(size * 0.06),
              maxWidth: size,
              transform: [{ rotate: `${tilt}deg` }],
            },
          ]}
        >
          <Text
            style={[styles.caption, { color: ink, fontSize: Math.max(10, Math.round(size * (teddy ? 0.105 : 0.125))) }]}
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            allowFontScaling={false}
          >
            {String(caption).slice(0, 60)}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  emoji: {
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.22)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 4,
  },
  pill: {
    borderRadius: 999,
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  caption: { fontFamily: FONTS.heavy, textAlign: 'center', letterSpacing: 0.2 },
});
