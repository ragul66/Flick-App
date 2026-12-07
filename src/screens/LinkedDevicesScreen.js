/**
 * Linked devices: use Flick in a browser (Flick Web). The browser shows an 8-character code;
 * typing it here links that browser to this account. Each browser can be logged out from here.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import CustomIcon from '../components/CustomIcon';
import GlassBackdrop from '../components/GlassBackdrop';
import KeyboardAvoider from '../components/KeyboardAvoider';
import {
  approveWebLinkApi,
  inspectWebLinkApi,
  listWebSessionsApi,
  logoutWebSessionApi,
} from '../services/api';
import { appAlert } from '../services/dialog';
import { serverDate } from '../services/time';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { TYPE } from '../theme/theme';

const CODE_LENGTH = 8;
const cleanCode = text => String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
const showCode = code => (code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

const lastActive = iso => {
  const d = serverDate(iso);
  if (isNaN(d.getTime())) return '';
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 2) return 'Active now';
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Last active today at ${time}`;
  return `Last active ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${time}`;
};

export default function LinkedDevicesScreen({ navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();

  const [sessions, setSessions] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false); // the list couldn't be fetched (not "no devices")
  const [refreshing, setRefreshing] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    const res = await listWebSessionsApi();
    if (res.ok) setSessions(res.data?.sessions || []);
    else setLoadFailed(true); // keep any list already shown
    setRefreshing(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const closeLink = () => {
    setLinkOpen(false);
    setCode('');
    setCodeError('');
  };

  const submitCode = async () => {
    if (code.length !== CODE_LENGTH || busy) {
      setCodeError('Enter the 8-character code shown in your browser.');
      return;
    }
    setBusy(true);
    const found = await inspectWebLinkApi(code);
    setBusy(false);
    if (!found.ok) {
      setCodeError(found.error);
      return;
    }
    const device = found.data?.device_name || 'a browser';
    // Stacked dialog: the last button shows on top
    appAlert(
      `Link ${device}?`,
      'It will be able to read and send your messages until you log it out. Only link a browser you’re using right now.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Link device',
          onPress: async () => {
            setBusy(true);
            const res = await approveWebLinkApi(code);
            setBusy(false);
            if (!res.ok) {
              setCodeError(res.error);
              return;
            }
            closeLink();
            load();
          },
        },
      ],
    );
  };

  const confirmLogout = s =>
    appAlert(`Log out ${s.device_name}?`, 'Flick will be signed out in that browser.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          const res = await logoutWebSessionApi(s.id);
          setBusy(false);
          if (!res.ok) appAlert('Couldn’t log out', res.error);
          load();
        },
      },
    ]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
      <StatusBar backgroundColor={theme.header} barStyle={theme.statusBar} />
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
        <Text style={styles.headerTitle}>Linked devices</Text>
        {busy && <ActivityIndicator color={theme.brand} style={{ marginRight: 12 }} />}
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 24 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            colors={[theme.brand]}
            tintColor={theme.brand}
          />
        }
      >
        <View style={styles.hero}>
          <View style={styles.heroIcon}>
            <CustomIcon name="monitor" size={44} color={theme.brandText} />
          </View>
          <Text style={styles.heroTitle}>Use Flick on your computer</Text>
          <Text style={styles.heroText}>
            Open Flick Web in your browser, then tap Link a device and type the code it shows.
          </Text>
          <TouchableOpacity style={styles.linkBtn} onPress={() => setLinkOpen(true)} activeOpacity={0.8}>
            <Text style={styles.linkBtnText}>Link a device</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Device status</Text>
          <Text style={styles.sectionHint}>Tap a device to log out.</Text>
          {sessions === null && !loadFailed && <ActivityIndicator color={theme.brand} style={{ marginVertical: 20 }} />}
          {loadFailed && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>
                {sessions === null
                  ? 'Couldn’t load your devices. Check your connection.'
                  : 'Couldn’t refresh your devices. This list may be out of date.'}
              </Text>
              <TouchableOpacity style={styles.retryBtn} onPress={load} activeOpacity={0.8} accessibilityRole="button">
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
            </View>
          )}
          {sessions?.length === 0 && <Text style={styles.empty}>No linked devices yet.</Text>}
          {sessions?.map(s => (
            <TouchableOpacity key={s.id} style={styles.row} onPress={() => confirmLogout(s)} activeOpacity={0.7}>
              <View style={styles.rowIcon}>
                <CustomIcon name="monitor" size={20} color={theme.text} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {s.device_name}
                </Text>
                <Text style={styles.rowSub}>{lastActive(s.last_active_at)}</Text>
              </View>
              <CustomIcon name="log-out" size={18} color={theme.muted} />
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.lockRow}>
          <CustomIcon name="lock" size={13} color={theme.muted} />
          <Text style={styles.lockText}>
            Logging out on this phone also logs out every linked browser.
          </Text>
        </View>
      </ScrollView>

      <Modal visible={linkOpen} transparent animationType="fade" onRequestClose={closeLink}>
        <KeyboardAvoider style={styles.modalWrap}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeLink} />
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Enter the code</Text>
            <Text style={styles.modalText}>Type the 8-character code shown in Flick Web on your computer.</Text>
            <TextInput
              style={[styles.codeInput, !!codeError && styles.codeInputError]}
              value={showCode(code)}
              onChangeText={t => {
                setCode(cleanCode(t));
                setCodeError('');
              }}
              placeholder="ABCD-EFGH"
              placeholderTextColor={theme.placeholder}
              autoCapitalize="characters"
              autoCorrect={false}
              autoFocus
              maxLength={CODE_LENGTH + 1}
              onSubmitEditing={submitCode}
              returnKeyType="done"
            />
            {!!codeError && <Text style={styles.codeError}>{codeError}</Text>}
            <View style={styles.modalButtons}>
              <TouchableOpacity style={styles.modalBtn} onPress={closeLink}>
                <Text style={styles.modalBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnPrimary, (code.length !== CODE_LENGTH || busy) && styles.disabled]}
                onPress={submitCode}
                disabled={busy}
              >
                {busy ? (
                  <ActivityIndicator color={theme.brandText} />
                ) : (
                  <Text style={[styles.modalBtnText, styles.modalBtnPrimaryText]}>Continue</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoider>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = t =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.header },
    scroll: { flex: 1, backgroundColor: t.canvas },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: 'transparent', // the glowing GlassBackdrop shows through
      paddingHorizontal: 8,
      paddingVertical: 12,
    },
    headerBtn: { padding: 8, marginRight: 6 },
    headerTitle: { ...TYPE.title, flex: 1, color: t.headerText },

    hero: {
      alignItems: 'center',
      backgroundColor: t.surface,
      paddingVertical: 28,
      paddingHorizontal: 24,
      marginBottom: 10,
    },
    heroIcon: {
      width: 96,
      height: 96,
      borderRadius: 48,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroTitle: { fontSize: 19, fontFamily: FONTS.heavy, color: t.text, marginTop: 16 },
    heroText: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted, textAlign: 'center', marginTop: 6, lineHeight: 20 },
    linkBtn: {
      marginTop: 18,
      backgroundColor: t.brand,
      borderRadius: 24,
      paddingVertical: 12,
      paddingHorizontal: 28,
    },
    linkBtnText: { color: t.brandText, fontFamily: FONTS.heavy, fontSize: 15 },

    section: { backgroundColor: t.surface, marginBottom: 10, paddingVertical: 8 },
    sectionTitle: { fontSize: 14, fontFamily: FONTS.heavy, color: t.text, paddingHorizontal: 16, paddingTop: 8 },
    sectionHint: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, paddingHorizontal: 16, paddingBottom: 6, marginTop: 2 },
    empty: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted, paddingHorizontal: 16, paddingVertical: 14 },
    errorBox: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
    errorText: { flex: 1, fontSize: 14, fontFamily: FONTS.regular, color: t.muted, marginRight: 12 },
    retryBtn: {
      backgroundColor: t.brand,
      borderRadius: 20,
      minHeight: 44,
      paddingHorizontal: 18,
      justifyContent: 'center',
    },
    retryBtnText: { color: t.brandText, fontFamily: FONTS.heavy, fontSize: 14 },
    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
    rowIcon: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: t.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 14,
    },
    rowBody: { flex: 1, marginRight: 8 },
    rowTitle: { fontSize: 15, fontFamily: FONTS.bold, color: t.text },
    rowSub: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 2 },

    lockRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, marginTop: 6 },
    lockText: { fontSize: 12, fontFamily: FONTS.regular, color: t.muted, marginLeft: 6, textAlign: 'center', flexShrink: 1 },

    modalWrap: { flex: 1, backgroundColor: t.overlay, justifyContent: 'center', padding: 24 },
    modalCard: { backgroundColor: t.elevated, borderRadius: 18, padding: 20 },
    modalTitle: { fontSize: 18, fontFamily: FONTS.heavy, color: t.text },
    modalText: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted, marginTop: 6, lineHeight: 20 },
    codeInput: {
      marginTop: 16,
      borderWidth: 1.5,
      borderColor: t.border,
      borderRadius: 12,
      paddingVertical: 12,
      fontSize: 24,
      fontFamily: FONTS.heavy,
      letterSpacing: 4,
      textAlign: 'center',
      color: t.text,
      backgroundColor: t.surfaceAlt,
    },
    codeInputError: { borderColor: t.danger },
    codeError: { color: t.danger, fontSize: 13, fontFamily: FONTS.regular, marginTop: 8 },
    modalButtons: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 18 },
    modalBtn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 20, marginLeft: 8, minWidth: 90, alignItems: 'center' },
    modalBtnPrimary: { backgroundColor: t.brand },
    modalBtnText: { fontSize: 15, fontFamily: FONTS.bold, color: t.textSecondary },
    modalBtnPrimaryText: { color: t.brandText },
    disabled: { opacity: 0.5 },
  });
