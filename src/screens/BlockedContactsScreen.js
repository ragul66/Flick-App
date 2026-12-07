/**
 * Settings → Blocked contacts: everyone I blocked, with Unblock. Blocking happens from a contact's
 * profile in a chat (or when reporting them); the list lives in services/blocking.js.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import CustomIcon from '../components/CustomIcon';
import GlassBackdrop from '../components/GlassBackdrop';
import { appAlert } from '../services/dialog';
import { refreshBlocks, setBlocked, useBlockedPeople } from '../services/blocking';
import { resolveImageUrl } from './chat/chatHelpers';
import { avatarTint, useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { TYPE } from '../theme/theme';

const initialsOf = (name) =>
  String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || '?';

function Person({ person, onUnblock, busy }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const name = person.name || person.phone_number || 'Flick user';
  const url = person.avatar_url ? resolveImageUrl(person.avatar_url) : null;
  const tint = avatarTint(person.avatar_color || theme.brand, theme.dark);
  return (
    <View style={styles.row}>
      <View style={[styles.avatar, { backgroundColor: tint.bg }]}>
        {url ? (
          <Image source={{ uri: url }} style={styles.avatarImg} />
        ) : (
          <Text style={[styles.avatarText, { color: tint.fg }]}>{initialsOf(name)}</Text>
        )}
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        {!!person.name && !!person.phone_number && (
          <Text style={styles.sub} numberOfLines={1}>
            {person.phone_number}
          </Text>
        )}
      </View>
      <TouchableOpacity
        style={styles.unblockBtn}
        onPress={() => onUnblock(person, name)}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={`Unblock ${name}`}
      >
        {busy ? <ActivityIndicator color={theme.brandStrong} /> : <Text style={styles.unblockText}>Unblock</Text>}
      </TouchableOpacity>
    </View>
  );
}

export default function BlockedContactsScreen({ navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const people = useBlockedPeople();
  const [busyId, setBusyId] = useState(null);

  // The server's list is the truth (Flick Web may have changed it)
  useEffect(() => {
    refreshBlocks().catch(() => {});
  }, []);

  const unblock = (person, name) =>
    appAlert(`Unblock ${name}?`, 'You’ll be able to message and call each other again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unblock',
        onPress: async () => {
          setBusyId(person.user_id);
          const res = await setBlocked(person, false);
          setBusyId(null);
          if (!res.ok) appAlert('Couldn’t unblock', res.error || 'Check your connection and try again.');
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
        <Text style={styles.headerTitle}>Blocked contacts</Text>
      </View>

      <FlatList
        style={styles.list}
        data={people}
        keyExtractor={(p) => String(p.user_id)}
        renderItem={({ item }) => <Person person={item} onUnblock={unblock} busy={busyId === item.user_id} />}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 24 }}
        ListHeaderComponent={
          <Text style={styles.note}>
            Blocked contacts can’t call you or send you messages. They aren’t told that you blocked them.
          </Text>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <CustomIcon name="slash" size={30} color={theme.muted} />
            </View>
            <Text style={styles.emptyTitle}>No blocked contacts</Text>
            <Text style={styles.emptyText}>To block someone, open a chat with them, tap their name, then “Block”.</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.header },
    header: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'transparent', paddingHorizontal: 8, paddingVertical: 12 },
    headerBtn: { padding: 8, marginRight: 6 },
    headerTitle: { ...TYPE.title, flex: 1, color: t.headerText },
    list: { flex: 1, backgroundColor: t.canvas },
    note: { fontSize: 13.5, fontFamily: FONTS.regular, color: t.muted, lineHeight: 19, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10 },

    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: t.surface },
    avatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    avatarImg: { width: '100%', height: '100%' },
    avatarText: { fontSize: 16, fontFamily: FONTS.heavy },
    rowBody: { flex: 1, marginLeft: 14, marginRight: 10 },
    name: { fontSize: 16, fontFamily: FONTS.bold, color: t.text },
    sub: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 2 },
    unblockBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: t.surfaceAlt, minWidth: 86, alignItems: 'center' },
    unblockText: { fontSize: 14, fontFamily: FONTS.heavy, color: t.brandStrong },
    sep: { height: 1, backgroundColor: t.divider, marginLeft: 76 },

    empty: { alignItems: 'center', paddingHorizontal: 36, paddingTop: 48 },
    emptyIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: t.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
    emptyTitle: { fontSize: 17, fontFamily: FONTS.heavy, color: t.text, marginTop: 16 },
    emptyText: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  });
