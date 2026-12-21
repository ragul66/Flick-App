import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  StatusBar,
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
import { usePreferences, useTheme, useThemedStyles, DEFAULT_PREFS } from '../theme/ThemeProvider';
import AppDialog from '../components/AppDialog';
import { appAlert } from '../services/dialog';
import { INVITE_MESSAGE } from '../services/contactSync';
import { backupProblem, driveBackupSupported, getBackupState, subscribeBackup } from '../services/backup';
import { backupTime } from './ChatBackupScreen';
import { useBlockedPeople } from '../services/blocking';
import { appLockLabel, useAppLock } from '../services/appLock';
import { FIXED, FW, RADIUS, SECTION_LABEL, SIZE, SPACE, TYPE } from '../theme/theme';
import Avatar from '../components/Avatar';
import { ProfilePhotoViewer } from './chat/MediaViewers';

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

const HERO_AVATAR = 104;

/* ---------------------------- small pieces --------------------------- */

function Section({ title, children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.group}>{children}</View>
    </View>
  );
}

// `soon`: a feature that doesn't exist yet. The row is dimmed with a "Coming soon" badge
// (no chevron), so it never looks like it opens something.
// `warn`: the subtitle is shown in red with a warning sign (something there needs the person)
function Row({ icon, label, value, onPress, right, danger, warn, last, soon }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity
      activeOpacity={0.6}
      onPress={onPress}
      disabled={!onPress}
      style={styles.row}
      accessibilityRole="button"
      accessibilityState={soon ? { disabled: true } : undefined}
      accessibilityHint={soon ? 'Coming soon' : undefined}
    >
      <View style={[styles.tile, soon && styles.tileSoon, danger && styles.tileDanger]}>
        <CustomIcon name={icon} size={SIZE.icon - 2} color={danger ? theme.danger : soon ? theme.muted : theme.brandStrong} />
      </View>
      <View style={[styles.rowBody, !last && styles.rowLine]}>
        <View style={styles.rowTextWrap}>
          <Text style={[styles.rowLabel, soon && styles.rowLabelSoon, danger && styles.rowLabelDanger]}>{label}</Text>
          {!!value && (
            <Text style={[styles.rowValue, warn && styles.rowValueWarn]} numberOfLines={2}>
              {warn ? `⚠ ${value}` : value}
            </Text>
          )}
        </View>
        {soon ? (
          <View style={styles.soonBadge}>
            <Text style={styles.soonBadgeText}>Coming soon</Text>
          </View>
        ) : right !== undefined ? (
          right
        ) : onPress ? (
          <CustomIcon name="chevron-right" size={SIZE.icon - 2} color={theme.muted} />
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
  const [photoOpen, setPhotoOpen] = useState(false); // my photo, full screen

  const { prefs, theme, updatePref: savePref, resetPrefs } = usePreferences();
  const blockedPeople = useBlockedPeople();
  const { state: lockState } = useAppLock();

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
      thumbColor={FIXED.white}
      ios_backgroundColor={theme.track}
    />
  );
  const toggle = (key) => () => updatePref(key, !prefs[key]);

  /* ------------------------------ render ------------------------------ */

  const avatarUri = profile.avatar_url ? getResolvedAvatarUrl(profile.avatar_url) : null;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar backgroundColor={theme.hero} barStyle={theme.heroBar} />

      <View style={styles.header}>
        <HeaderBack navigation={navigation} />
        <Text style={styles.headerTitle}>Settings</Text>
      </View>

      <ScrollView
        style={styles.scroll}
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
        contentContainerStyle={{ paddingBottom: tabBarClearance(insets) + SPACE.xl }}
      >
        {/* ------------ hero ------------ */}
        <View style={styles.hero}>
          {/* The photo opens full screen; the camera changes it */}
          <View style={styles.avatarWrap}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={avatarUri ? () => setPhotoOpen(true) : openEditProfile}
              accessibilityRole="imagebutton"
              accessibilityLabel={avatarUri ? 'View your profile photo' : 'Add a profile photo'}
            >
              <Avatar
                name={profile.username}
                color={profile.avatar_color || theme.brand}
                url={avatarUri}
                size={HERO_AVATAR}
                style={styles.avatarRing}
              />
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={openEditProfile}
              style={styles.cameraBadge}
              hitSlop={SPACE.md}
              accessibilityRole="button"
              accessibilityLabel="Change profile photo"
            >
              <CustomIcon name="camera" size={SIZE.iconSm - 2} color={theme.brandText} />
            </TouchableOpacity>
          </View>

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
            <TouchableOpacity activeOpacity={0.8} onPress={openEditProfile} style={styles.heroBtnPrimary} accessibilityRole="button">
              <CustomIcon name="edit-2" size={SIZE.iconSm} color={theme.brandText} />
              <Text style={styles.heroBtnPrimaryText}>Edit profile</Text>
            </TouchableOpacity>
            <TouchableOpacity activeOpacity={0.8} onPress={inviteFriends} style={styles.heroBtnGhost} accessibilityRole="button">
              <CustomIcon name="share-2" size={SIZE.iconSm} color={theme.headerText} />
              <Text style={styles.heroBtnGhostText}>Invite friends</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.body}>
          {/* ------------ account & privacy ------------ */}
          <Section title="Account and privacy">
            <Row
             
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
             
              icon="check-circle"
              label="Read receipts"
              value={
                prefs.readReceipts
                  ? 'Let people see when you’ve read their messages'
                  : 'Off · read receipts are hidden while off (past ones stay)'
              }
              right={sw('readReceipts')}
              onPress={toggle('readReceipts')}
            />
            <Row
             
              icon="slash"
              label="Blocked contacts"
              value={blockedPeople.length ? String(blockedPeople.length) : 'None'}
              onPress={() => navigation.navigate('BlockedContacts')}
            />
            <Row icon="lock" label="App lock" value={appLockLabel(lockState)} onPress={() => navigation.navigate('AppLock')} last />
          </Section>

          {/* ------------ chats ------------ */}
          <Section title="Chats">
            <Row
             
              icon="moon"
              label="Dark mode"
              value={labelFor(APPEARANCE_OPTIONS, prefs.appearance)}
              onPress={() => openSheet('appearance', 'Dark mode', APPEARANCE_OPTIONS)}
            />
            <Row
             
              icon="type"
              label="Text size"
              value={labelFor(TEXT_SIZES, prefs.textSize)}
              onPress={() => openSheet('textSize', 'Text size', TEXT_SIZES)}
            />
            <Row
             
              icon="corner-down-left"
              label="Enter key sends"
              value="Press enter to send a message"
              right={sw('enterToSend')}
              onPress={toggle('enterToSend')}
            />
            <Row
             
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
             
              icon="download"
              label="Auto-download photos"
              value="When off, tap a photo to load it"
              right={sw('autoDownload')}
              onPress={toggle('autoDownload')}
              last
            />
          </Section>

          {/* ------------ notifications ------------ */}
          <Section title="Notifications">
            <Row
             
              icon="bell"
              label="Message notifications"
              value="Calls always ring"
              right={sw('msgNotifications')}
              onPress={toggle('msgNotifications')}
            />
            <Row
             
              icon="volume-2"
              label="Notification sound"
              right={sw('sound')}
              onPress={toggle('sound')}
            />
            <Row icon="smartphone" label="Vibrate" right={sw('vibrate')} onPress={toggle('vibrate')} />
            {Platform.OS === 'android' && (
              <Row
               
                icon="heart"
                label="Love sounds"
                value="A soft heartbeat chime for hugs, kisses and love reactions"
                right={sw('loveSounds')}
                onPress={toggle('loveSounds')}
              />
            )}
            <Row
             
              icon="message-square"
              label="Message previews"
              value="Show message text in notifications"
              right={sw('preview')}
              onPress={toggle('preview')}
              last
            />
          </Section>

          {/* ------------ help ------------ */}
          <Section title="Help and community">
            <Row icon="share-2" label="Invite friends" onPress={inviteFriends} />
            <Row icon="help-circle" label="Help center" onPress={() => comingSoon('Help center')} soon />
            <Row icon="mail" label="Contact support" value={SUPPORT_EMAIL} onPress={contactSupport} />
            <Row icon="star" label="Rate Flick" onPress={() => comingSoon('Rating')} soon last />
          </Section>

          {/* ------------ manage ------------ */}
          <Section title="Manage">
            <Row icon="refresh-ccw" label="Reset settings" onPress={handleReset} />
            <Row icon="log-out" label="Log out" onPress={handleLogout} danger />
            <Row icon="trash-2" label="Delete account" onPress={handleDeleteAccount} danger last />
          </Section>

          <Text style={styles.version}>
            Flick {APP_VERSION}
          </Text>
        </View>
      </ScrollView>

      {/* ------------ my photo, full screen ------------ */}
      <ProfilePhotoViewer
        visible={photoOpen}
        name={profile.username || 'Flick User'}
        url={avatarUri}
        color={profile.avatar_color || theme.brand}
        onClose={() => setPhotoOpen(false)}
        onEdit={() => {
          setPhotoOpen(false);
          openEditProfile();
        }}
      />

      {/* ------------ toast ------------ */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.toast,
          {
            opacity: toastAnim,
            bottom: tabBarClearance(insets) + SPACE.md,
            transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [SPACE.md, 0] }) }],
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
  container: { flex: 1, backgroundColor: t.hero },
  scroll: { backgroundColor: t.canvas },

  header: {
    height: SIZE.header,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.lg,
    backgroundColor: t.hero,
  },
  headerTitle: { ...TYPE.title, color: t.heroText },

  /* hero: the negative margin + padding trick keeps the dark colour visible when iOS bounces */
  hero: {
    backgroundColor: t.hero,
    marginTop: -1000,
    paddingTop: 1000 + SPACE.sm,
    paddingBottom: SPACE.xl + SPACE.xs,
    paddingHorizontal: SPACE.lg,
    alignItems: 'center',
    borderBottomLeftRadius: SPACE.xxl,
    borderBottomRightRadius: SPACE.xxl,
  },
  avatarWrap: { marginBottom: SPACE.md },
  avatarRing: { borderWidth: 3, borderColor: t.surface },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: SPACE.xxs,
    width: SPACE.xxl,
    height: SPACE.xxl,
    borderRadius: RADIUS.pill,
    backgroundColor: t.brand,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: t.hero,
  },
  heroName: { ...TYPE.largeTitle, color: t.heroText, maxWidth: '90%' },
  heroPhone: { ...TYPE.subhead, color: t.heroMuted, marginTop: SPACE.xs },

  // your status, shown like a message you sent (a bubble, not another button)
  quoteBubble: {
    marginTop: SPACE.lg,
    maxWidth: '92%',
    backgroundColor: t.bubbleMe,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.sm + SPACE.xxs,
    borderRadius: RADIUS.bubble,
    borderTopLeftRadius: RADIUS.xs,
  },
  quoteText: { ...TYPE.body, ...FW.semibold, color: t.bubbleMeText },

  heroActions: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.xl },
  heroBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    backgroundColor: t.brand,
    paddingHorizontal: SPACE.lg,
    height: SIZE.hit,
    borderRadius: RADIUS.pill,
  },
  heroBtnPrimaryText: { ...TYPE.subhead, ...FW.bold, color: t.brandText },
  heroBtnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    height: SIZE.hit,
    borderRadius: RADIUS.pill,
    backgroundColor: t.heroField,
    borderWidth: 1,
    borderColor: t.heroBorder,
  },
  heroBtnGhostText: { ...TYPE.subhead, ...FW.bold, color: t.heroText },

  /* body */
  body: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.xl },
  section: { marginBottom: SPACE.xl },
  // the same section label as You (MeScreen)
  sectionTitle: { ...SECTION_LABEL, color: t.brandStrong, marginLeft: SPACE.xs, marginBottom: SPACE.sm },
  group: { backgroundColor: t.surface, borderRadius: RADIUS.card, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, overflow: 'hidden' },

  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: SPACE.md },
  tile: {
    width: SIZE.hit - SPACE.sm,
    height: SIZE.hit - SPACE.sm,
    borderRadius: RADIUS.md,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACE.md,
    backgroundColor: t.brandSoft,
  },
  tileDanger: { backgroundColor: t.dangerSoft },
  rowBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: SIZE.header + SPACE.xs,
    paddingRight: SPACE.lg,
    paddingVertical: SPACE.sm,
  },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.divider },
  rowTextWrap: { flex: 1, paddingRight: SPACE.sm },
  rowLabel: { ...t.type.callout, ...FW.semibold, color: t.text },
  rowLabelDanger: { color: t.danger },
  rowValue: { ...t.type.footnote, color: t.muted, marginTop: SPACE.xxs },
  rowValueWarn: { color: t.danger },
  tileSoon: { backgroundColor: t.surfaceAlt },
  rowLabelSoon: { color: t.muted },
  soonBadge: { paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xxs, borderRadius: RADIUS.sm, backgroundColor: t.surfaceAlt },
  soonBadgeText: { ...t.type.micro, ...FW.bold, color: t.muted },

  version: { ...t.type.caption, ...FW.regular, color: t.muted, textAlign: 'center', marginTop: SPACE.xs },

  /* toast */
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: t.inverseSurface,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.sm + SPACE.xxs,
    borderRadius: RADIUS.pill,
    borderWidth: t.dark ? StyleSheet.hairlineWidth : 0,
    borderColor: t.border,
  },
  toastText: { ...TYPE.subhead, ...FW.semibold, color: t.inverseText },
});
