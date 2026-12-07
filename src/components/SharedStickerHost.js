/**
 * "Add as sticker?": shown over any screen when pictures are shared to Flick from another app
 * (services/shareIntent.js). Add them to my stickers, or (one picture) send it to a chat as a
 * sticker, picking the chat like Forward. Mounted in App.tsx while someone is signed in, so a
 * share that arrives before sign-in waits until then.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Sheet } from '../screens/chat/ChatControls';
import { useTheme } from '../theme/ThemeProvider';
import { appAlert } from '../services/dialog';
import { takeSharedImages } from '../services/shareIntent';
import { addStickerFromAsset } from '../services/stickers';
import { stickerMetadata, stickerText } from '../data/stickers';
import { FONTS } from '../theme/fonts';

export default function SharedStickerHost({ onSendToChat }) {
  const theme = useTheme();
  const [images, setImages] = useState([]);
  const [busy, setBusy] = useState(null); // null | 'add' | 'send'
  const [done, setDone] = useState('');

  const check = useCallback(async () => {
    const list = await takeSharedImages();
    if (list.length) {
      setDone('');
      setImages(list);
    }
  }, []);

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (next) => next === 'active' && check());
    return () => sub.remove();
  }, [check]);

  const close = () => {
    if (busy) return;
    setImages([]);
    setDone('');
  };

  // Uploads each picture once and keeps it in my stickers; returns the stickers added
  const addAll = async () => {
    const added = [];
    let error = null;
    for (const img of images) {
      const res = await addStickerFromAsset({ uri: img.uri, type: img.type });
      if (res.ok) added.push(res.sticker || null);
      else error = res.error;
    }
    return { added, error };
  };

  const handleAdd = async () => {
    setBusy('add');
    const { added, error } = await addAll();
    setBusy(null);
    if (!added.length) {
      appAlert('Couldn’t add sticker', error || 'Try again.', [{ text: 'OK' }]);
      return;
    }
    setDone(added.length === 1 ? 'Added to your stickers 🎉' : `Added ${added.length} stickers 🎉`);
    setTimeout(() => {
      setImages([]);
      setDone('');
    }, 1200);
  };

  const handleSend = async () => {
    setBusy('send');
    const { added, error } = await addAll();
    setBusy(null);
    const sticker = added.find(Boolean);
    if (!sticker) {
      appAlert('Couldn’t send sticker', error || 'Try again.', [{ text: 'OK' }]);
      return;
    }
    setImages([]);
    const metadata = stickerMetadata(sticker);
    onSendToChat?.({ text: stickerText(metadata), metadata, forwarded: false });
  };

  const many = images.length > 1;
  return (
    <Sheet visible={images.length > 0} onClose={close}>
      <Text style={[styles.title, { color: theme.text }]}>{many ? `Add ${images.length} stickers?` : 'Add as a sticker?'}</Text>
      <Text style={[styles.sub, { color: theme.muted }]}>Shared to Flick from another app</Text>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.previews}>
        {images.map((img) => (
          <View key={img.uri} style={[styles.preview, { backgroundColor: theme.surfaceAlt }]}>
            <Image source={{ uri: img.uri }} style={styles.previewImg} resizeMode="contain" />
          </View>
        ))}
      </ScrollView>

      {done ? (
        <Text style={[styles.done, { color: theme.success }]}>{done}</Text>
      ) : (
        <>
          <TouchableOpacity
            style={[styles.primary, { backgroundColor: theme.brand }]}
            onPress={handleAdd}
            disabled={!!busy}
            accessibilityRole="button"
          >
            {busy === 'add' ? (
              <ActivityIndicator color={theme.brandText} />
            ) : (
              <Text style={[styles.primaryText, { color: theme.brandText }]}>
                {many ? 'Add all to my stickers' : 'Add to my stickers'}
              </Text>
            )}
          </TouchableOpacity>
          {!many && (
            <TouchableOpacity
              style={[styles.secondary, { borderColor: theme.brand }]}
              onPress={handleSend}
              disabled={!!busy}
              accessibilityRole="button"
            >
              {busy === 'send' ? (
                <ActivityIndicator color={theme.brandStrong} />
              ) : (
                <Text style={[styles.secondaryText, { color: theme.brandStrong }]}>Send as a sticker to a chat</Text>
              )}
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.cancel} onPress={close} disabled={!!busy} accessibilityRole="button">
            <Text style={[styles.cancelText, { color: theme.muted }]}>Cancel</Text>
          </TouchableOpacity>
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 19, fontFamily: FONTS.heavy },
  sub: { fontSize: 13, fontFamily: FONTS.regular, marginTop: 4, marginBottom: 14 },
  previews: { paddingBottom: 16 },
  preview: { width: 120, height: 120, borderRadius: 18, marginRight: 10, alignItems: 'center', justifyContent: 'center' },
  previewImg: { width: 104, height: 104 },
  primary: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 15, fontFamily: FONTS.heavy },
  secondary: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, marginTop: 10 },
  secondaryText: { fontSize: 15, fontFamily: FONTS.heavy },
  cancel: { height: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  cancelText: { fontSize: 15, fontFamily: FONTS.bold },
  done: { fontSize: 16, fontFamily: FONTS.heavy, textAlign: 'center', paddingVertical: 18 },
});
