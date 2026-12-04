import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  Pressable,
  StatusBar,
  Modal,
  RefreshControl,
  Image,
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
import { useTheme, useThemedStyles, usePreferences, BRAND, avatarTint } from '../theme/ThemeProvider';
import { PressScale, FadeIn } from '../components/motion';
import { serverDate, formatListTime, parseServerTime, parseListTime } from '../services/time';
import { appAlert } from '../services/dialog';
import { isGroupChat, typingLabel } from '../components/GroupBits';
import KeyboardAvoider from '../components/KeyboardAvoider';
import GlassBackdrop from '../components/GlassBackdrop';
import useConnection from '../components/useConnection';
import { partnerChat, partnerName, useCouple } from '../services/couple';
import { FONTS } from '../theme/fonts';

/* ----------------------------- Config ----------------------------- */

const DISCONNECTED_FALLBACK_POLL_MS = 60000;
const PRESENCE_REFRESH_MS = 15000;

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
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

const getInitials = (name) => {
  const t = (name || '').trim();
  if (!t) return 'FK';
  const parts = t.split(/\s+/);
  return parts.length >= 2 ? (parts[0][0] + parts[1][0]).toUpperCase() : t.slice(0, 2).toUpperCase();
};

const nowIso = (ts) => (parseServerTime(ts) || new Date()).toISOString();

// A live message the last sync already counted (it arrived while the sync was in flight)
// must not be counted twice: compare with the server time the sync's unread count covers.
const alreadyCounted = (chat, ts) => {
  const synced = parseServerTime(chat?.synced_time)?.getTime();
  const at = parseServerTime(ts)?.getTime();
  return !!synced && !!at && at <= synced;
};

/* ------------------------- Small UI components ------------------------- */

function Avatar({ chat, size = 52 }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const color = chat.avatarColor || chat.avatar_color || BRAND;
  const url = chat.avatar_url || chat.avatarUrl;
  const tint = avatarTint(color, theme.dark);
  const box = { width: size, height: size, borderRadius: size / 2, backgroundColor: tint.bg };

  return (
    <View style={[styles.avatarBase, box]}>
      {url ? (
        <Image source={{ uri: url }} style={{ width: size, height: size }} />
      ) : (
        <Text style={{ fontSize: size * 0.33, fontWeight: '800', color: tint.fg }}>
          {chat.avatar || getInitials(chat.name || chat.username)}
        </Text>
      )}
    </View>
  );
}

// Grey placeholder rows shown while the first load is in progress.
function SkeletonList() {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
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
    <Animated.View style={{ opacity: pulse }}>
      {Array.from({ length: 8 }).map((_, i) => (
        <View key={i} style={styles.chatRow}>
          <View style={[styles.avatarBase, { width: 52, height: 52, borderRadius: 26, backgroundColor: theme.border, marginRight: 14 }]} />
          <View style={{ flex: 1 }}>
            <View style={[styles.skelLine, { width: `${45 + ((i * 13) % 30)}%`, height: 14 }]} />
            <View style={[styles.skelLine, { width: `${60 + ((i * 7) % 25)}%`, height: 11, marginTop: 9 }]} />
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

/**
 * My person, pinned above every other chat (Flick for lovers): bigger, with a rose ring, and
 * "writing you a letter…" while they type.
 */
function PartnerPin({ couple, chat, onOpen }) {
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
  const tint = avatarTint(partner.avatar_color || theme.brand, theme.dark);
  const avatarUrl = partner.avatar_url ? getResolvedAvatarUrl(partner.avatar_url) : null;

  return (
    <PressScale
      scaleTo={0.985}
      style={styles.pin}
      onPress={() => onOpen({ ...row, online: chat?.online })}
      accessibilityRole="button"
      accessibilityLabel={`Open chat with ${partnerName(couple)}${unread ? `, ${chat.unread} unread` : ''}`}
    >
      <View style={styles.pinAvatarRing}>
        {avatarUrl ? (
          <Image source={{ uri: avatarUrl }} style={styles.pinAvatar} />
        ) : (
          <View style={[styles.pinAvatar, { backgroundColor: tint.bg }]}>
            <Text style={[styles.pinInitials, { color: tint.fg }]}>{getInitials(partner.name)}</Text>
          </View>
        )}
        <View style={styles.pinHeart}>
          <Text style={styles.pinHeartText}>♥</Text>
        </View>
      </View>
      <View style={styles.pinBody}>
        <View style={styles.topLine}>
          <Text style={styles.pinName} numberOfLines={1}>
            {partnerName(couple)}
          </Text>
          {!!chat?.time && <Text style={styles.pinTime}>{formatChatTime(chat.time)}</Text>}
        </View>
        <Text style={[styles.pinLast, typing && styles.pinTyping]} numberOfLines={1}>
          {typing ? (prefs.letterTicks !== false ? '✉️ writing you a letter…' : 'typing…') : last}
        </Text>
        <View style={styles.topLine}>
          <Text style={styles.pinTag}>{chat?.online ? 'Your person · online' : 'Your person · pinned'}</Text>
          {unread && (
            <View style={styles.pinBadge}>
              <Text style={styles.pinBadgeText}>{chat.unread > 99 ? '99+' : chat.unread}</Text>
            </View>
          )}
        </View>
      </View>
    </PressScale>
  );
}

// Defined at module level so React sees the same component type on every render.
function ListSeparator() {
  const styles = useThemedStyles(makeStyles);
  return <View style={styles.separator} />;
}

function EmptyState({ query, filter, onStartChat }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  let icon = 'message-square';
  let title = 'No chats yet';
  let text = 'Start a chat with a friend or teammate to get going.';
  let showButton = true;

  if (query) {
    icon = 'search';
    title = 'No chats found';
    text = `Nothing matched “${query}”.`;
    showButton = false;
  } else if (filter === 'unread') {
    icon = 'check';
    title = 'You’re all caught up';
    text = 'No unread conversations right now.';
    showButton = false;
  } else if (filter === 'online') {
    title = 'No one is online';
    text = 'Friends who are online will show up here.';
    showButton = false;
  }

  return (
    <FadeIn style={styles.emptyContainer}>
      <View style={styles.emptyIconCircle}>
        <CustomIcon name={icon} size={32} color={theme.brand} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptySubtitle}>{text}</Text>
      {showButton && (
        <PressScale style={styles.startChatBtn} onPress={onStartChat}>
          <CustomIcon name="plus" size={18} color={theme.brandText} style={{ marginRight: 6 }} />
          <Text style={styles.startChatBtnText}>Start new chat</Text>
        </PressScale>
      )}
    </FadeIn>
  );
}

// "Archived (3)" at the top of the chat list, like WhatsApp
function ArchivedRow({ count, unread, onOpen }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  return (
    <Pressable style={({ pressed }) => [styles.archivedRow, pressed && styles.chatRowPressed]} onPress={onOpen}>
      <View style={styles.archivedIcon}>
        <CustomIcon name="archive" size={20} color={theme.textSecondary} />
      </View>
      <Text style={styles.archivedLabel}>Archived</Text>
      <Text style={[styles.archivedCount, unread > 0 && styles.timeTextUnread]}>{unread > 0 ? unread : count}</Text>
    </Pressable>
  );
}

const ChatRow = React.memo(function ChatRow({ item, onOpen, onPeek, onSelect, selecting, selected, typers, introDelay }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const isGroup = isGroupChat(item);
  const isOnline = !isGroup && !!item.online;
  const unread = item.unread > 0;
  const lastMsg = cleanPreview(item.last_message || item.lastMessage || item.quote || 'Tap to chat');
  const typingText = isGroup && typers?.length ? typingLabel(typers) : '';

  return (
    <FadeIn enabled={introDelay != null} delay={introDelay || 0} offset={14}>
    <PressScale
      scaleTo={0.985}
      style={({ pressed }) => [styles.chatRow, pressed && styles.chatRowPressed, selected && styles.chatRowSelected]}
      // Long press selects the chat (then Archive appears at the top); while selecting, taps add / remove
      onPress={() => (selecting ? onSelect(item) : onOpen(item))}
      onLongPress={() => onSelect(item)}
      delayLongPress={250}
    >
      <Pressable style={styles.avatarWrap} onPress={() => (selecting ? onSelect(item) : onPeek(item))} hitSlop={6}>
        <Avatar chat={item} size={52} />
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
              {item.name || item.username || item.phone_number}
            </Text>
          </View>
          <Text style={[styles.timeText, unread && styles.timeTextUnread]}>{formatChatTime(item.time)}</Text>
        </View>

        <View style={styles.bottomLine}>
          <Text
            style={[styles.lastMessage, unread && styles.lastMessageUnread, !!typingText && styles.lastMessageTyping]}
            numberOfLines={1}
          >
            {typingText || lastMsg}
          </Text>
          {unread && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadText}>{item.unread > 99 ? '99+' : item.unread}</Text>
            </View>
          )}
        </View>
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
  const [filter, setFilter] = useState('all');
  const [menuVisible, setMenuVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [peekChat, setPeekChat] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]); // chats picked with a long press
  const countedIdsRef = useRef(new Set()); // message ids already added to an unread badge
  const [showArchived, setShowArchived] = useState(false);
  const [snack, setSnack] = useState(null); // { text, undo }
  const snackTimer = useRef(null);
  const [groupTyping, setGroupTyping] = useState({}); // groupId -> [{ id, name }]
  const groupTypingTimers = useRef({});

  const fabAnim = useRef(new Animated.Value(0)).current;
  const fabPress = useRef(new Animated.Value(1)).current;

  /* ---- State helpers ---- */

  const updateChats = useCallback((fn) => {
    setChats((prev) => {
      const next = fn(prev);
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
      if (cached && cached.length > 0) setChats(withoutAgentChat(cached).map((c) => ({ ...c, online: false })));
    } catch (_) {}
    // Show the list right away (saved chats, or the empty state on a first run);
    // the sync fills it in silently instead of keeping a loader up on a slow network
    setLoading(false);
  }, []);

  const triggerSync = useCallback(async (forceFull = false) => {
    try {
      await syncEngine.syncConversations({ forceFullSync: forceFull });
    } catch (e) {
      console.warn('[ChatListScreen] Sync error:', e);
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
          return [{ ...target, last_message: preview, time: nowIso(data.timestamp) }, ...prev.filter((c) => !matches(c))];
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
              ? { ...c, last_message: line, time: nowIso() }
              : c
          )
        );
      } else if (type === 'chat_archived' && data?.peer_id) {
        // Archived / unarchived on Flick Web (or another of my devices)
        const peer = String(data.peer_id);
        updateChats((prev) =>
          prev.map((c) => (c.id === peer || isSameUser(c.id, peer) ? { ...c, archived: !!data.archived } : c))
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
      } else if (type === 'ack_sent' || type === 'ack_delivered') {
        // Delivery receipts arrive over WebSocket; no need to trigger full refetch
      }
      // ack_read means the other person read MY messages; it says nothing about my own
      // unread count for them, so it must not clear that badge
    });

    return () => removeListener();
  }, [triggerSync, updateChats, fabAnim, setGroupTyper, clearGroupTyper]);

  const onRefresh = () => {
    setRefreshing(true);
    triggerSync(false);
  };

  /* ---- Navigation helpers ---- */

  const openChat = useCallback(
    (item) => {
      if (item.unread > 0) markRead(item);
      navigation.navigate('ChatDetail', { chat: item });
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

  // Newest conversation first; chats with no messages go last
  const rows = useMemo(() => {
    const lastActivity = (c) => parseListTime(c.time || c.timestamp)?.getTime() || 0;
    return chats.filter((chat) => {
      if (showHero && isPartnerChat(chat)) return false; // my person is pinned above
      // Search looks through archived chats too; otherwise each list shows its own chats
      if (!query && !!chat.archived !== showArchived) return false;
      if (filter === 'unread' && !(chat.unread > 0)) return false;
      if (filter === 'online' && !chat.online) return false;
      if (!query) return true;
      return (
        (chat.name || '').toLowerCase().includes(query) ||
        (chat.username || '').toLowerCase().includes(query) ||
        (chat.lastMessage || chat.last_message || '').toLowerCase().includes(query) ||
        (chat.phone_number || '').includes(searchQuery.trim())
      );
    }).sort((a, b) => lastActivity(b) - lastActivity(a));
  }, [chats, filter, query, searchQuery, showHero, showArchived, isPartnerChat]);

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

  /* ---- Render pieces ---- */

  const renderChatItem = useCallback(
    ({ item, index }) => (
      <ChatRow
        // The first screenful glides in once, the first time the list appears
        introDelay={introRef.current && index < 10 ? 60 + index * 35 : undefined}
        item={item}
        onOpen={openChat}
        onPeek={setPeekChat}
        onSelect={toggleSelect}
        selecting={selectedIds.length > 0}
        selected={selectedIds.includes(String(item.id))}
        typers={groupTyping[item.id]}
      />
    ),
    [openChat, groupTyping, toggleSelect, selectedIds]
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

  // Plain element (no inline component function), rendered by <EmptyState /> above.
  const emptyElement = (
    <EmptyState
      query={searchQuery.trim()}
      filter={filter}
      onStartChat={openNewChat}
    />
  );

  // Created once instead of on every render.
  const fabScale = useMemo(
    () => Animated.multiply(fabAnim.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }), fabPress),
    [fabAnim, fabPress]
  );
  const fabStyle = { opacity: fabAnim, transform: [{ scale: fabScale }] };
  const animateFab = (v) =>
    Animated.spring(fabPress, { toValue: v, friction: 6, tension: 200, useNativeDriver: true }).start();

  const peekOnline = peekChat ? !!peekChat.online : false;

  /* ----------------------------- Render ----------------------------- */

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <GlassBackdrop variant="hero" />
      <StatusBar backgroundColor={theme.hero} barStyle={theme.heroBar} />

      {/* Header: normal / chats selected (Archive) / inside Archived */}
      {selectedIds.length > 0 ? (
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <TouchableOpacity style={styles.headerBack} onPress={() => setSelectedIds([])} accessibilityLabel="Cancel selection">
              <CustomIcon name="x" size={22} color={theme.heroText} />
            </TouchableOpacity>
            <Text style={styles.headerSubTitle}>{selectedIds.length}</Text>
          </View>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => setArchived(selectedIds, !showArchived)}
            activeOpacity={0.7}
            accessibilityLabel={showArchived ? 'Unarchive' : 'Archive'}
          >
            <CustomIcon name="archive" size={20} color={theme.heroText} />
          </TouchableOpacity>
        </View>
      ) : showArchived ? (
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <TouchableOpacity style={styles.headerBack} onPress={() => setShowArchived(false)} accessibilityLabel="Back to chats">
              <CustomIcon name="arrow-left" size={22} color={theme.heroText} />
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
                <ActivityIndicator size="small" color={theme.heroText} style={styles.connectingSpinner} />
                <Text style={styles.connectingText}>Connecting…</Text>
              </FadeIn>
            )}
          </View>
          <PressScale style={styles.iconBtn} scaleTo={0.9} onPress={() => setMenuVisible(true)} accessibilityLabel="More options">
            <CustomIcon name="more-vertical" size={20} color={theme.heroText} />
          </PressScale>
        </View>
      )}

      <View style={styles.searchWrap}>
        <View style={styles.searchBar}>
          <CustomIcon name="search" size={18} color={theme.heroMuted} style={{ marginRight: 10 }} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search chats or phone numbers"
            placeholderTextColor={theme.heroMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
            autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
              <CustomIcon name="x" size={18} color={theme.muted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Body */}
      <KeyboardAvoider style={styles.listContainer}>
        {/* Filter chips */}
        <View style={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            const count = f.key === 'unread' ? counts.unread : f.key === 'online' ? counts.online : 0;
            return (
              <PressScale
                key={f.key}
                scaleTo={0.94}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilter(f.key)}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {f.label}
                  {count > 0 ? `  ${count}` : ''}
                </Text>
              </PressScale>
            );
          })}
        </View>

        {loading ? (
          <SkeletonList />
        ) : (
          <FlashList
            data={rows}
            renderItem={renderChatItem}
            extraData={[groupTyping, selectedIds]}
            estimatedItemSize={76}
            keyExtractor={(item, index) => String(item.id || item.phone_number || index)}
            contentContainerStyle={{ paddingBottom: tabBarClearance(insets) + FAB_GAP + 76 }}
            ListHeaderComponent={
              showArchived ? (
                <Text style={styles.archivedNote}>These chats stay archived when new messages arrive.</Text>
              ) : showHero ? (
                <>
                  {!!partnerId && <PartnerPin couple={couple} chat={partnerRow} onOpen={openChat} />}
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
        <View style={[styles.snack, { bottom: tabBarClearance(insets) + FAB_GAP + 72 }]}>
          <Text style={styles.snackText}>{snack.text}</Text>
          {!!snack.undo && (
            <TouchableOpacity
              onPress={() => {
                const undo = snack.undo;
                setSnack(null);
                undo();
              }}
            >
              <Text style={styles.snackUndo}>Undo</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Floating button */}
      <Animated.View style={[styles.fabWrap, { bottom: tabBarClearance(insets) + FAB_GAP }, fabStyle]}>
        <Pressable
          style={styles.fab}
          onPress={openNewChat}
          onPressIn={() => animateFab(0.92)}
          onPressOut={() => animateFab(1)}
        >
          <CustomIcon name="message-square" size={24} color={theme.brandText} />
        </Pressable>
      </Animated.View>

      {/* ---------------- Contact peek sheet ---------------- */}
      <Modal visible={!!peekChat} transparent animationType="fade" onRequestClose={() => setPeekChat(null)}>
        <View style={styles.peekWrap}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPeekChat(null)} />
          {peekChat && (
            <View style={styles.peekCard}>
              <View style={styles.peekAvatarWrap}>
                <Avatar chat={peekChat} size={92} />
                {peekOnline && <View style={[styles.onlineBadge, styles.peekOnline]} />}
              </View>
              <Text style={styles.peekName} numberOfLines={1}>
                {peekChat.name || peekChat.username || peekChat.phone_number}
              </Text>
              {!isGroupChat(peekChat) && !!peekChat.phone_number && (
                <Text style={styles.peekPhone}>{peekChat.phone_number}</Text>
              )}
              <Text style={[styles.peekStatus, peekOnline && styles.peekStatusOnline]}>
                {isGroupChat(peekChat)
                  ? peekChat.is_member === false
                    ? 'You’re no longer a member'
                    : `Group · ${peekChat.member_count || 0} members`
                  : peekOnline
                    ? 'Online now'
                    : prefs.lastSeen === 'nobody'
                      ? '' // I hide mine, so I don't see others' either
                      : formatLastSeen(peekChat.last_seen)}
              </Text>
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
                <CustomIcon name="message-square" size={17} color={theme.brandText} style={{ marginRight: 8 }} />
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
      </Modal>

      {/* ---------------- Overflow menu ---------------- */}
      <Modal visible={menuVisible} transparent animationType="fade" onRequestClose={() => setMenuVisible(false)}>
        <Pressable style={styles.menuOverlay} onPress={() => setMenuVisible(false)}>
          <View style={[styles.menuCard, { top: insets.top + 52 }]}>
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('new_group')}>
              <CustomIcon name="users" size={16} color={theme.text} style={styles.menuIcon} />
              <Text style={styles.menuText}>New group</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('linked_devices')}>
              <CustomIcon name="monitor" size={16} color={theme.text} style={styles.menuIcon} />
              <Text style={styles.menuText}>Linked devices</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('refresh')}>
              <CustomIcon name="refresh-cw" size={16} color={theme.text} style={styles.menuIcon} />
              <Text style={styles.menuText}>Sync contacts</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('settings')}>
              <CustomIcon name="settings" size={16} color={theme.text} style={styles.menuIcon} />
              <Text style={styles.menuText}>Settings</Text>
            </TouchableOpacity>
            <View style={styles.menuDivider} />
            <TouchableOpacity style={styles.menuItem} onPress={() => handleMenuAction('logout')}>
              <CustomIcon name="log-out" size={16} color={theme.danger} style={styles.menuIcon} />
              <Text style={[styles.menuText, styles.menuTextDanger]}>Log out</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

/* ----------------------------- Styles ----------------------------- */

// The header colour (warm cream in light, deep grey in dark) with the list card on it.
const makeStyles = (t) => {
  const top = t.hero;
  const onTop = t.heroText;

  return StyleSheet.create({
    container: { flex: 1, backgroundColor: top },

    /* Header */
    header: {
      height: 56,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
    },
    titleRow: { flexDirection: 'row', alignItems: 'center' },
    headerTitle: { color: onTop, fontSize: 28, fontFamily: FONTS.heavy, letterSpacing: -0.2 },

    /* my person, pinned (Flick for lovers) */
    pin: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: 14,
      marginTop: 4,
      marginBottom: 10,
      padding: 14,
      borderRadius: 24,
      backgroundColor: t.surface,
      borderWidth: 1.5,
      borderColor: t.dark ? t.border : '#FBCFDA',
      shadowColor: t.brand,
      shadowOpacity: t.dark ? 0 : 0.12,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
      elevation: 3,
    },
    pinAvatarRing: { width: 64, height: 64, borderRadius: 32, borderWidth: 3, borderColor: t.brand, padding: 3 },
    pinAvatar: { width: '100%', height: '100%', borderRadius: 30, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    pinInitials: { fontFamily: FONTS.heavy, fontSize: 20 },
    pinHeart: {
      position: 'absolute',
      right: -4,
      bottom: -4,
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: t.brand,
      borderWidth: 2,
      borderColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pinHeartText: { color: t.brandText, fontSize: 11, lineHeight: 13 },
    pinBody: { flex: 1, marginLeft: 14, gap: 3 },
    pinName: { fontFamily: FONTS.heavy, fontSize: 18, color: t.text, flexShrink: 1, marginRight: 8 },
    pinTime: { fontFamily: FONTS.bold, fontSize: 12, color: t.brandStrong },
    pinLast: { fontFamily: FONTS.semibold, fontSize: 14, color: t.muted },
    pinTyping: { color: t.brandStrong, fontFamily: FONTS.bold },
    pinTag: { fontFamily: FONTS.regular, fontSize: 12, color: t.muted },
    pinBadge: {
      minWidth: 22,
      height: 22,
      borderRadius: 11,
      paddingHorizontal: 6,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pinBadgeText: { fontFamily: FONTS.heavy, fontSize: 12, color: t.brandText },
    titleDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: t.dark ? t.brand : t.heroText, marginLeft: 3, marginTop: 11 },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.heroField,
      borderWidth: 1,
      borderColor: t.heroBorder,
    },
    searchWrap: { paddingHorizontal: 16, paddingBottom: 12 },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 46,
      borderRadius: 16,
      paddingHorizontal: 14,
      backgroundColor: t.heroField,
      borderWidth: 1,
      borderColor: t.heroBorder,
    },
    searchInput: { flex: 1, fontSize: 15, color: t.heroText, fontWeight: '500', paddingVertical: 0 },

    /* Body */
    listContainer: {
      flex: 1,
      backgroundColor: t.surface,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      overflow: 'hidden',
    },
    filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
    filterChip: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 18,
      backgroundColor: t.surfaceAlt,
    },
    filterChipActive: { backgroundColor: t.brand },
    filterText: { fontSize: 13.5, fontWeight: '700', color: t.textSecondary },
    filterTextActive: { color: t.brandText },

    /* Rows */
    chatRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16 },
    chatRowPressed: { backgroundColor: t.surfaceAlt },
    chatRowSelected: { backgroundColor: t.brandSoft },
    selectedCheck: {
      position: 'absolute',
      right: -2,
      bottom: -2,
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: t.brand,
      borderWidth: 2,
      borderColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerBack: { padding: 6, marginRight: 10, marginLeft: -6 },
    headerSubTitle: { color: onTop, fontSize: 21, fontWeight: '800' },
    connectingPill: {
      flexDirection: 'row',
      alignItems: 'center',
      marginLeft: 12,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 14,
      backgroundColor: t.heroField,
      borderWidth: 1,
      borderColor: t.heroBorder,
    },
    connectingSpinner: { transform: [{ scale: 0.7 }], marginRight: 2 },
    connectingText: { color: onTop, fontSize: 12.5, fontWeight: '700' },
    archivedRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16 },
    archivedIcon: { width: 52, alignItems: 'center', marginRight: 14 },
    archivedLabel: { flex: 1, fontSize: 16, fontWeight: '700', color: t.text },
    archivedCount: { fontSize: 13, fontWeight: '700', color: t.muted },
    archivedNote: { textAlign: 'center', color: t.muted, fontSize: 13, paddingVertical: 12, paddingHorizontal: 24 },
    snack: {
      position: 'absolute',
      left: 16,
      right: 16,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.inverseSurface,
      borderRadius: 14,
      paddingHorizontal: 16,
      paddingVertical: 12,
      elevation: 6,
    },
    snackText: { flex: 1, color: t.inverseText, fontSize: 14 },
    snackUndo: { color: t.brand, fontWeight: '800', fontSize: 14, marginLeft: 12 },
    avatarBase: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    avatarWrap: { width: 52, height: 52, marginRight: 14 },
    onlineBadge: {
      position: 'absolute',
      bottom: 1,
      right: 1,
      width: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: t.online,
      borderWidth: 2,
      borderColor: t.surface,
    },
    chatContent: { flex: 1, justifyContent: 'center' },
    topLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
    nameWithBadgeRow: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 },
    contactName: { fontSize: t.fs(16), fontWeight: '700', color: t.text, flexShrink: 1 },
    timeText: { fontSize: 11.5, color: t.muted, fontWeight: '500' },
    timeTextUnread: { color: t.dark ? t.brand : t.text, fontWeight: '800' },
    bottomLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    lastMessage: { fontSize: t.fs(13.5), color: t.muted, flex: 1, marginRight: 8 },
    lastMessageUnread: { color: t.text, fontWeight: '600' },
    lastMessageTyping: { color: t.success, fontWeight: '600', fontStyle: 'italic' },
    groupBadge: {
      position: 'absolute',
      right: -1,
      bottom: -1,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: t.surfaceAlt,
      borderWidth: 2,
      borderColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    unreadBadge: {
      backgroundColor: t.brand,
      borderRadius: 11,
      paddingHorizontal: 7,
      minWidth: 22,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    unreadText: { color: t.brandText, fontSize: 11.5, fontWeight: '800' },
    separator: { height: 1, backgroundColor: t.divider, marginLeft: 82 },
    skelLine: { borderRadius: 7, backgroundColor: t.border },

    /* Empty */
    emptyContainer: { alignItems: 'center', paddingHorizontal: 36, paddingTop: 48 },
    emptyIconCircle: {
      width: 76,
      height: 76,
      borderRadius: 38,
      backgroundColor: t.brandSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 16,
    },
    emptyTitle: { fontSize: 20, fontWeight: '800', color: t.text, marginBottom: 8 },
    emptySubtitle: { fontSize: 14, color: t.muted, textAlign: 'center', lineHeight: 20, marginBottom: 20 },
    startChatBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.brand,
      paddingHorizontal: 22,
      paddingVertical: 13,
      borderRadius: 24,
      elevation: 3,
    },
    startChatBtnText: { color: t.brandText, fontWeight: '800', fontSize: 14.5 },

    /* FAB */
    fabWrap: { position: 'absolute', right: 20 },
    fab: {
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: t.dark ? '#000000' : '#B07A00',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: t.dark ? 0.4 : 0.3,
      shadowRadius: 12,
      elevation: 8,
    },

    /* Peek card */
    peekWrap: { flex: 1, backgroundColor: t.overlay, alignItems: 'center', justifyContent: 'center', padding: 28 },
    peekCard: {
      width: '100%',
      maxWidth: 340,
      backgroundColor: t.elevated,
      borderRadius: 28,
      alignItems: 'center',
      paddingHorizontal: 24,
      paddingTop: 28,
      paddingBottom: 22,
    },
    peekAvatarWrap: { marginBottom: 14 },
    peekOnline: { width: 20, height: 20, borderRadius: 10, bottom: 2, right: 2, borderWidth: 3, borderColor: t.elevated },
    peekName: { fontSize: 21, fontWeight: '800', color: t.text },
    peekPhone: { fontSize: 14, color: t.muted, marginTop: 3, fontWeight: '500' },
    peekStatus: { fontSize: 13.5, color: t.muted, marginTop: 6, fontWeight: '600' },
    peekStatusOnline: { color: t.success },
    peekQuote: { fontSize: 14, color: t.textSecondary, textAlign: 'center', lineHeight: 20, marginTop: 14 },
    peekPrimary: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'stretch',
      backgroundColor: t.brand,
      height: 50,
      borderRadius: 16,
      marginTop: 22,
    },
    peekPrimaryText: { fontSize: 15.5, fontWeight: '800', color: t.brandText },
    peekSecondary: { alignSelf: 'stretch', alignItems: 'center', paddingVertical: 12, marginTop: 4 },
    peekSecondaryText: { fontSize: 14.5, fontWeight: '700', color: t.muted },

    /* Overflow menu (lighter dim than full modals) */
    menuOverlay: { flex: 1, backgroundColor: t.dark ? 'rgba(0,0,0,0.35)' : 'rgba(15,17,21,0.18)' },
    menuCard: {
      position: 'absolute',
      right: 16,
      width: 190,
      backgroundColor: t.elevated,
      borderRadius: 16,
      paddingVertical: 6,
      elevation: 10,
      shadowColor: t.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.18,
      shadowRadius: 10,
    },
    menuItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16 },
    menuIcon: { marginRight: 12 },
    menuText: { fontSize: 14.5, color: t.text, fontWeight: '600' },
    menuTextDanger: { color: t.danger },
    menuDivider: { height: 1, backgroundColor: t.divider, marginVertical: 4 },
  });
};
