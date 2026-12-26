/**
 * Moments: our shared scrapbook.
 *   On this day   a photo from our chat sent on this date in an earlier year (else our latest one)
 *   Our story     milestones we add together (kept on the server, so both phones show the same)
 *   Photos        everything we've shared in our chat, newest first: small previews, loaded as they
 *                 come near the screen; a photo opens in full
 * Opens from Us. Status updates open from the header.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Modal, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';

import { usePreferences, useThemedStyles } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { RADIUS, SIZE, SPACE, TYPE } from '../theme/theme';
import { tabBarClearance } from '../components/tabBarLayout';
import { FadeIn, PressScale } from '../components/motion';
import { DateField, LoveSheet } from '../components/LoveBits';
import CustomIcon from '../components/CustomIcon';
import Teddy from '../components/Teddy';
import HeaderBack from '../components/HeaderBack';
import PhotoTile from '../components/PhotoTile';
import { couple as coupleStore, formatDay, pairedDay, partnerChat, partnerFirstName, useCouple } from '../services/couple';
import { localStorageService } from '../services/localStorage';
import { fillChatHistorySometimes } from '../services/historyFill';
import { photoSources } from '../services/mediaUrl';
import { resolveImageUrl } from './chat/chatHelpers';
import { makeStyles as makeUsStyles } from './UsScreen';

const FEW_PHOTOS = 9; // shown until "See all"
const NO_PHOTOS = [];
// The next previews are fetched ahead (about 30 KB each, once: the phone keeps them)
const AHEAD_PHOTOS = 45;
const AHEAD_AFTER_MS = 1500;
const AHEAD_AT_ONCE = 3;
const STORY_TONES = ['brandStrong', 'warning', 'info', 'success', 'accentRose'];

const parseMeta = (meta) => {
  if (!meta) return null;
  if (typeof meta === 'object') return meta;
  try {
    return JSON.parse(meta);
  } catch (_) {
    return null;
  }
};

/** Photos in our chat, newest first: [{ id, uri, ts, caption, mine }] */
function photosOf(list) {
  const out = [];
  for (const m of list || []) {
    const meta = parseMeta(m.metadata);
    if (!meta || m.is_deleted || m.deleted || meta.is_flash || meta.view_once) continue;
    const isImage = meta.type === 'image' || (meta.media_url && !meta.type && !String(meta.media_url).includes('/audio/'));
    if (!isImage) continue;
    const uri = resolveImageUrl(meta.media_url || meta.uri);
    if (!uri) continue;
    out.push({ id: String(m.id), uri, ts: m.ts || 0, caption: meta.caption || '', mine: m.sender === 'me' });
  }
  return out.sort((a, b) => b.ts - a.ts);
}

export default function MomentsScreen({ navigation }) {
  const { theme } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  const us = useThemedStyles(makeUsStyles);
  const insets = useSafeAreaInsets();
  const { couple } = useCouple();
  const paired = couple.status === 'paired';
  const [photos, setPhotos] = useState([]);
  const [showAll, setShowAll] = useState(false);
  const [viewer, setViewer] = useState(null);
  const [editing, setEditing] = useState(null); // milestone being added / edited

  const partnerId = couple.partner?.id;
  // Every photo saved from our chat (not only the newest messages). The chat's whole history is
  // fetched from the server now and then, so photos from far back are here without scrolling the
  // chat to them, and stay.
  useFocusEffect(
    useCallback(() => {
      if (!partnerId) return undefined;
      let alive = true;
      const load = () =>
        localStorageService
          .getMediaMessagesLocal(partnerId)
          .then((list) => alive && setPhotos(photosOf(list)))
          .catch(() => {});
      load();
      fillChatHistorySometimes(partnerId).then((res) => res?.added && load());
      return () => {
        alive = false;
      };
    }, [partnerId])
  );

  // While the first photos are looked at, the next ones get ready, so "See all" isn't a page of
  // empty squares on a slow connection. A few at a time, after the ones on screen; leaving stops it.
  useEffect(() => {
    const next = photos
      .slice(FEW_PHOTOS, FEW_PHOTOS + AHEAD_PHOTOS)
      .map((p) => photoSources(p.uri, { thumb: true })[0])
      .filter((uri) => /^https?:/.test(uri));
    if (!next.length) return undefined;
    let stopped = false;
    const work = async () => {
      while (!stopped && next.length) await Image.prefetch(next.shift()).catch(() => {});
    };
    const t = setTimeout(() => {
      for (let i = 0; i < AHEAD_AT_ONCE; i++) work();
    }, AHEAD_AFTER_MS);
    return () => {
      stopped = true;
      clearTimeout(t);
    };
  }, [photos]);

  const memory = useMemo(() => {
    const now = new Date();
    const sameDay = photos.find((p) => {
      const d = new Date(p.ts);
      return d.getMonth() === now.getMonth() && d.getDate() === now.getDate() && d.getFullYear() < now.getFullYear();
    });
    if (sameDay) {
      const years = now.getFullYear() - new Date(sameDay.ts).getFullYear();
      return { ...sameDay, label: `On this day · ${years} ${years === 1 ? 'year' : 'years'} ago` };
    }
    return photos[0] ? { ...photos[0], label: 'Our latest photo' } : null;
  }, [photos]);

  const pairedOn = pairedDay(couple);
  const story = useMemo(() => {
    const items = (couple.milestones || []).map((m) => ({ ...m, editable: true }));
    if (couple.anniversary) items.push({ id: '_first', title: 'Our first day', date: couple.anniversary });
    if (pairedOn) items.push({ id: '_paired', title: 'Paired on Flick', date: pairedOn });
    return items.sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999')));
  }, [couple.milestones, couple.anniversary, pairedOn]);

  const shown = useMemo(() => {
    if (!paired) return NO_PHOTOS;
    return showAll ? photos : photos.slice(0, FEW_PHOTOS);
  }, [paired, showAll, photos]);

  const renderPhoto = useCallback(
    ({ item, index }) => (
      <Pressable style={[styles.gridCell, index % 3 !== 2 && styles.gridGap]} onPress={() => setViewer(item)} accessibilityRole="imagebutton" accessibilityLabel={item.caption || 'Photo'}>
        <PhotoTile uri={item.uri} style={styles.gridImg} thumb />
      </Pressable>
    ),
    [styles]
  );

  return (
    <SafeAreaView style={us.container} edges={['top']}>
      <StatusBar backgroundColor={theme.canvas} barStyle={theme.statusBar} />
      <FlatList
        data={shown}
        renderItem={renderPhoto}
        keyExtractor={(p) => p.id}
        numColumns={3}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={[us.scroll, { paddingBottom: tabBarClearance(insets) + 24 }]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={FEW_PHOTOS}
        windowSize={5}
        ListHeaderComponent={
          <>
            <View style={us.topBar}>
              <View style={styles.titleRow}>
                <HeaderBack navigation={navigation} color={theme.text} />
                <Text style={styles.title} accessibilityRole="header">
                  Moments
                </Text>
              </View>
              <View style={styles.actions}>
                <PressScale style={us.roundBtn} onPress={() => navigation.navigate('Updates')} accessibilityRole="button" accessibilityLabel="Status updates">
                  <CustomIcon name="status" size={20} color={theme.text} />
                </PressScale>
                {paired && (
                  <PressScale
                    style={styles.addBtn}
                    onPress={() => setEditing({ id: null, title: '', date: null, note: '' })}
                    accessibilityRole="button"
                    accessibilityLabel="Add a moment to our story"
                  >
                    <Text style={styles.addBtnText}>+ Add</Text>
                  </PressScale>
                )}
              </View>
            </View>

            {!paired ? (
              <View style={[us.card, us.cardRaised, { alignItems: 'center' }]}>
                <Teddy id="love_only_you" size={132} play />
                <Text style={styles.emptyTitle}>Your story starts here</Text>
                <Text style={[us.hint, { textAlign: 'center' }]}>Pair with your person on the Us tab. Your photos and milestones will gather here.</Text>
                <PressScale style={[us.primaryBtn, { alignSelf: 'stretch' }]} onPress={() => navigation.navigate('MainTabs', { screen: 'Us' })} accessibilityRole="button">
                  <Text style={us.primaryBtnText}>Go to Us</Text>
                </PressScale>
              </View>
            ) : (
              <>
                {/* ---- on this day ---- */}
                <FadeIn>
                  <View style={[us.card, us.cardRaised, styles.memoryCard]}>
                    {memory ? (
                      <Pressable onPress={() => setViewer(memory)} accessibilityRole="imagebutton" accessibilityLabel={memory.label}>
                        <PhotoTile uri={memory.uri} style={styles.memoryImg} />
                        <View style={styles.memoryBadge}>
                          <Text style={styles.memoryBadgeText}>{memory.label}</Text>
                        </View>
                      </Pressable>
                    ) : (
                      <View style={[styles.memoryImg, styles.memoryEmpty]}>
                        <Teddy id="love_letter" size={104} play />
                        <Text style={[us.hint, { textAlign: 'center', marginTop: 4 }]}>
                          Share a photo in your chat and it will live here.
                        </Text>
                      </View>
                    )}
                    <View style={styles.memoryFoot}>
                      <Text style={styles.memoryCaption} numberOfLines={1}>
                        {memory?.caption || (memory ? formatDay(new Date(memory.ts).toISOString().slice(0, 10)) : 'Our memories')}
                      </Text>
                      <PressScale
                        style={styles.heartBtn}
                        onPress={() => navigation.navigate('ChatDetail', { chat: partnerChat(couple) })}
                        accessibilityRole="button"
                        accessibilityLabel={`Open chat with ${partnerFirstName(couple)}`}
                      >
                        <Text style={styles.heartBtnText}>♥</Text>
                      </PressScale>
                    </View>
                  </View>
                </FadeIn>

                {/* ---- our story ---- */}
                <Text style={us.sectionTitle}>Our story</Text>
                {story.length === 0 ? (
                  <Text style={us.hint}>Add your first date, first trip or the day you said “I love you”.</Text>
                ) : (
                  <View style={styles.timeline}>
                    {story.map((m, i) => (
                      <Pressable
                        key={m.id}
                        style={({ pressed }) => [styles.storyItem, pressed && styles.storyPressed]}
                        onPress={m.editable ? () => setEditing(m) : undefined}
                        disabled={!m.editable}
                        accessibilityRole={m.editable ? 'button' : 'text'}
                        accessibilityLabel={`${m.title}${m.date ? `, ${formatDay(m.date)}` : ''}`}
                      >
                        <View style={styles.rail}>
                          <View style={[styles.dot, { backgroundColor: theme[STORY_TONES[i % STORY_TONES.length]] }]} />
                          {i < story.length - 1 && <View style={styles.line} />}
                        </View>
                        <View style={styles.storyText}>
                          <Text style={styles.storyTitle}>{m.title}</Text>
                          <Text style={us.statusSub}>{[m.date ? formatDay(m.date) : null, m.note].filter(Boolean).join(' · ')}</Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                )}

                {/* ---- photos ---- */}
                <View style={styles.photosHead}>
                  <Text style={[us.sectionTitle, { marginTop: 0, marginBottom: 0 }]}>Shared photos</Text>
                  {photos.length > FEW_PHOTOS && (
                    <Pressable onPress={() => setShowAll((v) => !v)} hitSlop={10} accessibilityRole="button">
                      <Text style={styles.seeAll}>{showAll ? 'Show less' : `See all ${photos.length}`}</Text>
                    </Pressable>
                  )}
                </View>
                {photos.length === 0 && <Text style={us.hint}>Photos you send each other show up here.</Text>}
              </>
            )}
          </>
        }
      />

      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)} statusBarTranslucent>
        <Pressable style={styles.viewer} onPress={() => setViewer(null)} accessibilityLabel="Close photo">
          {viewer && <PhotoTile uri={viewer.uri} style={styles.viewerImg} resizeMode="contain" iconColor="#FFFFFF" />}
          {!!viewer?.caption && <Text style={styles.viewerCaption}>{viewer.caption}</Text>}
        </Pressable>
      </Modal>

      <MilestoneSheet milestone={editing} couple={couple} onClose={() => setEditing(null)} />
    </SafeAreaView>
  );
}

function MilestoneSheet({ milestone, couple, onClose }) {
  const { theme } = usePreferences();
  const us = useThemedStyles(makeUsStyles);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const editing = !!milestone?.id;

  React.useEffect(() => {
    if (milestone) {
      setTitle(milestone.title || '');
      setDate(milestone.date || null);
      setNote(milestone.note || '');
      setError('');
    }
  }, [milestone]);

  const save = async (remove = false) => {
    const list = (couple.milestones || []).filter((m) => m.id !== milestone.id);
    if (!remove) list.push({ id: milestone.id || `m${Date.now().toString(36)}`, title: title.trim(), date, note: note.trim() || null });
    const res = await coupleStore.update({ milestones: list });
    if (res.error) setError(res.error);
    else onClose();
  };

  return (
    <LoveSheet visible={!!milestone} title={editing ? 'Edit moment' : 'Add to our story'} onClose={onClose}>
      <Text style={[us.label, { marginTop: 0 }]}>What happened?</Text>
      <TextInput
        value={title}
        onChangeText={setTitle}
        placeholder="First date, first trip…"
        placeholderTextColor={theme.placeholder}
        maxLength={80}
        style={us.input}
        accessibilityLabel="What happened"
      />
      <Text style={us.label}>When?</Text>
      <DateField value={date} onChange={setDate} style={us.input} accessibilityLabel="When" />
      <Text style={us.label}>A little note (optional)</Text>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Marina beach, cold coffee…"
        placeholderTextColor={theme.placeholder}
        maxLength={120}
        style={us.input}
        accessibilityLabel="Note"
      />
      {!!error && <Text style={us.errorText}>{error}</Text>}
      <PressScale style={[us.bigBtn, !title.trim() && us.btnDisabled]} disabled={!title.trim()} onPress={() => save(false)} accessibilityRole="button">
        <Text style={us.bigBtnText}>Save</Text>
      </PressScale>
      {editing && (
        <Pressable onPress={() => save(true)} style={{ alignSelf: 'center', padding: 14 }} accessibilityRole="button">
          <Text style={[us.errorText, { marginTop: 0 }]}>Remove from our story</Text>
        </Pressable>
      )}
    </LoveSheet>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    title: { ...TYPE.largeTitle, color: t.text },
    titleRow: { flexDirection: 'row', alignItems: 'center' },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    addBtn: { height: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: t.brand, justifyContent: 'center' },
    addBtnText: { fontFamily: FONTS.heavy, fontSize: 15, color: t.brandText },

    memoryCard: { padding: 12 },
    memoryImg: { width: '100%', height: 190, borderRadius: 16, backgroundColor: t.brandPale },
    memoryEmpty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
    memoryBadge: {
      position: 'absolute',
      left: 10,
      top: 10,
      minHeight: 28,
      paddingHorizontal: 12,
      borderRadius: 14,
      backgroundColor: t.surface,
      justifyContent: 'center',
    },
    memoryBadgeText: { ...TYPE.caption, color: t.brandStrong },
    memoryFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, paddingTop: 10 },
    memoryCaption: { fontFamily: FONTS.hand, fontSize: 24, color: t.text, flex: 1, marginRight: 10 },
    heartBtn: { width: SIZE.hit, height: SIZE.hit, borderRadius: RADIUS.pill, backgroundColor: t.brandSoft, alignItems: 'center', justifyContent: 'center' },
    heartBtnText: { fontSize: 18, fontFamily: FONTS.regular, color: t.brand },

    emptyTitle: { ...t.type.headline, color: t.text, marginTop: SPACE.sm },

    timeline: { marginTop: 2 },
    storyItem: { flexDirection: 'row', minHeight: 56 },
    storyPressed: { backgroundColor: t.surfaceAlt, borderRadius: RADIUS.md },
    rail: { width: 22, alignItems: 'center' },
    dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 4, borderColor: t.brandSoft },
    line: { flex: 1, width: 2, backgroundColor: t.border, marginVertical: 2 },
    storyText: { flex: 1, marginLeft: 14, paddingBottom: 14 },
    storyTitle: { ...t.type.callout, color: t.text },

    photosHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 22, marginBottom: 10 },
    seeAll: { ...TYPE.subhead, fontFamily: FONTS.bold, color: t.brandStrong },
    gridRow: { marginBottom: 8 },
    gridCell: { width: '32%', aspectRatio: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: t.surfaceAlt },
    gridGap: { marginRight: '2%' },
    gridImg: { width: '100%', height: '100%' },

    viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
    viewerImg: { width: '100%', height: '80%' },
    viewerCaption: { fontFamily: FONTS.hand, fontSize: 24, color: '#FFFFFF', marginTop: 12, paddingHorizontal: 24, textAlign: 'center' },
  });
