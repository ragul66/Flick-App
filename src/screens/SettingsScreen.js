import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  StatusBar,
  Image,
  ScrollView,
  Switch,
  Share,
  Linking,
  RefreshControl,
  Animated,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import CustomIcon from '../components/CustomIcon';
import { tabBarClearance } from '../components/tabBarLayout';
import HeaderBack from '../components/HeaderBack';
import {
  getAuthSession,
  logoutApi,
  deleteAccountApi,
  getMyProfileApi,
  getResolvedAvatarUrl,
  syncPreferencesApi,
} from '../services/api';
import { usePreferences, useThemedStyles, DEFAULT_PREFS } from '../theme/ThemeProvider';
import AppDialog from '../components/AppDialog';
import { appAlert } from '../services/dialog';
import { INVITE_MESSAGE } from '../services/contactSync';
import { backupProblem, driveBackupSupported, getBackupState, subscribeBackup } from '../services/backup';
import { backupTime } from './ChatBackupScreen';
import { useBlockedPeople } from '../services/blocking';

/* ----------------------------- constants ----------------------------- */

const APP_VERSION = '2.0.4';
const SUPPORT_EMAIL = 'support@flick.app'; // TODO: put your real support address
const TEXT_SIZES = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

const APPEARANCE_OPTIONS = [
  { value: 'light', label: 'Off', description: 'Light theme' },
  { value: 'dark', label: 'On', description: 'Soft dark theme, easy on the eyes' },
  { value: 'system', label: 'Same as phone', description: 'Follows your phone’s setting' },
];

const LAST_SEEN_OPTIONS = [
  { value: 'everyone', label: 'Everyone', description: 'People can see when you were last online' },
  { value: 'nobody', label: 'Nobody', description: 'You won’t see other people’s last seen either' },
];

// Settings the server enforces for other people; changes are sent to the backend
const SERVER_PREF_KEYS = ['lastSeen', 'readReceipts', 'msgNotifications', 'preview', 'sound'];

const labelFor = (options, value) => options.find((o) => o.value === value)?.label || '';

const getInitials = (name) => {
  if (!name || name.trim().length === 0) return 'FL';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
};

/* ---------------------------- small pieces --------------------------- */

function Section({ title, theme, children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: theme.muted, fontSize: 13 * theme.scale }]}>{title}</Text>
      <View style={[styles.group, { backgroundColor: theme.surface }]}>{children}</View>
    </View>
  );
}

// `soon`: a feature that doesn't exist yet. The row is dimmed with a "Coming soon" badge
// (no chevron), so it never looks like it opens something.
// `warn`: the subtitle is shown in red with a warning sign (something there needs the person)
function Row({ icon, label, value, onPress, right, danger, warn, last, soon, theme }) {
  const styles = useThemedStyles(makeStyles);
  const color = danger ? theme.danger : theme.text;
  return (
    <TouchableOpacity
      activeOpacity={0.6}
      onPress={onPress}
      disabled={!onPress}
      style={[styles.row, soon && styles.rowSoon]}
      accessibilityRole="button"
      accessibilityState={soon ? { disabled: true } : undefined}
      accessibilityHint={soon ? 'Coming soon' : undefined}
    >
      <View style={[styles.tile, { backgroundColor: danger ? theme.dangerSoft : theme.brandSoft }]}>
        <CustomIcon name={icon} size={18} color={danger ? theme.danger : theme.brandStrong} />
      </View>
      <View
        style={[
          styles.rowBody,
          !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.divider },
        ]}
      >
        <View style={styles.rowTextWrap}>
          <Text style={[styles.rowLabel, { color, fontSize: 16 * theme.scale }]}>{label}</Text>
          {!!value && (
            <Text
              style={[styles.rowValue, { color: warn ? theme.danger : theme.muted, fontSize: 13 * theme.scale }]}
              numberOfLines={1}
            >
              {warn ? `⚠ ${value}` : value}
            </Text>
          )}
        </View>
        {soon ? (
          <View style={styles.soonBadge}>
            <Text style={[styles.soonBadgeText, { fontSize: 11 * theme.scale }]}>Coming soon</Text>
          </View>
        ) : right !== undefined ? (
          right
        ) : onPress ? (
          <CustomIcon name="chevron-right" size={18} color={theme.muted} />
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

/* ------------------------------- screen ------------------------------ */

export default function SettingsScreen({ navigation }) {
  // All hooks run unconditionally, in the same order, on every render.
  const insets = useSafeAreaInsets();
  const [profile, setProfile] = useState(() => getAuthSession()?.user || {});
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState(null); // { key, title, options }
  const [toast, setToast] = useState('');
  const toastAnim = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef(null);
  const [backup, setBackup] = useState(null); // chat backup state (Android), for the row's subtitle

  const { prefs, theme, updatePref: savePref, resetPrefs } = usePreferences();
  const blockedPeople = useBlockedPeople();

  useEffect(() => {
    if (!driveBackupSupported) return undefined;
    let alive = true;
    getBackupState().then((s) => alive && setBackup(s));
    const unsubscribe = subscribeBackup(({ state }) => setBackup(state));
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  const styles = useThemedStyles(makeStyles);

  /* ---- toast ---- */
  const showToast = useCallback(
    (message) => {
      setToast(message);
      clearTimeout(toastTimer.current);
      Animated.timing(toastAnim, { toValue: 1, duration: 180, useNativeDriver: true }).start();
      toastTimer.current = setTimeout(() => {
        Animated.timing(toastAnim, { toValue: 0, duration: 220, useNativeDriver: true }).start();
      }, 1800);
    },
    [toastAnim]
  );

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // Saved on the device for the whole app; privacy/notification ones also go to the server
  const updatePref = (key, value) => {
    savePref(key, value);
    if (SERVER_PREF_KEYS.includes(key)) {
      syncPreferencesApi({ ...prefs, [key]: value }).then((ok) => {
        if (!ok) showToast('Saved on this phone. We’ll sync it when you’re back online.');
      });
    }
  };

  /* ---- profile refresh (mount + every time the screen is focused) ---- */
  const refreshProfile = useCallback(async () => {
    const s = getAuthSession();
    if (s?.user) setProfile(s.user);
    try {
      const p = await getMyProfileApi();
      if (p) setProfile(p);
    } catch (e) {
      console.warn('Profile refresh failed:', e?.message);
    }
  }, []);

  useEffect(() => {
    refreshProfile();
    const unsubscribe = navigation.addListener('focus', refreshProfile);
    return unsubscribe;
  }, [navigation, refreshProfile]);

  const onPullRefresh = async () => {
    setRefreshing(true);
    await refreshProfile();
    setRefreshing(false);
  };

  /* ---- actions ---- */
  const openEditProfile = () => navigation.navigate('Details', { user: profile, fromSettings: true });
  const comingSoon = (name) => showToast(`${name} isn’t available yet`);

  const inviteFriends = async () => {
    try {
      await Share.share({
        message: INVITE_MESSAGE,
      });
    } catch (e) {
      showToast('Could not open share sheet');
    }
  };

  const contactSupport = () => {
    const subject = encodeURIComponent(`Flick support (v${APP_VERSION})`);
    Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${subject}`).catch(() =>
      showToast('No email app found')
    );
  };

  // App swaps to the Login screen (and closes the socket) as soon as the session is cleared
  const goToLogin = () => {
    logoutApi();
  };

  const handleLogout = () => {
    appAlert('Log out?', 'You’ll need to verify your number again to sign back in.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: goToLogin },
    ]);
  };

  const handleDeleteAccount = () => {
    appAlert(
      'Delete your account?',
      'Your profile and chats will be removed permanently. This can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteAccountApi();
            } catch (e) {
              appAlert('Account not deleted', e?.message || 'Please check your connection and try again.');
            }
          },
        },
      ]
    );
  };

  const handleReset = () => {
    appAlert('Reset settings?', 'Theme, notifications and chat options go back to defaults.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: () => {
          resetPrefs();
          syncPreferencesApi(DEFAULT_PREFS);
          showToast('Settings reset');
        },
      },
    ]);
  };

  const openSheet = (key, title, options) => setSheet({ key, title, options });

  const pickSheetOption = (value) => {
    if (sheet) updatePref(sheet.key, value);
    setSheet(null);
  };

  const sw = (key) => (
    <Switch
      value={!!prefs[key]}
      onValueChange={(v) => updatePref(key, v)}
      trackColor={{ false: theme.track, true: theme.brand }}
      thumbColor="#FFFFFF"
      ios_backgroundColor={theme.track}
    />
  );
  const toggle = (key) => () => updatePref(key, !prefs[key]);

  /* ------------------------------ render ------------------------------ */

  const avatarUri = profile.avatar_url ? getResolvedAvatarUrl(profile.avatar_url) : null;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar backgroundColor={theme.header} barStyle={theme.statusBar} />

      <View style={[styles.header, { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start' }]}>
        <HeaderBack navigation={navigation} />
        <Text style={styles.headerTitle}>Settings</Text>
      </View>

      <ScrollView
        style={{ backgroundColor: theme.canvas }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onPullRefresh}
            tintColor={theme.brand}
            colors={[theme.brand]}
            progressBackgroundColor={theme.elevated}
          />
        }
        contentContainerStyle={{ paddingBottom: tabBarClearance(insets) + 24 }}
      >
        {/* ------------ hero ------------ */}
        <View style={styles.hero}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={openEditProfile}
            style={styles.avatarWrap}
            accessibilityRole="button"
            accessibilityLabel="Change profile photo"
          >
            <View style={[styles.avatar, { backgroundColor: profile.avatar_color || theme.brand }]}>
              {avatarUri ? (
                <Image source={{ uri: avatarUri }} style={styles.avatarImg} />
              ) : (
                <Text style={styles.avatarText}>{getInitials(profile.username)}</Text>
              )}
            </View>
            <View style={styles.cameraBadge}>
              <CustomIcon name="camera" size={14} color={theme.brandText} />
            </View>
          </TouchableOpacity>

          <Text style={styles.heroName} numberOfLines={1}>
            {profile.username || 'Flick User'}
          </Text>
          {!!profile.phone_number && <Text style={styles.heroPhone}>{profile.phone_number}</Text>}

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={openEditProfile}
            style={styles.quoteBubble}
            accessibilityRole="button"
            accessibilityHint="Edit your Flick quote"
          >
            <Text style={styles.quoteText} numberOfLines={2}>
              {profile.quote || 'Hey there! I am using Flick.'}
            </Text>
          </TouchableOpacity>

          <View style={styles.heroActions}>
            <TouchableOpacity activeOpacity={0.8} onPress={openEditProfile} style={styles.heroBtnPrimary}>
              <CustomIcon name="edit-2" size={15} color={theme.brandText} />
              <Text style={styles.heroBtnPrimaryText}>Edit profile</Text>
            </TouchableOpacity>
            <TouchableOpacity activeOpacity={0.8} onPress={inviteFriends} style={styles.heroBtnGhost}>
              <CustomIcon name="share-2" size={15} color={theme.headerText} />
              <Text style={styles.heroBtnGhostText}>Invite friends</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.body}>
          {/* ------------ account & privacy ------------ */}
          <Section title="Account and privacy" theme={theme}>
            <Row
              theme={theme}
              icon="user"
              label="Edit profile and Flick quote"
              value="Name, photo and status"
              onPress={openEditProfile}
            />
            <Row
              theme={theme}
              icon="eye"
              label="Last seen"
              value={
                prefs.lastSeen === 'nobody'
                  ? 'Nobody · you won’t see others’ last seen either'
                  : labelFor(LAST_SEEN_OPTIONS, prefs.lastSeen)
              }
              onPress={() => openSheet('lastSeen', 'Who can see your last seen', LAST_SEEN_OPTIONS)}
            />
            <Row
              theme={theme}
              icon="check-circle"
              label="Read receipts"
              value={
                prefs.readReceipts
                  ? 'Blue ticks when messages are read'
                  : 'Off · no blue ticks while off (past ones stay)'
              }
              right={sw('readReceipts')}
              onPress={toggle('readReceipts')}
            />
            <Row
              theme={theme}
              icon="slash"
              label="Blocked contacts"
              value={blockedPeople.length ? String(blockedPeople.length) : 'None'}
              onPress={() => navigation.navigate('BlockedContacts')}
            />
            <Row theme={theme} icon="lock" label="Security" onPress={() => comingSoon('Security')} soon last />
          </Section>

          {/* ------------ chats ------------ */}
          <Section title="Chats" theme={theme}>
            <Row
              theme={theme}
              icon="moon"
              label="Dark mode"
              value={labelFor(APPEARANCE_OPTIONS, prefs.appearance)}
              onPress={() => openSheet('appearance', 'Dark mode', APPEARANCE_OPTIONS)}
            />
            <Row
              theme={theme}
              icon="type"
              label="Text size"
              value={labelFor(TEXT_SIZES, prefs.textSize)}
              onPress={() => openSheet('textSize', 'Text size', TEXT_SIZES)}
            />
            <Row
              theme={theme}
              icon="corner-down-left"
              label="Enter key sends"
              value="Press enter to send a message"
              right={sw('enterToSend')}
              onPress={toggle('enterToSend')}
            />
            <Row
              theme={theme}
              icon="mail"
              label="Love letter style"
              value={
                prefs.letterTicks !== false
                  ? 'Letters instead of ticks, and “writing you a letter…” while they type'
                  : 'Classic ✓ and ✓✓ ticks, and “typing…”'
              }
              right={sw('letterTicks')}
              onPress={toggle('letterTicks')}
            />
            {driveBackupSupported && (
              <Row
                theme={theme}
                icon="upload-cloud"
                label="Chat backup"
                value={
                  backupProblem(backup)?.short ||
                  (backup?.account ? `Last backup: ${backupTime(backup.lastBackupAt)}` : 'Back up your chats to Google Drive')
                }
                warn={!!backupProblem(backup)}
                onPress={() => navigation.navigate('ChatBackup')}
              />
            )}
            <Row
              theme={theme}
              icon="download"
              label="Auto-download photos"
              value="When off, tap a photo to load it"
              right={sw('autoDownload')}
              onPress={toggle('autoDownload')}
              last
            />
          </Section>

          {/* ------------ notifications ------------ */}
          <Section title="Notifications" theme={theme}>
            <Row
              theme={theme}
              icon="bell"
              label="Message notifications"
              value="Calls always ring"
              right={sw('msgNotifications')}
              onPress={toggle('msgNotifications')}
            />
            <Row
              theme={theme}
              icon="volume-2"
              label="Notification sound"
              right={sw('sound')}
              onPress={toggle('sound')}
            />
            <Row theme={theme} icon="smartphone" label="Vibrate" right={sw('vibrate')} onPress={toggle('vibrate')} />
            {Platform.OS === 'android' && (
              <Row
                theme={theme}
                icon="heart"
                label="Love sounds"
                value="A soft heartbeat chime for hugs, kisses and love reactions"
                right={sw('loveSounds')}
                onPress={toggle('loveSounds')}
              />
            )}
            <Row
              theme={theme}
              icon="message-square"
              label="Message preview"
              value="Show message text in notifications"
              right={sw('preview')}
              onPress={toggle('preview')}
              last
            />
          </Section>

          {/* ------------ help ------------ */}
          <Section title="Help and community" theme={theme}>
            <Row theme={theme} icon="share-2" label="Invite friends" onPress={inviteFriends} />
            <Row theme={theme} icon="help-circle" label="Help center" onPress={() => comingSoon('Help center')} soon />
            <Row theme={theme} icon="mail" label="Contact support" value={SUPPORT_EMAIL} onPress={contactSupport} />
            <Row theme={theme} icon="star" label="Rate Flick" onPress={() => comingSoon('Rating')} soon last />
          </Section>

          {/* ------------ manage ------------ */}
          <Section title="Manage" theme={theme}>
            <Row theme={theme} icon="refresh-ccw" label="Reset settings" onPress={handleReset} />
            <Row theme={theme} icon="log-out" label="Log out" onPress={handleLogout} danger />
            <Row theme={theme} icon="trash-2" label="Delete account" onPress={handleDeleteAccount} danger last />
          </Section>

          <Text style={[styles.version, { color: theme.muted, fontSize: 12 * theme.scale }]}>
            Flick {APP_VERSION}
          </Text>
        </View>
      </ScrollView>

      {/* ------------ toast ------------ */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.toast,
          {
            opacity: toastAnim,
            bottom: tabBarClearance(insets) + 12,
            transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
          },
        ]}
      >
        <Text style={styles.toastText}>{toast}</Text>
      </Animated.View>

      {/* ------------ option picker (centered pop-up) ------------ */}
      <AppDialog
        visible={!!sheet}
        title={sheet?.title}
        options={sheet?.options}
        selected={sheet ? prefs[sheet.key] : undefined}
        onSelect={pickSheetOption}
        buttons={[{ text: 'Cancel', style: 'cancel' }]}
        onClose={() => setSheet(null)}
      />
    </SafeAreaView>
  );
}

/* ------------------------------- styles ------------------------------ */

const makeStyles = (t) => StyleSheet.create({
  container: { flex: 1, backgroundColor: t.header },

  header: {
    height: 56,
    paddingHorizontal: 20,
    justifyContent: 'center',
    backgroundColor: t.header,
  },
  headerTitle: { color: t.headerText, fontSize: 24, fontWeight: '800' },

  /* hero: the negative margin + padding trick keeps the dark colour visible when iOS bounces */
  hero: {
    backgroundColor: t.header,
    marginTop: -1000,
    paddingTop: 1000 + 8,
    paddingBottom: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  avatarWrap: { marginBottom: 14 },
  avatar: {
    width: 104,
    height: 104,
    borderRadius: 52,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    borderWidth: 3,
    borderColor: t.dark ? t.border : t.surface,
  },
  avatarImg: { width: 104, height: 104 },
  avatarText: { color: t.brandText, fontWeight: '800', fontSize: 34 },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 2,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: t.brand,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: t.header,
  },
  heroName: { color: t.headerText, fontSize: 26, fontWeight: '800', maxWidth: '90%' },
  heroPhone: { color: t.headerMuted, fontSize: 14, marginTop: 4 },

  quoteBubble: {
    marginTop: 18,
    maxWidth: '92%',
    backgroundColor: t.brand,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 20,
    borderTopLeftRadius: 6,
  },
  quoteText: { color: t.brandText, fontSize: 15, fontWeight: '600' },

  heroActions: { flexDirection: 'row', marginTop: 22 },
  heroBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: t.brand,
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 21,
    marginRight: 10,
  },
  heroBtnPrimaryText: { color: t.brandText, fontWeight: '700', fontSize: 14, marginLeft: 8 },
  heroBtnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 21,
    backgroundColor: t.glass,
    borderWidth: 1,
    borderColor: t.dark ? t.border : t.glassBorder,
  },
  heroBtnGhostText: { color: t.headerText, fontWeight: '700', fontSize: 14, marginLeft: 8 },

  /* body */
  body: { paddingHorizontal: 16, paddingTop: 24 },
  section: { marginBottom: 22 },
  sectionTitle: { fontWeight: '700', marginLeft: 8, marginBottom: 8 },
  group: { borderRadius: 20, overflow: 'hidden' },

  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14 },
  tile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  rowBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 62,
    paddingRight: 16,
    paddingVertical: 10,
  },
  rowTextWrap: { flex: 1, paddingRight: 8 },
  rowLabel: { fontWeight: '600' },
  rowValue: { marginTop: 2 },
  rowSoon: { opacity: 0.55 },
  soonBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: t.surfaceAlt },
  soonBadgeText: { fontWeight: '700', color: t.muted },

  version: { textAlign: 'center', marginTop: 4 },

  /* toast */
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: t.inverseSurface,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 22,
    borderWidth: t.dark ? StyleSheet.hairlineWidth : 0,
    borderColor: t.border,
  },
  toastText: { color: t.inverseText, fontSize: 14, fontWeight: '600' },

});