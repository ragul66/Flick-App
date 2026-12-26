/**
 * Starred messages: everything I starred, in one place, the latest star first. A tap opens the chat
 * at that message; the star button removes it from the list. Starring happens from a message's
 * menu in a chat; the list lives on the server (services/stars.js), so it's the same on every device.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, RefreshControl, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import Avatar from '../components/Avatar';
import CustomIcon from '../components/CustomIcon';
import EmptyState from '../components/EmptyState';
import GlassBackdrop from '../components/GlassBackdrop';
import HeaderBack from '../components/HeaderBack';
import { getAuthSession, listStarredApi } from '../services/api';
import { nameFor, useCouple } from '../services/couple';
import { appAlert } from '../services/dialog';
import { stars, useStarredIds } from '../services/stars';
import { formatListTime } from '../services/time';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { RADIUS, SIZE, SPACE, TYPE } from '../theme/theme';
import { formatServerMessage, messageLabel, resolveImageUrl } from './chat/chatHelpers';

/** A server item ({ message, chat, is_me, starred_at }) as the list shows it. */
const toRow = (item, myId) => {
  const { chat } = item;
  const message = formatServerMessage(item.message, { currentUserId: myId, isGroup: chat.is_group });
  return {
    id: message.id,
    chat,
    isMe: item.is_me,
    from: item.is_me ? 'You' : item.message.sender_name || chat.name || 'Flick user',
    text: messageLabel(message),
    photo: message.metadata?.type === 'image' ? message.metadata.media_url : null,
    time: formatListTime(item.message.timestamp),
  };
};

/** "Asha", "You › Asha", "Asha › Trip" (my person by my nickname for them) */
const titleOf = (row, couple) => {
  const chatName = nameFor(couple, row.chat, row.chat.name || row.chat.phone_number || 'Chat');
  if (row.chat.is_group || row.isMe) return `${row.from} › ${chatName}`;
  return nameFor(couple, row.chat, row.from);
};

function StarredRow({ row, title, onOpen, onUnstar }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.row}>
      <TouchableOpacity
        style={styles.rowBody}
        activeOpacity={0.7}
        onPress={() => onOpen(row)}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${row.time}. ${row.text}`}
        accessibilityHint="Opens the chat at this message"
      >
        <Avatar name={row.chat.name} color={row.chat.avatar_color} url={resolveImageUrl(row.chat.avatar_url)} size={SIZE.avatarMd} />
        <View style={styles.words}>
          <View style={styles.titleLine}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.time}>{row.time}</Text>
          </View>
          <Text style={styles.text} numberOfLines={4}>
            {row.text}
          </Text>
          {!!row.photo && <Image source={{ uri: row.photo }} style={styles.photo} resizeMode="cover" />}
        </View>
      </TouchableOpacity>
      <TouchableOpacity style={styles.starBtn} onPress={() => onUnstar(row)} accessibilityRole="button" accessibilityLabel="Remove star">
        <CustomIcon name="star-filled" size={SIZE.icon} color={theme.brand} />
      </TouchableOpacity>
    </View>
  );
}

export default function StarredScreen({ navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const starredIds = useStarredIds();
  const { couple } = useCouple({ refresh: false });
  const [items, setItems] = useState(null); // null = not loaded yet
  const [nextOffset, setNextOffset] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const loadingRef = useRef(false);

  const load = useCallback(async (offset = 0) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    const [res, ids] = await Promise.all([listStarredApi(offset), stars.refresh()]);
    loadingRef.current = false;
    if (!res.ok || !ids.ok) {
      setError(res.error || ids.error || 'Check your connection and try again.');
      return;
    }
    setError('');
    const myId = getAuthSession()?.user?.id;
    const page = (res.data?.items || []).map((item) => toRow(item, myId));
    setItems((prev) => {
      if (!offset || !prev) return page;
      const known = new Set(prev.map((r) => r.id));
      return [...prev, ...page.filter((r) => !known.has(r.id))];
    });
    setNextOffset(res.data?.next_offset ?? null);
  }, []);

  // Also when coming back from a chat, where stars may have changed
  useEffect(() => {
    load();
    return navigation.addListener('focus', () => load());
  }, [load, navigation]);

  // Unstarred here, in a chat or on another device, or the message was deleted: gone at once
  const shown = useMemo(() => (items || []).filter((r) => starredIds.has(r.id)), [items, starredIds]);

  // Stars removed since the last page moved the rest up
  const loadMore = () => nextOffset != null && load(Math.max(0, nextOffset - (items.length - shown.length)));

  const open = (row) =>
    navigation.navigate('ChatDetail', {
      chat: {
        id: row.chat.id,
        name: row.chat.name || row.chat.phone_number || 'Flick user',
        phone_number: row.chat.phone_number || '',
        avatar: row.chat.avatar,
        avatar_url: row.chat.avatar_url,
        avatar_color: row.chat.avatar_color,
        is_group: row.chat.is_group,
      },
      jumpTo: { id: row.id, at: Date.now() },
    });

  const unstar = (row) =>
    appAlert('Remove the star?', 'The message stays in the chat.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove star',
        onPress: async () => {
          const res = await stars.set(row.id, false);
          if (!res.ok) appAlert('Couldn’t remove the star', res.error || 'Check your connection and try again.');
        },
      },
    ]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const empty =
    items === null && !error ? (
      <ActivityIndicator style={styles.loading} color={theme.brand} />
    ) : error && !items?.length ? (
      <EmptyState tone="danger" icon="wifi-off" title="Couldn’t load your starred messages" text={error} actionLabel="Try again" onAction={() => load()} />
    ) : (
      <EmptyState
        icon="star"
        title="No starred messages"
        text="Press and hold a message in a chat, then tap “Star”. Addresses, dates and anything else worth keeping will be here."
      />
    );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
      <StatusBar backgroundColor={theme.header} barStyle={theme.statusBar} />
      <View style={styles.header}>
        <HeaderBack navigation={navigation} />
        <Text style={styles.headerTitle} accessibilityRole="header">
          Starred messages
        </Text>
      </View>
      <FlatList
        style={styles.list}
        data={shown}
        keyExtractor={(row) => row.id}
        renderItem={({ item }) => <StarredRow row={item} title={titleOf(item, couple)} onOpen={open} onUnstar={unstar} />}
        ItemSeparatorComponent={Separator}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, SPACE.lg) + SPACE.xl }}
        ListEmptyComponent={empty}
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.brand} colors={[theme.brand]} />}
      />
    </SafeAreaView>
  );
}

function Separator() {
  return <View style={useThemedStyles(makeStyles).sep} />;
}

const makeStyles = (t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.header },
    header: { flexDirection: 'row', alignItems: 'center', minHeight: SIZE.header, paddingHorizontal: SPACE.lg },
    headerTitle: { ...TYPE.title, flex: 1, color: t.headerText },
    list: { flex: 1, backgroundColor: t.canvas },
    loading: { marginTop: SPACE.xxl },
    row: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: t.surface },
    rowBody: { flex: 1, flexDirection: 'row', paddingLeft: SPACE.lg, paddingVertical: SPACE.md, minHeight: SIZE.hit },
    words: { flex: 1, marginLeft: SPACE.md },
    titleLine: { flexDirection: 'row', alignItems: 'center' },
    title: { ...t.type.callout, flex: 1, color: t.text },
    time: { ...TYPE.caption, color: t.muted, marginLeft: SPACE.sm },
    text: { ...t.type.subhead, color: t.textSecondary, marginTop: SPACE.xxs },
    photo: { width: 96, height: 96, borderRadius: RADIUS.sm, marginTop: SPACE.sm, backgroundColor: t.placeholder },
    starBtn: { width: SIZE.hit + SPACE.sm, height: SIZE.hit + SPACE.md, alignItems: 'center', justifyContent: 'center' },
    sep: { height: StyleSheet.hairlineWidth, backgroundColor: t.divider, marginLeft: SPACE.lg + SIZE.avatarMd + SPACE.md },
  });
