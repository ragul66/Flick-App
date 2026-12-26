import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  Pressable,
  StatusBar,
  ScrollView,
  Modal,
  RefreshControl,
  Animated,
  Easing,
  BackHandler,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { FlashList } from '@shopify/flash-list';
import CustomIcon from '../components/CustomIcon';
import { tabBarClearance, FAB_GAP } from '../components/tabBarLayout';
import { logoutApi, getAuthSession, archiveChatApi, getResolvedAvatarUrl } from '../services/api';
import { chatSocket } from '../services/chatSocket';
import { requestAppPermissions } from '../services/permissions';
import { refreshContactsIfStale } from '../services/contactSync';
import { localStorageService } from '../services/localStorage';
import { syncEngine, applyConversationDelta, isRemovedAgentChat } from '../services/syncEngine';
import { useTheme, useThemedStyles, usePreferences, BRAND } from '../theme/ThemeProvider';
import { FW, RADIUS, SHADOW, SIZE, SPACE, TYPE } from '../theme/theme';
import Avatar from '../components/Avatar';
import EmptyState from '../components/EmptyState';
import { PressScale, FadeIn } from '../components/motion';
import { serverDate, formatListTime, parseServerTime, parseListTime } from '../services/time';
import { appAlert } from '../services/dialog';
import { isGroupChat, typingLabel } from '../components/GroupBits';
import KeyboardAvoider from '../components/KeyboardAvoider';
import useConnection from '../components/useConnection';
import { nameFor, partnerChat, partnerName, useCouple } from '../services/couple';
import { notes, useNotes } from '../services/notes';
import { useDrafts } from '../services/drafts';
import { isMuted, syncMutes, toggleMute } from '../services/chatMute';
import LetterTick, { LETTER_LABELS } from '../components/LetterTick';
import { MyNoteButton, NoteBubble } from '../components/Notes';
import { lastMessageTicks, renderStatusTicks, tickFromServer } from './chat/chatHelpers';
import { ProfilePhotoViewer } from './chat/MediaViewers';

/* ----------------------------- Config ----------------------------- */

const DISCONNECTED_FALLBACK_POLL_MS = 60000;
const ROW_HEIGHT = SIZE.avatarLg + SPACE.md * 2; // a chat row: avatar plus its vertical padding
const PRESENCE_REFRESH_MS = 15000;

// The chips are 36pt tall: a little extra above and below makes them 44pt to tap
const FILTER_HIT_SLOP = { top: 4, bottom: 4 };

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'groups', label: 'Groups' },
  { key: 'online', label: 'Online' },
];

/* ----------------------------- Helpers ----------------------------- */

const isSameUser = (u1, u2) => {
  if (!u1 || !u2) return false;
  const s1 = String(u1).trim();
  const s2 = String(u2).trim();
  if (s1 === s2) return true;
  const d1 = s1.replace(/\D/g, '');
  const d2 = s2.replace(/\D/g, '');
  if (d1 && d2) {
    if (d1 === d2) return true;
    if (d1.length >= 7 && d2.length >= 7) {
      return d1.endsWith(d2) || d2.endsWith(d1);
    }
  }
  return false;
};

/** A chat's name in the list: my nickname for my person, else the name it has. */
const chatTitle = (couple, chat) => nameFor(couple, chat, chat.name || chat.username || chat.phone_number);

const sameChat = (a, b) =>
  Boolean(a && b) &&
  ((a.id != null && a.id === b.id) || (!!a.phone_number && a.phone_number === b.phone_number));

// The AI agent chat of older versions may still be in a saved list: never shown
const withoutAgentChat = (list) => (Array.isArray(list) ? list.filter((c) => !isRemovedAgentChat(c)) : []);

const formatChatTime = (timeVal) => {
  if (!timeVal) return '';
  try {
    // Today "3:46 PM" · "Yesterday" · weekday · date, in the phone's timezone
    const label = formatListTime(timeVal);
    if (label) return label;
    // 24-hour strings like "19:08" become 12-hour
    const match = String(timeVal).match(/^(\d{1,2}):(\d{2})$/);
    if (match) {
      let h = parseInt(match[1], 10);
      const ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return `${h}:${match[2]} ${ampm}`;
    }
    return String(timeVal);
  } catch (_) {
    return String(timeVal);
  }
};

const formatLastSeen = (val) => {
  if (!val) return ''; // hidden by privacy settings
  const d = serverDate(val);
  if (isNaN(d.getTime())) return 'Offline';
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
  if (d.toDateString() === now.toDateString()) return `Last seen today at ${t}`;
  if (d.toDateString() === yesterday.toDateString()) return `Last seen yesterday at ${t}`;
  return `Last seen ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
};

const cleanPreview = (raw) =>
  String(raw)
    .replace(/\*\*/g, '')
    .replace(/^\s*[*-]\s+/gm, '• ')
    .replace(/\*/g, '');

const nowIso = (ts) => (parseServerTime(ts) || new Date()).toISOString();

// A live message the last sync already counted (it arrived while the sync was in flight)
// must not be counted twice: compare with the server time the sync's unread count covers.
const alreadyCounted = (chat, ts) => {
  const synced = parseServerTime(chat?.synced_time)?.getTime();
  const at = parseServerTime(ts)?.getTime();
  return !!synced && !!at && at <= synced;
};

/* ------------------------- Small UI components ------------------------- */

/** A chat's avatar: the shared Avatar fed from a conversation record. */
function ChatAvatar({ chat, size = SIZE.avatarLg }) {
  return (
    <Avatar
      name={chat.name || chat.username}
      initials={chat.avatar || undefined}
      color={chat.avatarColor || chat.avatar_color || BRAND}
      url={chat.avatar_url || chat.avatarUrl}
      size={size}
    />
  );
}

// Grey placeholder rows shown while the first load is in progress.
function SkeletonList() {
  const styles = useThemedStyles(makeStyles);
  const pulse = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.4, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View style={{ opacity: pulse }} accessibilityLabel="Loading chats">
      {Array.from({ length: 8 }).map((_, i) => (
        <View key={i} style={styles.chatRow}>
          <View style={styles.skelAvatar} />
          <View style={styles.chatContent}>
            <View style={[styles.skelLine, styles.skelName, { width: `${45 + ((i * 13) % 30)}%` }]} />
            <View style={[styles.skelLine, styles.skelPreview, { width: `${60 + ((i * 7) % 25)}%` }]} />
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

const PIN_AVATAR = SIZE.avatarLg; // inside a 3pt rose ring with a 3pt gap

/**
 * My person, pinned above every other chat (Flick for lovers): bigger, with a rose ring, and
 * "writing you a letter…" while they type.
 */
// In front of my last message, like WhatsApp: the love letters (Settings → Chats → "Love letter
// ticks": closed → sealed with a heart → 💌) or ✓ / ✓✓, blue once read
function PreviewTicks({ status }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const { prefs } = usePreferences();
  if (!status) return null;
  if (prefs.letterTicks !== false) {
    return (
      <View style={styles.previewLetter}>
        <LetterTick
          status={status}
          color={status === 'delivered' ? theme.muted : theme.placeholder}
          heart={theme.brand}
          bg={theme.surface}
          size={SIZE.iconSm + 1}
        />
      </View>
    );
  }
  return (
    <Text
      style={[
        styles.previewTicks,
        status === 'read' ? styles.previewTicksRead : status === 'delivered' ? styles.previewTicksDelivered : null,
      ]}
      accessibilityLabel={LETTER_LABELS[status]}
    >
      {renderStatusTicks(status)}
    </Text>
  );
}

function PartnerPin({ couple, chat, note, draft, onOpen, onPeek, onReplyNote }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const { prefs } = usePreferences();
  const partner = couple.partner || {};
  const [typing, setTyping] = useState(false);
  const timer = useRef(null);

  useEffect(() => {
    const off = chatSocket.addListener(({ type, data }) => {
      if (!data || !(type === 'typing_start' || type === 'typing_stop')) return;
      if (!isSameUser(data.sender_id, partner.id) && !isSameUser(data.sender_id, partner.phone_number)) return;
      clearTimeout(timer.current);
      setTyping(type === 'typing_start');
      if (type === 'typing_start') timer.current = setTimeout(() => setTyping(false), 3500);
    });
    return () => {
      off();
      clearTimeout(timer.current);
    };
  }, [partner.id, partner.phone_number]);

  const row = chat || partnerChat(couple);
  const unread = (chat?.unread || 0) > 0;
  const last = cleanPreview(chat?.last_message || chat?.lastMessage || 'Say something sweet 💕');
  const showDraft = !!draft && !unread;
  const avatarUrl = partner.avatar_url ? getResolvedAvatarUrl(partner.avatar_url) : null;

  return (
    <PressScale
      scaleTo={0.985}
      style={[styles.pin, !!note && styles.chatRowWithNote]}
      onPress={() => onOpen({ ...row, online: chat?.online })}
      accessibilityRole="button"
      accessibilityLabel={`Open chat with ${partnerName(couple)}${unread ? `, ${chat.unread} unread` : ''}`}
    >
      {/* Their photo opens the same popup as in every other row */}
      <Pressable
        style={styles.pinAvatarRing}
        onPress={() => onPeek({ ...row, online: chat?.online })}
        hitSlop={6}
        accessibilityRole="imagebutton"
        accessibilityLabel={`${partnerName(couple)}’s photo`}
      >
        <Avatar name={partner.name} color={partner.avatar_color || theme.brand} url={avatarUrl} size={PIN_AVATAR} />
        <View style={styles.pinHeart}>
          <Text style={styles.pinHeartText}>♥</Text>
        </View>
      </Pressable>
      <View style={styles.pinBody}>
        <View style={styles.topLine}>
          <Text style={styles.pinName} numberOfLines={1}>
            {partnerName(couple)}
          </Text>
          {!!chat?.time && <Text style={styles.pinTime}>{formatChatTime(chat.time)}</Text>}
        </View>
        <View style={styles.previewRow}>
          {!typing && !showDraft && <PreviewTicks status={lastMessageTicks(chat)} />}
          <Text style={[styles.pinLast, styles.previewText, typing && styles.pinTyping]} numberOfLines={1}>
            {typing ? (prefs.letterTicks !== false ? '✉️ writing you a letter…' : 'typing…') : showDraft ? <DraftPreview text={draft} /> : last}
          </Text>
        </View>
        <View style={styles.topLine}>
          <Text style={styles.pinTag}>{chat?.online ? 'Your person · online' : 'Your person · pinned'}</Text>
          {isMuted(chat) && <MutedIcon />}
          {unread && (
            <View style={styles.pinBadge}>
              <Text style={styles.pinBadgeText}>{chat.unread > 99 ? '99+' : chat.unread}</Text>
            </View>
          )}
        </View>
        {!!note && <NoteBubble note={note} name={partnerName(couple)} love style={styles.pinNote} onPress={() => onReplyNote(note)} />}
      </View>
    </PressScale>
  );
}

// Defined at module level so React sees the same component type on every render.
function ListSeparator() {
  const styles = useThemedStyles(makeStyles);
  return <View style={styles.separator} />;
}

/** What the list shows when it has no rows: nothing yet, nothing matched, or the first load failed. */
function ListEmpty({ query, filter, failed, onStartChat, onRetry }) {
  if (failed) {
    return (
      <EmptyState
        tone="danger"
        icon="wifi-off"
        title="Couldn’t load your chats"
        text="Check your connection and try again."
        actionLabel="Try again"
        actionIcon="refresh-cw"
        onAction={onRetry}
      />
    );
  }
  if (query) return <EmptyState icon="search" title="No chats found" text={`Nothing matched “${query}”.`} />;
  if (filter === 'unread') return <EmptyState icon="check" title="You’re all caught up" text="No unread conversations right now." />;
  if (filter === 'groups') return <EmptyState icon="users" title="No groups yet" text="Start one from the menu at the top: New group." />;
  if (filter === 'online') {
    return <EmptyState icon="users" title="No one is online" text="People who are online right now show up here." />;
  }
  return (
    <EmptyState
      icon="message-square"
      title="No chats yet"
      text="Say hello to someone special. Your conversations will show up here."
      actionLabel="Start a chat"
      actionIcon="plus"
      onAction={onStartChat}
    />
  );
}

/** "Draft: see you at…": something typed in this chat and not sent. Unread messages come first. */
function DraftPreview({ text }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <>
      <Text style={styles.draftTag}>Draft: </Text>
      {text.replace(/\s+/g, ' ').trim()}
    </>
  );
}

function MutedIcon() {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  return (
    <View style={styles.mutedIcon} accessibilityLabel="Muted">
      <CustomIcon name="bell-off" size={SIZE.iconSm} color={theme.muted} />
    </View>
  );
}

// "Archived (3)" at the top of the chat list, like WhatsApp
function ArchivedRow({ count, unread, onOpen }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  return (
    <Pressable style={({ pressed }) => [styles.archivedRow, pressed && styles.chatRowPressed]} onPress={onOpen}>
      <View style={styles.archivedIcon}>
        <CustomIcon name="archive" size={SIZE.icon} color={theme.textSecondary} />
      </View>
      <Text style={styles.archivedLabel}>Archived</Text>
      <Text style={[styles.archivedCount, unread > 0 && styles.timeTextUnread]}>{unread > 0 ? unread : count}</Text>
    </Pressable>
  );
}

const ChatRow = React.memo(function ChatRow({ item, title, note, draft, muted, onReplyNote, onOpen, onPeek, onSelect, selecting, selected, typers, introDelay }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const isGroup = isGroupChat(item);
  const isOnline = !isGroup && !!item.online;
  const unread = item.unread > 0;
  const lastMsg = cleanPreview(item.last_message || item.lastMessage || item.quote || 'Tap to chat');
  const typingText = isGroup && typers?.length ? typingLabel(typers) : '';
  const showDraft = !!draft && !unread && !typingText;

  return (
    <FadeIn enabled={introDelay != null} delay={introDelay || 0} offset={14}>
    <PressScale
      scaleTo={0.985}
      style={({ pressed }) => [styles.chatRow, !!note && styles.chatRowWithNote, pressed && styles.chatRowPressed, selected && styles.chatRowSelected]}
      // Long press selects the chat (then Archive appears at the top); while selecting, taps add / remove
      onPress={() => (selecting ? onSelect(item) : onOpen(item))}
      onLongPress={() => onSelect(item)}
      delayLongPress={250}
    >
      <Pressable style={styles.avatarWrap} onPress={() => (selecting ? onSelect(item) : onPeek(item))} hitSlop={6}>
        <ChatAvatar chat={item} />
        {selected && (
          <View style={styles.selectedCheck}>
            <CustomIcon name="check" size={13} color={theme.brandText} />
          </View>
        )}
        {isOnline && <View style={styles.onlineBadge} />}
        {isGroup && (
          <View style={styles.groupBadge}>
            <CustomIcon name="users" size={10} color={theme.text} />
          </View>
        )}
      </Pressable>

      <View style={styles.chatContent}>
        <View style={styles.topLine}>
          <View style={styles.nameWithBadgeRow}>
            <Text style={styles.contactName} numberOfLines={1}>
              {title}
            </Text>
          </View>
          <Text style={[styles.timeText, unread && styles.timeTextUnread]}>{formatChatTime(item.time)}</Text>
        </View>

        <View style={styles.bottomLine}>
          {!typingText && !showDraft && <PreviewTicks status={lastMessageTicks(item)} />}
          <Text
            style={[styles.lastMessage, unread && styles.lastMessageUnread, !!typingText && styles.lastMessageTyping]}
            numberOfLines={1}
          >
            {typingText || (showDraft ? <DraftPreview text={draft} /> : lastMsg)}
          </Text>
          {muted && <MutedIcon />}
          {unread && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadText}>{item.unread > 99 ? '99+' : item.unread}</Text>
            </View>
          )}
        </View>
        {!!note && (
          <NoteBubble
            note={note}
            name={title}
            onPress={() => (selecting ? onSelect(item) : onReplyNote(note))}
            onLongPress={() => onSelect(item)}
          />
        )}
      </View>
    </PressScale>
    </FadeIn>
  );
});

/* ----------------------------- Screen ----------------------------- */

export default function ChatListScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const online = useConnection(); // false → "Connecting…" next to the title
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const { prefs } = usePreferences();

  const [chats, setChats] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [filter, setFilter] = useState('all');
  const [menuVisible, setMenuVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncFailed, setSyncFailed] = useState(false); // last sync couldn't reach the server
  const [refreshing, setRefreshing] = useState(false);
  const [peekChat, setPeekChat] = useState(null);
  const [peekPhotoOpen, setPeekPhotoOpen] = useState(false); // the popup's photo, full screen
  const [selectedIds, setSelectedIds] = useState([]); // chats picked with a long press
  const countedIdsRef = useRef(new Set()); // message ids already added to an unread badge
  const [showArchived, setShowArchived] = useState(false);
  const [snack, setSnack] = useState(null); // { text, undo }
  const snackTimer = useRef(null);
  const [groupTyping, setGroupTyping] = useState({}); // groupId -> [{ id, name }]
  const groupTypingTimers = useRef({});

  const fabAnim = useRef(new Animated.Value(0)).current;
  const fabPress = useRef(new Animated.Value(1)).current;

  const allDrafts = useDrafts(); // chat id -> typed but not sent
  useEffect(() => syncMutes(chats), [chats]); // so an open chat knows whether it's muted

  /* ---- State helpers ---- */

  const updateChats = useCallback((fn) => {
    setChats((prev) => {
      const next = fn(prev);
      if (next === prev) return prev; // nothing changed: nothing to save
      const { user } = getAuthSession();
      localStorageService.saveConversationListLocal(user?.id, next);
      return next;
    });
  }, []);

  const markRead = useCallback(
    (chat) => updateChats((prev) => prev.map((c) => (sameChat(c, chat) ? { ...c, unread: 0 } : c))),
    [updateChats]
  );

  // "Bob is typing…" on a group's row; dropped if their typing pings stop
  const clearGroupTyper = useCallback((groupId, userId) => {
    const key = `${groupId}:${userId}`;
    clearTimeout(groupTypingTimers.current[key]);
    delete groupTypingTimers.current[key];
    setGroupTyping((prev) => {
      const list = (prev[groupId] || []).filter((t) => t.id !== userId);
      if (list.length === (prev[groupId] || []).length) return prev;
      return { ...prev, [groupId]: list };
    });
  }, []);

  const setGroupTyper = useCallback(
    (groupId, person) => {
      const key = `${groupId}:${person.id}`;
      clearTimeout(groupTypingTimers.current[key]);
      groupTypingTimers.current[key] = setTimeout(() => clearGroupTyper(groupId, person.id), 4500);
      setGroupTyping((prev) => {
        const list = (prev[groupId] || []).filter((t) => t.id !== person.id);
        return { ...prev, [groupId]: [...list, person] };
      });
    },
    [clearGroupTyper]
  );

  useEffect(
    () => () => {
      Object.values(groupTypingTimers.current).forEach(clearTimeout);
    },
    []
  );

  /* ---- Data loading with Delta Sync ---- */

  const loadCachedConversations = useCallback(async () => {
    try {
      const { user } = getAuthSession();
      const cached = await localStorageService.getConversationListLocal(user?.id);
      // Online dots are live state: never restore them from storage (the server snapshot sets them)
      if (cached && cached.length > 0) {
        setChats(withoutAgentChat(cached).map((c) => ({ ...c, online: false })));
        // Saved chats show right away; the sync fills in changes silently
        setLoading(false);
      }
    } catch (_) {}
    // Nothing saved (first run): the skeleton stays until the first sync answers, so the
    // empty state never flashes before chats arrive
  }, []);

  const triggerSync = useCallback(async (forceFull = false) => {
    try {
      const res = await syncEngine.syncConversations({ forceFullSync: forceFull });
      // The engine reports a network failure instead of throwing (and keeps the saved list)
      setSyncFailed(res?.success === false && res.reason !== 'unauthenticated');
    } catch (e) {
      console.warn('[ChatListScreen] Sync error:', e);
      setSyncFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Listen to background sync engine updates and update state immediately
  useEffect(() => {
    const removeSyncListener = syncEngine.addListener((updatedChats, meta) => {
      if (!Array.isArray(updatedChats)) return;
      if (meta?.delta && !meta.fullSync) {
        // Apply only the chats this sync changed to what's on screen. Replacing the whole list
        // would drop messages that arrived live while the sync was running.
        updateChats((prev) => (prev.length ? applyConversationDelta(prev, meta.delta) : updatedChats));
      } else {
        // Full sync: the server's list is the truth; keep the live online dots
        setChats((prev) =>
          updatedChats.map((c) => {
            const live = prev.find((p) => sameChat(p, c));
            return live ? { ...c, online: live.online } : { ...c, online: false };
          })
        );
      }
      setLoading(false);
    });
    return () => removeSyncListener();
  }, [updateChats]);

  // Sync on screen focus, and slow 60s fallback poll ONLY while socket is disconnected
  useFocusEffect(
    useCallback(() => {
      loadCachedConversations();
      triggerSync(false);
      notes.refresh();

      const timer = setInterval(() => {
        if (!chatSocket.isConnected()) {
          triggerSync(false);
        }
      }, DISCONNECTED_FALLBACK_POLL_MS);

      // Green dots: fresh snapshot now, then a light re-check (live updates arrive instantly anyway)
      chatSocket.requestOnlineSnapshot();
      const presenceTimer = setInterval(() => chatSocket.requestOnlineSnapshot(), PRESENCE_REFRESH_MS);

      return () => {
        clearInterval(timer);
        clearInterval(presenceTimer);
      };
    }, [loadCachedConversations, triggerSync])
  );

  useEffect(() => {
    const onBack = () => {
      if (selectedIds.length) {
        setSelectedIds([]);
        return true;
      }
      if (showArchived) {
        setShowArchived(false);
        return true;
      }
      if (menuVisible) {
        setMenuVisible(false);
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [menuVisible, selectedIds.length, showArchived]);

  useEffect(() => {
    requestAppPermissions();
    // Keeps "contacts on Flick" current for calls and Flick Web (only if contact access is on)
    refreshContactsIfStale(6 * 60 * 60 * 1000);

    Animated.spring(fabAnim, { toValue: 1, friction: 5, tension: 80, delay: 350, useNativeDriver: true }).start();

    // Real-time presence and message updates
    const removeListener = chatSocket.addListener((frame) => {
      const { type, data } = frame;

      if (type === 'presence_update') {
        const ids = [data?.user_id, ...(data?.aliases || [])].filter(Boolean);
        setChats((prev) =>
          prev.map((c) => {
            const matches = ids.some((oid) => isSameUser(c.id, oid) || isSameUser(c.phone_number, oid));
            if (!matches) return c;
            return {
              ...c,
              online: !!data.is_online,
              // No time from the server = hidden by privacy settings: keep it hidden, don't invent one
              last_seen: data.is_online ? c.last_seen : data.last_seen || null,
            };
          })
        );
      } else if (type === 'online_users_snapshot') {
        const onlineIds = data?.online_user_ids || [];
        setChats((prev) =>
          prev.map((c) => ({
            ...c,
            online: onlineIds.some((oid) => isSameUser(c.id, oid) || isSameUser(c.phone_number, oid)),
          }))
        );
      } else if (type === 'connection_status') {
        if (data?.connected) triggerSync(false);
      } else if (type === 'app_active') {
        triggerSync(false);
      } else if (type === 'chat_message' && data) {
        // The same message can be announced twice (socket + push): count each one once
        const msgId = data.message_id || data.id;
        if (msgId) {
          if (countedIdsRef.current.has(msgId)) return;
          countedIdsRef.current.add(msgId);
          if (countedIdsRef.current.size > 500) countedIdsRef.current = new Set([msgId]);
        }
        updateChats((prev) => {
          const senderId = String(data.sender_id);
          const matches = (c) => isSameUser(c.id, senderId) || isSameUser(c.phone_number, senderId);
          const target = prev.find(matches);

          if (target) {
            const others = prev.filter((c) => !matches(c));
            const counted = alreadyCounted(target, data.timestamp);
            const modified = {
              ...target,
              last_message: counted ? target.last_message : data.content,
              time: counted ? target.time : nowIso(data.timestamp),
              unread: (target.unread || 0) + (counted ? 0 : 1),
              // Their message is the last line now: no ticks in front of it
              ...(counted ? {} : { last_from_me: false, last_status: null, last_message_id: msgId || null }),
            };
            return [modified, ...others]; // newest conversation first
          }

          // Someone not in the list yet: create the row instantly
          const newContact = {
            id: senderId,
            phone_number: senderId,
            name: data.sender_name || `User ${senderId.slice(-4)}`,
            avatar: (data.sender_name || senderId).slice(-2).toUpperCase(),
            avatar_color: data.sender_color || '#3B82F6',
            avatar_url: data.sender_avatar_url || null,
            quote: 'Available on Flick',
            online: false,
            last_message: data.content,
            time: nowIso(data.timestamp),
            unread: 1,
          };
          return [newContact, ...prev];
        });
      } else if (type === 'group_message' && data?.group_id) {
        const isSystem = data.kind === 'system';
        const fromMe = isSameUser(data.sender_id, getAuthSession()?.user?.id);
        const preview = isSystem ? data.content : `${fromMe ? 'You' : data.sender_name || 'Someone'}: ${data.content}`;
        let known = true;
        updateChats((prev) => {
          const target = prev.find((c) => c.id === data.group_id);
          if (!target) {
            known = false;
            return prev;
          }
          const modified = {
            ...target,
            last_message: preview,
            time: nowIso(data.timestamp),
            unread: (target.unread || 0) + (isSystem || fromMe || alreadyCounted(target, data.timestamp) ? 0 : 1),
          };
          return [modified, ...prev.filter((c) => c.id !== data.group_id)];
        });
        if (!known || isSystem) triggerSync(false); // a new group, or members / name changed
        if (data.sender_id) clearGroupTyper(data.group_id, data.sender_id);
      } else if (type === 'message_sent_sync' && data) {
        // Sent from Flick Web: move that chat to the top with the new last message
        const peer = String(data.group_id || data.receiver_id || '');
        const matches = (c) => (data.group_id ? c.id === peer : isSameUser(c.id, peer) || isSameUser(c.phone_number, peer));
        let known = true;
        updateChats((prev) => {
          const target = prev.find(matches);
          if (!target) {
            known = false;
            return prev;
          }
          const preview = data.group_id ? `You: ${data.content}` : data.content;
          const mine = data.group_id
            ? {}
            : { last_from_me: true, last_message_id: data.message_id || null, last_status: tickFromServer(data.status) };
          return [{ ...target, last_message: preview, time: nowIso(data.timestamp), ...mine }, ...prev.filter((c) => !matches(c))];
        });
        if (!known) triggerSync(false);
      } else if (type === 'message_reaction' && data?.emoji) {
        // Someone reacted to my message: show it as that chat's last line, like WhatsApp
        const me = getAuthSession()?.user?.id;
        if (!isSameUser(data.sender_id, me) || isSameUser(data.user_id, me)) return;
        const peer = String(data.group_id || data.user_id);
        const about = data.message_preview ? `: “${data.message_preview}”` : ' your message';
        const line = data.group_id ? `${data.name} reacted ${data.emoji} to${about}` : `Reacted ${data.emoji} to${about}`;
        updateChats((prev) =>
          prev.map((c) =>
            (data.group_id ? c.id === peer : isSameUser(c.id, peer) || isSameUser(c.phone_number, peer))
              ? { ...c, last_message: line, time: nowIso(), last_from_me: false, last_status: null }
              : c
          )
        );
      } else if (type === 'chat_archived' && data?.peer_id) {
        // Archived / unarchived on Flick Web (or another of my devices)
        const peer = String(data.peer_id);
        updateChats((prev) =>
          prev.map((c) => (c.id === peer || isSameUser(c.id, peer) ? { ...c, archived: !!data.archived } : c))
        );
      } else if (type === 'chat_muted' && data?.peer_id) {
        // Muted / unmuted in that chat, on Flick Web or another of my devices
        const peer = String(data.peer_id);
        updateChats((prev) =>
          prev.map((c) =>
            c.id === peer || isSameUser(c.id, peer) ? { ...c, muted: !!data.muted, muted_until: data.muted_until || null } : c
          )
        );
      } else if (type === 'read_sync' && data?.peer_id) {
        // Read on Flick Web: clear the unread badge here too
        const peer = String(data.peer_id);
        updateChats((prev) =>
          prev.map((c) =>
            c.unread && (c.id === peer || isSameUser(c.id, peer) || isSameUser(c.phone_number, peer)) ? { ...c, unread: 0 } : c
          )
        );
      } else if (type === 'group_updated') {
        triggerSync(false);
      } else if (type === 'group_typing' && data?.group_id) {
        if (data.typing) setGroupTyper(data.group_id, { id: data.user_id, name: data.name });
        else clearGroupTyper(data.group_id, data.user_id);
      } else if (type === 'ack_delivered' && data?.message_id) {
        // My last message reached their phone: two ticks (the sealed letter) on that row
        const id = String(data.message_id);
        updateChats((prev) => {
          let changed = false;
          const next = prev.map((c) => {
            if (lastMessageTicks(c) !== 'sent' || String(c.last_message_id) !== id) return c;
            changed = true;
            return { ...c, last_status: 'delivered' };
          });
          return changed ? next : prev;
        });
      } else if (type === 'ack_read' && data?.reader_id) {
        // They read my messages: read ticks (💌) on that row. Only the messages listed, when the
        // server lists them (one sent while read receipts were off stays two grey ticks).
        // It says nothing about my own unread count for them, so it must not clear that badge.
        const reader = String(data.reader_id);
        const ids = Array.isArray(data.message_ids) ? data.message_ids.map(String) : null;
        updateChats((prev) => {
          let changed = false;
          const next = prev.map((c) => {
            const ticks = lastMessageTicks(c);
            if (!ticks || ticks === 'read') return c;
            if (!isSameUser(c.id, reader) && !isSameUser(c.phone_number, reader)) return c;
            if (ids && !ids.includes(String(c.last_message_id))) return c;
            changed = true;
            return { ...c, last_status: 'read' };
          });
          return changed ? next : prev;
        });
      }
    });

    return () => removeListener();
  }, [triggerSync, updateChats, fabAnim, setGroupTyper, clearGroupTyper]);

  const onRefresh = () => {
    setRefreshing(true);
    triggerSync(false);
    notes.refresh();
  };

  const retrySync = useCallback(() => {
    setSyncFailed(false);
    setLoading(true);
    triggerSync(false);
  }, [triggerSync]);

  /* ---- Navigation helpers ---- */

  const openChat = useCallback(
    (item) => {
      if (item.unread > 0) markRead(item);
      navigation.navigate('ChatDetail', { chat: item });
    },
    [navigation, markRead]
  );

  // Replying to a note: their chat, with the note quoted above the message bar
  const chatsRef = useRef(chats); // so a new message doesn't change replyToNote and redraw every row
  chatsRef.current = chats;
  const replyToNote = useCallback(
    (note) => {
      const chat = chatsRef.current.find((c) => !isGroupChat(c) && isSameUser(c.id, note.user_id)) || { ...note.user, username: note.user.name };
      if (chat.unread > 0) markRead(chat);
      navigation.navigate('ChatDetail', { chat, replyNote: { id: note.id, text: note.text } });
    },
    [navigation, markRead]
  );

  // Your phone contacts on Flick, chat with a number, invite (NewChatScreen)
  const openNewChat = useCallback(() => navigation.navigate('NewChat'), [navigation]);

  /* ---- Menu ---- */

  const confirmLogout = () => {
    appAlert('Log out?', 'You’ll need to verify your number again to sign back in.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        // App swaps to the Login screen and closes the socket once the session is cleared
        onPress: () => logoutApi(),
      },
    ]);
  };

  const handleMenuAction = (action) => {
    setMenuVisible(false);
    if (action === 'new_group') navigation.navigate('NewGroup');
    else if (action === 'starred') navigation.navigate('Starred');
    else if (action === 'linked_devices') navigation.navigate('LinkedDevices');
    else if (action === 'logout') confirmLogout();
    else if (action === 'settings') navigation.navigate('Settings');
    else if (action === 'refresh') triggerSync(false);
    else if (action === 'full_sync') triggerSync(true);
  };

  /* ---- Filtering ---- */

  const query = searchQuery.trim().toLowerCase();

  // Archived chats live in their own list (and don't count in the main list's filters)
  const counts = useMemo(() => {
    const main = chats.filter((c) => !c.archived);
    const archived = chats.filter((c) => c.archived);
    return {
      unread: main.filter((c) => c.unread > 0).length,
      online: main.filter((c) => c.online).length,
      archived: archived.length,
      archivedUnread: archived.filter((c) => c.unread > 0).length,
    };
  }, [chats]);

  // Last archived chat unarchived (here or on Flick Web): back to the main list
  useEffect(() => {
    if (showArchived && counts.archived === 0) setShowArchived(false);
  }, [showArchived, counts.archived]);

  const showHero = !query && filter === 'all' && !showArchived;

  // Flick for lovers: my person's chat is pinned at the top as its own card
  const { couple } = useCouple();
  const partnerId = couple.status === 'paired' ? couple.partner?.id : null;
  const partnerPhone = couple.partner?.phone_number;
  const isPartnerChat = useCallback(
    (c) => !!partnerId && !isGroupChat(c) && (isSameUser(c.id, partnerId) || isSameUser(c.phone_number, partnerPhone || partnerId)),
    [partnerId, partnerPhone]
  );
  const partnerRow = useMemo(() => (partnerId ? chats.find(isPartnerChat) || null : null), [chats, partnerId, isPartnerChat]);

  // Notes show inside their person's chat; mine is the photo in the header
  const { mine: myNote, notes: othersNotes } = useNotes();
  const noteByUser = useMemo(() => {
    const map = new Map();
    othersNotes.forEach((n) => {
      if (n.user.phone_number) map.set(n.user.phone_number, n);
      map.set(String(n.user_id), n);
    });
    return map;
  }, [othersNotes]);

  // Newest conversation first; chats with no messages go last
  const rows = useMemo(() => {
    const lastActivity = (c) => parseListTime(c.time || c.timestamp)?.getTime() || 0;
    return chats.filter((chat) => {
      if (showHero && isPartnerChat(chat)) return false; // my person is pinned above
      // Search looks through archived chats too; otherwise each list shows its own chats
      if (!query && !!chat.archived !== showArchived) return false;
      if (filter === 'unread' && !(chat.unread > 0)) return false;
      if (filter === 'groups' && !isGroupChat(chat)) return false;
      if (filter === 'online' && !chat.online) return false;
      if (!query) return true;
      return (
        String(chatTitle(couple, chat) || '').toLowerCase().includes(query) ||
        (chat.name || '').toLowerCase().includes(query) ||
        (chat.username || '').toLowerCase().includes(query) ||
        (chat.lastMessage || chat.last_message || '').toLowerCase().includes(query) ||
        (chat.phone_number || '').includes(searchQuery.trim())
      );
    }).sort((a, b) => lastActivity(b) - lastActivity(a));
  }, [chats, filter, query, searchQuery, showHero, showArchived, isPartnerChat, couple]);

  /* ---- Selecting and archiving ---- */

  const toggleSelect = useCallback((item) => {
    const id = String(item.id);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const showSnack = useCallback((text, undo) => {
    clearTimeout(snackTimer.current);
    setSnack({ text, undo });
    snackTimer.current = setTimeout(() => setSnack(null), 4500);
  }, []);
  useEffect(() => () => clearTimeout(snackTimer.current), []);

  // Hides / shows the chats at once; the server keeps it in sync with my other devices
  const setArchived = useCallback(
    async (ids, archived, { quiet = false } = {}) => {
      if (!ids.length) return;
      const idSet = new Set(ids.map(String));
      updateChats((prev) => prev.map((c) => (idSet.has(String(c.id)) ? { ...c, archived } : c)));
      setSelectedIds([]);
      if (!quiet) {
        const n = ids.length;
        showSnack(
          `${n} ${n === 1 ? 'chat' : 'chats'} ${archived ? 'archived' : 'unarchived'}`,
          () => setArchived(ids, !archived, { quiet: true })
        );
      }
      const results = await Promise.all(ids.map((id) => archiveChatApi(id, archived)));
      const failed = ids.filter((_, i) => !results[i].ok);
      if (failed.length) {
        const failedSet = new Set(failed.map(String));
        updateChats((prev) => prev.map((c) => (failedSet.has(String(c.id)) ? { ...c, archived: !archived } : c)));
        appAlert('Couldn’t update', results.find((r) => !r.ok)?.error || 'Check your connection and try again.');
      }
    },
    [updateChats, showSnack]
  );

  const selectedMuted = selectedIds.length > 0 && chats.filter((c) => selectedIds.includes(String(c.id))).every(isMuted);
  const muteSelected = () =>
    toggleMute(selectedIds, selectedMuted, (duration) => {
      const n = selectedIds.length;
      setSelectedIds([]);
      showSnack(`${n} ${n === 1 ? 'chat' : 'chats'} ${duration === 'off' ? 'unmuted' : 'muted'}`);
    });

  /* ---- Render pieces ---- */

  const renderChatItem = useCallback(
    ({ item, index }) => (
      <ChatRow
        // The first screenful glides in once, the first time the list appears
        introDelay={introRef.current && index < 10 ? 60 + index * 35 : undefined}
        item={item}
        title={chatTitle(couple, item)}
        note={isGroupChat(item) ? undefined : noteByUser.get(String(item.id)) || noteByUser.get(item.phone_number)}
        draft={allDrafts[item.id]}
        muted={isMuted(item)}
        onReplyNote={replyToNote}
        onOpen={openChat}
        onPeek={setPeekChat}
        onSelect={toggleSelect}
        selecting={selectedIds.length > 0}
        selected={selectedIds.includes(String(item.id))}
        typers={groupTyping[item.id]}
      />
    ),
    [openChat, replyToNote, noteByUser, groupTyping, toggleSelect, selectedIds, allDrafts, couple]
  );

  // Rows only glide in the first time the list appears, never on later updates
  const introRef = useRef(true);
  useEffect(() => {
    if (loading || !introRef.current) return undefined;
    const t = setTimeout(() => {
      introRef.current = false;
    }, 900);
    return () => clearTimeout(t);
  }, [loading]);

  // My person's card already fills an otherwise empty main list
  const pinOnly = showHero && !!partnerId;
  // Only an empty list on first run is an error: saved chats stay usable offline
  const loadFailed = syncFailed && chats.length === 0;
  const emptyElement = pinOnly && !loadFailed ? null : (
    <ListEmpty
      query={searchQuery.trim()}
      filter={filter}
      failed={loadFailed}
      onStartChat={openNewChat}
      onRetry={retrySync}
    />
  );
  // The empty state has its own "Start a chat" button: no second one floating below it
  const emptyCta = !loading && !loadFailed && rows.length === 0 && showHero && !pinOnly;

  // Created once instead of on every render.
  const fabScale = useMemo(
    () => Animated.multiply(fabAnim.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }), fabPress),
    [fabAnim, fabPress]
  );
  const fabStyle = { opacity: fabAnim, transform: [{ scale: fabScale }] };
  const animateFab = (v) =>
    Animated.spring(fabPress, { toValue: v, friction: 6, tension: 200, useNativeDriver: true }).start();

  const peekOnline = peekChat ? !!peekChat.online : false;
  const peekStatus = !peekChat
    ? ''
    : isGroupChat(peekChat)
      ? peekChat.is_member === false
        ? 'You’re no longer a member'
        : `Group · ${peekChat.member_count || 0} members`
      : peekOnline
        ? 'Online now'
        : prefs.lastSeen === 'nobody'
          ? '' // I hide mine, so I don't see others' either
          : formatLastSeen(peekChat.last_seen);

  /* ----------------------------- Render ----------------------------- */

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar backgroundColor={theme.surface} barStyle={theme.statusBar} />

      {/* Header: normal / chats selected (Archive) / inside Archived */}
      {selectedIds.length > 0 ? (
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <TouchableOpacity style={styles.headerBack} onPress={() => setSelectedIds([])} accessibilityLabel="Cancel selection">
              <CustomIcon name="x" size={SIZE.iconLg} color={theme.text} />
            </TouchableOpacity>
            <Text style={styles.headerSubTitle}>{selectedIds.length}</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={muteSelected}
              activeOpacity={0.7}
              accessibilityLabel={selectedMuted ? 'Unmute' : 'Mute'}
            >
              <CustomIcon name={selectedMuted ? 'bell' : 'bell-off'} size={SIZE.icon} color={theme.text} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => setArchived(selectedIds, !showArchived)}
              activeOpacity={0.7}
              accessibilityLabel={showArchived ? 'Unarchive' : 'Archive'}
            >
              <CustomIcon name="archive" size={SIZE.icon} color={theme.text} />
            </TouchableOpacity>
          </View>
        </View>
      ) : showArchived ? (
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <TouchableOpacity style={styles.headerBack} onPress={() => setShowArchived(false)} accessibilityLabel="Back to chats">
              <CustomIcon name="arrow-left" size={SIZE.iconLg} color={theme.text} />
            </TouchableOpacity>
            <Text style={styles.headerSubTitle}>Archived</Text>
          </View>
        </View>
      ) : (
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <Text style={styles.headerTitle}>Chats</Text>
            {!online && (
              <FadeIn offset={4} duration={200} style={styles.connectingPill}>
                <ActivityIndicator size="small" color={theme.muted} style={styles.connectingSpinner} />
                <Text style={styles.connectingText}>Connecting…</Text>
              </FadeIn>
            )}
          </View>
          <View style={styles.headerActions}>
            <MyNoteButton couple={couple} mine={myNote} />
            <PressScale style={styles.iconBtn} scaleTo={0.9} onPress={() => setMenuVisible(true)} accessibilityLabel="More options">
              <CustomIcon name="more-vertical" size={SIZE.icon} color={theme.text} />
            </PressScale>
          </View>
        </View>
      )}

      <View style={styles.searchWrap}>
        <View style={[styles.searchBar, searchFocused && styles.searchBarFocused]}>
          <CustomIcon name="search" size={SIZE.icon - 2} color={theme.muted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search chats or numbers"
            placeholderTextColor={theme.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
            autoCorrect={false}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            accessibilityLabel="Search chats"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity style={styles.searchClear} onPress={() => setSearchQuery('')} accessibilityLabel="Clear search">
              <CustomIcon name="x" size={SIZE.icon - 2} color={theme.muted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Body */}
      <KeyboardAvoider style={styles.listContainer}>
        {/* Filter chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.filterScroll}
          contentContainerStyle={styles.filterRow}
        >
          {FILTERS.map((f) => {
            const active = filter === f.key;
            const count = f.key === 'unread' ? counts.unread : f.key === 'online' ? counts.online : 0;
            return (
              <PressScale
                key={f.key}
                scaleTo={0.94}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilter(f.key)}
                hitSlop={FILTER_HIT_SLOP}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={count > 0 ? `${f.label}, ${count}` : f.label}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{f.label}</Text>
                {count > 0 && <Text style={styles.filterCount}>{count > 99 ? '99+' : count}</Text>}
              </PressScale>
            );
          })}
        </ScrollView>

        {loading ? (
          <SkeletonList />
        ) : (
          <FlashList
            data={rows}
            renderItem={renderChatItem}
            extraData={[groupTyping, selectedIds, noteByUser]}
            estimatedItemSize={ROW_HEIGHT}
            keyExtractor={(item, index) => String(item.id || item.phone_number || index)}
            contentContainerStyle={{ paddingBottom: tabBarClearance(insets) + FAB_GAP + SIZE.fab + SPACE.lg }}
            ListHeaderComponent={
              showArchived ? (
                <Text style={styles.archivedNote}>These chats stay archived when new messages arrive.</Text>
              ) : showHero ? (
                <>
                  {!!partnerId && (
                    <PartnerPin
                      couple={couple}
                      chat={partnerRow}
                      note={noteByUser.get(partnerId)}
                      draft={allDrafts[partnerRow?.id || partnerId]}
                      onOpen={openChat}
                      onPeek={setPeekChat}
                      onReplyNote={replyToNote}
                    />
                  )}
                  {counts.archived > 0 && (
                    <ArchivedRow
                      count={counts.archived}
                      unread={counts.archivedUnread}
                      onOpen={() => {
                        setSelectedIds([]);
                        setShowArchived(true);
                      }}
                    />
                  )}
                </>
              ) : null
            }
            ListEmptyComponent={emptyElement}
            ItemSeparatorComponent={ListSeparator}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[theme.brand]}
                tintColor={theme.brand}
                progressBackgroundColor={theme.elevated}
              />
            }
          />
        )}
      </KeyboardAvoider>

      {!!snack && (
        <FadeIn offset={8} duration={160} style={[styles.snack, { bottom: tabBarClearance(insets) + FAB_GAP + SIZE.fab + SPACE.lg }]}>
          <Text style={styles.snackText}>{snack.text}</Text>
          {!!snack.undo && (
            <TouchableOpacity
              style={styles.snackUndo}
              onPress={() => {
                const undo = snack.undo;
                setSnack(null);
                undo();
              }}
              accessibilityRole="button"
            >
              <Text style={styles.snackUndoText}>Undo</Text>
            </TouchableOpacity>
          )}
        </FadeIn>
      )}

      {/* Floating button (hidden while the empty state shows its own "Start a chat") */}
      {!emptyCta && (
        <Animated.View style={[styles.fabWrap, { bottom: tabBarClearance(insets) + FAB_GAP }, fabStyle]}>
          <Pressable
            style={styles.fab}
            onPress={openNewChat}
            onPressIn={() => animateFab(0.92)}
            onPressOut={() => animateFab(1)}
            accessibilityRole="button"
            accessibilityLabel="New chat"
          >
            <CustomIcon name="new-chat" size={SIZE.iconLg} color={theme.brandText} />
          </Pressable>
        </Animated.View>
      )}

      {/* ---------------- Contact peek sheet ---------------- */}
      <Modal visible={!!peekChat} transparent animationType="fade" onRequestClose={() => setPeekChat(null)}>
        <View style={styles.peekWrap}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPeekChat(null)} />
          {peekChat && (
            <View style={styles.peekCard}>
              <TouchableOpacity
                style={styles.peekAvatarWrap}
                activeOpacity={0.8}
                onPress={() => setPeekPhotoOpen(true)}
                accessibilityRole="imagebutton"
                accessibilityLabel={`View ${chatTitle(couple, peekChat)}’s photo`}
              >
                <ChatAvatar chat={peekChat} size={SIZE.avatarXl} />
                {peekOnline && <View style={[styles.onlineBadge, styles.peekOnline]} />}
              </TouchableOpacity>
              <Text style={styles.peekName} numberOfLines={1}>
                {chatTitle(couple, peekChat)}
              </Text>
              {!isGroupChat(peekChat) && !!peekChat.phone_number && (
                <Text style={styles.peekPhone}>{peekChat.phone_number}</Text>
              )}
              {!!peekStatus && <Text style={[styles.peekStatus, peekOnline && styles.peekStatusOnline]}>{peekStatus}</Text>}
              {!!peekChat.quote && (
                <Text style={styles.peekQuote} numberOfLines={3}>
                  “{peekChat.quote}”
                </Text>
              )}

              <PressScale
                style={styles.peekPrimary}
                onPress={() => {
                  const c = peekChat;
                  setPeekChat(null);
                  openChat(c);
                }}
              >
                <CustomIcon name="message-square" size={SIZE.iconSm + 1} color={theme.brandText} style={styles.peekPrimaryIcon} />
                <Text style={styles.peekPrimaryText}>Message</Text>
              </PressScale>

              {peekChat.unread > 0 && (
                <TouchableOpacity
                  style={styles.peekSecondary}
                  activeOpacity={0.8}
                  onPress={() => {
                    markRead(peekChat);
                    setPeekChat(null);
                  }}
                >
                  <Text style={styles.peekSecondaryText}>Mark as read</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
        {/* Inside the popup's Modal, so closing the photo comes back to the popup */}
        {peekChat && (
          <ProfilePhotoViewer
            visible={peekPhotoOpen}
            name={chatTitle(couple, peekChat)}
            url={peekChat.avatar_url || peekChat.avatarUrl}
            color={peekChat.avatarColor || peekChat.avatar_color || BRAND}
            initials={peekChat.avatar || undefined}
            onClose={() => setPeekPhotoOpen(false)}
          />
        )}
      </Modal>

      {/* ---------------- Overflow menu ---------------- */}
      <Modal visible={menuVisible} transparent animationType="fade" onRequestClose={() => setMenuVisible(false)}>
        <Pressable style={styles.menuOverlay} onPress={() => setMenuVisible(false)}>
          <View style={[styles.menuCard, { top: insets.top + SIZE.header }]}>
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('new_group')}>
              <CustomIcon name="users" size={SIZE.iconSm} color={theme.text} style={styles.menuIcon} />
              <Text style={styles.menuText}>New group</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('starred')}>
              <CustomIcon name="star" size={SIZE.iconSm} color={theme.text} style={styles.menuIcon} />
              <Text style={styles.menuText}>Starred messages</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('linked_devices')}>
              <CustomIcon name="monitor" size={SIZE.iconSm} color={theme.text} style={styles.menuIcon} />
              <Text style={styles.menuText}>Linked devices</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('refresh')}>
              <CustomIcon name="refresh-cw" size={SIZE.iconSm} color={theme.text} style={styles.menuIcon} />
              <Text style={styles.menuText}>Sync contacts</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('settings')}>
              <CustomIcon name="settings" size={SIZE.iconSm} color={theme.text} style={styles.menuIcon} />
              <Text style={styles.menuText}>Settings</Text>
            </TouchableOpacity>
            <View style={styles.menuDivider} />
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('logout')}>
              <CustomIcon name="log-out" size={SIZE.iconSm} color={theme.danger} style={styles.menuIcon} />
              <Text style={[styles.menuText, styles.menuTextDanger]}>Log out</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

/* ----------------------------- Styles ----------------------------- */

// One flat page: the only colour is my person's card and what needs attention.
const makeStyles = (t) => {
  const type = t.type; // follows the in-app text size

  return StyleSheet.create({
    container: { flex: 1, backgroundColor: t.surface },

    /* Header */
    header: {
      height: SIZE.header,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: SPACE.lg,
    },
    titleRow: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
    headerTitle: { ...TYPE.largeTitle, color: t.text },
    headerSubTitle: { ...TYPE.title, color: t.text },
    headerBack: {
      width: SIZE.hit,
      height: SIZE.hit,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: -SPACE.md,
      marginRight: SPACE.xs,
    },
    headerActions: { flexDirection: 'row', alignItems: 'center', marginRight: -SPACE.md },
    iconBtn: {
      width: SIZE.hit,
      height: SIZE.hit,
      borderRadius: RADIUS.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    connectingPill: {
      flexDirection: 'row',
      alignItems: 'center',
      marginLeft: SPACE.md,
      paddingHorizontal: SPACE.sm,
      paddingVertical: SPACE.xs,
      borderRadius: RADIUS.pill,
      backgroundColor: t.surfaceAlt,
    },
    connectingSpinner: { transform: [{ scale: 0.7 }], marginRight: SPACE.xxs },
    connectingText: { ...TYPE.caption, color: t.muted },

    /* Search */
    searchWrap: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.xs },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      height: SIZE.input,
      borderRadius: RADIUS.pill,
      paddingHorizontal: SPACE.lg,
      backgroundColor: t.surfaceAlt,
      borderWidth: 1.5,
      borderColor: t.surfaceAlt,
    },
    searchBarFocused: { borderColor: t.brandStrong },
    searchIcon: { marginRight: SPACE.sm },
    // no lineHeight: a single-line TextInput clips its text with one on Android
    searchInput: { flex: 1, fontSize: type.body.fontSize, ...FW.regular, color: t.text, paddingVertical: 0 },
    searchClear: {
      width: SIZE.hit,
      height: SIZE.hit,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: -SPACE.md,
    },

    /* List and filter chips */
    listContainer: { flex: 1 },
    filterScroll: { flexGrow: 0 },
    filterRow: { flexDirection: 'row', gap: SPACE.sm, paddingHorizontal: SPACE.lg, paddingTop: SPACE.md, paddingBottom: SPACE.sm },
    filterChip: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: SIZE.hit - SPACE.sm,
      paddingHorizontal: SPACE.lg,
      borderRadius: RADIUS.pill,
      backgroundColor: t.surfaceAlt,
    },
    filterChipActive: { backgroundColor: t.brandPill },
    filterText: { ...TYPE.subhead, ...FW.bold, color: t.textSecondary },
    filterTextActive: { color: t.brandStrong },
    filterCount: { ...TYPE.subhead, ...FW.heavy, color: t.brandStrong, marginLeft: SPACE.xs + SPACE.xxs },

    /* My person, pinned (Flick for lovers) */
    pin: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: SPACE.md,
      marginTop: SPACE.xs,
      marginBottom: SPACE.sm,
      padding: SPACE.md + SPACE.xxs,
      borderRadius: RADIUS.xl,
      backgroundColor: t.brandSoft,
      borderWidth: 1.5,
      borderColor: t.partnerBorder,
    },
    pinNote: { backgroundColor: t.surface },
    pinAvatarRing: { borderRadius: RADIUS.pill, borderWidth: 3, borderColor: t.brand, padding: SPACE.xxs },
    pinHeart: {
      position: 'absolute',
      right: -SPACE.xs,
      bottom: -SPACE.xs,
      width: SIZE.iconLg,
      height: SIZE.iconLg,
      borderRadius: RADIUS.pill,
      backgroundColor: t.brand,
      borderWidth: 2,
      borderColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pinHeartText: { ...TYPE.micro, ...FW.regular, color: t.brandText },
    pinBody: { flex: 1, marginLeft: SPACE.md, gap: SPACE.xxs },
    pinName: { ...type.headline, color: t.text, flexShrink: 1, marginRight: SPACE.sm },
    pinTime: { ...TYPE.caption, ...FW.bold, color: t.brandStrong },
    pinLast: { ...type.subhead, ...FW.semibold, color: t.muted },
    pinTyping: { ...FW.bold, color: t.brandStrong },
    pinTag: { ...TYPE.caption, ...FW.regular, color: t.muted, flex: 1 },
    pinBadge: {
      minWidth: SIZE.badge,
      height: SIZE.badge,
      borderRadius: RADIUS.pill,
      paddingHorizontal: SPACE.xs + SPACE.xxs,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pinBadgeText: { ...TYPE.caption, ...FW.heavy, color: t.brandText },

    /* Rows */
    chatRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: SPACE.md, paddingHorizontal: SPACE.lg },
    chatRowWithNote: { alignItems: 'flex-start' }, // the photo stays next to the name
    chatRowPressed: { backgroundColor: t.surfaceAlt },
    chatRowSelected: { backgroundColor: t.brandSoft },
    avatarWrap: { width: SIZE.avatarLg, height: SIZE.avatarLg, marginRight: SPACE.md },
    selectedCheck: {
      position: 'absolute',
      right: -SPACE.xxs,
      bottom: -SPACE.xxs,
      width: SIZE.badge,
      height: SIZE.badge,
      borderRadius: RADIUS.pill,
      backgroundColor: t.brand,
      borderWidth: 2,
      borderColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    onlineBadge: {
      position: 'absolute',
      bottom: 1,
      right: 1,
      width: SIZE.presence,
      height: SIZE.presence,
      borderRadius: RADIUS.pill,
      backgroundColor: t.online,
      borderWidth: 2,
      borderColor: t.surface,
    },
    groupBadge: {
      position: 'absolute',
      right: -SPACE.xxs,
      bottom: -SPACE.xxs,
      width: SIZE.icon,
      height: SIZE.icon,
      borderRadius: RADIUS.pill,
      backgroundColor: t.surfaceAlt,
      borderWidth: 2,
      borderColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chatContent: { flex: 1, justifyContent: 'center' },
    topLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACE.xxs },
    nameWithBadgeRow: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: SPACE.sm },
    contactName: { ...type.callout, color: t.text, flexShrink: 1 },
    timeText: { ...TYPE.caption, color: t.muted },
    timeTextUnread: { ...FW.bold, color: t.brandStrong },
    bottomLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    lastMessage: { ...type.subhead, color: t.muted, flex: 1, marginRight: SPACE.sm },
    // Ticks in front of my last message
    previewRow: { flexDirection: 'row', alignItems: 'center' },
    previewText: { flex: 1 },
    previewLetter: { marginRight: SPACE.xs },
    previewTicks: { ...TYPE.caption, ...FW.bold, color: t.placeholder, marginRight: SPACE.xs },
    previewTicksDelivered: { color: t.muted },
    previewTicksRead: { color: t.info },
    lastMessageUnread: { ...FW.semibold, color: t.text },
    draftTag: { ...FW.bold, color: t.brandStrong },
    mutedIcon: { marginRight: SPACE.xs },
    lastMessageTyping: { ...FW.semibold, color: t.success },
    unreadBadge: {
      backgroundColor: t.brand,
      borderRadius: RADIUS.pill,
      paddingHorizontal: SPACE.xs + SPACE.xxs,
      minWidth: SIZE.badge,
      height: SIZE.badge,
      alignItems: 'center',
      justifyContent: 'center',
    },
    unreadText: { ...TYPE.micro, ...FW.heavy, color: t.brandText },
    // starts under the names, not the avatars
    separator: { height: 1, backgroundColor: t.divider, marginLeft: SPACE.lg + SIZE.avatarLg + SPACE.md },

    /* Loading placeholders */
    skelAvatar: {
      width: SIZE.avatarLg,
      height: SIZE.avatarLg,
      borderRadius: RADIUS.pill,
      backgroundColor: t.border,
      marginRight: SPACE.md,
    },
    skelLine: { borderRadius: RADIUS.sm, backgroundColor: t.border },
    skelName: { height: SPACE.md + SPACE.xxs },
    skelPreview: { height: SPACE.md, marginTop: SPACE.sm },

    /* Archived */
    archivedRow: { flexDirection: 'row', alignItems: 'center', minHeight: SIZE.hit + SPACE.md, paddingHorizontal: SPACE.lg },
    archivedIcon: { width: SIZE.avatarLg, alignItems: 'center', marginRight: SPACE.md },
    archivedLabel: { ...type.body, ...FW.bold, flex: 1, color: t.textSecondary },
    archivedCount: { ...TYPE.footnote, ...FW.bold, color: t.muted },
    archivedNote: {
      ...TYPE.footnote,
      textAlign: 'center',
      color: t.muted,
      paddingVertical: SPACE.md,
      paddingHorizontal: SPACE.xl,
    },

    /* Undo snackbar */
    snack: {
      position: 'absolute',
      left: SPACE.lg,
      right: SPACE.lg,
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: SIZE.input,
      paddingLeft: SPACE.lg,
      paddingRight: SPACE.xs,
      borderRadius: RADIUS.md,
      backgroundColor: t.inverseSurface,
      ...SHADOW.lg(t),
    },
    snackText: { ...TYPE.subhead, flex: 1, color: t.inverseText, paddingVertical: SPACE.md },
    snackUndo: { minHeight: SIZE.hit, paddingHorizontal: SPACE.md, justifyContent: 'center' },
    snackUndoText: { ...TYPE.subhead, ...FW.heavy, color: t.brand },

    /* FAB */
    fabWrap: { position: 'absolute', right: SPACE.lg },
    fab: {
      width: SIZE.fab,
      height: SIZE.fab,
      borderRadius: RADIUS.card,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
      ...SHADOW.lg(t),
    },

    /* Peek card */
    peekWrap: { flex: 1, backgroundColor: t.overlay, alignItems: 'center', justifyContent: 'center', padding: SPACE.xl },
    peekCard: {
      width: '100%',
      maxWidth: 340,
      backgroundColor: t.elevated,
      borderRadius: RADIUS.xxl,
      alignItems: 'center',
      paddingHorizontal: SPACE.xl,
      paddingTop: SPACE.xl,
      paddingBottom: SPACE.lg,
    },
    peekAvatarWrap: { marginBottom: SPACE.md },
    peekOnline: {
      width: SIZE.icon,
      height: SIZE.icon,
      bottom: SPACE.xxs,
      right: SPACE.xxs,
      borderWidth: 3,
      borderColor: t.elevated,
    },
    peekName: { ...TYPE.title, color: t.text },
    peekPhone: { ...TYPE.subhead, ...FW.semibold, color: t.muted, marginTop: SPACE.xxs },
    peekStatus: { ...TYPE.footnote, ...FW.semibold, color: t.muted, marginTop: SPACE.xs },
    peekStatusOnline: { color: t.success },
    peekQuote: { ...TYPE.subhead, color: t.textSecondary, textAlign: 'center', marginTop: SPACE.md },
    peekPrimary: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'stretch',
      backgroundColor: t.brand,
      height: SIZE.button,
      borderRadius: RADIUS.lg,
      marginTop: SPACE.xl,
    },
    peekPrimaryIcon: { marginRight: SPACE.sm },
    peekPrimaryText: { ...TYPE.body, ...FW.heavy, color: t.brandText },
    peekSecondary: { alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', minHeight: SIZE.hit, marginTop: SPACE.xs },
    peekSecondaryText: { ...TYPE.subhead, ...FW.bold, color: t.muted },

    /* Overflow menu (lighter dim than full modals) */
    menuOverlay: { flex: 1, backgroundColor: t.menuScrim },
    menuCard: {
      position: 'absolute',
      right: SPACE.lg,
      minWidth: 190, // wider with large text
      maxWidth: '85%',
      backgroundColor: t.elevated,
      borderRadius: RADIUS.lg,
      paddingVertical: SPACE.xs,
      ...SHADOW.lg(t),
    },
    menuItem: { flexDirection: 'row', alignItems: 'center', minHeight: SIZE.hit, paddingHorizontal: SPACE.lg },
    menuIcon: { marginRight: SPACE.md },
    menuText: { ...TYPE.body, ...FW.semibold, color: t.text },
    menuTextDanger: { color: t.danger },
    menuDivider: { height: 1, backgroundColor: t.divider, marginVertical: SPACE.xs },
  });
};
