/**
 * Settings → Chat backup (Android): back up chats to the person's Google Drive and restore them.
 * The work is done in services/backup.js; this screen shows its state and asks it to do things.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import CustomIcon from '../components/CustomIcon';
import GlassBackdrop from '../components/GlassBackdrop';
import AppDialog from '../components/AppDialog';
import { appAlert } from '../services/dialog';
import { getAuthSession } from '../services/api';
import {
  FREQUENCIES,
  backUpNow,
  backupProblem,
  connectGoogleAccount,
  currentBackupActivity,
  disconnectGoogleAccount,
  driveBackupSupported,
  findLatestBackup,
  getBackupState,
  restoreBackup,
  setBackupFrequency,
  skipRestore,
  subscribeBackup,
} from '../services/backup';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { TYPE } from '../theme/theme';

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Today at 3:40 pm", "Yesterday at 9:05 am", "12 Nov at 8:00 pm", "12 Nov 2025" */
export function backupTime(ts) {
  if (!ts) return 'Never';
  const d = new Date(ts);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const sameDay = (a, b) => a.toDateString() === b.toDateString();
  if (sameDay(d, now)) return `Today at ${time}`;
  if (sameDay(d, new Date(now.getTime() - DAY_MS))) return `Yesterday at ${time}`;
  if (d.getFullYear() !== now.getFullYear()) {
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  }
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${time}`;
}

export function backupSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const messagesText = (n) => `${Number(n || 0).toLocaleString()} message${n === 1 ? '' : 's'}`;

export default function ChatBackupScreen({ navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();

  const [state, setState] = useState(null);
  const [activity, setActivity] = useState(currentBackupActivity());
  const [backup, setBackup] = useState(undefined); // undefined: not looked up yet · null: none in Drive
  const [signingIn, setSigningIn] = useState(false);
  const [frequencyOpen, setFrequencyOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    getBackupState().then((s) => alive && setState(s));
    const unsubscribe = subscribeBackup((next) => {
      setState(next.state);
      setActivity(next.activity);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const email = state?.account?.email;
  const lookUpBackup = useCallback(async () => {
    try {
      setBackup(await findLatestBackup());
    } catch (_) {
      setBackup(undefined); // couldn't check (offline…): show nothing rather than "no backup"
    }
  }, []);
  // Who's signed in changed, or a backup just finished: see what's in Drive now
  useEffect(() => {
    if (email) lookUpBackup();
    else setBackup(undefined);
  }, [email, state?.lastBackupAt, lookUpBackup]);

  const runBackup = useCallback(async () => {
    try {
      await backUpNow();
    } catch (e) {
      appAlert('Backup didn’t finish', e?.message || 'Please try again.');
    }
  }, []);

  const runRestore = useCallback(async (b) => {
    try {
      const { added } = await restoreBackup(b);
      appAlert(
        'Chats restored',
        added
          ? `${messagesText(added)} from your backup ${added === 1 ? 'was' : 'were'} added to this phone.`
          : 'Everything in the backup is already on this phone.'
      );
    } catch (e) {
      appAlert('Couldn’t restore', e?.message || 'Please try again.');
    }
  }, []);

  const confirmSkip = (b) =>
    appAlert(
      'Skip restoring?',
      `Your next backup will replace the one from ${backupTime(b?.at)}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Skip', style: 'destructive', onPress: () => skipRestore() },
      ]
    );

  const offerRestore = (b) =>
    appAlert(
      'Restore your chats?',
      `Found a backup from ${backupTime(b.at)} with ${messagesText(b.messages)}. Restore it to bring those chats to this phone.`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Restore', onPress: () => runRestore(b) },
      ]
    );

  const signIn = async () => {
    if (signingIn) return;
    const userId = getAuthSession()?.user?.id;
    setSigningIn(true);
    try {
      const res = await connectGoogleAccount(userId);
      if (!res) return; // backed out of Google sign-in
      setBackup(res.backup);
      if (res.backup?.messages) offerRestore(res.backup);
      else runBackup(); // nothing to restore: make the first backup right away
    } catch (e) {
      appAlert('Couldn’t sign in to Google', e?.message || 'Please try again.');
    } finally {
      setSigningIn(false);
    }
  };

  const backUpPressed = () => {
    if (state?.pendingRestore && backup?.messages) {
      appAlert(
        'Replace your old backup?',
        `Backing up now replaces the backup from ${backupTime(backup.at)} (${messagesText(backup.messages)}). Restore it first to keep those chats.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Back up anyway', style: 'destructive', onPress: runBackup },
          { text: 'Restore first', onPress: () => runRestore(backup) },
        ]
      );
      return;
    }
    runBackup();
  };

  const accountPressed = () =>
    appAlert(email, 'Your chats are backed up to this Google account.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Stop backing up',
        style: 'destructive',
        onPress: () => disconnectGoogleAccount(),
      },
      {
        text: 'Use another account',
        onPress: async () => {
          await disconnectGoogleAccount();
          signIn();
        },
      },
    ]);

  const busy = !!activity;
  const problem = backupProblem(state);
  const frequency = FREQUENCIES.find((f) => f.value === state?.frequency) || FREQUENCIES[1];
  const progress = activity?.progress;

  const header = (
    <View style={styles.header}>
      <TouchableOpacity
        style={styles.headerBtn}
        onPress={() => navigation.goBack()}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Back"
      >
        <CustomIcon name="arrow-left" size={22} color={theme.headerText} />
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Chat backup</Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
      <StatusBar backgroundColor={theme.header} barStyle={theme.statusBar} />
      {header}

      <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 24 }}>
        <View style={styles.hero}>
          <View style={styles.heroIcon}>
            <CustomIcon name="upload-cloud" size={44} color={theme.brandText} />
          </View>
          <Text style={styles.heroTitle}>Back up to Google Drive</Text>
          <Text style={styles.heroText}>
            {driveBackupSupported
              ? 'Keep a copy of your chats in your Google Drive, so you can get them back on a new phone.'
              : 'Google Drive backup is available on Android.'}
          </Text>

          {driveBackupSupported && state && !state.account && (
            <TouchableOpacity
              style={[styles.primaryBtn, signingIn && styles.disabled]}
              onPress={signIn}
              disabled={signingIn}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              {signingIn ? (
                <ActivityIndicator color={theme.brandText} />
              ) : (
                <Text style={styles.primaryBtnText}>Sign in with Google</Text>
              )}
            </TouchableOpacity>
          )}

          {!!state?.account && (
            <>
              <Text style={styles.lastLabel}>Last backup</Text>
              <Text style={styles.lastValue}>{backupTime(state.lastBackupAt)}</Text>
              {!!state.lastBackupAt && (
                <Text style={styles.lastMeta}>
                  {[backupSize(state.lastSize), state.lastMessages != null ? `${messagesText(state.lastMessages)} in total` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              )}

              {busy ? (
                <View style={styles.progressWrap} accessibilityLiveRegion="polite">
                  <Text style={styles.progressText}>
                    {activity.kind === 'restore'
                      ? 'Restoring'
                      : activity.step === 'history'
                        ? 'Getting all your messages'
                        : 'Backing up'}
                    {progress != null ? ` · ${Math.round(progress * 100)}%` : '…'}
                  </Text>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${Math.round((progress ?? 0.08) * 100)}%` }]} />
                  </View>
                </View>
              ) : (
                <TouchableOpacity style={styles.primaryBtn} onPress={backUpPressed} activeOpacity={0.8} accessibilityRole="button">
                  <Text style={styles.primaryBtnText}>Back up now</Text>
                </TouchableOpacity>
              )}

              {!!state.lastError && !busy && (
                <View style={styles.errorBox}>
                  <CustomIcon name="alert-circle" size={16} color={theme.danger} />
                  <Text style={styles.errorText}>
                    {problem
                      ? `${problem.title}. ${problem.code === 'failing' ? `Last error: ${state.lastError.message}` : problem.message}`
                      : `The last backup didn’t finish: ${state.lastError.message} Flick will try again later.`}
                  </Text>
                </View>
              )}
              {problem?.code === 'sign_in' && !busy && (
                <TouchableOpacity onPress={signIn} style={styles.linkBtn} accessibilityRole="button">
                  <Text style={styles.linkBtnText}>Sign in again</Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </View>

        {/* A backup found in Drive that this phone hasn't restored yet */}
        {!!state?.account && !!state.pendingRestore && !!backup?.messages && (
          <View style={styles.restoreCard}>
            <Text style={styles.restoreTitle}>Restore your chats?</Text>
            <Text style={styles.restoreText}>
              Your Google Drive has a backup from {backupTime(backup.at)} with {messagesText(backup.messages)}. Automatic
              backups wait until you restore it or skip it.
            </Text>
            <View style={styles.restoreButtons}>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => confirmSkip(backup)} disabled={busy}>
                <Text style={styles.secondaryBtnText}>Skip</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.smallPrimaryBtn, busy && styles.disabled]}
                onPress={() => runRestore(backup)}
                disabled={busy}
              >
                <Text style={styles.primaryBtnText}>Restore</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {!!state?.account && (
          <View style={styles.section}>
            <Row
              styles={styles}
              theme={theme}
              icon="clock"
              label="Back up automatically"
              value={
                state.frequency === 'off'
                  ? 'Off'
                  : state.pendingRestore && backup?.messages
                  ? `${frequency.label} · waiting for you to restore or skip`
                  : frequency.label
              }
              onPress={() => setFrequencyOpen(true)}
            />
            <Row styles={styles} theme={theme} icon="user" label="Google account" value={email} onPress={accountPressed} />
            {!state.pendingRestore && !!backup?.messages && (
              <Row
                styles={styles}
                theme={theme}
                icon="download-cloud"
                label="Restore from backup"
                value={`${backupTime(backup.at)} · ${messagesText(backup.messages)}`}
                onPress={() =>
                  appAlert(
                    'Restore this backup?',
                    'Messages from the backup that aren’t on this phone are added. Nothing on this phone is changed or removed.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Restore', onPress: () => runRestore(backup) },
                    ]
                  )
                }
                disabled={busy}
                last
              />
            )}
          </View>
        )}

        {driveBackupSupported && (
          <View style={styles.noteRow}>
            <CustomIcon name="lock" size={13} color={theme.muted} />
            <Text style={styles.noteText}>
              The backup is kept in a hidden Flick folder in your Google Drive that only Flick can open. Photos and voice
              notes aren’t in it; they load from Flick as usual.
            </Text>
          </View>
        )}
      </ScrollView>

      <AppDialog
        visible={frequencyOpen}
        title="Back up automatically"
        options={FREQUENCIES.map(({ value, label, description }) => ({ value, label, description }))}
        selected={state?.frequency}
        onSelect={(value) => {
          setFrequencyOpen(false);
          setBackupFrequency(value);
        }}
        buttons={[{ text: 'Cancel', style: 'cancel' }]}
        onClose={() => setFrequencyOpen(false)}
      />
    </SafeAreaView>
  );
}

function Row({ styles, theme, icon, label, value, onPress, disabled, last }) {
  return (
    <TouchableOpacity
      style={[styles.row, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole="button"
    >
      <View style={styles.rowIcon}>
        <CustomIcon name={icon} size={19} color={theme.brandStrong} />
      </View>
      <View style={[styles.rowBody, !last && styles.rowDivider]}>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{label}</Text>
          {!!value && (
            <Text style={styles.rowSub} numberOfLines={2}>
              {value}
            </Text>
          )}
        </View>
        <CustomIcon name="chevron-right" size={18} color={theme.muted} />
      </View>
    </TouchableOpacity>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.header },
    scroll: { flex: 1, backgroundColor: t.canvas },
    header: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'transparent', paddingHorizontal: 8, paddingVertical: 12 },
    headerBtn: { padding: 8, marginRight: 6 },
    headerTitle: { ...TYPE.title, flex: 1, color: t.headerText },

    hero: { alignItems: 'center', backgroundColor: t.surface, paddingVertical: 28, paddingHorizontal: 24, marginBottom: 10 },
    heroIcon: { width: 96, height: 96, borderRadius: 48, backgroundColor: t.brand, alignItems: 'center', justifyContent: 'center' },
    heroTitle: { fontSize: 19, fontFamily: FONTS.heavy, color: t.text, marginTop: 16 },
    heroText: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted, textAlign: 'center', marginTop: 6, lineHeight: 20 },

    lastLabel: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 20 },
    lastValue: { fontSize: 17, fontFamily: FONTS.heavy, color: t.text, marginTop: 2 },
    lastMeta: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 2 },

    primaryBtn: {
      marginTop: 18,
      backgroundColor: t.brand,
      borderRadius: 24,
      minHeight: 46,
      paddingHorizontal: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryBtnText: { color: t.brandText, fontFamily: FONTS.heavy, fontSize: 15 },
    disabled: { opacity: 0.5 },

    progressWrap: { alignSelf: 'stretch', marginTop: 18 },
    progressText: { fontSize: 14, fontFamily: FONTS.bold, color: t.text, textAlign: 'center', marginBottom: 8 },
    progressTrack: { height: 6, borderRadius: 3, backgroundColor: t.track, overflow: 'hidden' },
    progressFill: { height: 6, borderRadius: 3, backgroundColor: t.brand },

    errorBox: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 14, paddingHorizontal: 4 },
    errorText: { flex: 1, fontSize: 13, fontFamily: FONTS.regular, color: t.danger, marginLeft: 6, lineHeight: 18 },
    linkBtn: { marginTop: 6, paddingVertical: 8, paddingHorizontal: 12 },
    linkBtnText: { color: t.brandStrong, fontFamily: FONTS.heavy, fontSize: 14 },

    restoreCard: { backgroundColor: t.surface, padding: 16, marginBottom: 10 },
    restoreTitle: { fontSize: 16, fontFamily: FONTS.heavy, color: t.text },
    restoreText: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted, marginTop: 4, lineHeight: 20 },
    restoreButtons: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 12 },
    secondaryBtn: { minHeight: 42, paddingHorizontal: 18, justifyContent: 'center', borderRadius: 21, marginRight: 8 },
    secondaryBtnText: { color: t.textSecondary, fontFamily: FONTS.bold, fontSize: 15 },
    smallPrimaryBtn: {
      backgroundColor: t.brand,
      borderRadius: 21,
      minHeight: 42,
      paddingHorizontal: 22,
      justifyContent: 'center',
    },

    section: { backgroundColor: t.surface, marginBottom: 10 },
    row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16 },
    rowIcon: {
      width: 36,
      height: 36,
      borderRadius: 10,
      backgroundColor: t.brandSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 14,
    },
    rowBody: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingRight: 16 },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.divider },
    rowText: { flex: 1 },
    rowTitle: { fontSize: 15, fontFamily: FONTS.bold, color: t.text },
    rowSub: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 2 },

    noteRow: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 24, marginTop: 6 },
    noteText: { fontSize: 12, fontFamily: FONTS.regular, color: t.muted, marginLeft: 6, flexShrink: 1, lineHeight: 17 },
  });
