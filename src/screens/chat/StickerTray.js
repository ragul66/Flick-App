// Chat screen: the sticker tray. Tabs for Recent, my own stickers and each built-in category (the
// teddies first, then the same tags as emojis); tap a sticker to send it. "Mine" has an Add tile (pick a picture, a GIF or a short video) and
// long-press removes one.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';

import CustomIcon from '../../components/CustomIcon';
import StickerArt from '../../components/StickerArt';
import { PressScale } from '../../components/motion';
import { useTheme } from '../../theme/ThemeProvider';
import { appAlert } from '../../services/dialog';
import { STICKER_CATEGORIES, stickersIn, teddiesIn } from '../../data/stickers';
import {
  MAX_STICKER_VIDEO_SECONDS,
  STICKER_MAX_PX,
  addStickerFromAsset,
  addStickerFromVideo,
  isVideoAsset,
  removeMySticker,
  useStickers,
} from '../../services/stickers';
import { Sheet } from './ChatControls';
import { FONTS } from '../../theme/fonts';
import { SECTION_LABEL } from '../../theme/theme';

const COLUMNS = 4;
// The sheet has 20 px padding on each side
const GRID = Math.min(Dimensions.get('window').width, 520) - 40;
const TILE = Math.floor(GRID / COLUMNS);
const ART = TILE - 14;
// Teddies are drawings with small details: three in a row, so they can be bigger
const TEDDY_TILE = Math.floor(GRID / 3);
const TEDDY_ART = TEDDY_TILE - 14;

let lastTab = null; // the tab I used last, kept while the app runs
const FIRST_TAB = STICKER_CATEGORIES[0].key; // Reactions

export default function StickerTray({ visible, onClose, onSend }) {
  const theme = useTheme();
  const { mine, recent } = useStickers();
  const [tab, setTab] = useState(lastTab || FIRST_TAB);
  const [adding, setAdding] = useState(null); // null, 'picture' or 'video' (the server makes it a GIF)

  // Opening the tray: where I left it, else Recent when there is something in it
  useEffect(() => {
    if (visible) setTab(lastTab || (recent.length ? 'recent' : FIRST_TAB));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const chooseTab = (key) => {
    lastTab = key;
    setTab(key);
  };

  const tabs = [
    ...(recent.length ? [{ key: 'recent', label: 'Recent', icon: '🕘' }] : []),
    { key: 'mine', label: 'Mine', icon: '⭐' },
    ...STICKER_CATEGORIES,
  ];
  const current = tab === 'recent' && !recent.length ? FIRST_TAB : tab;
  const teddies = current === 'recent' || current === 'mine' ? [] : teddiesIn(current);
  const list = current === 'recent' ? recent : current === 'mine' ? mine : stickersIn(current);
  const gridRef = useRef(null);
  // Another tab starts at its first teddies, not where the last one was scrolled to
  useEffect(() => {
    gridRef.current?.scrollTo?.({ y: 0, animated: false });
  }, [current]);

  const handleAdd = () => {
    if (adding) return;
    // The system photo picker: no storage permission needed. Stickers are small: pictures bigger than
    // STICKER_MAX_PX are shrunk to it. Quality 1 leaves smaller ones exactly as they are: with any lower
    // quality, Android re-saves every picture as a still JPEG, and a moving GIF or WebP stops moving.
    // Videos come as they are (no base64 copy): the server makes them into moving stickers.
    launchImageLibrary(
      { mediaType: 'mixed', selectionLimit: 1, maxWidth: STICKER_MAX_PX, maxHeight: STICKER_MAX_PX, quality: 1, includeBase64: true },
      async (res) => {
        const asset = res?.assets?.[0];
        if (res?.didCancel || !asset) return;
        const video = isVideoAsset(asset);
        setAdding(video ? 'video' : 'picture');
        const result = video ? await addStickerFromVideo(asset) : await addStickerFromAsset(asset);
        setAdding(null);
        if (!result.ok) appAlert('Couldn’t add sticker', result.error, [{ text: 'OK' }]);
      }
    );
  };

  const confirmRemove = (sticker) => {
    appAlert('Remove this sticker?', 'It’s removed from your stickers. Chats you already sent it in keep it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeMySticker(sticker.id) },
    ]);
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text style={[styles.title, { color: theme.text }]}>Stickers</Text>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabs} contentContainerStyle={styles.tabsInner}>
        {tabs.map((t) => {
          const on = t.key === current;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => chooseTab(t.key)}
              style={[styles.tab, { backgroundColor: on ? theme.brandSoft : theme.surfaceAlt }, on && { borderColor: theme.brand }]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${t.label} stickers`}
            >
              <Text style={styles.tabIcon}>{t.icon}</Text>
              <Text style={[styles.tabLabel, { color: on ? theme.brandStrong : theme.textSecondary }]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView ref={gridRef} style={styles.gridScroll} contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
        {teddies.length > 0 && (
          <>
            <Text style={[styles.section, { color: theme.muted }]} accessibilityRole="header">Teddies</Text>
            {teddies.map((s) => (
              <PressScale
                key={s.id}
                style={styles.teddyTile}
                scaleTo={0.9}
                onPress={() => onSend(s)}
                accessibilityRole="button"
                accessibilityLabel={`Send teddy sticker: ${s.caption}`}
              >
                <StickerArt sticker={s} size={TEDDY_ART} />
              </PressScale>
            ))}
            <Text style={[styles.section, { color: theme.muted }]} accessibilityRole="header">Emojis</Text>
          </>
        )}
        {current === 'mine' && (
          <TouchableOpacity
            style={styles.tile}
            onPress={handleAdd}
            disabled={!!adding}
            accessibilityRole="button"
            accessibilityLabel="Add a sticker from your photos or videos"
          >
            <View style={[styles.addTile, { borderColor: theme.border, backgroundColor: theme.surfaceAlt }]}>
              {adding ? (
                <ActivityIndicator color={theme.brand} />
              ) : (
                <>
                  <CustomIcon name="plus" size={26} color={theme.brandStrong} />
                  <Text style={[styles.addLabel, { color: theme.textSecondary }]}>Add</Text>
                </>
              )}
            </View>
          </TouchableOpacity>
        )}
        {list.map((s) => (
          <PressScale
            key={s.id + (s.url || '')}
            style={styles.tile}
            scaleTo={0.86}
            onPress={() => onSend(s)}
            onLongPress={current === 'mine' ? () => confirmRemove(s) : undefined}
            accessibilityRole="button"
            accessibilityLabel={s.caption ? `Send sticker: ${s.caption}` : 'Send sticker'}
          >
            <StickerArt sticker={s} size={ART} placeholderColor={theme.placeholder} />
          </PressScale>
        ))}
      </ScrollView>

      {current === 'mine' && (
        <Text style={[styles.hint, { color: theme.muted }]}>
          {adding === 'video'
            ? 'Making your moving sticker… this takes a few seconds.'
            : mine.length
            ? 'Long-press one of yours to remove it.'
            : `Add a photo, a GIF or a short video (up to ${MAX_STICKER_VIDEO_SECONDS} s) to make your own sticker. GIFs and videos move! A PNG with a see-through background looks best.`}
        </Text>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 19, fontFamily: FONTS.heavy, marginBottom: 12 },
  tabs: { flexGrow: 0, marginHorizontal: -20, marginBottom: 8 },
  tabsInner: { paddingHorizontal: 20 },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    marginRight: 8,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  tabIcon: { fontSize: 16, fontFamily: FONTS.regular, marginRight: 6 },
  tabLabel: { fontSize: 13.5, fontFamily: FONTS.heavy },
  gridScroll: { maxHeight: 360, marginHorizontal: -4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 6 },
  tile: { width: TILE, height: TILE + 6, alignItems: 'center', justifyContent: 'center' },
  teddyTile: { width: TEDDY_TILE, height: TEDDY_TILE + 8, alignItems: 'center', justifyContent: 'center' },
  section: { ...SECTION_LABEL, width: '100%', paddingHorizontal: 6, paddingTop: 6, paddingBottom: 4 },
  addTile: {
    width: ART,
    height: ART,
    borderRadius: 18,
    borderWidth: 2,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addLabel: { fontSize: 12, fontFamily: FONTS.heavy, marginTop: 4 },
  hint: { fontSize: 12.5, fontFamily: FONTS.regular, lineHeight: 17, marginTop: 8, textAlign: 'center' },
});
