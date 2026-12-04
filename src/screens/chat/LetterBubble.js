/**
 * An "open when" letter in the chat (services/loveContent.js OPEN_WHEN): a sealed envelope; a tap
 * opens it in a sheet. The letter's words are in the message metadata, so the chat list and
 * notifications only say "A letter for you".
 */

import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useTheme } from '../../theme/ThemeProvider';
import { FONTS } from '../../theme/fonts';
import { LoveSheet } from '../../components/LoveBits';

export default function LetterBubble({ item, isMe }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const meta = item.metadata || {};
  const title = meta.title || 'you need it';
  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        style={styles.card}
        accessibilityRole="button"
        accessibilityLabel={`${isMe ? 'Your letter' : 'A letter for you'}: open when ${title}. Tap to read`}
      >
        <Svg width={58} height={42} viewBox="0 0 58 42">
          <Rect x={1} y={1} width={56} height={40} rx={7} fill={theme.surface} stroke={theme.brand} strokeWidth={1.6} />
          <Path d="M2 3 L29 23 L56 3" fill={theme.brandSoft} stroke={theme.brand} strokeWidth={1.6} strokeLinejoin="round" />
          <Path
            d="M29 30s-5.6-3.5-7.2-7c-1.1-2.5.5-5.3 3.2-5.3 1.6 0 2.9.9 4 2.3 1.1-1.4 2.4-2.3 4-2.3 2.7 0 4.3 2.8 3.2 5.3C34.6 26.5 29 30 29 30z"
            fill={theme.brand}
          />
        </Svg>
        <Text style={[styles.kicker, { color: theme.brandStrong }]}>{isMe ? 'Your letter' : 'A letter for you'}</Text>
        <Text style={[styles.title, { color: theme.text }]}>Open when {title}</Text>
        <View style={[styles.btn, { backgroundColor: theme.brand }]}>
          <Text style={[styles.btnText, { color: theme.brandText }]}>{isMe ? 'Read it again' : 'Open 💌'}</Text>
        </View>
      </TouchableOpacity>
      <LoveSheet visible={open} title={`Open when ${title}`} onClose={() => setOpen(false)}>
        <Text style={[styles.body, { color: theme.text }]}>{meta.letter || item.text}</Text>
      </LoveSheet>
    </>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', paddingVertical: 8, paddingHorizontal: 6, minWidth: 200 },
  kicker: { fontFamily: FONTS.heavy, fontSize: 11.5, letterSpacing: 1, marginTop: 8, textTransform: 'uppercase' },
  title: { fontFamily: FONTS.hand, fontSize: 24, textAlign: 'center', marginTop: 2 },
  btn: { marginTop: 10, height: 36, borderRadius: 18, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontFamily: FONTS.heavy, fontSize: 13.5 },
  body: { fontFamily: FONTS.hand, fontSize: 24, lineHeight: 31, marginBottom: 10 },
});
