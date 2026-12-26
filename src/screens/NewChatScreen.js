import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  SectionList,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import CustomIcon from '../components/CustomIcon';
import GlassBackdrop from '../components/GlassBackdrop';
import KeyboardAvoider from '../components/KeyboardAvoider';
import { MiniAvatar, initialsOf } from '../components/GroupBits';
import { checkNumbersOnFlickApi, getAuthSession } from '../services/api';
import { nameFor, useCouple } from '../services/couple';
import {
  INVITE_MESSAGE,
  displayName,
  getCachedContactsOnFlick,
  getContactsPermission,
  normalizePhone,
  openAppSettings,
  requestContactsPermission,
  forgetContactsOnFlick,
  syncContactsWithFlick,
} from '../services/contactSync';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { TYPE } from '../theme/theme';

/**
 * "Select contact" (the new-chat button): your phone contacts who are on Flick, a way to chat
 * with a number that isn't saved, and an invite list for contacts who aren't on Flick yet.
 * Only contacts' phone numbers are checked with the server (see services/contactSync).
 */
export default function NewChatScreen({ navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);

  const [permission, setPermission] = useState(null); // null while checking | 'granted' | 'denied' | 'blocked'
  const [onFlick, setOnFlick] = useState([]);
  const [others, setOthers] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncError, setSyncError] = useState(''); // why the last check failed
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [numberOpen, setNumberOpen] = useState(false);
  const [number, setNumber] = useState('');
  const [numberError, setNumberError] = useState('');
  const [notOnFlick, setNotOnFlick] = useState(null); // the typed number, when it has no Flick account
  const [checkingNumber, setCheckingNumber] = useState(false);
  const permissionRef = useRef(null);
  const { couple } = useCouple({ refresh: false });
  const nameOf = useCallback((u) => nameFor(couple, u, displayName(u)), [couple]); // as I see them

  const sync = useCallback(async () => {
    setSyncing(true);
    setSyncError('');
    try {
      const result = await syncContactsWithFlick();
      setOnFlick(result.onFlick);
      setOthers(result.others);
    } catch (e) {
      console.warn('Contact sync failed:', e?.message);
      setSyncError(
        e?.status === 429
          ? 'You’ve checked a lot of numbers today. Try again tomorrow.'
          : 'Couldn’t check your contacts. Tap to try again.'
      );
    } finally {
      setSyncing(false);
      setRefreshing(false);
    }
  }, []);

  const applyPermission = useCallback(
    (status) => {
      const was = permissionRef.current;
      permissionRef.current = status;
      setPermission(status);
      if (status === 'granted' && was !== 'granted') sync();
      if (status !== 'granted') {
        // Access was turned off: don't keep showing (or storing) names from your contacts
        setOnFlick([]);
        setOthers([]);
        forgetContactsOnFlick();
      }
    },
    [sync]
  );

  // Last result first (instant, works offline), then ask for access if needed and refresh
  useEffect(() => {
    let alive = true;
    getCachedContactsOnFlick().then((cached) => {
      if (alive && cached.length && permissionRef.current !== 'denied' && permissionRef.current !== 'blocked') {
        setOnFlick((prev) => (prev.length ? prev : cached));
      }
    });
    (async () => {
      let status = await getContactsPermission().catch(() => 'denied');
      if (status === 'denied') status = await requestContactsPermission().catch(() => 'denied');
      if (alive) applyPermission(status);
    })();
    return () => {
      alive = false;
    };
  }, [applyPermission]);

  // Coming back from Settings with access turned on
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && permissionRef.current !== 'granted') {
        getContactsPermission()
          .then(applyPermission)
          .catch(() => {});
      }
    });
    return () => sub.remove();
  }, [applyPermission]);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setQuery('');
  }, []);

  useEffect(() => {
    if (!searchOpen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSearch();
      return true;
    });
    return () => sub.remove();
  }, [searchOpen, closeSearch]);

  const askPermission = async () => {
    if (permission === 'blocked') {
      openAppSettings();
      return;
    }
    applyPermission(await requestContactsPermission().catch(() => 'denied'));
  };

  /* ---- actions ---- */

  // Replace this screen, so Back from the chat goes to the chat list. Named (and initialled)
  // as in your contacts.
  const openChat = (user) => {
    const name = displayName(user);
    navigation.replace('ChatDetail', { chat: { ...user, name, avatar: initialsOf(name) } });
  };

  const invite = async (phone) => {
    const body = encodeURIComponent(INVITE_MESSAGE);
    try {
      await Linking.openURL(`sms:${phone}${Platform.OS === 'ios' ? '&' : '?'}body=${body}`);
    } catch (_) {
      Share.share({ message: INVITE_MESSAGE }).catch(() => {});
    }
  };

  const chatWithNumber = async () => {
    const phone = normalizePhone(number);
    setNotOnFlick(null);
    if (!phone) {
      setNumberError('Enter a valid mobile number.');
      return;
    }
    const me = getAuthSession()?.user;
    if (phone === normalizePhone(me?.phone_number || me?.id)) {
      setNumberError('That’s your own number.');
      return;
    }
    const known = onFlick.find((u) => normalizePhone(u.phone_number) === phone);
    if (known) {
      openChat(known);
      return;
    }
    setCheckingNumber(true);
    try {
      const [user] = await checkNumbersOnFlickApi([phone]);
      if (user) {
        const saved = others.find((c) => c.numbers.includes(phone));
        openChat({ ...user, contact_name: saved?.name || null });
      } else {
        setNotOnFlick(phone);
      }
    } catch (e) {
      setNumberError(
        e?.status === 429
          ? 'You’ve checked a lot of numbers today. Try again tomorrow.'
          : 'Couldn’t check that number. Check your connection and try again.'
      );
    } finally {
      setCheckingNumber(false);
    }
  };

  /* ---- list ---- */

  const q = query.trim().toLowerCase();
  const digits = query.replace(/\D/g, '');
  const sections = useMemo(() => {
    const matches = (name, phones) =>
      !q || name.toLowerCase().includes(q) || (digits.length >= 3 && phones.some((p) => p.includes(digits)));
    const flickRows = onFlick.filter((u) => [displayName(u), nameOf(u)].some((n) => matches(n, [String(u.phone_number || '')])));
    const inviteRows = others.filter((c) => matches(c.name, c.numbers));
    const list = [];
    if (flickRows.length || (!q && permission === 'granted' && !syncing && !syncError)) {
      list.push({ key: 'flick', title: 'Contacts on Flick', data: flickRows.length ? flickRows : [{ empty: true }] });
    }
    if (inviteRows.length) list.push({ key: 'invite', title: 'Invite to Flick', data: inviteRows });
    return list;
  }, [onFlick, others, q, digits, permission, syncing, syncError, nameOf]);

  const renderItem = ({ item, section }) => {
    if (item.empty) {
      return (
        <Text style={styles.sectionEmpty}>
          None of your contacts are on Flick yet. Invite them below, or chat with a number above.
        </Text>
      );
    }
    if (section.key === 'flick') {
      return (
        <Pressable
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
          onPress={() => openChat(item)}
          accessibilityRole="button"
          accessibilityLabel={`Chat with ${nameOf(item)}`}
        >
          <MiniAvatar name={displayName(item)} color={item.avatar_color} url={item.avatar_url} size={46} />
          <View style={styles.rowText}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {nameOf(item)}
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {item.quote || item.phone_number}
            </Text>
          </View>
        </Pressable>
      );
    }
    return (
      <View style={styles.row}>
        <MiniAvatar name={item.name} color={theme.muted} size={46} />
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.rowSub} numberOfLines={1}>
            {item.display || item.numbers[0]}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.inviteBtn}
          onPress={() => invite(item.numbers[0])}
          activeOpacity={0.7}
          accessibilityLabel={`Invite ${item.name} to Flick`}
        >
          <Text style={styles.inviteText}>Invite</Text>
        </TouchableOpacity>
      </View>
    );
  };

  const listHeader = (
    <View>
      {!q && (
        <>
          <ActionRow
            icon="users"
            title="New group"
            onPress={() => navigation.replace('NewGroup')}
            styles={styles}
            theme={theme}
          />
          <ActionRow
            icon="phone"
            title="Chat with a number"
            sub="For someone who isn’t in your contacts"
            onPress={() => {
              setNumberOpen((v) => !v);
              setNumberError('');
              setNotOnFlick(null);
            }}
            open={numberOpen}
            styles={styles}
            theme={theme}
          />
          {numberOpen && (
            <View style={styles.numberPanel}>
              <View style={[styles.numberRow, !!numberError && styles.numberRowError]}>
                <Text style={styles.countryCode}>🇮🇳 +91</Text>
                <TextInput
                  style={styles.numberInput}
                  placeholder="Mobile number"
                  placeholderTextColor={theme.placeholder}
                  keyboardType="phone-pad"
                  value={number}
                  onChangeText={(t) => {
                    setNumber(t);
                    setNumberError('');
                    setNotOnFlick(null);
                  }}
                  maxLength={16}
                  autoFocus
                  returnKeyType="go"
                  onSubmitEditing={chatWithNumber}
                />
                <TouchableOpacity
                  style={styles.numberGo}
                  onPress={chatWithNumber}
                  disabled={checkingNumber}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Start chat"
                >
                  {checkingNumber ? (
                    <ActivityIndicator size="small" color={theme.brandText} />
                  ) : (
                    <CustomIcon name="arrow-right" size={20} color={theme.brandText} />
                  )}
                </TouchableOpacity>
              </View>
              {!!numberError && <Text style={styles.numberError}>{numberError}</Text>}
              {!!notOnFlick && (
                <View style={styles.notOnFlick}>
                  <Text style={styles.notOnFlickText}>{notOnFlick} isn’t on Flick yet.</Text>
                  <TouchableOpacity onPress={() => invite(notOnFlick)} activeOpacity={0.7}>
                    <Text style={styles.inviteText}>Invite</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}
        </>
      )}

      {(permission === 'denied' || permission === 'blocked') && (
        <View style={styles.permissionCard}>
          <View style={styles.permissionIcon}>
            <CustomIcon name="users" size={22} color={theme.brandText} />
          </View>
          <Text style={styles.permissionTitle}>Find your contacts on Flick</Text>
          <Text style={styles.permissionText}>
            Allow access to your contacts to see who’s on Flick. Only phone numbers are checked; names stay on
            your phone.
          </Text>
          <TouchableOpacity style={styles.permissionBtn} onPress={askPermission} activeOpacity={0.85}>
            <Text style={styles.permissionBtnText}>
              {permission === 'blocked' ? 'Open settings' : 'Allow access'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {!!syncError && (
        <TouchableOpacity style={styles.errorBanner} onPress={sync} activeOpacity={0.8}>
          <CustomIcon name="alert-circle" size={16} color={theme.danger} />
          <Text style={styles.errorBannerText}>{syncError}</Text>
        </TouchableOpacity>
      )}

      {syncing && !refreshing && onFlick.length === 0 && (
        <View style={styles.syncingRow}>
          <ActivityIndicator size="small" color={theme.brand} />
          <Text style={styles.syncingText}>Checking which contacts are on Flick…</Text>
        </View>
      )}
    </View>
  );

  const listEmpty =
    q && !syncing ? (
      <View style={styles.empty}>
        <CustomIcon name="search" size={28} color={theme.muted} />
        <Text style={styles.emptyTitle}>No contacts found</Text>
        <Text style={styles.emptyText}>To chat with a number that isn’t saved, use “Chat with a number”.</Text>
      </View>
    ) : null;

  const subtitle = syncing
    ? 'Checking contacts…'
    : permission === 'granted' || onFlick.length
      ? `${onFlick.length} ${onFlick.length === 1 ? 'contact' : 'contacts'} on Flick`
      : 'Start a new chat';

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
      <StatusBar backgroundColor={theme.header} barStyle={theme.statusBar} />
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={searchOpen ? closeSearch : () => navigation.goBack()}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={searchOpen ? 'Close search' : 'Back'}
        >
          <CustomIcon name="arrow-left" size={22} color={theme.headerText} />
        </TouchableOpacity>
        {searchOpen ? (
          <TextInput
            style={styles.headerSearch}
            placeholder="Search name or number"
            placeholderTextColor={theme.headerMuted}
            value={query}
            onChangeText={setQuery}
            autoFocus
            returnKeyType="search"
          />
        ) : (
          <>
            <View style={styles.headerTitles}>
              <Text style={styles.headerTitle}>Select contact</Text>
              <Text style={styles.headerSub}>{subtitle}</Text>
            </View>
            <TouchableOpacity
              style={styles.headerBtn}
              onPress={() => setSearchOpen(true)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Search"
            >
              <CustomIcon name="search" size={21} color={theme.headerText} />
            </TouchableOpacity>
          </>
        )}
      </View>

      <KeyboardAvoider style={styles.body}>
        <SectionList
          sections={sections}
          keyExtractor={(item, index) => String(item.id || item.key || `empty_${index}`)}
          renderItem={renderItem}
          renderSectionHeader={({ section }) => <Text style={styles.sectionTitle}>{section.title}</Text>}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={listEmpty}
          ListFooterComponent={
            permission === 'granted' ? (
              <View style={styles.privacyNote}>
                <CustomIcon name="lock" size={12} color={theme.muted} />
                <Text style={styles.privacyText}>
                  Only phone numbers are checked with Flick. Contact names stay on your phone; Flick Web shows
                  your contacts on Flick with their Flick names.
                </Text>
              </View>
            ) : null
          }
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={20}
          refreshControl={
            permission === 'granted' ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  sync();
                }}
                tintColor={theme.brand}
                colors={[theme.brand]}
              />
            ) : undefined
          }
        />
      </KeyboardAvoider>
    </SafeAreaView>
  );
}

function ActionRow({ icon, title, sub, onPress, open, styles, theme }) {
  return (
    <Pressable style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} onPress={onPress} accessibilityRole="button">
      <View style={styles.actionIcon}>
        <CustomIcon name={icon} size={20} color={theme.brandText} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {!!sub && <Text style={styles.rowSub}>{sub}</Text>}
      </View>
      {open !== undefined && (
        <CustomIcon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={theme.muted} />
      )}
    </Pressable>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    // Header colour behind the status bar; the page itself is white
    container: { flex: 1, backgroundColor: t.header },
    body: { flex: 1, backgroundColor: t.surface },
    listContent: { paddingTop: 6 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: 'transparent', // the glowing GlassBackdrop shows through
      paddingHorizontal: 8,
      paddingVertical: 10,
      minHeight: 60,
    },
    headerBtn: { padding: 8, marginRight: 6 },
    headerTitles: { flex: 1 },
    headerTitle: { ...TYPE.title, color: t.headerText },
    headerSub: { fontSize: 12.5, fontFamily: FONTS.regular, color: t.headerMuted, marginTop: 1 },
    headerSearch: { flex: 1, color: t.headerText, fontSize: 17, fontFamily: FONTS.regular, paddingVertical: 6 },

    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
    rowPressed: { backgroundColor: t.surfaceAlt },
    rowText: { flex: 1, marginLeft: 14 },
    rowTitle: { fontSize: 16, fontFamily: FONTS.bold, color: t.text },
    rowSub: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 2 },
    actionIcon: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },

    numberPanel: { paddingHorizontal: 16, paddingBottom: 8 },
    numberRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.surfaceAlt,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: 'transparent',
      paddingLeft: 12,
      height: 50,
    },
    numberRowError: { borderColor: t.danger },
    countryCode: { fontSize: 15, fontFamily: FONTS.bold, color: t.text, marginRight: 8 },
    numberInput: { flex: 1, color: t.text, fontSize: 16, fontFamily: FONTS.regular, paddingVertical: 0 },
    numberGo: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 4,
    },
    numberError: { color: t.danger, fontSize: 13, fontFamily: FONTS.regular, marginTop: 6, marginLeft: 4 },
    notOnFlick: { flexDirection: 'row', alignItems: 'center', marginTop: 8, marginLeft: 4 },
    notOnFlickText: { flex: 1, fontSize: 13.5, fontFamily: FONTS.regular, color: t.textSecondary },

    sectionTitle: {
      fontSize: 13,
      fontFamily: FONTS.bold,
      color: t.muted,
      paddingHorizontal: 16,
      paddingTop: 18,
      paddingBottom: 6,
    },
    sectionEmpty: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted, paddingHorizontal: 16, paddingVertical: 8, lineHeight: 20 },
    inviteBtn: { paddingHorizontal: 12, paddingVertical: 8 },
    inviteText: { fontSize: 14.5, fontFamily: FONTS.heavy, color: t.brandStrong },

    permissionCard: {
      margin: 16,
      padding: 18,
      borderRadius: 18,
      backgroundColor: t.brandPale,
      alignItems: 'center',
    },
    permissionIcon: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 10,
    },
    permissionTitle: { fontSize: 16, fontFamily: FONTS.heavy, color: t.text },
    permissionText: { fontSize: 13.5, fontFamily: FONTS.regular, color: t.textSecondary, textAlign: 'center', marginTop: 6, lineHeight: 19 },
    permissionBtn: {
      marginTop: 14,
      backgroundColor: t.brand,
      borderRadius: 22,
      paddingHorizontal: 22,
      paddingVertical: 10,
    },
    permissionBtnText: { fontSize: 14.5, fontFamily: FONTS.heavy, color: t.brandText },

    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: 16,
      marginTop: 12,
      padding: 12,
      borderRadius: 12,
      backgroundColor: t.dangerSoft,
    },
    errorBannerText: { flex: 1, marginLeft: 8, fontSize: 13.5, fontFamily: FONTS.regular, color: t.danger },
    syncingRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14 },
    syncingText: { marginLeft: 10, fontSize: 14, fontFamily: FONTS.regular, color: t.muted },

    empty: { alignItems: 'center', paddingTop: 50, paddingHorizontal: 32 },
    emptyTitle: { fontSize: 16, fontFamily: FONTS.heavy, color: t.text, marginTop: 10 },
    emptyText: { fontSize: 13.5, fontFamily: FONTS.regular, color: t.muted, textAlign: 'center', marginTop: 6, lineHeight: 19 },

    privacyNote: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
      paddingTop: 18,
      paddingBottom: 32,
    },
    privacyText: { fontSize: 12, fontFamily: FONTS.regular, color: t.muted, marginLeft: 6, textAlign: 'center' },
  });
