/**
 * You: our couple profile (anniversary, nicknames), the look (Blush / Midnight love), love
 * settings and privacy, plus links to everything else (all settings, meetings, linked devices,
 * status updates) and unpairing.
 */

import React, { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StatusBar, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { DARK, LIGHT, usePreferences, useThemedStyles } from '../theme/ThemeProvider';
import { FIXED, FW, RADIUS, SECTION_LABEL, SIZE, SPACE, TYPE } from '../theme/theme';
import { FONTS } from '../theme/fonts';
import { tabBarClearance } from '../components/tabBarLayout';
import { PressScale } from '../components/motion';
import { CoupleAvatars, DateField, LoveSheet } from '../components/LoveBits';
import CustomIcon from '../components/CustomIcon';
import { couple as coupleStore, formatDay, partnerFirstName, useCouple } from '../services/couple';
import { getAuthSession, syncPreferencesApi } from '../services/api';
import { appAlert } from '../services/dialog';
import { makeStyles as makeUsStyles } from './UsScreen';

export default function MeScreen({ navigation }) {
  const { theme, prefs, updatePref } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  const us = useThemedStyles(makeUsStyles);
  const insets = useSafeAreaInsets();
  const { couple } = useCouple();
  const paired = couple.status === 'paired';
  const me = getAuthSession()?.user || {};
  const [editOpen, setEditOpen] = useState(false);

  const setServerPref = (key, value) => {
    updatePref(key, value);
    syncPreferencesApi({ ...prefs, [key]: value });
  };

  const unpair = () =>
    appAlert('Unpair?', `Your chats with ${partnerFirstName(couple)} stay. Our story and anniversary are removed for both of you.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unpair', style: 'destructive', onPress: () => coupleStore.unpair() },
    ]);

  const look = prefs.appearance;

  return (
    <SafeAreaView style={us.container} edges={['top']}>
      <StatusBar backgroundColor={theme.canvas} barStyle={theme.statusBar} />
      <ScrollView contentContainerStyle={[us.scroll, { paddingBottom: tabBarClearance(insets) + SPACE.xl }]} showsVerticalScrollIndicator={false}>
        <View style={us.topBar}>
          <Text style={styles.title} accessibilityRole="header">
            You
          </Text>
        </View>

        {/* ---- couple ---- */}
        <View style={[us.card, us.cardRaised]}>
          {paired ? (
            <>
              <View style={styles.coupleRow}>
                <CoupleAvatars
                  me={{ name: me.username || 'Me', url: me.avatar_url, color: me.avatar_color }}
                  partner={{ name: couple.partner?.name, url: couple.partner?.avatar_url, color: couple.partner?.avatar_color }}
                  size={46}
                />
                <View style={styles.coupleText}>
                  <Text style={styles.coupleNames} numberOfLines={1}>
                    {(me.username || 'You').split(' ')[0]} & {partnerFirstName(couple)}
                  </Text>
                  <Text style={us.statusSub}>
                    {couple.paired_at ? `Paired since ${formatDay(couple.paired_at.slice(0, 10))}` : 'Paired'}
                  </Text>
                </View>
                <PressScale style={us.smallOutline} onPress={() => setEditOpen(true)} accessibilityRole="button" accessibilityLabel="Edit our details">
                  <Text style={us.smallOutlineText}>Edit</Text>
                </PressScale>
              </View>
              <View style={us.divider} />
              <InfoRow label="Our anniversary" value={couple.anniversary ? formatDay(couple.anniversary) : 'Not set'} />
              <InfoRow label="You call them" value={couple.nickname || '—'} hand={!!couple.nickname} />
              <InfoRow label="They call you" value={couple.their_nickname || '—'} hand={!!couple.their_nickname} />
            </>
          ) : (
            <View style={styles.centered}>
              <Text style={styles.emptyEmoji}>💞</Text>
              <Text style={styles.coupleNames}>Not paired yet</Text>
              <Text style={[us.hint, styles.centerText]}>Pair with your person to share your days, story and letters.</Text>
              <PressScale style={[us.primaryBtn, styles.stretch]} onPress={() => navigation.navigate('Us')} accessibilityRole="button">
                <Text style={us.primaryBtnText}>Find your person</Text>
              </PressScale>
            </View>
          )}
        </View>

        {/* ---- look ---- */}
        <Text style={styles.section} accessibilityRole="header">Look</Text>
        <View style={styles.lookRow}>
          <PressScale
            style={[styles.lookBtn, styles.lookBlush, look === 'light' && styles.lookOn]}
            onPress={() => updatePref('appearance', 'light')}
            accessibilityRole="button"
            accessibilityState={{ selected: look === 'light' }}
          >
            <View style={[styles.swatch, styles.swatchBlush]} />
            <Text style={[styles.lookText, styles.lookTextBlush]}>Blush</Text>
          </PressScale>
          <PressScale
            style={[styles.lookBtn, styles.lookNight, look === 'dark' && styles.lookOn]}
            onPress={() => updatePref('appearance', 'dark')}
            accessibilityRole="button"
            accessibilityState={{ selected: look === 'dark' }}
          >
            <View style={[styles.swatch, styles.swatchNight]} />
            <Text style={[styles.lookText, styles.lookTextNight]}>Midnight love</Text>
          </PressScale>
        </View>
        <Pressable
          onPress={() => updatePref('appearance', 'system')}
          style={styles.systemLinkHit}
          accessibilityRole="button"
          accessibilityState={{ selected: look === 'system' }}
        >
          <Text style={[styles.systemLink, look === 'system' && styles.systemLinkOn]}>
            {look === 'system' ? '✓ Matching my phone (light by day, dark at night)' : 'Match my phone instead'}
          </Text>
        </Pressable>

        {/* ---- love ---- */}
        <Text style={styles.section} accessibilityRole="header">Love</Text>
        <View style={styles.group}>
          <ToggleRow
            title="Love letter style"
            hint="Letters instead of ticks, “writing you a letter…”"
            value={prefs.letterTicks !== false}
            onChange={(v) => updatePref('letterTicks', v)}
          />
          {Platform.OS === 'android' && (
            <ToggleRow
              title="Love sounds"
              hint="A heartbeat chime for love signals"
              value={prefs.loveSounds !== false}
              onChange={(v) => updatePref('loveSounds', v)}
              last
            />
          )}
        </View>

        {/* ---- privacy ---- */}
        <Text style={styles.section} accessibilityRole="header">Privacy</Text>
        <View style={styles.group}>
          <ToggleRow
            title="Message previews"
            hint="Show message text in notifications"
            value={prefs.preview !== false}
            onChange={(v) => setServerPref('preview', v)}
          />
          <ToggleRow
            title="Read receipts"
            hint="Let people see when you've read their messages"
            value={prefs.readReceipts !== false}
            onChange={(v) => setServerPref('readReceipts', v)}
            last
          />
        </View>

        {/* ---- more ---- */}
        <Text style={styles.section} accessibilityRole="header">More</Text>
        <View style={styles.group}>
          <LinkRow icon="settings" title="All settings" onPress={() => navigation.navigate('Settings')} />
          <LinkRow icon="star" title="Starred messages" onPress={() => navigation.navigate('Starred')} />
          <LinkRow icon="status" title="Status updates" onPress={() => navigation.navigate('Updates')} />
          <LinkRow icon="calendar" title="Meetings" onPress={() => navigation.navigate('Meetings')} />
          <LinkRow icon="monitor" title="Linked devices" onPress={() => navigation.navigate('LinkedDevices')} last />
        </View>

        {paired && (
          <Pressable onPress={unpair} style={styles.unpair} accessibilityRole="button">
            <Text style={styles.unpairText}>Unpair</Text>
          </Pressable>
        )}
      </ScrollView>

      <EditCoupleSheet visible={editOpen} couple={couple} onClose={() => setEditOpen(false)} />
    </SafeAreaView>
  );
}

function InfoRow({ label, value, hand }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={hand ? styles.infoHand : styles.infoValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function ToggleRow({ title, hint, value, onChange, last }) {
  const { theme } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.row, !last && styles.rowLine]}>
      <View style={styles.toggleText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {!!hint && <Text style={styles.rowHint}>{hint}</Text>}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: theme.track, true: theme.brand }}
        thumbColor={FIXED.white}
        ios_backgroundColor={theme.track}
        accessibilityLabel={title}
      />
    </View>
  );
}

function LinkRow({ icon, title, onPress, last }) {
  const { theme } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, !last && styles.rowLine, pressed && styles.pressed]} accessibilityRole="button">
      <View style={styles.linkIcon}>
        <CustomIcon name={icon} size={SIZE.icon - 2} color={theme.brandStrong} />
      </View>
      <Text style={[styles.rowTitle, styles.flexOne]}>{title}</Text>
      <CustomIcon name="chevron-right" size={SIZE.icon - 2} color={theme.muted} />
    </Pressable>
  );
}

function EditCoupleSheet({ visible, couple, onClose }) {
  const { theme } = usePreferences();
  const us = useThemedStyles(makeUsStyles);
  const styles = useThemedStyles(makeStyles);
  const [anniversary, setAnniversary] = useState(couple.anniversary || null);
  const [nickname, setNickname] = useState(couple.nickname || '');
  const [error, setError] = useState('');
  useEffect(() => {
    if (visible) {
      setAnniversary(couple.anniversary || null);
      setNickname(couple.nickname || '');
      setError('');
    }
  }, [visible, couple.anniversary, couple.nickname]);
  const save = async () => {
    const res = await coupleStore.update({ anniversary, nickname: nickname.trim() || null });
    if (res.error) setError(res.error);
    else onClose();
  };
  return (
    <LoveSheet visible={visible} title="Our details" onClose={onClose}>
      <Text style={[us.label, styles.labelFirst]}>Our anniversary</Text>
      <DateField value={anniversary} onChange={setAnniversary} style={us.input} accessibilityLabel="Our anniversary" />
      <Text style={us.label}>What do you call {partnerFirstName(couple)}?</Text>
      <TextInput
        value={nickname}
        onChangeText={setNickname}
        placeholder="Babe, Kutty, Jaan…"
        placeholderTextColor={theme.placeholder}
        maxLength={40}
        style={[us.input, us.inputHand]}
        accessibilityLabel="Nickname"
      />
      {!!error && <Text style={us.errorText}>{error}</Text>}
      <PressScale style={us.bigBtn} onPress={save} accessibilityRole="button">
        <Text style={us.bigBtnText}>Save</Text>
      </PressScale>
    </LoveSheet>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    title: { ...TYPE.largeTitle, color: t.text },
    emptyEmoji: { fontSize: 34, lineHeight: 42, ...FW.regular },
    centered: { alignItems: 'center' },
    centerText: { textAlign: 'center' },
    stretch: { alignSelf: 'stretch' },
    flexOne: { flex: 1 },
    coupleRow: { flexDirection: 'row', alignItems: 'center' },
    coupleText: { flex: 1, marginLeft: SPACE.md },
    coupleNames: { ...t.type.headline, ...FW.heavy, color: t.text },
    infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: SPACE.xxl },
    infoLabel: { ...TYPE.subhead, color: t.muted },
    infoValue: { ...TYPE.subhead, ...FW.bold, color: t.text, maxWidth: '55%' },
    infoHand: { fontFamily: FONTS.hand, fontSize: 22, color: t.text, maxWidth: '55%' },

    // the same section label as Settings
    section: { ...SECTION_LABEL, color: t.brandStrong, marginTop: SPACE.xl, marginBottom: SPACE.sm, marginLeft: SPACE.xs },
    lookRow: { flexDirection: 'row', gap: SPACE.sm + SPACE.xxs },
    lookBtn: {
      flex: 1,
      height: 64,
      borderRadius: RADIUS.bubble,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: SPACE.md,
      gap: SPACE.sm + SPACE.xxs,
      borderWidth: 1,
    },
    // each look is previewed in its own colours, whichever look is on
    lookBlush: { backgroundColor: LIGHT.canvas, borderColor: LIGHT.border },
    lookNight: { backgroundColor: DARK.canvas, borderColor: DARK.border },
    lookOn: { borderWidth: 2.5, borderColor: t.brand },
    swatch: { width: SPACE.xxl, height: SPACE.xxl, borderRadius: RADIUS.pill, borderWidth: 6 },
    swatchBlush: { backgroundColor: LIGHT.bubbleMe, borderColor: FIXED.white },
    swatchNight: { backgroundColor: DARK.bubbleMe, borderColor: DARK.bubbleThem },
    lookText: { ...TYPE.subhead, ...FW.heavy, flexShrink: 1 },
    lookTextBlush: { color: LIGHT.bubbleMeText },
    lookTextNight: { color: DARK.bubbleThemText },
    systemLinkHit: { minHeight: SIZE.hit, justifyContent: 'center', alignSelf: 'flex-start', marginTop: SPACE.xs },
    systemLink: { ...TYPE.footnote, ...FW.bold, color: t.muted },
    systemLinkOn: { color: t.brandStrong },

    group: { backgroundColor: t.surface, borderRadius: RADIUS.card, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, paddingHorizontal: SPACE.lg },
    row: { flexDirection: 'row', alignItems: 'center', minHeight: SIZE.header, paddingVertical: SPACE.sm },
    rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border },
    pressed: { opacity: 0.6 },
    toggleText: { flex: 1, marginRight: SPACE.md },
    rowTitle: { ...t.type.body, ...FW.bold, color: t.text },
    rowHint: { ...t.type.footnote, color: t.muted, marginTop: 1 },
    linkIcon: {
      width: SPACE.xxl,
      height: SPACE.xxl,
      borderRadius: RADIUS.md,
      backgroundColor: t.brandPale,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: SPACE.md,
    },
    labelFirst: { marginTop: 0 },

    unpair: { alignSelf: 'center', minHeight: SIZE.hit, justifyContent: 'center', paddingHorizontal: SPACE.lg + SPACE.xs, marginTop: SPACE.md },
    unpairText: { ...TYPE.subhead, ...FW.bold, color: t.danger },
  });
