import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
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
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import CustomIcon from '../components/CustomIcon';
import GlassBackdrop from '../components/GlassBackdrop';
import KeyboardAvoider from '../components/KeyboardAvoider';
import {
  MiniAvatar,
  initialsOf,
  isGroupChat,
  memberColor,
} from '../components/GroupBits';
import {
  addGroupMembersApi,
  deleteGroupChatApi,
  getAuthSession,
  getGroupApi,
  leaveGroupApi,
  removeGroupMemberApi,
  setGroupAdminApi,
  updateGroupApi,
} from '../services/api';
import { chatSocket } from '../services/chatSocket';
import { localStorageService } from '../services/localStorage';
import { appAlert } from '../services/dialog';
import { toggleMute, useChatMute } from '../services/chatMute';
import { drafts } from '../services/drafts';
import ReportSheet from '../components/ReportSheet';
import { ProfilePhotoViewer } from './chat/MediaViewers';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { SHADOW, TYPE } from '../theme/theme';

const MAX_NAME = 60;
const personName = p =>
  p?.name || p?.username || p?.phone_number || 'Flick user';
const firstName = p => personName(p).split(' ')[0];

export default function GroupInfoScreen({ route, navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const groupId = route.params?.groupId;
  const fallback = route.params?.chat || {};
  const myId = getAuthSession()?.user?.id;

  const [info, setInfo] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [loadError, setLoadError] = useState(null); // why the group couldn't be loaded
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [photoMember, setPhotoMember] = useState(null); // whose photo is open full screen

  const load = useCallback(async () => {
    setLoadError(null);
    const res = await getGroupApi(groupId);
    if (res.ok) setInfo(res.data);
    else setLoadError(res.error || 'Check your connection and try again.');
    setRefreshing(false);
  }, [groupId]);

  useEffect(() => {
    load();
    const off = chatSocket.addListener(({ type, data }) => {
      if (
        (type === 'group_updated' ||
          (type === 'group_message' && data?.kind === 'system')) &&
        data?.group_id === groupId
      ) {
        load();
      }
    });
    return off;
  }, [groupId, load]);

  const mute = useChatMute(groupId);

  const isAdmin = info?.my_role === 'admin';
  const isMember = info
    ? info.is_member !== false
    : fallback.is_member !== false;
  const name = info?.name || fallback.name || 'Group';
  const color =
    info?.avatar_color ||
    fallback.avatar_color ||
    fallback.avatarColor ||
    theme.info;
  const members = useMemo(() => info?.members || [], [info]);
  const memberIds = useMemo(() => new Set(members.map(m => m.id)), [members]);

  // Run a group change; the server's answer is the new group state
  const run = async (fn, failTitle) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (!res.ok) {
      appAlert(failTitle, res.error || 'Check your connection and try again.');
      return false;
    }
    if (res.data?.id) setInfo(res.data);
    return true;
  };

  const saveName = async () => {
    const next = renameText.trim();
    if (!next || next === name) {
      setRenameOpen(false);
      return;
    }
    if (
      await run(
        () => updateGroupApi(groupId, { name: next }),
        'Couldn’t rename the group',
      )
    )
      setRenameOpen(false);
  };

  const openMember = m => {
    if (m.id === myId) return;
    const buttons = [
      {
        text: `Message ${firstName(m)}`,
        onPress: () =>
          navigation.navigate('ChatDetail', {
            chat: {
              id: m.id,
              phone_number: m.phone_number,
              name: personName(m),
              avatar: initialsOf(personName(m)),
              avatar_color: m.avatar_color,
              avatarColor: m.avatar_color,
              avatar_url: m.avatar_url,
            },
          }),
      },
    ];
    if (isAdmin && isMember) {
      buttons.push(
        m.role === 'admin'
          ? {
              text: 'Dismiss as admin',
              onPress: () =>
                run(
                  () => setGroupAdminApi(groupId, m.id, false),
                  'Couldn’t change admin',
                ),
            }
          : {
              text: 'Make group admin',
              onPress: () =>
                run(
                  () => setGroupAdminApi(groupId, m.id, true),
                  'Couldn’t change admin',
                ),
            },
      );
      if (!m.is_creator) {
        buttons.push({
          text: `Remove ${firstName(m)}`,
          style: 'destructive',
          onPress: () =>
            appAlert(
              `Remove ${firstName(m)}?`,
              `${personName(m)} will be removed from “${name}”.`,
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Remove',
                  style: 'destructive',
                  onPress: () =>
                    run(
                      () => removeGroupMemberApi(groupId, m.id),
                      'Couldn’t remove them',
                    ),
                },
              ],
            ),
        });
      }
    }
    // Stacked dialogs list the last button on top: Message first, Cancel at the bottom
    appAlert(
      personName(m),
      m.role === 'admin' ? 'Group admin' : m.phone_number || '',
      [{ text: 'Cancel', style: 'cancel' }, ...buttons.reverse()],
    );
  };

  const confirmLeave = () =>
    appAlert(
      `Exit “${name}”?`,
      'You’ll stop getting messages from this group. You can still read what was sent before you left.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Exit group',
          style: 'destructive',
          onPress: () =>
            run(() => leaveGroupApi(groupId), 'Couldn’t leave the group'),
        },
      ],
    );

  const confirmDelete = () =>
    appAlert(
      `Delete “${name}”?`,
      'The group and its messages will be removed from this phone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete group',
          style: 'destructive',
          onPress: async () => {
            if (
              await run(
                () => deleteGroupChatApi(groupId),
                'Couldn’t delete the group',
              )
            ) {
              localStorageService.clearChatLocal(groupId);
              drafts.set(groupId, '');
              navigation.navigate('MainTabs');
            }
          },
        },
      ],
    );

  const subtitle = isMember
    ? `Group · ${members.length || fallback.member_count || 0} members`
    : 'You’re no longer a member';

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
        <Text style={styles.headerTitle}>Group info</Text>
        {busy && (
          <ActivityIndicator color={theme.brand} style={{ marginRight: 12 }} />
        )}
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 16) + 24,
        }}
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
          <View style={[styles.bigIcon, { backgroundColor: color }]}>
            <Text style={styles.bigIconText}>
              {info?.avatar || initialsOf(name)}
            </Text>
          </View>
          <View style={styles.nameRow}>
            <Text style={styles.groupName} numberOfLines={2}>
              {name}
            </Text>
            {isAdmin && isMember && (
              <TouchableOpacity
                style={styles.editBtn}
                onPress={() => {
                  setRenameText(name);
                  setRenameOpen(true);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Rename group"
              >
                <CustomIcon name="edit-2" size={16} color={theme.muted} />
              </TouchableOpacity>
            )}
          </View>
          <Text style={styles.groupSub}>{subtitle}</Text>
          {!!info?.description && (
            <Text style={styles.description}>{info.description}</Text>
          )}
        </View>

        {isMember && (
          <View style={styles.section}>
            <TouchableOpacity
              style={styles.row}
              onPress={() => toggleMute([groupId], mute.muted)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Mute notifications, ${mute.label}`}
            >
              <View style={[styles.rowIcon, styles.muteIcon]}>
                <CustomIcon name={mute.muted ? 'bell-off' : 'bell'} size={18} color={theme.text} />
              </View>
              <Text style={[styles.memberName, styles.muteLabel]}>Mute notifications</Text>
              <Text style={styles.muteValue}>{mute.label}</Text>
            </TouchableOpacity>
          </View>
        )}

        {isMember && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              {members.length} {members.length === 1 ? 'member' : 'members'}
            </Text>

            {isAdmin && (
              <TouchableOpacity
                style={styles.row}
                onPress={() => setAddOpen(true)}
                activeOpacity={0.7}
              >
                <View
                  style={[styles.rowIcon, { backgroundColor: theme.brand }]}
                >
                  <CustomIcon name="plus" size={20} color={theme.brandText} />
                </View>
                <Text style={styles.rowAction}>Add members</Text>
              </TouchableOpacity>
            )}

            {/* Loading, or (when it failed) the reason and a way to try again */}
            {!info && !loadError && (
              <ActivityIndicator
                color={theme.brand}
                style={{ marginVertical: 20 }}
              />
            )}
            {!info && !!loadError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorTitle}>Couldn’t load this group</Text>
                <Text style={styles.errorText}>{loadError}</Text>
                <TouchableOpacity
                  style={styles.retryBtn}
                  onPress={load}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                >
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              </View>
            )}

            {members.map(m => (
              <Pressable
                key={m.id}
                style={({ pressed }) => [
                  styles.row,
                  pressed && m.id !== myId && styles.rowPressed,
                ]}
                onPress={() => openMember(m)}
              >
                <TouchableOpacity
                  onPress={() => setPhotoMember(m)}
                  activeOpacity={0.8}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`View ${personName(m)}’s photo`}
                >
                  <MiniAvatar
                    name={personName(m)}
                    color={memberColor(m.id)}
                    url={m.avatar_url}
                    size={44}
                  />
                </TouchableOpacity>
                <View style={styles.rowText}>
                  <Text style={styles.memberName} numberOfLines={1}>
                    {m.id === myId ? 'You' : personName(m)}
                  </Text>
                  <Text style={styles.memberSub} numberOfLines={1}>
                    {m.quote || m.phone_number}
                  </Text>
                </View>
                {m.role === 'admin' && (
                  <View style={styles.adminBadge}>
                    <Text style={styles.adminBadgeText}>Admin</Text>
                  </View>
                )}
              </Pressable>
            ))}
          </View>
        )}

        <View style={styles.section}>
          <TouchableOpacity
            style={styles.row}
            onPress={() => setReportOpen(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Report group"
          >
            <View style={[styles.rowIcon, { backgroundColor: theme.dangerSoft }]}>
              <CustomIcon name="flag" size={18} color={theme.danger} />
            </View>
            <Text style={[styles.rowAction, { color: theme.danger }]}>Report group</Text>
          </TouchableOpacity>
          {isMember ? (
            <TouchableOpacity
              style={styles.row}
              onPress={confirmLeave}
              activeOpacity={0.7}
            >
              <View
                style={[styles.rowIcon, { backgroundColor: theme.dangerSoft }]}
              >
                <CustomIcon name="log-out" size={18} color={theme.danger} />
              </View>
              <Text style={[styles.rowAction, { color: theme.danger }]}>
                Exit group
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.row}
              onPress={confirmDelete}
              activeOpacity={0.7}
            >
              <View
                style={[styles.rowIcon, { backgroundColor: theme.dangerSoft }]}
              >
                <CustomIcon name="trash-2" size={18} color={theme.danger} />
              </View>
              <Text style={[styles.rowAction, { color: theme.danger }]}>
                Delete group
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>

      {photoMember && (
        <ProfilePhotoViewer
          visible
          name={personName(photoMember)}
          url={photoMember.avatar_url}
          color={memberColor(photoMember.id)}
          onClose={() => setPhotoMember(null)}
        />
      )}

      <ReportSheet
        visible={reportOpen}
        group={{ id: groupId, name }}
        onClose={() => setReportOpen(false)}
        // "Also exit the group" (only offered while still a member)
        onExitGroup={isMember ? () => run(() => leaveGroupApi(groupId), 'Couldn’t leave the group') : undefined}
        onDone={({ exited }) =>
          appAlert('Thanks for reporting', exited ? 'Flick will review it. You’ve left the group.' : 'Flick will review it.')
        }
      />

      {/* Rename: a centred pop-up with a text field */}
      <Modal
        visible={renameOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setRenameOpen(false)}
      >
        <KeyboardAvoider style={styles.backdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setRenameOpen(false)}
          />
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Group name</Text>
            <View style={styles.nameBox}>
              <TextInput
                style={styles.nameInput}
                value={renameText}
                onChangeText={t => setRenameText(t.slice(0, MAX_NAME))}
                maxLength={MAX_NAME}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={saveName}
                placeholder="Group name"
                placeholderTextColor={theme.placeholder}
              />
              <Text style={styles.counter}>{MAX_NAME - renameText.length}</Text>
            </View>
            <View style={styles.cardButtons}>
              <TouchableOpacity
                style={styles.cardBtn}
                onPress={() => setRenameOpen(false)}
              >
                <Text style={styles.cardBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cardBtn}
                onPress={saveName}
                disabled={!renameText.trim()}
              >
                <Text
                  style={[
                    styles.cardBtnText,
                    styles.cardBtnPrimary,
                    !renameText.trim() && { opacity: 0.4 },
                  ]}
                >
                  Save
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoider>
      </Modal>

      <AddMembersModal
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        existingIds={memberIds}
        onAdd={async ids => {
          if (
            await run(
              () => addGroupMembersApi(groupId, ids),
              'Couldn’t add them',
            )
          )
            setAddOpen(false);
        }}
      />
    </SafeAreaView>
  );
}

/** Picks people from your chats who aren't in the group yet. */
function AddMembersModal({ visible, onClose, existingIds, onAdd }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [people, setPeople] = useState([]);
  const [picked, setPicked] = useState([]);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!visible) return;
    setPicked([]);
    setQuery('');
    const { user } = getAuthSession();
    localStorageService
      .getConversationListLocal(user?.id)
      .then(list =>
        setPeople(
          (list || [])
            .filter(
              c =>
                c?.id &&
                !isGroupChat(c) &&
                c.id !== user?.id,
            )
            .sort((a, b) => personName(a).localeCompare(personName(b))),
        ),
      )
      .catch(() => {});
  }, [visible]);

  const q = query.trim().toLowerCase();
  const available = people.filter(
    p =>
      !existingIds.has(p.id) && (!q || personName(p).toLowerCase().includes(q)),
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoider style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.card, styles.pickerCard]}>
          <Text style={styles.cardTitle}>Add members</Text>
          <View style={styles.pickerSearch}>
            <CustomIcon
              name="search"
              size={16}
              color={theme.muted}
              style={{ marginRight: 8 }}
            />
            <TextInput
              style={styles.pickerSearchInput}
              placeholder="Search your chats"
              placeholderTextColor={theme.placeholder}
              value={query}
              onChangeText={setQuery}
            />
          </View>
          <FlatList
            data={available}
            keyExtractor={p => String(p.id)}
            style={{ maxHeight: 360 }}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text style={styles.pickerEmpty}>
                {q
                  ? 'No one found.'
                  : 'Everyone you chat with is already in this group.'}
              </Text>
            }
            renderItem={({ item }) => {
              const on = picked.includes(item.id);
              return (
                <Pressable
                  style={styles.pickRow}
                  onPress={() =>
                    setPicked(prev =>
                      on ? prev.filter(x => x !== item.id) : [...prev, item.id],
                    )
                  }
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                >
                  <MiniAvatar
                    name={personName(item)}
                    color={item.avatar_color || item.avatarColor}
                    url={item.avatar_url}
                    size={38}
                  />
                  <Text style={styles.pickName} numberOfLines={1}>
                    {personName(item)}
                  </Text>
                  <View style={[styles.checkbox, on && styles.checkboxOn]}>
                    {on && (
                      <CustomIcon
                        name="check"
                        size={13}
                        color={theme.brandText}
                      />
                    )}
                  </View>
                </Pressable>
              );
            }}
          />
          <View style={styles.cardButtons}>
            <TouchableOpacity style={styles.cardBtn} onPress={onClose}>
              <Text style={styles.cardBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.cardBtn}
              onPress={() => picked.length && onAdd(picked)}
              disabled={!picked.length}
            >
              <Text
                style={[
                  styles.cardBtnText,
                  styles.cardBtnPrimary,
                  !picked.length && { opacity: 0.4 },
                ]}
              >
                {picked.length ? `Add ${picked.length}` : 'Add'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoider>
    </Modal>
  );
}

const makeStyles = t =>
  StyleSheet.create({
    // Header colour behind the status bar; the page itself is the grey canvas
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
      paddingVertical: 24,
      paddingHorizontal: 20,
      marginBottom: 10,
    },
    bigIcon: {
      width: 108,
      height: 108,
      borderRadius: 54,
      alignItems: 'center',
      justifyContent: 'center',
    },
    bigIconText: { fontSize: 40, fontFamily: FONTS.heavy, color: '#FFFFFF' },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 14,
      maxWidth: '90%',
    },
    groupName: {
      fontSize: 22,
      fontFamily: FONTS.heavy,
      color: t.text,
      textAlign: 'center',
      flexShrink: 1,
    },
    editBtn: { padding: 6, marginLeft: 4 },
    groupSub: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted, marginTop: 4 },
    description: {
      fontSize: 14, fontFamily: FONTS.regular,
      color: t.textSecondary,
      marginTop: 10,
      textAlign: 'center',
      lineHeight: 20,
    },

    section: {
      backgroundColor: t.surface,
      marginBottom: 10,
      paddingVertical: 6,
    },
    sectionTitle: {
      fontSize: 13,
      fontFamily: FONTS.heavy,
      color: t.muted,
      paddingHorizontal: 18,
      paddingTop: 10,
      paddingBottom: 6,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 18,
      paddingVertical: 10,
    },
    rowPressed: { backgroundColor: t.surfaceAlt },
    errorBox: { alignItems: 'center', paddingHorizontal: 24, paddingVertical: 18 },
    errorTitle: { fontSize: 15, fontFamily: FONTS.heavy, color: t.text },
    errorText: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 4, textAlign: 'center' },
    retryBtn: {
      marginTop: 12,
      backgroundColor: t.brand,
      borderRadius: 22,
      minHeight: 44,
      paddingHorizontal: 26,
      justifyContent: 'center',
    },
    retryBtnText: { color: t.brandText, fontFamily: FONTS.heavy, fontSize: 15 },
    rowIcon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowAction: {
      fontSize: 16,
      fontFamily: FONTS.bold,
      color: t.text,
      marginLeft: 14,
    },
    rowText: { flex: 1, marginLeft: 14 },
    memberName: { fontSize: 16, fontFamily: FONTS.bold, color: t.text },
    muteIcon: { backgroundColor: t.surfaceAlt, marginRight: 12 },
    muteLabel: { flex: 1 },
    muteValue: { fontSize: 14, fontFamily: FONTS.regular, color: t.muted },
    memberSub: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 2 },
    adminBadge: {
      backgroundColor: t.successSoft,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
      marginLeft: 8,
    },
    adminBadgeText: { fontSize: 11.5, fontFamily: FONTS.heavy, color: t.success },

    backdrop: {
      flex: 1,
      backgroundColor: t.overlay,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    card: {
      width: '100%',
      maxWidth: 420,
      backgroundColor: t.elevated,
      borderRadius: 22,
      paddingHorizontal: 20,
      paddingTop: 20,
      paddingBottom: 8,
      ...SHADOW.md(t),
    },
    pickerCard: { paddingHorizontal: 12 },
    cardTitle: {
      fontSize: 18,
      fontFamily: FONTS.heavy,
      color: t.text,
      marginBottom: 12,
      paddingHorizontal: 8,
    },
    nameBox: {
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: 2,
      borderBottomColor: t.brand,
      paddingBottom: 2,
    },
    nameInput: { flex: 1, fontSize: 17, fontFamily: FONTS.regular, color: t.text, paddingVertical: 6 },
    counter: { fontSize: 12, fontFamily: FONTS.regular, color: t.muted, marginLeft: 8 },
    cardButtons: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      marginTop: 10,
    },
    cardBtn: { paddingHorizontal: 14, paddingVertical: 12 },
    cardBtnText: { fontSize: 15, fontFamily: FONTS.bold, color: t.muted },
    cardBtnPrimary: { color: t.brandStrong },

    pickerSearch: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.surfaceAlt,
      borderRadius: 12,
      paddingHorizontal: 10,
      height: 40,
      marginHorizontal: 8,
      marginBottom: 6,
    },
    pickerSearchInput: {
      flex: 1,
      color: t.text,
      fontSize: 14.5, fontFamily: FONTS.regular,
      paddingVertical: 0,
    },
    pickerEmpty: {
      fontSize: 13.5, fontFamily: FONTS.regular,
      color: t.muted,
      textAlign: 'center',
      paddingVertical: 24,
      paddingHorizontal: 12,
    },
    pickRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 8,
      paddingVertical: 8,
    },
    pickName: {
      flex: 1,
      fontSize: 15,
      fontFamily: FONTS.semibold,
      color: t.text,
      marginLeft: 12,
    },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: t.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: { backgroundColor: t.brand, borderColor: t.brand },
  });
