/**
 * Settings → App lock: open Flick with the phone's own fingerprint, face or PIN, and how long after
 * leaving Flick it locks. The lock is native; see services/appLock.js.
 */
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StatusBar, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import CustomIcon from '../components/CustomIcon';
import EmptyState from '../components/EmptyState';
import GlassBackdrop from '../components/GlassBackdrop';
import HeaderBack from '../components/HeaderBack';
import { PressScale } from '../components/motion';
import { LOCK_AFTER, appLock, useAppLock } from '../services/appLock';
import { appAlert } from '../services/dialog';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { FIXED, FW, RADIUS, SECTION_LABEL, SIZE, SPACE, TYPE } from '../theme/theme';

export default function AppLockScreen({ navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { state } = useAppLock();
  const [busy, setBusy] = useState(false);

  const openPhoneSettings = async () => {
    if (!(await appLock.openPhoneSecurity())) {
      appAlert('Couldn’t open your phone’s settings', 'Open them yourself and look for “Screen lock” or “Passcode”.');
    }
  };

  const toggle = async (on) => {
    if (busy) return;
    setBusy(true);
    const answer = await appLock.setOn(on);
    setBusy(false);
    if (answer === 'no_phone_lock') {
      appAlert('Set up a screen lock first', 'App lock uses your phone’s own lock, and this phone has none yet.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: openPhoneSettings },
      ]);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
      <StatusBar backgroundColor={theme.header} barStyle={theme.statusBar} />
      <View style={styles.header}>
        <HeaderBack navigation={navigation} />
        <Text style={styles.headerTitle} accessibilityRole="header">
          App lock
        </Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, SPACE.lg) + SPACE.xl }}>
        {!appLock.isAvailable() ? (
          <EmptyState icon="lock" title="Update Flick first" text="This version of Flick can’t be locked yet. Update the app, then turn App lock on here." />
        ) : !state ? (
          <ActivityIndicator style={styles.loading} color={theme.brand} />
        ) : (
          <>
            <Text style={styles.intro}>
              Open Flick with your fingerprint, your face or your phone’s PIN: the same lock your phone already has, so there’s no new
              password to remember. Your phone does the checking. Flick never sees your fingerprint, face or PIN.
            </Text>

            {!state.phoneHasLock && (
              <View style={styles.notice}>
                <CustomIcon name="alert-circle" size={SIZE.icon} color={theme.brandStrong} />
                <View style={styles.noticeWords}>
                  <Text style={styles.noticeText}>Your phone has no screen lock yet. Set one up first, then come back here.</Text>
                  <PressScale style={styles.noticeBtn} onPress={openPhoneSettings} accessibilityRole="button">
                    <Text style={styles.noticeBtnText}>Open phone settings</Text>
                  </PressScale>
                </View>
              </View>
            )}

            <View style={styles.group}>
              <View style={styles.row}>
                <Text style={[styles.rowLabel, styles.fill]}>Lock Flick</Text>
                <Switch
                  value={state.on}
                  onValueChange={toggle}
                  disabled={busy || (!state.phoneHasLock && !state.on)}
                  trackColor={{ false: theme.track, true: theme.brand }}
                  thumbColor={FIXED.white}
                  ios_backgroundColor={theme.track}
                  accessibilityLabel="Lock Flick"
                />
              </View>
            </View>

            {state.on && (
              <>
                <Text style={styles.section} accessibilityRole="header">
                  Lock automatically
                </Text>
                <View style={styles.group} accessibilityRole="radiogroup">
                  {LOCK_AFTER.map((option, i) => {
                    const chosen = option.ms === state.afterMs;
                    return (
                      <TouchableOpacity
                        key={option.ms}
                        style={[styles.row, i > 0 && styles.rowLine]}
                        activeOpacity={0.6}
                        onPress={() => appLock.setAfter(option.ms)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: chosen }}
                      >
                        <View style={styles.fill}>
                          <Text style={[styles.rowLabel, chosen && styles.rowLabelOn]}>{option.label}</Text>
                          {!!option.hint && <Text style={styles.rowHint}>{option.hint}</Text>}
                        </View>
                        {chosen && <CustomIcon name="check" size={SIZE.icon} color={theme.brandStrong} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={styles.foot}>
                  Flick also locks when it was closed completely. You can still answer calls while it’s locked.{'\n\n'}
                  Notifications can still show new messages. To hide the words, turn off “Message previews” in Settings.
                </Text>
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.header },
    header: { flexDirection: 'row', alignItems: 'center', minHeight: SIZE.header, paddingHorizontal: SPACE.lg },
    headerTitle: { ...TYPE.title, flex: 1, color: t.headerText },
    scroll: { flex: 1, backgroundColor: t.canvas },
    loading: { marginTop: SPACE.xxl },
    fill: { flex: 1 },
    intro: { ...t.type.subhead, color: t.textSecondary, paddingHorizontal: SPACE.xl, paddingTop: SPACE.xl },
    notice: {
      flexDirection: 'row',
      marginHorizontal: SPACE.lg,
      marginTop: SPACE.xl,
      padding: SPACE.lg,
      borderRadius: RADIUS.card,
      backgroundColor: t.brandSoft,
    },
    noticeWords: { flex: 1, marginLeft: SPACE.md },
    noticeText: { ...t.type.subhead, color: t.text },
    noticeBtn: {
      alignSelf: 'flex-start',
      minHeight: SIZE.hit,
      justifyContent: 'center',
      paddingHorizontal: SPACE.lg,
      marginTop: SPACE.md,
      borderRadius: RADIUS.pill,
      backgroundColor: t.brand,
    },
    noticeBtnText: { ...TYPE.subhead, ...FW.heavy, color: t.brandText },
    section: { ...SECTION_LABEL, color: t.muted, paddingHorizontal: SPACE.xl, marginTop: SPACE.xl },
    group: { marginHorizontal: SPACE.lg, marginTop: SPACE.md, borderRadius: RADIUS.card, backgroundColor: t.surface, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', minHeight: SIZE.hit + SPACE.md, paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm },
    rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.divider },
    rowLabel: { ...t.type.callout, ...FW.semibold, color: t.text },
    rowLabelOn: { color: t.brandStrong },
    rowHint: { ...t.type.footnote, color: t.muted, marginTop: SPACE.xxs },
    foot: { ...t.type.footnote, color: t.muted, paddingHorizontal: SPACE.xl, marginTop: SPACE.lg },
  });
