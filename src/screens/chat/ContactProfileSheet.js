// Chat screen: the contact's profile, opened by tapping their name in a 1:1 chat.
// Photo (tap it to see it full screen and zoom), name, about line, number; Audio / Video / Search; their live stories; and a short
// list (mute, shared media, chat wallpaper); at the bottom, Block / Unblock and Report.

import React, { useEffect, useMemo, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import CustomIcon from '../../components/CustomIcon';
import { getStatusFeedApi } from '../../services/api';
import { avatarTint, useTheme, useThemedStyles } from '../../theme/ThemeProvider';
import { isSameUser, resolveImageUrl } from './chatHelpers';
import { ProfilePhotoViewer } from './MediaViewers';
import { FONTS } from '../../theme/fonts';

const AVATAR = 112;
const MEDIA_COLS = 3;

/** Photo address of a message, or null. Flash and view-once photos stay out (they're meant to disappear). */
const photoOf = (m) => {
  const md = m?.metadata || {};
  if (md.is_flash || md.view_once || md.type === 'document' || md.type === 'audio' || md.type === 'video') return null;
  const isPhoto = md.type === 'image' || String(m?.text || '').startsWith('📷 Photo');
  return isPhoto ? resolveImageUrl(md.media_url || md.uri || md.base64) : null;
};

function PillButton({ icon, label, onPress, dark }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const color = dark ? theme.inkText : theme.text;
  return (
    <TouchableOpacity
      style={[styles.pill, dark ? styles.pillDark : styles.pillLight]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <CustomIcon name={icon} size={18} color={color} />
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function PrefRow({ icon, label, value, onPress, open }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  return (
    <TouchableOpacity style={styles.prefRow} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.prefIcon}>
        <CustomIcon name={icon} size={19} color={theme.text} />
      </View>
      <Text style={styles.prefLabel}>{label}</Text>
      {!!value && <Text style={styles.prefValue}>{value}</Text>}
      <CustomIcon name={open ? 'chevron-down' : 'chevron-right'} size={19} color={theme.muted} />
    </TouchableOpacity>
  );
}

function DangerRow({ icon, label, onPress }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  return (
    <TouchableOpacity style={styles.prefRow} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[styles.prefIcon, styles.dangerIcon]}>
        <CustomIcon name={icon} size={19} color={theme.danger} />
      </View>
      <Text style={[styles.prefLabel, styles.dangerLabel]}>{label}</Text>
    </TouchableOpacity>
  );
}

/**
 *   <ContactProfileSheet visible chat={chat} messages={messages} onClose
 *     onAudio onVideo onSearch onOpenImage onViewStories onWallpaper
 *     muted muteLabel onToggleMute blocked onToggleBlock onReport />
 */
export default function ContactProfileSheet({
  visible,
  chat,
  name,
  avatarColor,
  messages,
  onClose,
  onAudio,
  onVideo,
  onSearch,
  onOpenImage,
  onViewStories,
  onWallpaper,
  muted,
  muteLabel,
  onToggleMute,
  blocked,
  onToggleBlock,
  onReport,
}) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [storyGroup, setStoryGroup] = useState(null);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);

  const contactId = chat?.id || chat?.phone_number || '';
  const phone = chat?.phone_number || '';

  // Their live stories, fetched each time the sheet opens (null = offline: show none)
  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    getStatusFeedApi().then((feed) => {
      if (!alive) return;
      const groups = Array.isArray(feed?.contact_statuses) ? feed.contact_statuses : [];
      const mine = groups.find(
        (g) => isSameUser(g?.contactId, contactId) || (!!phone && isSameUser(g?.phone_number, phone))
      );
      setStoryGroup(mine?.stories?.length ? mine : null);
    });
    return () => {
      alive = false;
    };
  }, [visible, contactId, phone]);

  useEffect(() => {
    if (visible) return;
    setMediaOpen(false);
    setPhotoOpen(false);
  }, [visible]);

  // Newest photos first
  const photos = useMemo(
    () =>
      (messages || [])
        .map((m) => ({ key: String(m.localKey || m.id), uri: photoOf(m) }))
        .filter((p) => p.uri)
        .reverse(),
    [messages]
  );

  const url = resolveImageUrl(chat?.avatar_url || chat?.avatarUrl);
  const tint = avatarTint(avatarColor || theme.brand, theme.dark);
  const initials = chat?.avatar || String(name || '?').slice(0, 2).toUpperCase();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable style={{ height: insets.top + 18 }} onPress={onClose} accessibilityLabel="Close profile" />
        <View style={styles.sheet}>
          <TouchableOpacity style={styles.close} onPress={onClose} hitSlop={10} accessibilityLabel="Close">
            <CustomIcon name="x" size={24} color={theme.text} />
          </TouchableOpacity>

          <ScrollView
            contentContainerStyle={{ paddingBottom: insets.bottom + 28 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Who */}
            <View style={styles.top}>
              <TouchableOpacity
                style={[styles.avatar, { backgroundColor: tint.bg }]}
                onPress={() => setPhotoOpen(true)}
                activeOpacity={0.8}
                accessibilityRole="imagebutton"
                accessibilityLabel={`View ${name}’s photo`}
              >
                {url ? (
                  <Image source={{ uri: url }} style={styles.fill} />
                ) : (
                  <Text style={[styles.avatarText, { color: tint.fg }]}>{initials}</Text>
                )}
              </TouchableOpacity>
              <Text style={styles.name} numberOfLines={2}>
                {name}
              </Text>
              {!!chat?.quote && (
                <Text style={styles.quote} numberOfLines={3}>
                  {chat.quote}
                </Text>
              )}
              {!!phone && (
                <View style={styles.metaRow}>
                  <CustomIcon name="phone" size={15} color={theme.textSecondary} />
                  <Text style={styles.metaText}>{phone}</Text>
                </View>
              )}

              <View style={styles.pills}>
                <PillButton dark icon="phone" label="Audio" onPress={onAudio} />
                <PillButton dark icon="video" label="Video" onPress={onVideo} />
                <PillButton icon="search" label="Search" onPress={onSearch} />
              </View>
            </View>

            <View style={styles.divider} />

            {/* Their stories */}
            {!!storyGroup && (
              <>
                <View style={styles.sectionHead}>
                  <Text style={styles.sectionTitle}>Story</Text>
                  <TouchableOpacity onPress={() => onViewStories(storyGroup)} hitSlop={8}>
                    <Text style={styles.sectionLink}>View all</Text>
                  </TouchableOpacity>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storyList}>
                  {storyGroup.stories.map((st, i) => {
                    const img = st.type !== 'text' ? resolveImageUrl(st.uri) : null;
                    return (
                      <TouchableOpacity
                        key={String(st.id || i)}
                        style={[styles.storyCard, !img && { backgroundColor: st.bgGradient || theme.inverseSurface }]}
                        activeOpacity={0.85}
                        onPress={() => onViewStories(storyGroup)}
                        accessibilityLabel={st.caption ? `Story: ${st.caption}` : 'Story'}
                      >
                        {img ? <Image source={{ uri: img }} style={styles.fill} resizeMode="cover" /> : null}
                        {!!st.caption && (
                          <View style={[styles.storyCaptionWrap, !img && styles.storyCaptionCenter]}>
                            <Text style={[styles.storyCaption, !img && styles.storyCaptionBig]} numberOfLines={img ? 2 : 5}>
                              {st.caption}
                            </Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </>
            )}

            {/* Preferences */}
            <Text style={[styles.sectionTitle, styles.prefTitle]}>Preferences</Text>
            <View style={styles.prefs}>
              {!!onToggleMute && (
                <>
                  <PrefRow icon={muted ? 'bell-off' : 'bell'} label="Mute notifications" value={muteLabel} onPress={onToggleMute} />
                  <View style={styles.prefDivider} />
                </>
              )}
              <PrefRow
                icon="image"
                label="Media"
                value={photos.length ? String(photos.length) : 'None'}
                open={mediaOpen}
                onPress={() => photos.length && setMediaOpen((v) => !v)}
              />
              {mediaOpen && (
                <View style={styles.mediaGrid}>
                  {photos.map((p) => (
                    <TouchableOpacity
                      key={p.key}
                      style={styles.mediaCell}
                      activeOpacity={0.85}
                      onPress={() => onOpenImage(p.uri)}
                      accessibilityRole="imagebutton"
                      accessibilityLabel="Open photo"
                    >
                      <Image source={{ uri: p.uri }} style={styles.fill} resizeMode="cover" />
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              <View style={styles.prefDivider} />
              <PrefRow icon="moon" label="Chat wallpaper" onPress={onWallpaper} />
            </View>

            {/* Block / report (always at the bottom, like other chat apps) */}
            {(!!onToggleBlock || !!onReport) && (
              <View style={[styles.prefs, styles.dangerGroup]}>
                {!!onToggleBlock && (
                  <DangerRow icon="slash" label={blocked ? `Unblock ${name}` : `Block ${name}`} onPress={onToggleBlock} />
                )}
                {!!onToggleBlock && !!onReport && <View style={styles.prefDivider} />}
                {!!onReport && <DangerRow icon="flag" label={`Report ${name}`} onPress={onReport} />}
              </View>
            )}
          </ScrollView>
        </View>
      </View>

      {/* Inside this sheet's Modal, so closing the photo comes back to the profile */}
      <ProfilePhotoViewer
        visible={photoOpen}
        name={name}
        url={url}
        color={avatarColor}
        initials={initials}
        onClose={() => setPhotoOpen(false)}
      />
    </Modal>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: t.overlay },
    sheet: { flex: 1, backgroundColor: t.elevated, borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden' },
    close: { position: 'absolute', top: 18, right: 20, zIndex: 2, padding: 4 },
    fill: { width: '100%', height: '100%', position: 'absolute' },

    top: { alignItems: 'center', paddingTop: 44, paddingHorizontal: 24 },
    avatar: {
      width: AVATAR,
      height: AVATAR,
      borderRadius: AVATAR / 2,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    avatarText: { fontSize: 38, fontFamily: FONTS.heavy },
    name: { fontSize: 25, fontFamily: FONTS.bold, color: t.text, marginTop: 16, textAlign: 'center', letterSpacing: -0.3 },
    quote: { fontSize: 15.5, fontFamily: FONTS.regular, color: t.textSecondary, marginTop: 8, textAlign: 'center', lineHeight: 22 },
    metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14, gap: 6 },
    metaText: { fontSize: 14.5, color: t.textSecondary, fontFamily: FONTS.semibold },

    pills: { flexDirection: 'row', justifyContent: 'center', gap: 10, marginTop: 20 },
    pill: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingHorizontal: 20, borderRadius: 24 },
    pillDark: { backgroundColor: t.ink },
    pillLight: { backgroundColor: t.surfaceAlt },
    pillText: { fontSize: 16, fontFamily: FONTS.semibold },

    divider: { height: 1, backgroundColor: t.divider, marginHorizontal: 20, marginTop: 26 },

    sectionHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      marginTop: 22,
      marginBottom: 12,
    },
    sectionTitle: { fontSize: 19, fontFamily: FONTS.bold, color: t.text },
    sectionLink: { fontSize: 15, fontFamily: FONTS.semibold, color: t.textSecondary },
    storyList: { paddingHorizontal: 20, gap: 12 },
    storyCard: { width: 180, height: 250, borderRadius: 18, overflow: 'hidden', backgroundColor: t.surfaceAlt },
    storyCaptionWrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: 12,
      paddingTop: 24,
      paddingBottom: 12,
      backgroundColor: 'rgba(0,0,0,0.28)',
    },
    storyCaptionCenter: { top: 0, justifyContent: 'center', backgroundColor: 'transparent' },
    storyCaption: { color: '#FFFFFF', fontSize: 13.5, fontFamily: FONTS.semibold, lineHeight: 18 },
    storyCaptionBig: { fontSize: 17, lineHeight: 23, textAlign: 'center', fontFamily: FONTS.bold },

    prefTitle: { paddingHorizontal: 20, marginTop: 26, marginBottom: 6 },
    prefs: { paddingHorizontal: 20 },
    prefRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
    prefIcon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.surfaceAlt,
      marginRight: 14,
    },
    prefLabel: { flex: 1, fontSize: 16.5, fontFamily: FONTS.semibold, color: t.text },
    prefValue: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted, marginRight: 8 },
    prefDivider: { height: 1, backgroundColor: t.divider },
    dangerGroup: { marginTop: 18 },
    dangerIcon: { backgroundColor: t.dangerSoft },
    dangerLabel: { color: t.danger },
    // flex-start, not the default stretch: stretching ignores the cells' aspectRatio (height 0: no photos)
    mediaGrid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 4, marginBottom: 10 },
    mediaCell: {
      width: `${100 / MEDIA_COLS - 2}%`,
      aspectRatio: 1,
      borderRadius: 10,
      overflow: 'hidden',
      backgroundColor: t.surfaceAlt,
    },
  });
