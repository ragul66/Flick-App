/**
 * Me & Us: our couple profile (anniversary, nicknames), the look (Blush / Midnight love), love
 * settings and privacy, plus links to everything else (all settings, meetings, linked devices,
 * status updates) and unpairing.
 */

import React, { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StatusBar, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePreferences, useThemedStyles } from '../theme/ThemeProvider';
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
      <ScrollView contentContainerStyle={[us.scroll, { paddingBottom: tabBarClearance(insets) + 24 }]} showsVerticalScrollIndicator={false}>
        <View style={us.topBar}>
          <Text style={styles.title} accessibilityRole="header">
            Me & Us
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
                <View style={{ flex: 1, marginLeft: 12 }}>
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
            <View style={{ alignItems: 'center' }}>
              <Text style={styles.emptyEmoji}>💞</Text>
              <Text style={styles.coupleNames}>Not paired yet</Text>
              <Text style={[us.hint, { textAlign: 'center' }]}>Pair with your person to share your days, story and letters.</Text>
              <PressScale style={[us.primaryBtn, { alignSelf: 'stretch' }]} onPress={() => navigation.navigate('Us')} accessibilityRole="button">
                <Text style={us.primaryBtnText}>Find your person</Text>
              </PressScale>
            </View>
          )}
        </View>

        {/* ---- look ---- */}
        <Text style={styles.section}>LOOK</Text>
        <View style={styles.lookRow}>
          <PressScale
            style={[styles.lookBtn, styles.lookBlush, look === 'light' && styles.lookOn]}
            onPress={() => updatePref('appearance', 'light')}
            accessibilityRole="button"
            accessibilityState={{ selected: look === 'light' }}
          >
            <View style={[styles.swatch, { backgroundColor: '#FFD6E0', borderColor: '#FFFFFF' }]} />
            <Text style={[styles.lookText, { color: '#2D1B2E' }]}>Blush</Text>
          </PressScale>
          <PressScale
            style={[styles.lookBtn, styles.lookNight, look === 'dark' && styles.lookOn]}
            onPress={() => updatePref('appearance', 'dark')}
            accessibilityRole="button"
            accessibilityState={{ selected: look === 'dark' }}
          >
            <View style={[styles.swatch, { backgroundColor: '#5B2350', borderColor: '#241A40' }]} />
            <Text style={[styles.lookText, { color: '#F7EAF2' }]}>Midnight love</Text>
          </PressScale>
        </View>
        <Pressable onPress={() => updatePref('appearance', 'system')} hitSlop={8} accessibilityRole="button" accessibilityState={{ selected: look === 'system' }}>
          <Text style={[styles.systemLink, look === 'system' && styles.systemLinkOn]}>
            {look === 'system' ? '✓ Matching my phone (light by day, dark at night)' : 'Match my phone instead'}
          </Text>
        </Pressable>

        {/* ---- love ---- */}
        <Text style={styles.section}>LOVE</Text>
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
        <Text style={styles.section}>PRIVACY</Text>
        <View style={styles.group}>
          <ToggleRow
            title="Hide message previews"
            hint="Notifications say “New message” only"
            value={prefs.preview === false}
            onChange={(v) => setServerPref('preview', !v)}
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
        <Text style={styles.section}>MORE</Text>
        <View style={styles.group}>
          <LinkRow icon="settings" title="All settings" onPress={() => navigation.navigate('Settings')} />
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
      <View style={{ flex: 1, marginRight: 12 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {!!hint && <Text style={styles.rowHint}>{hint}</Text>}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: theme.track, true: theme.brand }}
        thumbColor="#FFFFFF"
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
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, !last && styles.rowLine, pressed && { opacity: 0.6 }]} accessibilityRole="button">
      <View style={styles.linkIcon}>
        <CustomIcon name={icon} size={18} color={theme.brandStrong} />
      </View>
      <Text style={[styles.rowTitle, { flex: 1 }]}>{title}</Text>
      <CustomIcon name="chevron-right" size={18} color={theme.muted} />
    </Pressable>
  );
}

function EditCoupleSheet({ visible, couple, onClose }) {
  const { theme } = usePreferences();
  const us = useThemedStyles(makeUsStyles);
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
      <Text style={[us.label, { marginTop: 0 }]}>Our anniversary</Text>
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
    title: { fontFamily: FONTS.heavy, fontSize: 28, color: t.text },
    emptyEmoji: { fontSize: 34 },
    coupleRow: { flexDirection: 'row', alignItems: 'center' },
    coupleNames: { fontFamily: FONTS.heavy, fontSize: 17, color: t.text },
    infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 32 },
    infoLabel: { fontFamily: FONTS.regular, fontSize: 14, color: t.muted },
    infoValue: { fontFamily: FONTS.bold, fontSize: 14.5, color: t.text, maxWidth: '55%' },
    infoHand: { fontFamily: FONTS.hand, fontSize: 22, color: t.text, maxWidth: '55%' },

    section: { fontFamily: FONTS.heavy, fontSize: 12.5, letterSpacing: 1.2, color: t.brandStrong, marginTop: 24, marginBottom: 8 },
    lookRow: { flexDirection: 'row', gap: 10 },
    lookBtn: {
      flex: 1,
      height: 64,
      borderRadius: 18,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      gap: 10,
      borderWidth: 1,
    },
    lookBlush: { backgroundColor: '#FFF5F7', borderColor: '#F4D0DA' },
    lookNight: { backgroundColor: '#160F2B', borderColor: '#3A2F5E' },
    lookOn: { borderWidth: 2.5, borderColor: t.brand },
    swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 6 },
    lookText: { fontFamily: FONTS.heavy, fontSize: 14, flexShrink: 1 },
    systemLink: { fontFamily: FONTS.bold, fontSize: 13, color: t.muted, marginTop: 10, paddingVertical: 4 },
    systemLinkOn: { color: t.brandStrong },

    group: { backgroundColor: t.surface, borderRadius: 20, paddingHorizontal: 16 },
    row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 8 },
    rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border },
    rowTitle: { fontFamily: FONTS.bold, fontSize: 15, color: t.text },
    rowHint: { fontFamily: FONTS.regular, fontSize: 12.5, color: t.muted, marginTop: 1 },
    linkIcon: {
      width: 32,
      height: 32,
      borderRadius: 10,
      backgroundColor: t.brandPale,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },

    unpair: { alignSelf: 'center', paddingVertical: 14, paddingHorizontal: 20, marginTop: 14 },
    unpairText: { fontFamily: FONTS.bold, fontSize: 14, color: t.danger },
  });
