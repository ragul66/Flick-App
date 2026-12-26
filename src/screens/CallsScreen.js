import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  StatusBar,
  Modal,
  TextInput,
  Image,
  FlatList,
  SectionList,
  RefreshControl,
  Animated,
  Pressable,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import CustomIcon from '../components/CustomIcon';
import GlassBackdrop from '../components/GlassBackdrop';
import { tabBarClearance, FAB_GAP } from '../components/tabBarLayout';
import KeyboardAvoider from '../components/KeyboardAvoider';
import { localStorageService } from '../services/localStorage';
import { getContactsApi, getAuthSession } from '../services/api';
import { useTheme, useThemedStyles, BRAND, avatarTint } from '../theme/ThemeProvider';
import { serverDate } from '../services/time';
import { isMyPerson, nameFor, partnerChat, useCouple } from '../services/couple';
import PartnerCallCard from '../components/PartnerCallCard';
import { initialsOf } from '../components/GroupBits';
import { appAlert } from '../services/dialog';
import {
  displayName,
  getCachedContactsOnFlick,
  getContactsPermission,
  openAppSettings,
  refreshContactsIfStale,
  requestContactsPermission,
  syncContactsWithFlick,
} from '../services/contactSync';
import { FONTS } from '../theme/fonts';
import { RADIUS, SECTION_LABEL, SHADOW, SIZE, SPACE, TYPE } from '../theme/theme';
import EmptyState from '../components/EmptyState';
import { ProfilePhotoViewer } from './chat/MediaViewers';

/* ----------------------------- constants ----------------------------- */

// Avatar colours are stored with contacts/calls, so they stay fixed in both themes.
const DEFAULT_AVATAR_COLOR = BRAND;

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'missed', label: 'Missed' },
  { key: 'incoming', label: 'Incoming' },
  { key: 'outgoing', label: 'Outgoing' },
];


/* ------------------------------ helpers ------------------------------ */

/** Your chats plus your phone contacts on Flick (named as saved on your phone), without duplicates. */
const withContacts = (chats, saved) => {
  const byId = new Map();
  chats.forEach((c) => c && byId.set(String(c.id || c.phone_number), c));
  saved.forEach((c) => {
    const key = String(c.id);
    byId.set(key, { ...c, ...byId.get(key), name: displayName(c) });
  });
  return [...byId.values()];
};

const formatCall12Hr = (timeVal) => {
  if (!timeVal) return 'Just now';
  try {
    const d = serverDate(timeVal);
    if (!isNaN(d.getTime())) {
      return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
    }
    // 24-hour strings like "19:08" become 12-hour
    const match = String(timeVal).match(/^(\d{1,2}):(\d{2})$/);
    if (match) {
      let h = parseInt(match[1], 10);
      const m = match[2];
      const ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return `${h}:${m} ${ampm}`;
    }
    return String(timeVal);
  } catch (_) {
    return 'Just now';
  }
};

const isMissedCall = (item) =>
  item.status === 'missed' || item.status === 'declined' || item.type === 'missed';

const getKind = (item) => {
  if (isMissedCall(item)) return 'missed';
  if (item.type === 'outgoing') return 'outgoing';
  return 'incoming';
};

const getName = (c) =>
  c.name || c.username || `User ${String(c.id || c.phone_number || '').slice(-4)}`;

/** The person of a call or contact (a call's own `id` is the call's, not theirs). */
const personOf = (c) => ({ id: c.phone_number || c.id });

const getAvatar = (c) => {
  const color = c.avatar_color || c.avatarColor || DEFAULT_AVATAR_COLOR;
  const uri = c.avatar_url || c.avatarUrl || null;
  const initials = c.avatar || getName(c).slice(0, 2).toUpperCase() || 'FK';
  return { color, uri, initials };
};

const isVideoCall = (item) => item.media === 'video';

/** "Outgoing video call", "Missed voice call"… */
const callTypeLabel = (item) => {
  const media = isVideoCall(item) ? 'video' : 'voice';
  if (isMissedCall(item)) return item.status === 'declined' ? `Declined ${media} call` : `Missed ${media} call`;
  return `${item.type === 'outgoing' ? 'Outgoing' : 'Incoming'} ${media} call`;
};

const durationText = (item) =>
  item.duration && item.duration !== 'Missed' ? item.duration : null;

const DAY_MS = 24 * 60 * 60 * 1000;
const callTime = (item) => item?.timestamp || item?.started_at || 0;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/**
 * Section title for a call's day: "Today", "Yesterday", the weekday within the last week,
 * otherwise the date ("Nov 5", with the year only when it isn't this year).
 * Older records without a timestamp keep their saved date text.
 */
export const callDayLabel = (item, now = new Date()) => {
  const ts = callTime(item);
  const d = ts ? new Date(ts) : null;
  if (!d || isNaN(d.getTime())) return item?.date || 'Earlier';
  // Whole days between the two calendar dates (rounded, so clock changes don't shift it)
  const daysAgo = Math.round((startOfDay(now) - startOfDay(d)) / DAY_MS);
  if (daysAgo === 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  if (daysAgo > 1 && daysAgo < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
};

// Small header and sheet icons get a touch area of about 44px
const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

/* ---------------------------- small pieces --------------------------- */

function Avatar({ person, size = 50 }) {
  const theme = useTheme();
  const { color, uri, initials } = getAvatar(person);
  const tint = avatarTint(color, theme.dark);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: tint.bg,
        justifyContent: 'center',
        alignItems: 'center',
        overflow: 'hidden',
      }}
    >
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size }} />
      ) : (
        <Text style={{ color: tint.fg, fontFamily: FONTS.heavy, fontSize: size * 0.34 }}>
          {initials}
        </Text>
      )}
    </View>
  );
}

function TimelineRow({ icon, color, label, value, extra, last }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <>
      <View style={styles.timelineItem}>
        <View style={[styles.timelineIcon, { backgroundColor: `${color}1F` }]}>
          <CustomIcon name={icon} size={16} color={color} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.timelineLabel}>{label}</Text>
          <Text style={styles.timelineValue}>{value}</Text>
        </View>
        {!!extra && <Text style={styles.timelineExtra}>{extra}</Text>}
      </View>
      {!last && <View style={styles.timelineDivider} />}
    </>
  );
}

/* ------------------------------- screen ------------------------------ */

export default function CallsScreen({ navigation }) {
  // All hooks run unconditionally, in the same order, on every render.
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [callLogs, setCallLogs] = useState([]);
  const { couple } = useCouple();
  const nameOf = useCallback((c) => nameFor(couple, personOf(c), getName(c)), [couple]); // as I see them
  const [contacts, setContacts] = useState([]);
  const [filter, setFilter] = useState('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [logQuery, setLogQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const [newCallVisible, setNewCallVisible] = useState(false);
  const [contactQuery, setContactQuery] = useState('');
  const [contactAccess, setContactAccess] = useState(null); // 'granted' | 'denied' | 'blocked'

  const [selectedCall, setSelectedCall] = useState(null);
  const [callPhotoOpen, setCallPhotoOpen] = useState(false); // the call sheet's photo, full screen

  const fabScale = useRef(new Animated.Value(0)).current;

  // The call button springs in once when the screen first mounts.
  useEffect(() => {
    Animated.spring(fabScale, { toValue: 1, friction: 5, tension: 80, useNativeDriver: true }).start();
  }, [fabScale]);

  /* ---- data ---- */
  const filterSelfAndDups = useCallback((list) => {
    if (!Array.isArray(list)) return [];
    const session = getAuthSession();
    const myId = String(session?.user?.id || '').trim();
    const myPhone = String(session?.user?.phone_number || '').trim();
    const myClean = (myPhone || myId).replace(/\D/g, '');

    const seen = new Set();
    return list.filter((c) => {
      if (!c) return false;
      const cid = String(c.id || c.phone_number || '').trim();
      if (!cid) return false;
      if (myId && cid === myId) return false;
      if (myPhone && cid === myPhone) return false;
      const cleanC = cid.replace(/\D/g, '');
      if (cleanC && myClean && cleanC.length >= 7 && myClean.length >= 7) {
        if (cleanC.endsWith(myClean) || myClean.endsWith(cleanC)) return false;
      }
      if (seen.has(cid)) return false;
      seen.add(cid);
      return true;
    });
  }, []);

  const loadAllData = useCallback(async (isActive = () => true) => {
    try {
      const logs = await localStorageService.getCallHistoryLocal();
      if (isActive()) setCallLogs(logs || []);

      // People you can call: your chats, then your phone contacts on Flick (named as you saved them)
      const saved = await getCachedContactsOnFlick();
      const cached = await localStorageService.getConversationListLocal(getAuthSession()?.user?.id);
      if (isActive()) setContacts(filterSelfAndDups(withContacts(cached || [], saved)));

      const live = await getContactsApi();
      if (isActive() && live?.length) setContacts(filterSelfAndDups(withContacts(live, saved)));
    } catch (e) {
      console.warn('Error loading calls screen data:', e);
    }
  }, [filterSelfAndDups]);

  useFocusEffect(
    useCallback(() => {
      let mounted = true;
      loadAllData(() => mounted);
      return () => {
        mounted = false;
      };
    }, [loadAllData])
  );

  const onPullRefresh = async () => {
    setRefreshing(true);
    await loadAllData();
    setRefreshing(false);
  };

  /* ---- derived lists ---- */
  const missedCount = useMemo(() => callLogs.filter((c) => getKind(c) === 'missed').length, [callLogs]);

  const filteredLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return callLogs.filter((item) => {
      if (filter !== 'all' && getKind(item) !== filter) return false;
      if (!q) return true;
      return (
        String(item.name || '').toLowerCase().includes(q) ||
        nameOf(item).toLowerCase().includes(q) ||
        String(item.phone_number || item.id || '').includes(q)
      );
    });
  }, [callLogs, filter, logQuery, nameOf]);

  const sections = useMemo(() => {
    const groups = new Map();
    const seen = new Set();
    filteredLogs.forEach((item) => {
      const canonicalKey = item.call_id || (item.id ? item.id.split('_').slice(0, 2).join('_') : null);
      const phoneDigits = String(item.phone_number || item.id || '').replace(/\D/g, '').slice(-10);
      const ts = item.timestamp || item.started_at || 0;
      const timeKey = phoneDigits && ts ? `${phoneDigits}_${Math.floor(ts / 15000)}` : null;

      if (canonicalKey && seen.has(canonicalKey)) return;
      if (timeKey && seen.has(timeKey)) return;
      if (canonicalKey) seen.add(canonicalKey);
      if (timeKey) seen.add(timeKey);

      const title = callDayLabel(item);
      if (!groups.has(title)) groups.set(title, []);
      groups.get(title).push(item);
    });
    return Array.from(groups, ([title, data]) => ({ title, data }));
  }, [filteredLogs]);

  const filteredContacts = useMemo(() => {
    const q = contactQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        String(c.name || c.username || '').toLowerCase().includes(q) ||
        nameOf(c).toLowerCase().includes(q) ||
        String(c.phone_number || c.id || '').includes(q)
    );
  }, [contacts, contactQuery, nameOf]);

  const quickContacts = useMemo(() => contacts.slice(0, 10), [contacts]);

  /* ---- actions ---- */
  const openNewCall = () => {
    setNewCallVisible(true);
    getContactsPermission()
      .then(setContactAccess)
      .catch(() => {});
    // Picks up contacts saved since the last check
    refreshContactsIfStale(10 * 60 * 1000).then((result) => result && loadAllData());
  };

  const allowContacts = async () => {
    if (contactAccess === 'blocked') {
      openAppSettings();
      return;
    }
    const status = await requestContactsPermission().catch(() => 'denied');
    setContactAccess(status);
    if (status === 'granted') {
      await syncContactsWithFlick().catch(() => {});
      loadAllData();
    }
  };

  const closeNewCall = () => {
    setNewCallVisible(false);
    setContactQuery('');
  };

  const handleStartCallWithContact = (contactItem, video = false) => {
    closeNewCall();
    setSelectedCall(null);

    navigation.navigate('VoiceCall', {
      contact: {
        id: contactItem.id || contactItem.phone_number,
        phone_number: contactItem.phone_number || contactItem.id,
        name: getName(contactItem),
        avatar: contactItem.avatar || 'PK',
        avatar_url: contactItem.avatar_url || contactItem.avatarUrl,
        avatar_color: contactItem.avatar_color || contactItem.avatarColor || DEFAULT_AVATAR_COLOR,
      },
      isOutgoing: true,
      video,
    });
  };

  const handleClearHistory = () => {
    appAlert('Clear call log?', 'This removes your entire call history from this device.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear all',
        style: 'destructive',
        onPress: async () => {
          await localStorageService.clearCallHistoryLocal();
          setCallLogs([]);
        },
      },
    ]);
  };

  // Long-press a call to remove just that entry
  const handleDeleteCall = (call) => {
    appAlert('Delete this call?', `${call.name ? nameOf(call) : 'This call'} will be removed from your call log on this phone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const updated = await localStorageService.deleteCallRecordLocal(call.id);
          if (updated) setCallLogs(updated);
          else appAlert('Couldn’t delete the call', 'Please try again.');
        },
      },
    ]);
  };

  const openMessage = (call) => {
    setSelectedCall(null);
    navigation.navigate('ChatDetail', {
      chat: {
        id: call.phone_number || call.id,
        phone_number: call.phone_number || call.id,
        name: call.name,
        avatar: call.avatar,
        avatar_color: call.avatar_color,
      },
    });
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setLogQuery('');
  };

  /* ------------------------------ render ------------------------------ */

  const renderCallItem = ({ item, index, section }) => {
    const missed = isMissedCall(item);
    const outgoing = item.type === 'outgoing';
    const dur = durationText(item);
    const isLast = index === section.data.length - 1;

    return (
      <TouchableOpacity
        style={styles.callRow}
        activeOpacity={0.7}
        onPress={() => setSelectedCall(item)}
        onLongPress={() => handleDeleteCall(item)}
        delayLongPress={350}
        accessibilityHint="Long-press to delete this call"
      >
        <View style={styles.callAvatarWrap}>
          <Avatar person={item} size={52} />
        </View>

        <View style={[styles.callBody, !isLast && styles.callBodyDivider]}>
          <View style={styles.callTextWrap}>
            <Text style={[styles.contactName, missed && { color: theme.danger }]} numberOfLines={1}>
              {nameOf(item)}
            </Text>
            <View style={styles.callMetaRow}>
              <CustomIcon
                name={outgoing ? 'arrow-up-right' : 'arrow-down-left'}
                size={14}
                color={missed ? theme.danger : theme.success}
                style={{ marginRight: 5 }}
              />
              {/* Voice or video, at a glance */}
              <CustomIcon
                name={isVideoCall(item) ? 'video' : 'phone'}
                size={13}
                color={theme.muted}
                style={{ marginRight: 4 }}
              />
              <Text style={styles.callTimeText} numberOfLines={1}>
                {isVideoCall(item) ? 'Video' : 'Voice'}
                {'  ·  '}
                {formatCall12Hr(item.start_time || item.time)}
                {dur ? `  ·  ${dur}` : ''}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.callActionBtn}
            onPress={() => handleStartCallWithContact(item, item.media === 'video')}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel={item.media === 'video' ? 'Video call back' : 'Call back'}
          >
            <CustomIcon name={item.media === 'video' ? 'video' : 'phone'} size={19} color={theme.success} />
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  const renderQuickCall = () => {
    if (filter !== 'all' || logQuery) return null;
    // Paired: my person first, with how long we talked this week
    const partnerCard =
      couple.status === 'paired' && couple.partner ? (
        <PartnerCallCard
          couple={couple}
          callLogs={callLogs}
          onCall={(video) => handleStartCallWithContact({ ...partnerChat(couple), avatar: initialsOf(couple.partner.name) }, video)}
        />
      ) : null;
    if (quickContacts.length === 0) return partnerCard;
    return (
      <>
      {partnerCard}
      <View style={styles.quickWrap}>
        <Text style={styles.listSectionTitle}>Quick call</Text>
        <FlatList
          horizontal
          data={quickContacts}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(c, i) => `${c.id || c.phone_number || 'c'}_${i}`}
          contentContainerStyle={{ paddingHorizontal: 16 }}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.quickItem}
              activeOpacity={0.8}
              onPress={() => handleStartCallWithContact(item)}
            >
              <Avatar person={item} size={58} />
              <Text style={styles.quickName} numberOfLines={1}>
                {isMyPerson(couple, personOf(item)) ? nameOf(item) : getName(item).split(' ')[0]}
              </Text>
            </TouchableOpacity>
          )}
        />
      </View>
      </>
    );
  };

  const renderEmpty = () => {
    if (callLogs.length === 0) {
      return (
        <EmptyState
          icon="phone-call"
          title="Make calls on Flick"
          text="Call your contacts on Flick, and anyone who has messaged or called you."
          actionLabel="Start a call"
          actionIcon="phone"
          onAction={openNewCall}
        >
          <Text style={styles.emptySecurityNote}>🔒 Encrypted voice and video calls</Text>
        </EmptyState>
      );
    }
    return (
      <EmptyState icon="search" title="No calls found" text="Try a different filter or search." compact />
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop variant="hero" />
      <StatusBar backgroundColor={theme.hero} barStyle={theme.heroBar} />

      {/* ------------ header ------------ */}
      <View style={styles.header}>
        {searchOpen ? (
          <View style={styles.searchBar}>
            <CustomIcon name="search" size={17} color={theme.headerMuted} style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchBarInput}
              placeholder="Search name or number"
              placeholderTextColor={theme.headerMuted}
              value={logQuery}
              onChangeText={setLogQuery}
              autoFocus
              returnKeyType="search"
            />
            <TouchableOpacity
              onPress={closeSearch}
              hitSlop={{ top: 13, bottom: 13, left: 13, right: 13 }}
              accessibilityRole="button"
              accessibilityLabel="Close search"
            >
              <CustomIcon name="x" size={18} color={theme.headerMuted} />
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <Text style={styles.headerTitle}>Calls</Text>
            <View style={styles.headerActions}>
              {callLogs.length > 0 && (
                <TouchableOpacity
                  style={styles.iconBtn}
                  onPress={() => setSearchOpen(true)}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel="Search calls"
                >
                  <CustomIcon name="search" size={20} color={theme.headerText} />
                </TouchableOpacity>
              )}
              {callLogs.length > 0 && (
                <TouchableOpacity
                  style={styles.iconBtn}
                  onPress={handleClearHistory}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel="Clear call log"
                >
                  <CustomIcon name="trash-2" size={19} color={theme.headerMuted} />
                </TouchableOpacity>
              )}
            </View>
          </>
        )}
      </View>

      {/* ------------ filter chips ------------ */}
      {callLogs.length > 0 && (
        <View style={styles.chipsRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                hitSlop={SPACE.xs}
                onPress={() => setFilter(f.key)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{f.label}</Text>
                {f.key === 'missed' && missedCount > 0 && (
                  <View style={styles.chipBadge}>
                    <Text style={styles.chipBadgeText}>{missedCount}</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {/* ------------ list ------------ */}
      <KeyboardAvoider style={styles.listContainer}>
        {sections.length === 0 ? (
          renderEmpty()
        ) : (
          <SectionList
            sections={sections}
            renderItem={renderCallItem}
            keyExtractor={(item, index) => String(item?.id ? `${item.id}_${index}` : `call_${index}`)}
            ListHeaderComponent={renderQuickCall}
            renderSectionHeader={({ section }) => <Text style={styles.listSectionTitle}>{section.title}</Text>}
            stickySectionHeadersEnabled={false}
            contentContainerStyle={{ paddingTop: 12, paddingBottom: 170 }}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onPullRefresh}
                tintColor={theme.brand}
                colors={[theme.brand]}
              />
            }
          />
        )}
      </KeyboardAvoider>

      {/* ------------ floating call button (not while the empty state shows "Start a call") ------------ */}
      {callLogs.length > 0 && (
        <Animated.View style={[styles.fabWrap, { bottom: tabBarClearance(insets) + FAB_GAP, transform: [{ scale: fabScale }] }]}>
          <TouchableOpacity
            style={styles.fab}
            activeOpacity={0.85}
            onPress={openNewCall}
            accessibilityRole="button"
            accessibilityLabel="New call"
          >
            <CustomIcon name="phone-call" size={SIZE.iconLg} color={theme.brandText} />
          </TouchableOpacity>
        </Animated.View>
      )}

      {/* ------------ call info sheet ------------ */}
      <Modal visible={!!selectedCall} transparent animationType="slide" onRequestClose={() => setSelectedCall(null)}>
        <View style={styles.modalRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setSelectedCall(null)}>
            <View style={styles.modalBackdrop} />
          </Pressable>

          {selectedCall && (
            <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
              <View style={styles.grabber} />

              <View style={styles.detailProfile}>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setCallPhotoOpen(true)}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`View ${nameOf(selectedCall)}’s photo`}
                >
                  <Avatar person={selectedCall} size={72} />
                </TouchableOpacity>
                <Text style={styles.detailName} numberOfLines={1}>
                  {nameOf(selectedCall)}
                </Text>
                <Text style={styles.detailPhone}>{selectedCall.phone_number || selectedCall.id}</Text>
              </View>

              <View style={styles.detailActions}>
                <TouchableOpacity style={styles.detailCallBtn} onPress={() => handleStartCallWithContact(selectedCall)}>
                  <CustomIcon name="phone" size={18} color={theme.brandText} style={{ marginRight: 8 }} />
                  <Text style={styles.detailCallBtnText}>Voice</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.detailCallBtn, styles.detailVideoBtn]}
                  onPress={() => handleStartCallWithContact(selectedCall, true)}
                >
                  <CustomIcon name="video" size={18} color={theme.brandText} style={{ marginRight: 8 }} />
                  <Text style={styles.detailCallBtnText}>Video</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.detailMsgBtn} onPress={() => openMessage(selectedCall)}>
                  <CustomIcon name="message-square" size={18} color={theme.text} style={{ marginRight: 8 }} />
                  <Text style={styles.detailMsgBtnText}>Message</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.timelineCard}>
                <TimelineRow
                  icon={isVideoCall(selectedCall) ? 'video' : 'phone'}
                  color={isMissedCall(selectedCall) ? theme.danger : theme.success}
                  label="Call type"
                  value={callTypeLabel(selectedCall)}
                  extra={callDayLabel(selectedCall)}
                />
                <TimelineRow
                  icon="clock"
                  color={theme.brand}
                  label="Call started"
                  value={formatCall12Hr(selectedCall.start_time || selectedCall.time)}
                />
                <TimelineRow
                  icon="check-circle"
                  color={theme.info}
                  label="Call ended"
                  value={formatCall12Hr(
                    selectedCall.end_time || selectedCall.ended_at || selectedCall.start_time || selectedCall.time
                  )}
                />
                <TimelineRow
                  icon="activity"
                  color={theme.success}
                  label="Duration"
                  value={durationText(selectedCall) || 'No answer'}
                  last
                />
              </View>
            </View>
          )}
        </View>
        {/* Inside the sheet's Modal, so closing the photo comes back to the call */}
        {selectedCall && (
          <ProfilePhotoViewer
            visible={callPhotoOpen}
            name={nameOf(selectedCall)}
            url={getAvatar(selectedCall).uri}
            color={getAvatar(selectedCall).color}
            initials={getAvatar(selectedCall).initials}
            onClose={() => setCallPhotoOpen(false)}
          />
        )}
      </Modal>

      {/* ------------ new call sheet (your contacts on Flick and chats) ------------ */}
      <Modal visible={newCallVisible} transparent animationType="slide" onRequestClose={closeNewCall}>
        <KeyboardAvoider style={styles.modalRoot} bottomInset={insets.bottom}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeNewCall}>
            <View style={styles.modalBackdrop} />
          </Pressable>

          <View style={[styles.sheet, styles.pickerSheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={styles.grabber} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>New call</Text>
              <TouchableOpacity
                onPress={closeNewCall}
                style={styles.modalCloseBtn}
                hitSlop={HIT_SLOP}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <CustomIcon name="x" size={20} color={theme.muted} />
              </TouchableOpacity>
            </View>

            <View style={styles.searchBox}>
              <CustomIcon name="search" size={16} color={theme.muted} style={{ marginRight: 8 }} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search contacts"
                placeholderTextColor={theme.placeholder}
                value={contactQuery}
                onChangeText={setContactQuery}
              />
            </View>

            <FlatList
              data={filteredContacts}
              keyExtractor={(c, i) => `${c.id || c.phone_number || 'c'}_${i}`}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              style={{ flex: 1 }}
              ListHeaderComponent={
                contactAccess && contactAccess !== 'granted' ? (
                  <TouchableOpacity style={styles.contactRow} activeOpacity={0.7} onPress={allowContacts}>
                    <View style={[styles.allowIcon, { marginRight: 12 }]}>
                      <CustomIcon name="users" size={20} color={theme.brandText} />
                    </View>
                    <View style={styles.contactInfo}>
                      <Text style={styles.contactInfoName}>
                        {contactAccess === 'blocked' ? 'Turn on contact access' : 'Allow contact access'}
                      </Text>
                      <Text style={styles.contactInfoPhone} numberOfLines={2}>
                        To call your phone contacts who are on Flick
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : null
              }
              ListEmptyComponent={
                <View style={styles.noMatch}>
                  <Text style={styles.noMatchTitle}>No contacts found</Text>
                  <Text style={styles.noMatchSub}>
                    You can call your contacts on Flick, and anyone who has messaged or called you.
                  </Text>
                </View>
              }
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.contactRow}
                  activeOpacity={0.7}
                  onPress={() => handleStartCallWithContact(item)}
                >
                  <View style={{ marginRight: 12 }}>
                    <Avatar person={item} size={46} />
                  </View>
                  <View style={styles.contactInfo}>
                    <Text style={styles.contactInfoName} numberOfLines={1}>
                      {nameOf(item)}
                    </Text>
                    <Text style={styles.contactInfoPhone} numberOfLines={1}>
                      {item.phone_number || item.quote || 'Available on Flick'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.callIconBtn, { marginRight: 8 }]}
                    onPress={() => handleStartCallWithContact(item, true)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
                    accessibilityLabel={`Video call ${nameOf(item)}`}
                  >
                    <CustomIcon name="video" size={18} color={theme.success} />
                  </TouchableOpacity>
                  <View style={styles.callIconBtn}>
                    <CustomIcon name="phone" size={18} color={theme.success} />
                  </View>
                </TouchableOpacity>
              )}
            />
          </View>
        </KeyboardAvoider>
      </Modal>
    </SafeAreaView>
  );
}

/* ------------------------------- styles ------------------------------ */

const makeStyles = (t) => StyleSheet.create({
  container: { flex: 1, backgroundColor: t.hero },

  /* header */
  header: {
    height: SIZE.header,
    paddingHorizontal: SPACE.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'transparent', // the glowing GlassBackdrop shows through
  },
  headerTitle: { ...TYPE.largeTitle, color: t.heroText },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  iconBtn: { padding: SPACE.sm, marginLeft: SPACE.sm, borderRadius: RADIUS.pill, backgroundColor: t.heroField, borderWidth: 1, borderColor: t.heroBorder },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 42,
    borderRadius: 21,
    paddingHorizontal: 14,
    backgroundColor: t.heroField,
    borderWidth: 1,
    borderColor: t.heroBorder,
  },
  searchBarInput: { flex: 1, color: t.headerText, fontSize: 15, fontFamily: FONTS.regular, paddingVertical: 0 },

  /* chips */
  chipsRow: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    paddingTop: 4,
    paddingBottom: 18,
    backgroundColor: 'transparent', // the glowing GlassBackdrop shows through
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    paddingHorizontal: SPACE.md,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: t.heroBorder,
    backgroundColor: t.heroField,
    marginRight: 8,
  },
  chipActive: { backgroundColor: t.brandSoft, borderColor: t.brandStrong },
  chipText: { color: t.headerText, fontSize: 13, fontFamily: FONTS.semibold },
  chipTextActive: { color: t.brandStrong, fontFamily: FONTS.bold },
  chipBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    marginLeft: 6,
    backgroundColor: t.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipBadgeText: { color: t.brandText, fontSize: 11, fontFamily: FONTS.heavy },

  /* list */
  listContainer: {
    flex: 1,
    backgroundColor: t.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
  },
  listSectionTitle: {
    ...SECTION_LABEL,
    color: t.muted,
    paddingHorizontal: SPACE.lg,
    paddingTop: 14,
    paddingBottom: 6,
  },
  quickWrap: { paddingBottom: 8 },
  quickItem: { width: 70, alignItems: 'center', marginRight: 6, paddingTop: 4 },
  quickName: { fontSize: 12, fontFamily: FONTS.semibold, color: t.text, marginTop: 6, maxWidth: 66 },

  callRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16 },
  callAvatarWrap: { marginRight: 14 },
  callBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingRight: 16,
  },
  callBodyDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border },
  callTextWrap: { flex: 1, paddingRight: 8 },
  contactName: { ...t.type.callout, color: t.text, marginBottom: 4 },
  callMetaRow: { flexDirection: 'row', alignItems: 'center' },
  callTimeText: { ...t.type.footnote, color: t.muted, flexShrink: 1 },
  callActionBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: t.successSoft,
    justifyContent: 'center',
    alignItems: 'center',
  },

  /* empty states */
  emptySecurityNote: { ...TYPE.caption, color: t.success, backgroundColor: t.successSoft, borderRadius: RADIUS.sm, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs, marginTop: SPACE.md },
  noMatch: { alignItems: 'center', paddingTop: SPACE.xxl * 2, paddingHorizontal: SPACE.xl },
  noMatchTitle: { fontSize: 16, fontFamily: FONTS.bold, color: t.text, marginTop: 12 },
  noMatchSub: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 4, textAlign: 'center' },

  /* FAB */
  // the same floating button as Chats
  fabWrap: { position: 'absolute', right: SPACE.lg },
  fab: {
    width: SIZE.fab,
    height: SIZE.fab,
    borderRadius: RADIUS.pill,
    backgroundColor: t.brand,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOW.lg(t),
  },

  /* sheets */
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { flex: 1, backgroundColor: t.overlay },
  sheet: {
    backgroundColor: t.elevated,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  pickerSheet: { height: '82%' },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: t.border, marginBottom: 14 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { ...TYPE.title, color: t.text },
  modalCloseBtn: { padding: 6 },


  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: t.surfaceAlt,
    borderRadius: RADIUS.md,
    borderColor: t.border,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACE.md,
    height: SIZE.hit,
    marginBottom: 8,
  },
  searchInput: { flex: 1, fontSize: 15, fontFamily: FONTS.regular, color: t.text, paddingVertical: 0 },

  contactRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  contactInfo: { flex: 1, paddingRight: 8 },
  contactInfoName: { ...t.type.callout, color: t.text },
  contactInfoPhone: { ...t.type.footnote, color: t.muted, marginTop: 2 },
  allowIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: t.brand,
    justifyContent: 'center',
    alignItems: 'center',
  },
  callIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: t.successSoft,
    justifyContent: 'center',
    alignItems: 'center',
  },

  /* call info */
  detailProfile: { alignItems: 'center', marginBottom: 18 },
  detailName: { ...t.type.title, color: t.text, marginTop: 12, maxWidth: '90%' },
  detailPhone: { ...t.type.subhead, color: t.muted, marginTop: 4 },
  detailActions: { flexDirection: 'row', marginBottom: 18 },
  detailCallBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.success,
    borderRadius: 16,
    height: 50,
    marginRight: 12,
  },
  detailCallBtnText: { color: t.brandText, fontSize: 15, fontFamily: FONTS.bold },
  detailVideoBtn: { marginLeft: 8 },
  detailMsgBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.surfaceAlt,
    borderRadius: 16,
    height: 50,
  },
  detailMsgBtnText: { color: t.text, fontSize: 15, fontFamily: FONTS.bold },

  timelineCard: { backgroundColor: t.surfaceAlt, borderRadius: 18, padding: 14, borderWidth: 1, borderColor: t.divider },
  timelineItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  timelineIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  timelineLabel: { fontSize: 12, color: t.muted, fontFamily: FONTS.semibold },
  timelineValue: { fontSize: 14, color: t.text, fontFamily: FONTS.bold, marginTop: 2 },
  timelineExtra: { fontSize: 12, color: t.placeholder, fontFamily: FONTS.semibold },
  timelineDivider: { height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginVertical: 4, marginLeft: 46 },
});