import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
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
import { MiniAvatar, initialsOf, isGroupChat } from '../components/GroupBits';
import { checkNumbersOnFlickApi, getAuthSession } from '../services/api';
import { displayName, getCachedContactsOnFlick, normalizePhone } from '../services/contactSync';
import {
  MAX_FORWARD_TARGETS,
  buildForwardTargets,
  forwardMessage,
  matchesQuery,
  targetKey,
} from '../services/forward';
import { nameFor, useCouple } from '../services/couple';
import { localStorageService } from '../services/localStorage';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { TYPE } from '../theme/theme';

/** What's being forwarded, in one line: "📷 Photo", "📄 report.pdf", or the text. */
const previewOf = (message) => {
  const meta = message?.metadata || {};
  if (meta.type === 'document') return `📄 ${meta.file_name || 'Document'}`;
  if (meta.type === 'audio') return '🎙️ Voice message';
  if (meta.type === 'image') return meta.caption ? `📷 ${meta.caption}` : '📷 Photo';
  if (meta.type === 'video') return meta.caption ? `🎥 ${meta.caption}` : '🎥 Video';
  if (meta.type === 'sticker') return '✨ Sticker';
  return String(message?.text || '');
};

/**
 * "Forward to…": pick up to 5 chats or people (your chats, your contacts on Flick, or anyone on
 * Flick by number, even someone you've never chatted with) and send them a copy.
 * Route params: { message: { text, metadata, forwarded? } (chat/chatHelpers.forwardPayload; `forwarded:
 * false` sends it as a new message, e.g. a sticker shared from another app), title? }.
 */
export default function ForwardScreen({ route, navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const message = route.params?.message;

  const [chats, setChats] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState([]); // targets, in the order they were picked
  const [found, setFound] = useState(null); // someone on Flick found by the typed number
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    const me = getAuthSession()?.user;
    Promise.all([
      localStorageService.getConversationListLocal(me?.id).catch(() => []),
      getCachedContactsOnFlick().catch(() => []),
    ]).then(([c, k]) => {
      if (!alive) return;
      setChats(Array.isArray(c) ? c : []);
      setContacts(Array.isArray(k) ? k : []);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const { recent, others } = useMemo(
    () => buildForwardTargets({ chats, contacts: found ? [...contacts, found] : contacts }),
    [chats, contacts, found]
  );
  const { couple } = useCouple({ refresh: false });
  const nameOf = (t) => nameFor(couple, t, t.name);
  const matches = (t) => matchesQuery(t, query) || matchesQuery({ ...t, name: nameOf(t) }, query);
  const shownRecent = recent.filter(matches);
  const shownOthers = others.filter(matches);
  const selectedKeys = new Set(selected.map((t) => t.key));

  // A number typed that matches nobody listed: offer to look it up on Flick
  const typedPhone = normalizePhone(query);
  const canCheckNumber = !!typedPhone && !shownRecent.length && !shownOthers.length;

  const toggle = (t) => {
    setNotice('');
    if (selectedKeys.has(t.key)) {
      setSelected((prev) => prev.filter((x) => x.key !== t.key));
    } else if (selected.length >= MAX_FORWARD_TARGETS) {
      setNotice(`You can forward to up to ${MAX_FORWARD_TARGETS} chats at once.`);
    } else {
      setSelected((prev) => [...prev, t]);
    }
  };

  const checkNumber = async () => {
    const me = getAuthSession()?.user;
    if (typedPhone === normalizePhone(me?.phone_number || me?.id)) {
      setNotice('That’s your own number.');
      return;
    }
    setChecking(true);
    setNotice('');
    try {
      const [user] = await checkNumbersOnFlickApi([typedPhone]);
      if (user) {
        setFound(user);
        const name = displayName(user);
        setQuery(name === user.phone_number ? query : '');
        const target = { ...user, key: targetKey(user), name, source: 'contact' };
        if (selected.length < MAX_FORWARD_TARGETS) setSelected((prev) => [...prev, target]);
      } else {
        setNotice(`${typedPhone} isn’t on Flick yet.`);
      }
    } catch (e) {
      setNotice(
        e?.status === 429 ? 'You’ve checked a lot of numbers today. Try again tomorrow.' : 'Couldn’t check that number. Check your connection.'
      );
    } finally {
      setChecking(false);
    }
  };

  const send = async () => {
    if (!selected.length || !message || sending) return;
    setSending(true);
    try {
      await forwardMessage(selected, message);
    } finally {
      setSending(false);
    }
    if (selected.length === 1) {
      // One chat: open it, like WhatsApp (Back returns to the chat you forwarded from)
      const t = selected[0];
      navigation.replace('ChatDetail', { chat: { ...t, name: t.name, avatar: initialsOf(t.name) } });
    } else {
      navigation.goBack();
    }
  };

  const renderTarget = ({ item: t }) => {
    const on = selectedKeys.has(t.key);
    const group = isGroupChat(t);
    return (
      <Pressable
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        onPress={() => toggle(t)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        accessibilityLabel={nameOf(t)}
      >
        <View>
          <MiniAvatar name={t.name} color={t.avatar_color} url={t.avatar_url} size={46} />
          {on && (
            <View style={styles.tick}>
              <CustomIcon name="check" size={12} color={theme.brandText} />
            </View>
          )}
        </View>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {nameOf(t)}
          </Text>
          <Text style={styles.rowSub} numberOfLines={1}>
            {group ? 'Group' : t.phone_number || ''}
          </Text>
        </View>
      </Pressable>
    );
  };

  const sections = [];
  if (shownRecent.length) sections.push({ title: 'Recent chats', data: shownRecent });
  if (shownOthers.length) sections.push({ title: 'Contacts on Flick', data: shownOthers });
  const rows = sections.flatMap((s) => [{ header: s.title, key: `h-${s.title}` }, ...s.data]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
      <View style={styles.header}>
        <TouchableOpacity style={styles.headerBtn} onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <CustomIcon name="arrow-left" size={24} color={theme.headerText} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{route.params?.title || 'Forward to…'}</Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {selected.length ? `${selected.length} of ${MAX_FORWARD_TARGETS} selected` : previewOf(message)}
          </Text>
        </View>
      </View>

      <KeyboardAvoider style={styles.body}>
        <View style={styles.searchWrap}>
          <CustomIcon name="search" size={18} color={theme.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search name or number"
            placeholderTextColor={theme.placeholder}
            value={query}
            onChangeText={(v) => {
              setQuery(v);
              setNotice('');
            }}
            autoCorrect={false}
          />
        </View>

        {!!notice && <Text style={styles.notice}>{notice}</Text>}

        {!loaded ? (
          <ActivityIndicator style={{ marginTop: 32 }} color={theme.brand} />
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(r) => r.key}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) =>
              item.header ? <Text style={styles.sectionTitle}>{item.header}</Text> : renderTarget({ item })
            }
            ListEmptyComponent={
              canCheckNumber ? (
                <Pressable style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} onPress={checkNumber}>
                  <View style={styles.actionIcon}>
                    {checking ? <ActivityIndicator color={theme.brandText} /> : <CustomIcon name="search" size={20} color={theme.brandText} />}
                  </View>
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>Find {typedPhone} on Flick</Text>
                    <Text style={styles.rowSub}>Forward to someone you haven’t chatted with</Text>
                  </View>
                </Pressable>
              ) : (
                <Text style={styles.empty}>
                  {query ? 'No one matches. Type a full phone number to find anyone on Flick.' : 'No chats or contacts on Flick yet. Type a phone number to find someone.'}
                </Text>
              )
            }
            contentContainerStyle={{ paddingBottom: 120 }}
          />
        )}

        {selected.length > 0 && (
          <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
            <Text style={styles.barNames} numberOfLines={2}>
              {selected.map(nameOf).join(', ')}
            </Text>
            <TouchableOpacity
              style={styles.sendBtn}
              onPress={send}
              disabled={sending}
              accessibilityRole="button"
              accessibilityLabel={`Forward to ${selected.length} ${selected.length === 1 ? 'chat' : 'chats'}`}
            >
              {sending ? <ActivityIndicator color={theme.brandText} /> : <CustomIcon name="send" size={20} color={theme.brandText} />}
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoider>
    </SafeAreaView>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.header },
    body: { flex: 1, backgroundColor: t.surface },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 10, minHeight: 60 },
    headerBtn: { padding: 8, marginRight: 6 },
    headerTitle: { ...TYPE.title, color: t.headerText },
    headerSub: { fontSize: 12.5, fontFamily: FONTS.regular, color: t.headerMuted, marginTop: 1 },

    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.surfaceAlt,
      borderRadius: 14,
      marginHorizontal: 16,
      marginTop: 12,
      paddingHorizontal: 12,
      height: 46,
    },
    searchInput: { flex: 1, color: t.text, fontSize: 16, fontFamily: FONTS.regular, marginLeft: 8, paddingVertical: 0 },
    notice: { color: t.danger, fontSize: 13, fontFamily: FONTS.regular, marginHorizontal: 20, marginTop: 8 },

    sectionTitle: { fontSize: 13, fontFamily: FONTS.bold, color: t.muted, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 },
    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
    rowPressed: { backgroundColor: t.surfaceAlt },
    rowText: { flex: 1, marginLeft: 14 },
    rowTitle: { fontSize: 16, fontFamily: FONTS.bold, color: t.text },
    rowSub: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 2 },
    tick: {
      position: 'absolute',
      right: -2,
      bottom: -2,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: t.success,
      borderWidth: 2,
      borderColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionIcon: { width: 46, height: 46, borderRadius: 23, backgroundColor: t.brand, alignItems: 'center', justifyContent: 'center' },
    empty: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted, paddingHorizontal: 20, paddingVertical: 24, lineHeight: 20, textAlign: 'center' },

    bar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingTop: 10,
      backgroundColor: t.surfaceAlt,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.border,
    },
    barNames: { flex: 1, fontSize: 14, fontFamily: FONTS.regular, color: t.text, marginRight: 12 },
    sendBtn: { width: 52, height: 52, borderRadius: 26, backgroundColor: t.brand, alignItems: 'center', justifyContent: 'center' },
  });
