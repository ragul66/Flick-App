import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import {
  Text,
  View,
  TextInput,
  TouchableOpacity,
  Keyboard,
  Image,
  Platform,
  StatusBar,
  ActivityIndicator,
  Modal,
  ScrollView,
  Animated,
  Vibration,
  Share,
  AppState,
  Linking,
  Switch,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets, SafeAreaProvider } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import { launchImageLibrary, launchCamera } from 'react-native-image-picker';
import { askForCamera } from '../services/permissions';
import CustomIcon from '../components/CustomIcon';
import GlassBackdrop from '../components/GlassBackdrop';
import ChatWallpaper from '../components/ChatWallpaper';
import WritingLetter from '../components/WritingLetter';
import MarqueeText from '../components/MarqueeText';
import KeyboardAvoider, { KEYBOARD_MEASURED } from '../components/KeyboardAvoider';
import Avatar from '../components/Avatar';
import EmptyState from '../components/EmptyState';
import { FIXED, SIZE, SPACE } from '../theme/theme';
import { chatSocket } from '../services/chatSocket';
import {
  getMessagesApi,
  getAuthSession,
  editMessageApi,
  deleteMessageApi,
  reactToMessageApi,
  getUserProfileApi,
  getGroupApi,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_LABEL,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_LABEL,
} from '../services/api';
import { rememberViewOnceOpened, reportViewOnceOpened, retryPendingViewOnce } from '../services/viewOnce';
import VideoPlayer, { videoPlayerAvailable } from '../components/VideoPlayer';
import { TypingAvatars, isGroupChat, typingLabel } from '../components/GroupBits';
import { localStorageService } from '../services/localStorage';
import { outbox, OUTBOX_STATUS } from '../services/outbox';
import { loveSignals } from '../services/loveSignals';
import { loveNameFor, useCouple } from '../services/couple';
import { latestThemeMessage, loadChatTheme, saveChatTheme, themeKeyOf } from '../services/chatThemes';
import { unreadDividerAnchor } from '../services/historyReconcile';
import { DARK, usePreferences, useThemedStyles } from '../theme/ThemeProvider';
import { FadeIn, PressScale } from '../components/motion';
import { serverDate } from '../services/time';
import { appAlert } from '../services/dialog';
import { setBlocked, useBlocked } from '../services/blocking';
import ReportSheet from '../components/ReportSheet';
import { savePhoto } from '../services/mediaSave';
import { copyText, phoneShowsCopied } from '../services/clipboard';
import { drafts } from '../services/drafts';
import { toggleMute, useChatMute } from '../services/chatMute';
import { stars, useStarredIds } from '../services/stars';
import useConnection from '../components/useConnection';
import ZoomableImage from '../components/ZoomableImage';
import {
  errorCodes as pickerErrors,
  isErrorWithCode as isPickerError,
  keepLocalCopy,
  pick as pickDocument,
  types as documentTypes,
} from '@react-native-documents/picker';
import { ActionRow, ScrollDownButton, Sheet, TypingDots } from './chat/ChatControls';
import ContactProfileSheet from './chat/ContactProfileSheet';
import { MemoMessageRow } from './chat/MessageBubble';
import { Composer, ReplyBar } from './chat/Composer';
import StickerTray from './chat/StickerTray';
import StickerArt from '../components/StickerArt';
import { stickerFromMetadata, stickerMetadata, stickerOf, stickerText } from '../data/stickers';
import { isInMyStickers, noteRecentSticker, saveStickerFromChat } from '../services/stickers';
import PinnedBar from './chat/PinnedBar';
import useChatHistory from './chat/useChatHistory';
import usePinnedMessage from './chat/usePinnedMessage';
import useVoiceNotes from './chat/useVoiceNotes';
import {
  AMBIENT_VIBES,
  CHAT_THEME,
  LOVE_SIGNALS,
  LOVE_SIGNAL_ORDER,
  PHOTO_STYLE_POLAROID,
  isLoveReaction,
  isNoteQuote,
  loveSignalMetadata,
  loveSignalText,
  noteQuote,
  reactionParticles,
  chatThemeText,
  vibeById,
  MORE_REACTIONS,
  PAGE_SIZE,
  QUICK_REACTIONS,
  UNSENT,
  accents,
  clock,
  copyableText,
  formatLastSeen,
  isPlainTextMessage,
  isSameUser,
  messageKey,
  resolveAudioUrl,
  resolveImageUrl,
  formatServerMessage,
  stripMd,
  wallInk,
} from './chat/chatHelpers';
import { makeStyles } from './chat/chatStyles';
import { MAX_JUMP_PAGES, findQuotedMessage } from './chat/chatHelpers';
import { canForward, canStarOrPin, fmtDuration, formatBytes, forwardPayload, isVideoAsset } from './chat/chatHelpers';
import { VideoViewer, ViewOnceMark, ViewOnceViewer } from './chat/MediaViewers';

// Kept for anything importing these from the screen, as before the split
export { resolveAudioUrl, resolveImageUrl } from './chat/chatHelpers';
export { renderFormattedMessageText } from './chat/MessageBubble';

const MAX_FAR_JUMP_PAGES = 60; // how far back to look for a starred or pinned message
const MAX_PICKED = 10; // photos and videos sent in one go

export default function ChatDetailScreen({ route, navigation }) {
  // All hooks run unconditionally, in the same order, on every render.
  const insets = useSafeAreaInsets();
  const { prefs, theme } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  const accent = accents(theme);
  const { chat } = route.params || {};
  const currentUserId = getAuthSession()?.user?.id || '';
  const otherUserId = chat?.id || chat?.phone_number || '';
  const otherUserPhone = chat?.phone_number || '';
  const isGroup = isGroupChat(chat);
  const contactName = chat?.name || chat?.username || (isGroup ? 'Group' : 'Flick Contact');

  const defaultInitialMessages = chat?.messages && chat.messages.length > 0 ? chat.messages : [];

  const [messages, setMessages] = useState(defaultInitialMessages);
  const [inputText, setInputText] = useState('');
  const [isOtherUserTyping, setIsOtherUserTyping] = useState(false);
  const [isOtherUserOnline, setIsOtherUserOnline] = useState(chat?.online || false);
  const online = useConnection(); // false → the header says "Connecting…"
  const [otherUserLastSeen, setOtherUserLastSeen] = useState(chat?.last_seen || null);
  const [replyingTo, setReplyingTo] = useState(null);

  // group chats: members (from the server), whether I'm still in it, and who is typing right now
  const [groupInfo, setGroupInfo] = useState(null);
  const [isGroupMember, setIsGroupMember] = useState(chat?.is_member !== false);
  const [groupTypers, setGroupTypers] = useState([]); // [{ id, name, avatar_color, avatar_url }]
  const typerTimersRef = useRef({});
  const fetchLatestRef = useRef(null);

  // The message bar keeps clear of the home indicator / Android's button bar with this padding.
  // KeyboardAvoider is the one place that reacts to the keyboard: it lets this padding go behind
  // the keyboard (bottomInset), so the bar lands right on top of it in a single move. Only on
  // Android 14 and older, where the window itself shrinks, do we drop the padding ourselves.
  const composerInset = Math.max(insets.bottom, SPACE.sm);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    if (KEYBOARD_MEASURED) return undefined;
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // message actions
  const [selectedMsgForAction, setSelectedMsgForAction] = useState(null);
  const [actionSheetVisible, setActionSheetVisible] = useState(false);
  const [moreReactionsOpen, setMoreReactionsOpen] = useState(false);
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editInputText, setEditInputText] = useState('');

  // media and voice
  const [attachmentSheetVisible, setAttachmentSheetVisible] = useState(false);
  // Photos and videos chosen to send, each with its own caption: [{ asset, caption }], and the one on screen
  const [picked, setPicked] = useState([]);
  const [pickedIndex, setPickedIndex] = useState(0);
  const [pickNote, setPickNote] = useState(''); // e.g. "1 video was left out…"
  const pickedImage = picked[pickedIndex]?.asset || null;
  const imageCaption = picked[pickedIndex]?.caption || '';
  const setImageCaption = (caption) => setPicked((list) => list.map((p, i) => (i === pickedIndex ? { ...p, caption } : p)));
  const [imagePreviewModalVisible, setImagePreviewModalVisible] = useState(false);
  const [fullImageViewerUrl, setFullImageViewerUrl] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false); // the contact's profile sheet (1:1 chats)
  const [reportOpen, setReportOpen] = useState(false);
  // Blocked (services/blocking.js): no message box, no calls, until unblocked
  const blocked = useBlocked(isGroup ? null : otherUserId);

  // signature features
  const [flashModalVisible, setFlashModalVisible] = useState(false);
  const [flashType, setFlashType] = useState('peek');
  const [flashInput, setFlashInput] = useState('');
  const [splitModalVisible, setSplitModalVisible] = useState(false);
  const [splitTitle, setSplitTitle] = useState('');
  const [splitAmount, setSplitAmount] = useState('');
  const [vaultVisible, setVaultVisible] = useState(false);
  const [vaultTasks, setVaultTasks] = useState([]);
  const [newTaskInput, setNewTaskInput] = useState('');
  const [currentVibe, setCurrentVibe] = useState(AMBIENT_VIBES[0]);
  const [vibeModalVisible, setVibeModalVisible] = useState(false);
  const [loveSheetVisible, setLoveSheetVisible] = useState(false);
  const [stickerTrayVisible, setStickerTrayVisible] = useState(false);
  // Photo preview: send it as a polaroid (white frame, handwritten caption, heart sticker)
  const [polaroid, setPolaroid] = useState(false);
  // Photo / video preview: "view once" (the "1"): they can open it one time, then it's deleted
  const [viewOnce, setViewOnce] = useState(false);
  // the default "Classic" wallpaper follows the app theme; other vibes keep their own colours
  const chatVibe = useMemo(
    () => (currentVibe.id === 'default' ? { ...currentVibe, bg: theme.chatBg, dark: theme.dark } : currentVibe),
    [currentVibe, theme]
  );
  // Doodle colour on the wallpaper: warm grey on Classic, the theme's own colour on the others
  const wallpaperInk = chatVibe.couple
    ? chatVibe.color
    : chatVibe.dark
      ? FIXED.white
      : currentVibe.id === 'default'
        ? FIXED.wallpaperDoodle
        : chatVibe.color;
  // The theme is saved per chat; one set "for both of us" is sent as a message (services/chatThemes.js)
  const canShareVibe = !isGroup;
  const [shareVibe, setShareVibe] = useState(true);
  const themeSeenRef = useRef(null); // theme_key of the last shared-theme message applied or seen
  useEffect(() => {
    let alive = true;
    loadChatTheme(otherUserId).then((saved) => {
      if (!alive || !saved) return;
      // A newer shared theme already arrived in this chat: that one wins
      if (themeSeenRef.current && themeSeenRef.current !== saved.seen) return;
      const v = vibeById(saved.id);
      if (!v) return;
      themeSeenRef.current = saved.seen || themeSeenRef.current;
      setCurrentVibe(v);
    });
    return () => {
      alive = false;
    };
  }, [otherUserId]);
  // They (or I, from another device) set a theme for both of us: switch to it once
  const latestTheme = useMemo(() => (canShareVibe ? latestThemeMessage(messages) : null), [messages, canShareVibe]);
  useEffect(() => {
    if (!latestTheme) return;
    const key = themeKeyOf(latestTheme);
    if (!key || key === themeSeenRef.current) return;
    themeSeenRef.current = key;
    const v = vibeById(latestTheme.metadata.vibe_id);
    if (!v) return;
    setCurrentVibe(v);
    saveChatTheme(otherUserId, v.id, key);
  }, [latestTheme, otherUserId]);
  const ink = wallInk(chatVibe, theme);

  // photos from the other person revealed this session while auto-download is off
  const [revealedImageIds, setRevealedImageIds] = useState(() => new Set());
  const handleRevealImage = useCallback((id) => {
    setRevealedImageIds((prev) => {
      const next = new Set(prev);
      next.add(String(id));
      return next;
    });
  }, []);

  // in-chat search
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [matchIndex, setMatchIndex] = useState(0);

  // scrolling (pagination: chat/useChatHistory.js)
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [unreadBelow, setUnreadBelow] = useState(0);
  const [highlightId, setHighlightId] = useState(null);

  // toast
  const [toast, setToast] = useState('');
  const toastAnim = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef(null);

  const flatListRef = useRef(null);
  const typingTimerRef = useRef(null);
  const remoteTypingTimeoutRef = useRef(null);
  const stickRef = useRef(true); // true while the user is reading the newest messages
  const listHeightRef = useRef(0);
  // Only a real finger drag may move the view away from the newest message. Layout and
  // programmatic scrolls (which report offset 0 while the chat opens) must not.
  const userDraggingRef = useRef(false);

  // "N unread messages" divider: how many were unread when this chat was opened (from the chat list)
  const unreadOnOpenRef = useRef(Number(chat?.unread) || 0);
  const [unreadDivider, setUnreadDivider] = useState(null); // { id, count }
  const dividerFrozenRef = useRef(false);
  const historyLoadedRef = useRef(false);
  // New-bubble animation: only bubbles that show up at the bottom after the chat has opened,
  // never history, older pages or the first paint
  const firstSeenRef = useRef(new Map());
  const bubblesLiveRef = useRef(false);
  useEffect(() => {
    bubblesLiveRef.current = false;
    firstSeenRef.current = new Map();
    const t = setTimeout(() => {
      bubblesLiveRef.current = true;
    }, 900);
    return () => clearTimeout(t);
  }, [otherUserId]);

  // Place the divider above the first of the messages that were unread on arrival. It is fixed
  // once the server history is in, so messages arriving while you read don't move it.
  useEffect(() => {
    if (dividerFrozenRef.current) return;
    const unread = unreadOnOpenRef.current;
    if (!unread) {
      dividerFrozenRef.current = true;
      return;
    }
    const anchorId = unreadDividerAnchor(messages, unread);
    if (!anchorId) return;
    setUnreadDivider((cur) => (cur && cur.id === anchorId ? cur : { id: anchorId, count: unread }));
    if (historyLoadedRef.current) dividerFrozenRef.current = true;
  }, [messages]);

  /* ---- toast ---- */
  const showToast = useCallback(
    (message) => {
      setToast(message);
      clearTimeout(toastTimer.current);
      Animated.timing(toastAnim, { toValue: 1, duration: 180, useNativeDriver: true }).start();
      toastTimer.current = setTimeout(() => {
        Animated.timing(toastAnim, { toValue: 0, duration: 220, useNativeDriver: true }).start();
      }, 2000);
    },
    [toastAnim]
  );

  // clean up the toast timer when leaving the chat (voice notes clean up in useVoiceNotes)
  useEffect(() => {
    return () => {
      clearTimeout(toastTimer.current);
    };
  }, []);

  const scrollToBottom = useCallback((animated = true) => {
    stickRef.current = true;
    setShowScrollDown(false);
    setUnreadBelow(0);
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated }), 50);
  }, []);

  // While you're reading the newest messages, new content (a message, a photo finishing loading)
  // keeps you at the bottom with one smooth scroll. Calls within a frame or two share it, so
  // nothing fights over the scroll position.
  const followTimerRef = useRef(null);
  const followNewest = useCallback(() => {
    if (!stickRef.current) return;
    clearTimeout(followTimerRef.current);
    followTimerRef.current = setTimeout(() => {
      if (stickRef.current) flatListRef.current?.scrollToEnd({ animated: true });
    }, 60);
  }, []);
  useEffect(() => () => clearTimeout(followTimerRef.current), []);

  /* ---- cached messages (instant start) ---- */
  useEffect(() => {
    async function loadCachedMessages() {
      const cached = await localStorageService.getMessagesLocal(otherUserId);
      if (cached && cached.length > 0) {
        const cleaned = cached
          .filter((m) => !String(m.id).startsWith('temp_') || UNSENT.has(m.status))
          .map((m) => {
            if (!String(m.id).startsWith('temp_') || m.sender !== 'me') return m;
            // Unsent messages follow the outbox; ones it no longer has (e.g. from an older
            // app version) are shown as failed so the user can resend or delete them
            const queued = outbox.get(m.id);
            return { ...m, status: queued ? queued.state : OUTBOX_STATUS.FAILED };
          });
        // A live message or the server page may already be on screen (storage reads can be slow):
        // merge, never replace, so nothing that arrived meanwhile is lost
        setMessages((prev) => {
          const placeholderIds = new Set(defaultInitialMessages.map((m) => String(m.id)));
          const real = prev.filter((m) => !placeholderIds.has(String(m.id)));
          if (!real.length) {
            localStorageService.saveMessagesLocal(otherUserId, cleaned);
            return cleaned.length > 0 ? cleaned : defaultInitialMessages;
          }
          const byId = new Map(cleaned.map((m) => [String(m.id), m]));
          real.forEach((m) => byId.set(String(m.id), m)); // what's on screen is newer
          const merged = [...byId.values()].sort((a, b) => (a.ts || 0) - (b.ts || 0));
          localStorageService.saveMessagesLocal(otherUserId, merged);
          return merged;
        });
        if (!historyLoadedRef.current) setStartOffset(cleaned.length);
        scrollToBottom(false);
      }
    }
    loadCachedMessages();
  }, [otherUserId]);

  // turns a server message into the shape the list renders (chat/chatHelpers.formatServerMessage)
  const parseCloudMessage = (m) => formatServerMessage(m, { currentUserId, isGroup });

  // Older pages (from the server, or saved on the phone while offline): chat/useChatHistory.js
  const { hasMore, loadingOlder, loadOlderMessages, acceptFirstPage, setStartOffset, messagesRef } = useChatHistory({
    otherUserId,
    messages,
    setMessages,
    parseCloudMessage,
  });

  /* ---- group details and typing ---- */
  const loadGroupInfo = useCallback(async () => {
    if (!isGroup) return;
    const res = await getGroupApi(otherUserId);
    if (res.ok && res.data) {
      setGroupInfo(res.data);
      setIsGroupMember(res.data.is_member !== false);
    } else if (res.error && /no longer|not found/i.test(res.error)) {
      setIsGroupMember(false);
    }
  }, [isGroup, otherUserId]);

  const setTyper = useCallback((person, typing) => {
    const id = String(person.id);
    clearTimeout(typerTimersRef.current[id]);
    delete typerTimersRef.current[id];
    setGroupTypers((prev) => {
      const others = prev.filter((t) => t.id !== id);
      return typing ? [...others, { ...person, id }] : others.length === prev.length ? prev : others;
    });
    if (typing) {
      // They re-send "typing" every ~2s while typing; drop them if that stops
      typerTimersRef.current[id] = setTimeout(() => setTyper({ id }, false), 4500);
    }
  }, []);

  useEffect(
    () => () => {
      Object.values(typerTimersRef.current).forEach(clearTimeout);
      typerTimersRef.current = {};
    },
    []
  );

  /* ---- live presence ---- */
  // Presence comes over the live socket (answers in milliseconds). The slower HTTP profile
  // lookup is only used when the chat opens or the socket is down.
  const syncLivePresence = useCallback(
    async (withProfile = false) => {
      if (!otherUserId || isGroup) return; // groups have no online / last seen
      chatSocket.queryPresence(otherUserId);
      if (otherUserPhone && otherUserPhone !== otherUserId) chatSocket.queryPresence(otherUserPhone);
      if (!withProfile && chatSocket.isConnected()) return;
      try {
        const profile =
          (await getUserProfileApi(otherUserId)) || (otherUserPhone ? await getUserProfileApi(otherUserPhone) : null);
        if (profile) {
          if (typeof profile.is_online === 'boolean') setIsOtherUserOnline(profile.is_online);
          setOtherUserLastSeen(profile.last_seen || null); // null = hidden: drop any older saved time
        }
      } catch (_) { }
    },
    [otherUserId, otherUserPhone, isGroup]
  );

  /* ---- cloud sync ---- */
  useEffect(() => {
    let cancelled = false;
    let retryTimer = null;
    let inFlight = false;
    let again = false;
    async function fetchInitialMessages(attempt = 0) {
      if (cancelled) return;
      if (inFlight) {
        again = true; // asked again while loading: load once more when this one ends
        return;
      }
      inFlight = true;
      clearTimeout(retryTimer);
      try {
        const cloudMessages = await getMessagesApi(otherUserId, PAGE_SIZE, 0);
        if (cancelled) return;
        historyLoadedRef.current = true; // from now on the unread divider stays where it is
        // null = request failed (offline / slow): keep showing the saved copy and try again soon
        if (!cloudMessages) {
          if (attempt < 4) retryTimer = setTimeout(() => fetchInitialMessages(attempt + 1), [3000, 6000, 12000, 25000][attempt]);
          return;
        }

        const formatted = cloudMessages.map(parseCloudMessage);
        const complete = cloudMessages.length < PAGE_SIZE; // the server sent the whole history

        acceptFirstPage(formatted, complete);
        // Open at the newest message, unless the user already started scrolling up
        if (formatted.length && stickRef.current) scrollToBottom(false);
      } catch (err) {
        console.warn('Initial cloud sync error:', err);
      } finally {
        inFlight = false;
        if (again && !cancelled) {
          again = false;
          fetchInitialMessages();
        }
      }
    }

    fetchLatestRef.current = () => fetchInitialMessages();
    fetchInitialMessages();
    chatSocket.markConversationAsRead(otherUserId);
    if (isGroup) {
      loadGroupInfo();
      return () => {
        cancelled = true;
        clearTimeout(retryTimer);
      };
    }
    syncLivePresence(true);

    // Safety net only: presence changes are pushed instantly by the server (skipped while the
    // app is in the background, so it never wakes the connection up)
    const presenceTimer = setInterval(() => {
      if (AppState.currentState === 'active') syncLivePresence(false);
    }, 8000);
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      clearInterval(presenceTimer);
    };
  }, [otherUserId, currentUserId, syncLivePresence, isGroup, loadGroupInfo]);

  // Opened again from a notification while this chat was already open: load what's new
  const openedAt = route.params?.openedAt;
  useEffect(() => {
    if (openedAt) fetchLatestRef.current?.();
  }, [openedAt]);

  /* ---- real-time frames ---- */
  useEffect(() => {
    const removeListener = chatSocket.addListener((frame) => {
      const { type, data } = frame;
      const fromOther = (id) => isSameUser(id, otherUserId) || (otherUserPhone && isSameUser(id, otherUserPhone));

      // Someone (or I, on Flick Web) reacted: replace that message's reaction list
      if (type === 'message_reaction' && data?.message_id) {
        const reactedId = String(data.message_id);
        setMessages((prev) => {
          if (!prev.some((m) => String(m.id) === reactedId)) return prev;
          const updated = prev.map((m) => (String(m.id) === reactedId ? { ...m, reactions: data.reactions || [] } : m));
          localStorageService.saveMessagesLocalDebounced(otherUserId, updated);
          return updated;
        });
        // Their reaction to my message, seen as it arrives: it needn't be in this chat's notification
        const here = isGroup ? data.group_id === otherUserId : !data.group_id && fromOther(data.user_id);
        if (here && data.emoji && isSameUser(data.sender_id, currentUserId) && !isSameUser(data.user_id, currentUserId)
          && AppState.currentState === 'active') {
          chatSocket.markConversationAsRead(otherUserId);
        }
        return;
      }

      // A message I sent from Flick Web (another of my devices): show it here as mine
      if (type === 'message_sent_sync' && data) {
        const forThisChat = isGroup ? data.group_id === otherUserId : !data.group_id && fromOther(data.receiver_id);
        if (!forThisChat) return;
        const newMsg = parseCloudMessage({ ...data, id: data.message_id || data.id, status: data.status || 'sent' });
        setMessages((prev) => {
          if (prev.some((m) => String(m.id) === String(newMsg.id))) return prev;
          const updated = [...prev, newMsg];
          localStorageService.saveMessagesLocal(otherUserId, updated);
          return updated;
        });
        if (stickRef.current) followNewest();
        return;
      }

      // Back online, or back in the app: fetch the latest page. Messages that arrived meanwhile
      // were already "delivered" (e.g. to Flick Web), so the server won't replay them
      if ((type === 'connection_status' && data?.connected) || type === 'app_active') {
        fetchLatestRef.current?.();
        if (type === 'app_active') chatSocket.markConversationAsRead(otherUserId);
        if (isGroup) loadGroupInfo();
        else syncLivePresence(true);
        return;
      }

      if (isGroup) {
        const ours = data?.group_id === otherUserId;
        if (type === 'group_message' && ours) {
          const newMsg = parseCloudMessage({ ...data, id: data.message_id, status: 'read' });
          setMessages((prev) => {
            if (prev.some((m) => String(m.id) === String(newMsg.id))) return prev;
            const updated = [...prev, newMsg];
            localStorageService.saveMessagesLocal(otherUserId, updated);
            return updated;
          });
          if (data.sender_id) setTyper({ id: data.sender_id }, false);
          if (data.kind === 'system') loadGroupInfo(); // someone joined / left / renamed
          // Only read if it's really on screen (the read is sent when the app comes back)
          if (AppState.currentState === 'active') chatSocket.markConversationAsRead(otherUserId);
          if (stickRef.current) followNewest();
          else if (data.kind !== 'system') setUnreadBelow((n) => n + 1);
          return;
        }
        if (type === 'group_typing' && ours) {
          if (!isSameUser(data.user_id, currentUserId)) {
            setTyper(
              { id: data.user_id, name: data.name, avatar_color: data.avatar_color, avatar_url: data.avatar_url },
              !!data.typing
            );
          }
          return;
        }
        if (type === 'group_receipt' && ours) {
          // Grey double tick once every member got it, blue once every member read it
          const deliveredUpto = data.delivered_upto ? serverDate(data.delivered_upto).getTime() : 0;
          const readUpto = data.read_upto ? serverDate(data.read_upto).getTime() : 0;
          setMessages((prev) => {
            let changed = false;
            const updated = prev.map((msg) => {
              if (msg.sender !== 'me' || !msg.ts || UNSENT.has(msg.status)) return msg;
              const next = msg.ts <= readUpto ? 'read' : msg.ts <= deliveredUpto && msg.status !== 'read' ? 'delivered' : msg.status;
              if (next === msg.status) return msg;
              changed = true;
              return { ...msg, status: next };
            });
            if (!changed) return prev;
            localStorageService.saveMessagesLocalDebounced(otherUserId, updated);
            return updated;
          });
          return;
        }
        if (type === 'group_updated' && ours) {
          loadGroupInfo();
          return;
        }
        // Edits, deletes and send acks below match by message id and work for groups too
        if (type !== 'message_edited' && type !== 'message_deleted' && type !== 'ack_sent') return;
      }

      if (type === 'chat_message') {
        if (fromOther(data.sender_id)) {
          const newMsg = parseCloudMessage({
            id: data.message_id || `msg_${Date.now()}`,
            content: data.content,
            reply_to: data.reply_to || null,
            timestamp: data.timestamp || Date.now(),
            sender_id: data.sender_id,
            status: 'delivered',
            metadata: data.metadata || null,
            is_edited: false,
          });

          setMessages((prev) => {
            const idx = prev.findIndex((m) => String(m.id) === String(newMsg.id));
            let updated;
            if (idx >= 0) {
              updated = [...prev];
              const old = updated[idx];
              // A copy without the photo / reply details (e.g. from a notification) must not
              // erase what we already have
              updated[idx] = newMsg.metadata || !old.metadata ? { ...old, ...newMsg } : { ...old, status: newMsg.status };
            } else {
              updated = [...prev, newMsg];
            }
            localStorageService.saveMessagesLocal(otherUserId, updated);
            return updated;
          });

          setIsOtherUserOnline(true);
          setIsOtherUserTyping(false);
          // Blue ticks only when the person can actually see it (sent on return otherwise)
          if (AppState.currentState === 'active') chatSocket.markConversationAsRead(otherUserId);

          if (stickRef.current) followNewest();
          else setUnreadBelow((n) => n + 1);
        }
      } else if (type === 'message_edited') {
        setMessages((prev) => {
          const updated = prev.map((msg) =>
            msg.id === String(data.message_id) ? { ...msg, text: data.content, is_edited: true } : msg
          );
          localStorageService.saveMessagesLocalDebounced(otherUserId, updated);
          return updated;
        });
      } else if (type === 'message_deleted') {
        setMessages((prev) => prev.filter((msg) => msg.id !== String(data.message_id)));
        localStorageService.removeMessagesLocal(otherUserId, [String(data.message_id)]);
      } else if (type === 'ack_sent') {
        setMessages((prev) => {
          const targetTemp = String(data.temp_msg_id || data.temp_id || '');
          const newMsgId = String(data.message_id || '');
          const updated = prev.map((msg) => {
            if ((targetTemp && String(msg.id) === targetTemp) || (newMsgId && String(msg.id) === newMsgId)) {
              const sentAt = data.timestamp ? serverDate(data.timestamp) : null;
              const timing = sentAt && !isNaN(sentAt.getTime()) ? { ts: sentAt.getTime(), time: clock(sentAt) } : {};
              return {
                ...msg,
                localKey: msg.localKey || String(msg.id), // same bubble on screen, no rebuild
                id: newMsgId || msg.id,
                status: (data.status || 'sent').toLowerCase(),
                ...timing,
              };
            }
            return msg;
          });
          const seen = new Set();
          const deduped = updated.filter((m) => {
            const key = String(m.id);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          localStorageService.saveMessagesLocalDebounced(otherUserId, deduped);
          return deduped;
        });
      } else if (type === 'ack_delivered') {
        setMessages((prev) => {
          const updated = prev.map((msg) =>
            msg.id === String(data.message_id) && msg.sender === 'me'
              ? { ...msg, status: msg.status === 'read' ? 'read' : 'delivered' }
              : msg
          );
          localStorageService.saveMessagesLocalDebounced(otherUserId, updated);
          return updated;
        });
      } else if (type === 'ack_read') {
        // Only this chat's person reading my messages turns them blue (not someone in another chat)
        if (!fromOther(data?.reader_id)) return;
        setIsOtherUserOnline(true);
        // Only the messages the server lists turn blue (others were read with receipts off)
        const readIds = Array.isArray(data?.message_ids) ? new Set(data.message_ids.map(String)) : null;
        setMessages((prev) => {
          const updated = prev.map((msg) =>
            msg.sender === 'me' && (!readIds || readIds.has(String(msg.id))) ? { ...msg, status: 'read' } : msg
          );
          localStorageService.saveMessagesLocalDebounced(otherUserId, updated);
          return updated;
        });
      } else if (type === 'typing_start') {
        if (fromOther(data.sender_id)) {
          setIsOtherUserOnline(true);
          setIsOtherUserTyping(true);
          clearTimeout(remoteTypingTimeoutRef.current);
          // They re-send "typing" every ~2s while typing; hide it if that stops
          remoteTypingTimeoutRef.current = setTimeout(() => setIsOtherUserTyping(false), 3500);
        }
      } else if (type === 'typing_stop') {
        if (fromOther(data.sender_id)) setIsOtherUserTyping(false);
      } else if (type === 'view_once_opened' && data?.message_id) {
        // They opened my view-once photo / video (or I did, on another device): "Opened" now
        const openedId = String(data.message_id);
        setMessages((prev) => {
          if (!prev.some((m) => String(m.id) === openedId && m.metadata?.view_once && !m.metadata.opened)) return prev;
          const updated = prev.map((m) =>
            String(m.id) === openedId
              ? { ...m, metadata: { ...m.metadata, opened: true, opened_at: data.opened_at || null, media_url: null, uri: null } }
              : m
          );
          localStorageService.saveMessagesLocal(otherUserId, updated);
          return updated;
        });
      } else if (type === 'presence_update') {
        const targetId = data?.user_id;
        // The server names the person by one id and lists their other ids (phone number…) in
        // `aliases`: a chat opened by phone number still gets "went offline / last seen" live
        const aliases = Array.isArray(data?.aliases) ? data.aliases : [];
        if (fromOther(targetId) || aliases.some((a) => fromOther(a)) || isSameUser(targetId, contactName)) {
          // The server is the source of truth: apply changes the moment they arrive
          if (data.is_online) {
            setIsOtherUserOnline(true);
          } else {
            setIsOtherUserOnline(false);
            setIsOtherUserTyping(false);
            setOtherUserLastSeen(data.last_seen || null);
          }
        }
      } else if (type === 'online_users_snapshot') {
        const onlineIds = data?.online_user_ids || [];
        if (onlineIds.some((uid) => fromOther(uid))) {
          setIsOtherUserOnline(true);
        }
      }
    });

    return () => {
      removeListener();
      clearTimeout(remoteTypingTimeoutRef.current);
    };
  }, [otherUserId]);

  const handleInputChange = (text) => {
    setInputText(text);
    drafts.set(otherUserId, text); // still here when I come back to this chat
    if (!text.trim()) {
      chatSocket.sendTypingStop(otherUserId);
      clearTimeout(typingTimerRef.current);
      return;
    }
    chatSocket.sendTypingStart(otherUserId);
    clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => chatSocket.sendTypingStop(otherUserId), 2000);
  };

  /* ---- reply, edit, delete ---- */
  const handleStartReply = (target) => {
    setReplyingTo({
      id: target.id,
      sender: target.sender === 'me' ? 'You' : isGroup ? target.senderName || 'Member' : contactName,
      text: target.text,
    });
  };

  const handleOpenMessageActions = (item) => {
    Vibration.vibrate(40);
    setSelectedMsgForAction(item);
    setMoreReactionsOpen(false);
    setActionSheetVisible(true);
  };

  /* ---- reactions ---- */
  // Only messages the server has (not still sending)
  const canReactTo = (item) => !!item && item.sender !== 'system' && !UNSENT.has(item.status) && !String(item.id).startsWith('temp');

  const setReactions = (id, reactions) =>
    setMessages((prev) => {
      const updated = prev.map((m) => (String(m.id) === id ? { ...m, reactions } : m));
      localStorageService.saveMessagesLocalDebounced(otherUserId, updated);
      return updated;
    });

  // One reaction per person; choosing the one I already gave removes it. Shown at once,
  // then replaced by the server's list (or put back if it fails).
  const handleReact = async (item, emoji) => {
    setActionSheetVisible(false);
    if (!canReactTo(item)) return;
    const id = String(item.id);
    const before = messages.find((m) => String(m.id) === id)?.reactions || item.reactions || [];
    const mine = before.find((r) => isSameUser(r.user_id, currentUserId));
    const next = mine?.emoji === emoji ? null : emoji;
    if (next && isLoveReaction(next)) loveSignals.burst('sent', { particles: reactionParticles(next) });
    const others = before.filter((r) => !isSameUser(r.user_id, currentUserId));
    setReactions(id, next ? [...others, { user_id: currentUserId, emoji: next }] : others);
    const res = await reactToMessageApi(id, next);
    if (res.ok) setReactions(id, res.data?.reactions || []);
    else {
      setReactions(id, before);
      showToast(res.error || 'Couldn’t react to that message');
    }
  };

  const reactorName = (userId) => {
    if (isSameUser(userId, currentUserId)) return 'You';
    if (!isGroup) return contactName;
    return groupInfo?.members?.find((m) => isSameUser(m.id, userId))?.name || 'Member';
  };

  const handleShowReactions = (item) => {
    const list = item?.reactions || [];
    if (!list.length) return;
    appAlert(
      `${list.length} ${list.length === 1 ? 'reaction' : 'reactions'}`,
      list.map((r) => `${r.emoji}   ${reactorName(r.user_id)}`).join('\n'),
    );
  };

  const handleTriggerEdit = () => {
    setActionSheetVisible(false);
    if (!selectedMsgForAction) return;
    setEditInputText(selectedMsgForAction.text);
    setEditModalVisible(true);
  };

  const handleSaveEditedMessage = async () => {
    if (!selectedMsgForAction || !editInputText.trim()) return;
    const msgId = selectedMsgForAction.id;
    const newText = editInputText.trim();

    setMessages((prev) => {
      const updated = prev.map((m) => (m.id === msgId ? { ...m, text: newText, is_edited: true } : m));
      localStorageService.saveMessagesLocal(otherUserId, updated);
      return updated;
    });
    setEditModalVisible(false);
    setSelectedMsgForAction(null);

    try {
      await editMessageApi(msgId, newText);
    } catch (e) {
      showToast('Couldn’t sync your edit');
    }
  };

  const handleCopyMessage = () => {
    setActionSheetVisible(false);
    if (!copyText(copyableText(selectedMsgForAction))) showToast('Couldn’t copy the message');
    else if (!phoneShowsCopied()) showToast('Message copied');
  };

  // Starred: private to me (services/stars.js). Pinned: at the top of the chat for everyone in it
  const starredIds = useStarredIds();
  const { pinned, setPinned } = usePinnedMessage(otherUserId, otherUserPhone);
  const selectedStarred = !!selectedMsgForAction && starredIds.has(String(selectedMsgForAction.id));
  const selectedPinned = !!selectedMsgForAction && pinned?.id === String(selectedMsgForAction.id);

  const handleToggleStar = async () => {
    setActionSheetVisible(false);
    const on = !selectedStarred;
    showToast(on ? 'Starred. Find it in Starred messages' : 'Star removed');
    const res = await stars.set(selectedMsgForAction.id, on);
    if (!res.ok) showToast(res.error || 'Couldn’t change the star');
  };

  const changePin = async (item) => {
    const res = await setPinned(item);
    showToast(res.ok ? (item ? 'Pinned for everyone in this chat' : 'Unpinned') : res.error || 'Couldn’t change the pin');
  };

  const confirmUnpin = () =>
    appAlert('Unpin this message?', 'It’s removed from the top of the chat for everyone. The message itself stays.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unpin', onPress: () => changePin(null) },
    ]);

  const handleTogglePin = () => {
    setActionSheetVisible(false);
    const item = selectedMsgForAction;
    if (selectedPinned) changePin(null);
    else if (pinned) {
      // One pin per chat, shared: don't replace someone's pin without a word
      setTimeout(
        () =>
          appAlert('Replace the pinned message?', `“${pinned.text.slice(0, 80)}” is pinned now. A chat can have one pinned message.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Replace', onPress: () => changePin(item) },
          ]),
        300 // after the sheet has closed
      );
    } else changePin(item);
  };

  const handleShareMessage = async () => {
    setActionSheetVisible(false);
    const text = stripMd(selectedMsgForAction?.text);
    if (!text) return;
    try {
      await Share.share({ message: text });
    } catch (_) {
      showToast('Couldn’t open the share sheet');
    }
  };

  const handleDeleteMessageAction = (forEveryone = false) => {
    if (!selectedMsgForAction) return;
    const msgId = selectedMsgForAction.id;
    setActionSheetVisible(false);

    appAlert(
      'Delete message?',
      forEveryone ? 'This message will be deleted for everyone in the chat.' : 'This message will be deleted for you only.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setMessages((prev) => prev.filter((m) => m.id !== msgId));
            localStorageService.removeMessagesLocal(otherUserId, [msgId]);
            setSelectedMsgForAction(null);
            try {
              await deleteMessageApi(msgId, forEveryone);
            } catch (e) {
              showToast('Couldn’t delete on the server');
            }
          },
        },
      ]
    );
  };

  /* ---- sending ---- */
  const updateMessageStatus = (tempId, patch) => {
    setMessages((prev) => {
      const updated = prev.map((msg) => (msg.id === tempId ? { ...msg, ...patch } : msg));
      localStorageService.saveMessagesLocal(otherUserId, updated);
      return updated;
    });
  };

  // Ticks from the outbox (it keeps sending even after this screen closes)
  useEffect(() => {
    const off = outbox.addListener((evt) => {
      if (!evt.peerId || !isSameUser(evt.peerId, otherUserId)) return;
      if (evt.type === 'status') {
        updateMessageStatus(evt.tempId, { status: evt.status });
      } else if (evt.type === 'sent') {
        setMessages((prev) => {
          const updated = prev.map((m) =>
            m.id === evt.tempId
              ? {
                  ...m,
                  localKey: m.localKey || String(m.id),
                  id: evt.messageId,
                  status: evt.status,
                  metadata: evt.metadata || m.metadata,
                  ...(evt.ts ? { ts: evt.ts, time: evt.time } : {}),
                }
              : m
          );
          // The socket ack may already have swapped in the server id: keep one copy
          const seen = new Set();
          const deduped = updated.filter((m) => {
            const key = String(m.id);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          localStorageService.saveMessagesLocal(otherUserId, deduped);
          return deduped;
        });
      }
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otherUserId]);

  const newTempId = () => `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  // Shows the message straight away; the outbox delivers it (now, or once the network is back)
  const addOptimisticMessage = (msg) => {
    setMessages((prev) => {
      const updated = [...prev, msg];
      localStorageService.saveMessagesLocal(otherUserId, updated);
      return updated;
    });
    scrollToBottom(true);
  };

  // `standalone`: a "Thinking of you" or theme change is never sent as a reply to the quoted message
  const sendMessage = async (customContent = null, metadata = null, media = null, { standalone = false } = {}) => {
    const textContent = (customContent !== null ? customContent : inputText).trim();
    if (!textContent && !metadata) return;

    chatSocket.sendTypingStop(otherUserId);
    clearTimeout(typingTimerRef.current);
    // Replying means they've caught up: drop the "unread messages" divider
    dividerFrozenRef.current = true;
    setUnreadDivider(null);

    const tempId = newTempId();
    const currentReply = replyingTo && !standalone ? { ...replyingTo } : null;

    let displayText = textContent;
    if (!displayText) {
      if (metadata?.type === 'image') displayText = metadata.caption || '📷 Photo';
      else if (metadata?.type === 'video') displayText = metadata.caption || '🎥 Video';
      else if (metadata?.type === 'audio') displayText = `🎙️ Voice message (${metadata.duration || '0:05'})`;
      else if (metadata?.is_split) displayText = `🧾 Split: ${metadata.title}`;
      else if (metadata?.is_flash) displayText = '⚡ Flash Capsule';
    }

    addOptimisticMessage({
      id: tempId,
      text: displayText,
      reply_to: currentReply,
      time: clock(),
      ts: Date.now(),
      sender: 'me',
      status: OUTBOX_STATUS.QUEUED,
      metadata: metadata || null,
      is_edited: false,
    });

    if (customContent === null && !metadata?.type) {
      setInputText('');
      drafts.set(otherUserId, '');
    }
    if (!standalone) setReplyingTo(null);

    await outbox.enqueueMessage({
      peerId: otherUserId,
      tempId,
      text: displayText,
      replyTo: currentReply,
      metadata,
      media,
    });
  };

  /* ---- lovers: love signals (Thinking of you, hug, kiss, good morning / night) and the theme ---- */
  const loveSentAtRef = useRef(0);
  const { couple: myCouple } = useCouple({ refresh: false });
  const isMyPerson =
    myCouple.status === 'paired' &&
    !isGroup &&
    (isSameUser(otherUserId, myCouple.partner?.id) || isSameUser(otherUserPhone, myCouple.partner?.phone_number));
  const sendLoveSignal = (id = 'thinking') => {
    const signal = LOVE_SIGNALS[id];
    if (!canShareVibe || !signal) return;
    setLoveSheetVisible(false);
    const now = Date.now();
    if (now - loveSentAtRef.current < 3000) return; // one tap at a time, not a flood
    loveSentAtRef.current = now;
    loveSignals.burst('sent', { signal: id });
    if (prefs.vibrate !== false) Vibration.vibrate(20);
    // My person gets their name in it ("Good morning, Kutty"); anyone else the plain wording
    const name = isMyPerson ? loveNameFor(myCouple) : null;
    sendMessage(loveSignalText(id, name), loveSignalMetadata(id, name), null, { standalone: true });
  };

  /* ---- stickers (built-in pack and my own pictures, see data/stickers.js) ---- */
  const stickerSentAtRef = useRef(0);
  const sendSticker = (sticker) => {
    const metadata = stickerMetadata(sticker);
    if (!metadata) return;
    setStickerTrayVisible(false);
    const now = Date.now();
    if (now - stickerSentAtRef.current < 700) return; // a double tap sends one sticker
    stickerSentAtRef.current = now;
    noteRecentSticker(sticker);
    sendMessage(stickerText(metadata), metadata);
  };
  const openStickers = () => {
    Keyboard.dismiss();
    setStickerTrayVisible(true);
  };
  // "Add to my stickers" on a picture sticker someone sent, or on any photo in the chat (theirs or
  // mine): it's on the server already, so nothing is uploaded again
  const selectedSticker = useMemo(() => {
    const m = selectedMsgForAction;
    const meta = m?.metadata;
    if (!meta) return null;
    const sticker = stickerFromMetadata(meta);
    if (sticker) return m.sender === 'me' ? null : sticker;
    const isPhoto = (meta.type === 'image' || (!meta.type && meta.media_url)) && !meta.is_flash && !meta.view_once;
    return isPhoto && meta.media_url ? { id: `photo_${m.id}`, url: meta.media_url } : null;
  }, [selectedMsgForAction]);
  const canSaveSelectedSticker =
    !!selectedSticker?.url && /^https?:\/\//.test(selectedSticker.url) && !isInMyStickers(selectedSticker.url);
  const handleSaveSticker = async () => {
    setActionSheetVisible(false);
    const result = await saveStickerFromChat(selectedSticker);
    showToast(result.ok ? (result.existed ? 'Already in your stickers' : 'Added to your stickers') : result.error);
  };

  const chooseVibe = (vibe) => {
    setVibeModalVisible(false);
    if (!vibe || vibe.id === currentVibe.id) return;
    setCurrentVibe(vibe);
    if (canShareVibe && shareVibe) {
      // The other phone (and Flick Web) switches when this message arrives
      const key = `theme_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      themeSeenRef.current = key;
      saveChatTheme(otherUserId, vibe.id, key);
      sendMessage(chatThemeText(vibe), { type: CHAT_THEME, vibe_id: vibe.id, theme_key: key }, null, { standalone: true });
    } else {
      saveChatTheme(otherUserId, vibe.id, themeSeenRef.current);
    }
  };

  const handleRetryMessage = (msg) => {
    if (!msg?.id) return;
    if (outbox.retry(msg.id)) return;
    // Not in the outbox any more (e.g. sent by an older app version): queue it again
    const item = { ...msg };
    setMessages((prev) => {
      const updated = prev.map((m) => (m.id === item.id ? { ...m, status: OUTBOX_STATUS.QUEUED } : m));
      localStorageService.saveMessagesLocal(otherUserId, updated);
      return updated;
    });
    outbox.enqueueMessage({
      peerId: otherUserId,
      tempId: item.id,
      text: item.text || '',
      replyTo: item.reply_to || null,
      metadata: item.metadata || null,
    });
  };

  const handleFailedPress = (item) => {
    const queued = (item.status || '').toLowerCase() === OUTBOX_STATUS.QUEUED;
    const reason = outbox.get(item.id)?.error;
    appAlert(
      queued ? 'Waiting to send' : 'Message not sent',
      queued
        ? 'This message will be sent automatically when your connection is back.'
        : `${reason ? `${reason}. ` : ''}Try again, or remove it from the chat.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            outbox.remove(item.id);
            setMessages((prev) => prev.filter((m) => m.id !== item.id));
            localStorageService.removeMessagesLocal(otherUserId, [item.id]);
          },
        },
        { text: queued ? 'Send now' : 'Retry', onPress: () => handleRetryMessage(item) },
      ]
    );
  };

  // auto-send a prompt from quick actions, or prefill text from a status reply
  useEffect(() => {
    if (route.params?.initialPrompt) {
      const prompt = route.params.initialPrompt;
      const t = setTimeout(() => sendMessage(prompt), 500);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [route.params?.initialPrompt]);

  // What I typed here last time and didn't send (services/drafts.js)
  const draftChatRef = useRef(null);
  useEffect(() => {
    let alive = true;
    // Another chat opened in this same screen: its own draft, not the text of the last one
    if (draftChatRef.current && draftChatRef.current !== otherUserId) setInputText(drafts.get(otherUserId));
    draftChatRef.current = otherUserId;
    drafts.load().then(() => {
      if (alive) setInputText((cur) => cur || drafts.get(otherUserId));
    });
    return () => {
      alive = false;
    };
  }, [otherUserId]);

  useEffect(() => {
    const t = route.params?.initialText;
    if (t) setInputText(String(t));
  }, [route.params?.initialText]);

  // Opened from someone's note (Chats, Us): the reply quotes it
  useEffect(() => {
    const note = route.params?.replyNote;
    if (note?.text) setReplyingTo(noteQuote(note));
  }, [route.params?.replyNote]);

  /* ---- block / report ---- */
  const blockPerson = { id: otherUserId, phone_number: otherUserPhone, name: contactName, avatar_url: chat?.avatar_url, avatar_color: chat?.avatarColor || chat?.avatar_color };
  const changeBlock = async (nextBlocked) => {
    const res = await setBlocked(blockPerson, nextBlocked);
    if (!res.ok) {
      appAlert(nextBlocked ? 'Couldn’t block' : 'Couldn’t unblock', res.error || 'Check your connection and try again.');
      return;
    }
    showToast(nextBlocked ? `${contactName} is blocked` : `${contactName} is unblocked`);
  };
  const confirmBlock = () =>
    appAlert(`Block ${contactName}?`, 'They won’t be able to call you or send you messages. They won’t be told.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report',
        onPress: () => {
          setProfileOpen(false);
          setTimeout(() => setReportOpen(true), 350);
        },
      },
      { text: 'Block', style: 'destructive', onPress: () => changeBlock(true) },
    ]);
  const confirmUnblock = () =>
    appAlert(`Unblock ${contactName}?`, 'You’ll be able to message and call each other again. Messages they sent while blocked won’t arrive.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unblock', onPress: () => changeBlock(false) },
    ]);
  // Calls: blocked contacts can't be called until they're unblocked
  const startCall = (video = false) => {
    if (blocked) {
      appAlert(`Unblock ${contactName} to call?`, undefined, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Unblock', onPress: () => changeBlock(false) },
      ]);
      return;
    }
    navigation.navigate('VoiceCall', video ? { contact: chat, isOutgoing: true, video: true } : { contact: chat, isOutgoing: true });
  };

  /* ---- mute ---- */
  const mute = useChatMute(otherUserId);
  const handleToggleMute = () =>
    toggleMute([otherUserId], mute.muted, (duration) =>
      showToast(duration === 'off' ? 'Notifications are on' : 'Notifications are muted')
    );

  /* ---- photos and videos ---- */
  // `mode`: 'new' (from the chat), or from inside the preview 'swap' (replaces the one on screen,
  // keeping its caption) and 'add' (more of them)
  const handleOpenPhotoPicker = async (fromCamera = false, mode = 'new') => {
    setAttachmentSheetVisible(false);
    if (fromCamera && !(await askForCamera())) return;
    // 1280 px at 0.7: sharp on any phone screen, and about 150-250 KB instead of ~500 KB, so a photo
    // still goes through on a weak mobile connection (the same size WhatsApp-style apps send).
    // The gallery offers videos too (up to 100 MB; base64 is only ever made for photos). iOS
    // videos become .mp4, which every phone plays.
    const options = {
      mediaType: fromCamera ? 'photo' : 'mixed',
      quality: 0.7,
      maxWidth: 1280,
      maxHeight: 1280,
      includeBase64: true,
      formatAsMp4: true,
      selectionLimit: mode === 'swap' ? 1 : MAX_PICKED - (mode === 'add' ? picked.length : 0),
    };
    const action = fromCamera ? launchCamera : launchImageLibrary;
    action(options, (res) => {
      if (res.didCancel || !res.assets || res.assets.length === 0) return;
      const tooLarge = res.assets.filter((x) => isVideoAsset(x) && x.fileSize > MAX_VIDEO_BYTES);
      // Some older phones ignore selectionLimit
      const assets = res.assets.filter((x) => !tooLarge.includes(x)).slice(0, options.selectionLimit);
      if (!assets.length) {
        appAlert(
          'Video too large',
          tooLarge.length === 1
            ? `Videos can be up to ${MAX_VIDEO_LABEL}. This one is ${formatBytes(tooLarge[0].fileSize)}.`
            : `Videos can be up to ${MAX_VIDEO_LABEL}.`,
          [{ text: 'OK' }]
        );
        return;
      }
      setPickNote(
        tooLarge.length
          ? `${tooLarge.length === 1 ? '1 video was' : `${tooLarge.length} videos were`} left out: videos can be up to ${MAX_VIDEO_LABEL}`
          : ''
      );
      const added = assets.map((asset) => ({ asset, caption: '' }));
      if (mode === 'swap') {
        setPicked((list) => list.map((p, i) => (i === pickedIndex ? { ...p, asset: assets[0] } : p)));
      } else if (mode === 'add') {
        setPicked((list) => [...list, ...added]);
        setPickedIndex(picked.length); // show the first of the new ones
      } else {
        setPicked(added);
        setPickedIndex(0);
        setViewOnce(false);
      }
      setImagePreviewModalVisible(true);
    });
  };

  /* ---- full-screen photo: save to the phone ---- */
  const [viewerSave, setViewerSave] = useState(null); // null | 'saving' | 'saved' | { error }
  useEffect(() => {
    if (!fullImageViewerUrl) setViewerSave(null);
  }, [fullImageViewerUrl]);
  useEffect(() => {
    if (viewerSave !== 'saved' && !viewerSave?.error) return undefined;
    const t = setTimeout(() => setViewerSave(null), 2200);
    return () => clearTimeout(t);
  }, [viewerSave]);
  const handleSaveViewerPhoto = async () => {
    if (!fullImageViewerUrl || viewerSave === 'saving') return;
    setViewerSave('saving');
    try {
      const result = await savePhoto(fullImageViewerUrl);
      setViewerSave(result === 'saved' ? 'saved' : null);
    } catch (err) {
      setViewerSave({ error: err?.message || 'Couldn’t save the photo' });
    }
  };

  // Takes the one at `index` out again (offered while there are several)
  const removePicked = (index) => {
    setPicked((list) => list.filter((_, i) => i !== index));
    setPickedIndex((i) => Math.min(i > index ? i - 1 : i, picked.length - 2));
  };

  const handleSendPicked = async () => {
    const items = picked.filter((p) => p.asset?.uri || p.asset?.base64);
    if (!items.length) return;
    // View once: 1:1 chats only (in a group the first person to open it would delete it for all)
    const once = viewOnce && !isGroup;
    setPicked([]);
    setPickedIndex(0);
    setPickNote('');
    setViewOnce(false);
    setImagePreviewModalVisible(false);
    // One after the other, so they arrive in the order they were chosen. Only the first one
    // answers the quoted message.
    for (let i = 0; i < items.length; i++) {
      await sendPickedItem(items[i].asset, items[i].caption.trim(), once, { standalone: i > 0 });
    }
  };

  const sendPickedItem = async (asset, captionText, once, sendOptions) => {
    const onceMeta = once ? { view_once: true } : {};
    if (isVideoAsset(asset)) {
      if (!asset.uri) return;
      const type = asset.type || 'video/mp4';
      const ext = (type.split('/')[1] || 'mp4').replace('quicktime', 'mov');
      const seconds = Math.round(Number(asset.duration) || 0);
      // Sent as the file itself (no base64): the outbox uploads it, then swaps in the server URL.
      // A view-once video's text never shows its caption (it's seen in the viewer only).
      await sendMessage(
        once ? '🎥 Video' : captionText || '🎥 Video',
        {
          type: 'video',
          media_url: asset.uri,
          caption: captionText,
          duration: seconds || null,
          size: asset.fileSize || null,
          width: asset.width || null,
          height: asset.height || null,
          ...onceMeta,
        },
        { kind: 'video', uri: asset.uri, name: asset.fileName || `video.${ext}`, type, size: asset.fileSize || null, viewOnce: once },
        sendOptions
      );
      return;
    }

    // Shown from the local file right away; the outbox uploads it and swaps in the server URL
    const localPreview = asset.uri || (asset.base64 ? `data:${asset.type || 'image/jpeg'};base64,${asset.base64}` : null);
    const ext = (asset.type || 'image/jpeg').split('/')[1] || 'jpg';
    await sendMessage(
      once ? '📷 Photo' : captionText || '📷 Photo',
      {
        type: 'image',
        media_url: localPreview,
        caption: captionText,
        ...(polaroid && !once ? { style: PHOTO_STYLE_POLAROID } : {}),
        ...onceMeta,
      },
      asset.base64 ? { kind: 'image', base64: asset.base64, ext, fileUri: asset.uri || null, viewOnce: once } : null,
      sendOptions
    );
  };

  /* ---- videos and view-once photos / videos ---- */
  const [videoToPlay, setVideoToPlay] = useState(null); // address of the video playing full screen
  const handleOpenVideo = (item) => {
    const url = resolveImageUrl(item?.metadata?.media_url || item?.metadata?.uri);
    if (!url) {
      showToast('The video is still being sent');
      return;
    }
    setVideoToPlay(url);
  };

  // The view-once photo / video open right now: { id, kind: 'image' | 'video', uri, caption }
  const [onceViewing, setOnceViewing] = useState(null);
  const handleOpenViewOnce = (item) => {
    const meta = item?.metadata || {};
    const what = meta.type === 'video' ? 'video' : 'photo';
    if (item.sender === 'me') {
      showToast(meta.opened ? `They opened your ${what}` : `Only ${contactName} can open this ${what}, one time`);
      return;
    }
    if (meta.opened) {
      showToast(`You already opened this ${what}`);
      return;
    }
    const uri = resolveImageUrl(meta.media_url || meta.uri);
    if (!uri || !/^https?:\/\//.test(uri)) {
      showToast(`This ${what} isn’t available any more`);
      return;
    }
    if (meta.type === 'video' && !videoPlayerAvailable()) {
      // Not used up: it stays unopened until it can really be watched
      appAlert('Update Flick to watch this', 'View-once videos play only inside the app. It stays unopened until then.', [
        { text: 'OK' },
      ]);
      return;
    }
    // Used up the moment it's open: "Opened" on this phone right away (and remembered until the
    // server has it); the viewer keeps its own copy of the address while it's open
    setMessages((prev) => {
      const updated = prev.map((m) =>
        String(m.id) === String(item.id) && m.metadata?.view_once
          ? { ...m, metadata: { ...m.metadata, opened: true, media_url: null, uri: null } }
          : m
      );
      localStorageService.saveMessagesLocal(otherUserId, updated);
      return updated;
    });
    rememberViewOnceOpened(item.id);
    setOnceViewing({ id: item.id, kind: meta.type === 'video' ? 'video' : 'image', uri, caption: meta.caption || '' });
  };
  const closeViewOnce = () => {
    const viewing = onceViewing;
    setOnceViewing(null);
    // Closed: the server deletes the file now and the sender sees "Opened"
    if (viewing) reportViewOnceOpened(viewing.id);
  };
  // Opens made offline (or just before the app closed) are reported when a chat opens
  useEffect(() => {
    retryPendingViewOnce();
  }, []);

  /* ---- documents ---- */
  const handlePickDocument = async () => {
    setAttachmentSheetVisible(false);
    let file;
    try {
      [file] = await pickDocument({ type: [documentTypes.allFiles], mode: 'import' });
    } catch (e) {
      if (isPickerError(e) && e.code === pickerErrors.OPERATION_CANCELED) return;
      appAlert('Couldn’t open that file', 'Try another file.', [{ text: 'OK' }]);
      return;
    }
    if (!file?.uri) return;
    if (file.size != null && file.size > MAX_DOCUMENT_BYTES) {
      appAlert('File too large', `Documents can be up to ${MAX_DOCUMENT_LABEL}. This one is ${formatBytes(file.size)}.`, [
        { text: 'OK' },
      ]);
      return;
    }
    const name = file.name || 'Document';
    // The app's own copy, so the upload still works if the app is closed before it finishes
    let localUri = file.uri;
    try {
      const [copy] = await keepLocalCopy({ files: [{ uri: file.uri, fileName: name }], destination: 'cachesDirectory' });
      if (copy?.status === 'success') localUri = copy.localUri;
    } catch (_) {}
    const type = file.type || 'application/octet-stream';
    await sendMessage(
      `📄 ${name}`,
      { type: 'document', file_name: name, size: file.size || null, mime_type: type, media_url: localUri },
      { kind: 'document', uri: localUri, name, type, size: file.size || null }
    );
  };

  // Opens a shared document in the phone's browser / viewer (PDFs open; other files download)
  const openDocument = (item) => {
    const url = resolveImageUrl(item?.metadata?.media_url);
    if (!url || !/^https?:\/\//.test(url)) {
      showToast('The document is still being sent');
      return;
    }
    Linking.openURL(url).catch(() => showToast('Couldn’t open the document'));
  };

  /* ---- forwarding ---- */
  const handleForwardMessage = () => {
    const msg = selectedMsgForAction;
    setActionSheetVisible(false);
    if (!canForward(msg)) {
      showToast('This message can’t be forwarded');
      return;
    }
    navigation.navigate('Forward', { message: forwardPayload(msg), fromChatId: otherUserId });
  };

  /* ---- voice notes (chat/useVoiceNotes.js) ---- */
  const {
    isRecordingAudio,
    recordingSeconds,
    recordPulseAnim,
    playingAudioId,
    audioPlaybackProgress,
    voiceSpeed,
    handleNextVoiceSpeed,
    handleStartAudioRecord,
    handleCancelAudioRecord,
    handleSendAudioRecord,
    handleTogglePlayAudio,
  } = useVoiceNotes(sendMessage);

  /* ---- signature features ---- */
  const handleSendFlashCapsule = () => {
    if (!flashInput.trim()) return;
    sendMessage(flashInput.trim(), {
      is_flash: true,
      flash_type: flashType,
      burned: false,
      revealed: false,
      countdown: 5,
    });
    setFlashInput('');
    setFlashModalVisible(false);
  };

  const handleSendSplitBill = () => {
    const amt = parseFloat(splitAmount);
    if (!splitTitle.trim() || isNaN(amt) || amt <= 0) {
      appAlert('Check the bill', 'Enter what it was for and a valid amount.');
      return;
    }
    sendMessage(`🧾 Split Bill: ${splitTitle.trim()}`, {
      is_split: true,
      title: splitTitle.trim(),
      total_amount: amt,
      per_person: (amt / 2).toFixed(2),
      paid_by_me: true,
      settled: false,
    });
    setSplitTitle('');
    setSplitAmount('');
    setSplitModalVisible(false);
  };

  const patchMetadata = (msgId, test, patch, extra = {}) => {
    setMessages((prev) => {
      const updated = prev.map((m) => (m.id === msgId && test(m) ? { ...m, ...extra, metadata: { ...m.metadata, ...patch(m) } } : m));
      localStorageService.saveMessagesLocal(otherUserId, updated);
      return updated;
    });
  };

  const handleToggleSplitPaid = (msgId) =>
    patchMetadata(msgId, (m) => m.metadata?.is_split, (m) => ({ settled: !m.metadata.settled }));

  const handleRevealFlash = (item) => {
    patchMetadata(item.id, (m) => m.metadata?.is_flash, () => ({ revealed: true }));
    if (item.metadata.flash_type === 'peek') {
      setTimeout(
        () =>
          patchMetadata(item.id, (m) => m.metadata?.is_flash, () => ({ burned: true }), {
            text: '🔥 Message burned to ashes',
          }),
        5000
      );
    }
  };

  const handleAddVaultTask = () => {
    if (!newTaskInput.trim()) return;
    setVaultTasks((prev) => [...prev, { id: `t_${Date.now()}`, title: newTaskInput.trim(), done: false }]);
    setNewTaskInput('');
  };

  const handleToggleVaultTask = (taskId) =>
    setVaultTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, done: !t.done } : t)));

  /* ---- scrolling, jumping, search ---- */
  // Scrolls to a message (a search match's id, or the quote of a reply) and flashes it. A quoted
  // message older than what's loaded is fetched page by page, like scrolling up to it.
  const jumpToMessage = async (ref, maxPages = MAX_JUMP_PAGES) => {
    if (isNoteQuote(ref)) return;
    let idx = findQuotedMessage(messagesRef.current, ref);
    let more = hasMore;
    if (idx < 0 && hasMore) {
      showToast('Finding the message…');
      for (let page = 0; page < maxPages && idx < 0; page++) {
        const result = await loadOlderMessages();
        more = result ? result.more : more;
        await new Promise((resolve) => setTimeout(resolve, 60)); // let the page reach the screen
        idx = findQuotedMessage(messagesRef.current, ref);
        if (!result?.more) break;
      }
    }
    if (idx < 0) {
      showToast(more ? 'Couldn’t reach that message. Try again' : 'That message isn’t available anymore');
      return;
    }
    const id = String(messagesRef.current[idx].id);
    stickRef.current = false;
    flatListRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.4 });
    setHighlightId(id);
    setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1600);
  };

  // Opened from "Starred messages": go to that message once the chat's latest page is in (or, when
  // offline, with what's saved on the phone)
  const jumpTo = route.params?.jumpTo;
  useEffect(() => {
    if (!jumpTo?.id) return undefined;
    let tries = 0;
    let timer = null;
    const go = () => {
      tries += 1;
      if (!historyLoadedRef.current && tries < 20) {
        timer = setTimeout(go, 200);
        return;
      }
      stickRef.current = false; // the chat must not settle on the newest message now
      // A moment for the page to reach the screen
      timer = setTimeout(() => rowHandlersRef.current.onOpenFar?.(jumpTo.id), 350);
    };
    go();
    return () => clearTimeout(timer);
  }, [jumpTo]);

  const matches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!searchOpen || !q) return [];
    return messages.filter((m) => stripMd(m.text).toLowerCase().includes(q)).map((m) => String(m.id));
  }, [messages, searchQuery, searchOpen]);

  const goToMatch = (idx) => {
    if (matches.length === 0) return;
    const next = (idx + matches.length) % matches.length;
    setMatchIndex(next);
    jumpToMessage(matches[next]);
  };

  // jump to the newest match when the query changes
  useEffect(() => {
    if (matches.length > 0) {
      const last = matches.length - 1;
      setMatchIndex(last);
      jumpToMessage(matches[last]);
    }
  }, [searchQuery]);

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQuery('');
    setMatchIndex(0);
  };

  const handleScroll = (e) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    const near = distanceFromBottom < 140;
    setShowScrollDown(!near);
    if (near) setUnreadBelow(0);
    // Scrolls caused by opening the chat, new content or images loading are ignored here:
    // only the user's own drag decides whether we stay pinned to the newest message
    if (!userDraggingRef.current) {
      if (near) stickRef.current = true;
      return;
    }
    stickRef.current = near;
    // Fetch the previous page about a screen before reaching the top, so scrolling up doesn't stall
    if (contentOffset.y <= layoutMeasurement.height && hasMore && !loadingOlder) loadOlderMessages();
  };

  /* ------------------------------ render ------------------------------ */

  const activeHighlight = searchOpen && matches.length > 0 ? matches[matchIndex] : highlightId;

  const groupMembersLine = groupInfo?.members?.length
    ? groupInfo.members
        .map((m) => (isSameUser(m.id, currentUserId) ? 'You' : (m.name || m.phone_number || '').split(' ')[0]))
        .join(', ')
    : chat?.member_count
      ? `${chat.member_count} members`
      : 'Tap for group info';

  const statusSubtitle = !online
    ? 'Connecting…'
    : isGroup
    ? !isGroupMember
      ? 'You’re no longer a member'
      : groupTypers.length
        ? typingLabel(groupTypers)
        : groupMembersLine
    : isOtherUserTyping
      ? 'typing…'
      : isOtherUserOnline
        ? 'online'
        : // Last seen works both ways: if I hide mine, I can't see anyone else's
          prefs.lastSeen === 'nobody'
          ? ''
          : formatLastSeen(otherUserLastSeen);

  // 1:1 chats with love-letter style: "✉ writing you a letter…" instead of "typing…"
  const writingLetter = !isGroup && isOtherUserTyping && prefs.letterTicks !== false;

  const avatarColor = groupInfo?.avatar_color || chat?.avatarColor || chat?.avatar_color || theme.brand;
  const headerName = isGroup ? groupInfo?.name || contactName : contactName;
  const openGroupInfo = () =>
    isGroup && navigation.navigate('GroupInfo', { groupId: otherUserId, chat: { ...chat, ...(groupInfo || {}) } });

  // "Enter key sends": the keyboard return key submits instead of adding a newline
  const handleSubmitFromKeyboard = () => {
    if (inputText.trim()) sendMessage();
  };

  const attachItems = [
    { key: 'gallery', label: 'Gallery', icon: 'image', onPress: () => handleOpenPhotoPicker(false) },
    { key: 'stickers', label: 'Stickers', icon: 'smile', onPress: () => { setAttachmentSheetVisible(false); setTimeout(() => setStickerTrayVisible(true), 300); } },
    { key: 'document', label: 'Document', icon: 'file', onPress: handlePickDocument },
    { key: 'flash', label: 'Flash drop', icon: 'zap', onPress: () => { setAttachmentSheetVisible(false); setFlashModalVisible(true); } },
    { key: 'split', label: 'Split bill', icon: 'file-text', onPress: () => { setAttachmentSheetVisible(false); setSplitModalVisible(true); } },
    { key: 'vault', label: 'Chat vault', icon: 'lock', onPress: () => { setAttachmentSheetVisible(false); setVaultVisible(true); } },
    { key: 'vibe', label: 'Chat vibe', icon: 'moon', onPress: () => { setAttachmentSheetVisible(false); setVibeModalVisible(true); } },
    canShareVibe && { key: 'love', label: 'Love signals', icon: 'heart', onPress: () => { setAttachmentSheetVisible(false); setTimeout(() => setLoveSheetVisible(true), 300); } },
  ].filter(Boolean);

  const footer =
    isGroup && groupTypers.length ? (
      // Everyone typing at once: their avatars side by side, then the dots
      <View style={styles.groupTypingRow}>
        <View style={styles.groupTypingAvatars}>
          <TypingAvatars typers={groupTypers} size={26} ring={chatVibe.bg} />
        </View>
        <View style={styles.typingBubble}>
          <TypingDots />
          <Text style={styles.groupTypingText} numberOfLines={1}>
            {typingLabel(groupTypers)}
          </Text>
        </View>
      </View>
    ) : isOtherUserTyping ? (
      <View style={styles.typingRow}>
        <View style={styles.typingBubble}>
          <TypingDots />
        </View>
      </View>
    ) : null;

  // Row callbacks with a fixed identity that always run the latest handler, so memoized rows
  // don't re-render just because this screen re-rendered
  const rowHandlersRef = useRef({});
  rowHandlersRef.current = {
    onLongPress: handleOpenMessageActions,
    onReply: handleStartReply,
    onFailedPress: handleFailedPress,
    onPlayAudio: handleTogglePlayAudio,
    onNextVoiceSpeed: handleNextVoiceSpeed,
    onRevealFlash: handleRevealFlash,
    onToggleSplit: handleToggleSplitPaid,
    onJumpToReply: (ref) => jumpToMessage(ref),
    // A starred or pinned message can be far back
    onOpenFar: (id) => jumpToMessage(id, MAX_FAR_JUMP_PAGES),
    onOpenDocument: openDocument,
    onOpenVideo: handleOpenVideo,
    onOpenViewOnce: handleOpenViewOnce,
    onReact: handleReact,
    onShowReactions: handleShowReactions,
    onSendLove: sendLoveSignal,
  };
  const rowHandlers = useMemo(() => {
    const call = (name) => (...args) => rowHandlersRef.current[name]?.(...args);
    return {
      onLongPress: call('onLongPress'),
      onReply: call('onReply'),
      onFailedPress: call('onFailedPress'),
      onPlayAudio: call('onPlayAudio'),
      onNextVoiceSpeed: call('onNextVoiceSpeed'),
      onRevealFlash: call('onRevealFlash'),
      onToggleSplit: call('onToggleSplit'),
      onJumpToReply: call('onJumpToReply'),
      onOpenDocument: call('onOpenDocument'),
      onOpenVideo: call('onOpenVideo'),
      onOpenViewOnce: call('onOpenViewOnce'),
      onReact: call('onReact'),
      onShowReactions: call('onShowReactions'),
      onSendLove: call('onSendLove'),
    };
  }, []);

  const renderMessage = useCallback(
    ({ item, index }) => {
      const key = messageKey(item);
      const now = Date.now();
      let firstSeen = firstSeenRef.current.get(key);
      if (firstSeen === undefined) {
        // Only bubbles that appear at the bottom once the chat is open count as new
        firstSeen = bubblesLiveRef.current && index >= messages.length - 3 ? now : 0;
        firstSeenRef.current.set(key, firstSeen);
      }
      const animateIn = firstSeen > 0 && now - firstSeen < 450;
      return (
      <MemoMessageRow
        animateIn={animateIn}
        item={item}
        prev={messages[index - 1]}
        next={messages[index + 1]}
        unreadCount={unreadDivider && unreadDivider.id === String(item.id) ? unreadDivider.count : 0}
        vibe={chatVibe}
        mediaHidden={!prefs.autoDownload && item.sender !== 'me' && !revealedImageIds.has(String(item.id))}
        onRevealImage={handleRevealImage}
        highlighted={activeHighlight === String(item.id)}
        starred={starredIds.has(String(item.id))}
        playing={playingAudioId === item.id}
        voiceSpeed={playingAudioId === item.id ? voiceSpeed : 0}
        progress={audioPlaybackProgress[item.id] || 0}
        onOpenImage={setFullImageViewerUrl}
        navigation={navigation}
        isGroup={isGroup}
        myId={currentUserId}
        {...rowHandlers}
      />
      );
    },
    [
      messages,
      unreadDivider,
      chatVibe,
      prefs.autoDownload,
      revealedImageIds,
      handleRevealImage,
      activeHighlight,
      starredIds,
      playingAudioId,
      voiceSpeed,
      audioPlaybackProgress,
      navigation,
      isGroup,
      currentUserId,
      rowHandlers,
    ]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
      <StatusBar backgroundColor={theme.header} barStyle={theme.statusBar} />

      {/* ------------ header ------------ */}
      {searchOpen ? (
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={closeSearch} accessibilityRole="button" accessibilityLabel="Close search">
            <CustomIcon name="arrow-left" size={22} color={theme.headerText} />
          </TouchableOpacity>
          <View style={styles.searchBox}>
            <TextInput
              style={styles.searchInput}
              placeholder="Search in chat"
              placeholderTextColor={theme.muted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus
            />
            {!!searchQuery.trim() && (
              <Text style={styles.searchCount}>{matches.length === 0 ? '0' : `${matchIndex + 1}/${matches.length}`}</Text>
            )}
          </View>
          <TouchableOpacity style={styles.headerIconBtn} onPress={() => goToMatch(matchIndex - 1)} accessibilityRole="button" accessibilityLabel="Previous match">
            <CustomIcon name="chevron-up" size={20} color={theme.headerText} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerIconBtn} onPress={() => goToMatch(matchIndex + 1)} accessibilityRole="button" accessibilityLabel="Next match">
            <CustomIcon name="chevron-down" size={20} color={theme.headerText} />
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back">
            <CustomIcon name="arrow-left" size={22} color={theme.headerText} />
          </TouchableOpacity>

          {/* Name and photo: group info for groups, the contact's profile for 1:1 chats */}
          <TouchableOpacity
            style={styles.headerTapArea}
            activeOpacity={0.7}
            onPress={isGroup ? openGroupInfo : () => setProfileOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={isGroup ? 'Group info' : 'Contact info'}
          >
          <Avatar
            name={headerName}
            initials={isGroup ? groupInfo?.avatar || chat?.avatar || 'G' : chat?.avatar || undefined}
            color={avatarColor}
            url={chat?.avatar_url || chat?.avatarUrl}
            size={40}
            style={styles.avatar}
          />

          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerName} numberOfLines={1}>
              {headerName}
            </Text>
            {writingLetter ? (
              <WritingLetter color={theme.accentRose} bg={theme.header} textStyle={[styles.headerStatus, styles.headerStatusLetter]} />
            ) : !!statusSubtitle && (
              // Too long for the space next to the buttons ("last seen yesterday at 11:45 PM"):
              // it glides once to show the rest, like WhatsApp, instead of staying cut off
              <MarqueeText
                text={statusSubtitle}
                style={[
                  styles.headerStatus,
                  (isGroup ? groupTypers.length > 0 : isOtherUserTyping || isOtherUserOnline) && styles.headerStatusOn,
                ]}
              />
            )}
          </View>
          </TouchableOpacity>

          <View style={styles.rowCenter}>
            {isGroup ? (
              <>
                <TouchableOpacity
                  style={styles.headerIconBtn}
                  onPress={() => setSearchOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Search in chat"
                >
                  <CustomIcon name="search" size={20} color={theme.headerText} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.headerIconBtn} onPress={openGroupInfo} accessibilityRole="button" accessibilityLabel="Group info">
                  <CustomIcon name="users" size={20} color={theme.headerText} />
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  style={styles.headerIconBtn}
                  onPress={() => sendLoveSignal('thinking')}
                  onLongPress={() => setLoveSheetVisible(true)}
                  delayLongPress={300}
                  accessibilityLabel={`Send thinking of you to ${contactName}`}
                  accessibilityHint="Press and hold for a hug, a kiss, good morning or good night"
                >
                  <CustomIcon name="heart" size={20} color={theme.accentRose} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.headerIconBtn}
                  onPress={() => startCall(true)}
                  accessibilityLabel="Video call"
                >
                  <CustomIcon name="video" size={20} color={theme.success} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.headerIconBtn}
                  onPress={() => startCall(false)}
                  accessibilityLabel="Voice call"
                >
                  <CustomIcon name="phone" size={20} color={theme.success} />
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      )}

      {/* ------------ chat body ------------ */}
      <KeyboardAvoider
        style={[styles.keyboardContainer, { backgroundColor: chatVibe.bg }]}
        // the bar's safe-area padding may go behind the keyboard: it then sits right on top of it
        bottomInset={composerInset - SPACE.sm}
      >
        <ChatWallpaper bg={chatVibe.bg} ink={wallpaperInk} dark={chatVibe.dark} pattern={chatVibe.pattern} />
        <PinnedBar
          pinned={pinned}
          onOpen={() => jumpToMessage(pinned.id, MAX_FAR_JUMP_PAGES)}
          onUnpin={isGroup && !isGroupMember ? null : confirmUnpin}
        />
        <View style={styles.chatArea}>
          {/* FlashList in chat mode: opens at the newest message (no jump from the top), keeps the
              reading position when older messages load above, and follows new messages while
              you're at the bottom */}
          <FlashList
            ref={flatListRef}
            data={messages}
            // Stable keys: a message without an id yet still keeps its key while older pages load above it
            keyExtractor={(item, index) =>
              messageKey(item) || `tmp_${item.ts || ''}_${item.sender || ''}_${String(item.text || '').slice(0, 24)}` || String(index)
            }
            renderItem={renderMessage}
            extraData={renderMessage}
            maintainVisibleContentPosition={{
              startRenderingFromBottom: true,
              autoscrollToBottomThreshold: 0.2,
              animateAutoScrollToBottom: true,
            }}
            style={styles.fill}
            contentContainerStyle={styles.listPadding}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            onScrollBeginDrag={() => {
              userDraggingRef.current = true;
            }}
            onMomentumScrollEnd={() => {
              userDraggingRef.current = false;
            }}
            onScrollEndDrag={(e) => {
              // no fling: the drag is over now
              if (!e.nativeEvent.velocity || Math.abs(e.nativeEvent.velocity.y || 0) < 0.05) {
                userDraggingRef.current = false;
              }
            }}
            ListHeaderComponent={
              <View style={styles.noticeWrap}>
                <View style={styles.noticeCard}>
                  <CustomIcon name="lock" size={12} color={accent.noticeText} style={styles.noticeIcon} />
                  <Text style={styles.noticeText}>
                    {isGroup
                      ? 'Only members of this group can read its messages.'
                      : 'Messages and calls are sent over an encrypted connection.'}
                  </Text>
                </View>
              </View>
            }
            ListFooterComponent={footer}
            ListEmptyComponent={
              <EmptyState
                emoji="👋"
                title="No messages yet"
                text={isGroup ? 'Say hi to the group to get things going.' : `Say hi to ${contactName} to start the conversation.`}
                actionLabel="Say hi 👋"
                onAction={() => handleInputChange('Hi 👋')}
                colors={{ title: ink.text, text: ink.muted }}
                compact
              />
            }
            onContentSizeChange={() => {
              if (!stickRef.current) return;
              // Opening the chat: settle on the newest message at once; afterwards follow smoothly
              if (!bubblesLiveRef.current) flatListRef.current?.scrollToEnd({ animated: false });
              else followNewest();
            }}
            onLayout={(e) => {
              // The list got shorter (keyboard opening, a reply preview): stay at the newest message
              const h = e.nativeEvent.layout.height;
              if (h < listHeightRef.current && stickRef.current) flatListRef.current?.scrollToEnd({ animated: false });
              listHeightRef.current = h;
            }}
            onScroll={handleScroll}
            scrollEventThrottle={100}
          />

          {/* Floats over the list, so loading an older page never pushes the messages around */}
          {loadingOlder && (
            <FadeIn offset={-6} duration={160} style={styles.loadingHeader}>
              <ActivityIndicator size="small" color={theme.brand} />
              <Text style={styles.loadingHeaderText}>Loading older messages…</Text>
            </FadeIn>
          )}

          <ScrollDownButton visible={showScrollDown} unread={unreadBelow} onPress={() => scrollToBottom(true)} />
        </View>

        {/* replying preview */}
        <ReplyBar replyingTo={replyingTo} onCancel={() => setReplyingTo(null)} styles={styles} theme={theme} />

        {/* input bar or recording bar */}
        <Composer
          styles={styles}
          theme={theme}
          prefs={prefs}
          bottomInset={!KEYBOARD_MEASURED && keyboardOpen ? SPACE.sm : composerInset}
          canWrite={!(isGroup && !isGroupMember)}
          blocked={blocked ? { name: contactName, onUnblock: confirmUnblock } : null}
          inputText={inputText}
          onChangeText={handleInputChange}
          onSubmitFromKeyboard={handleSubmitFromKeyboard}
          onFocus={() => scrollToBottom(true)}
          onSend={() => sendMessage()}
          onOpenAttachments={() => setAttachmentSheetVisible(true)}
          onOpenCamera={() => handleOpenPhotoPicker(true)}
          onOpenStickers={openStickers}
          recording={{
            active: isRecordingAudio,
            seconds: recordingSeconds,
            pulse: recordPulseAnim,
            onStart: handleStartAudioRecord,
            onCancel: handleCancelAudioRecord,
            onSend: handleSendAudioRecord,
          }}
        />

        {/* toast */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.toast,
            {
              opacity: toastAnim,
              transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
            },
          ]}
        >
          <Text style={styles.toastText}>{toast}</Text>
        </Animated.View>
      </KeyboardAvoider>

      {/* ============ message actions ============ */}
      <Sheet visible={actionSheetVisible} onClose={() => setActionSheetVisible(false)}>
        {/* Scrolls on small phones and with large text, so the last action never ends up off screen */}
        <ScrollView
          style={styles.actionScroll}
          contentContainerStyle={styles.actionScrollContent}
          alwaysBounceVertical={false}
          keyboardShouldPersistTaps="always"
        >
          {/* The message, then React, then the actions (label left, icon right) */}
          {stickerOf(selectedMsgForAction?.metadata) ? (
            <View style={[styles.actionPreview, { alignItems: 'center' }]}>
              <StickerArt sticker={selectedMsgForAction.metadata} size={96} placeholderColor={theme.placeholder} />
            </View>
          ) : !!selectedMsgForAction?.text && (
            <View style={styles.actionPreview}>
              <Text style={styles.actionPreviewText} numberOfLines={3}>
                {stripMd(selectedMsgForAction.text)}
              </Text>
            </View>
          )}
          {canReactTo(selectedMsgForAction) && (
            <>
              <Text style={styles.actionSectionTitle}>React</Text>
              <View style={styles.reactionBar}>
                {QUICK_REACTIONS.map((e) => {
                  const on = selectedMsgForAction?.reactions?.some((r) => r.emoji === e && isSameUser(r.user_id, currentUserId));
                  return (
                    <TouchableOpacity
                      key={e}
                      style={[styles.reactionBarBtn, on && styles.reactionBarBtnOn]}
                      onPress={() => handleReact(selectedMsgForAction, e)}
                      accessibilityLabel={`React ${e}`}
                    >
                      <Text style={styles.reactionBarEmoji}>{e}</Text>
                    </TouchableOpacity>
                  );
                })}
                <TouchableOpacity
                  style={[styles.reactionBarBtn, styles.reactionMoreBtn]}
                  onPress={() => setMoreReactionsOpen((v) => !v)}
                  accessibilityLabel="More reactions"
                >
                  <CustomIcon name={moreReactionsOpen ? 'chevron-up' : 'plus'} size={20} color={theme.textSecondary} />
                </TouchableOpacity>
              </View>
              {moreReactionsOpen && (
                // Right here in the sheet, scrolling: about four rows show, the half row hints at more
                <ScrollView style={styles.reactionGridScroll} contentContainerStyle={styles.reactionGrid} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                  {MORE_REACTIONS.map((e) => {
                    const on = selectedMsgForAction?.reactions?.some((r) => r.emoji === e && isSameUser(r.user_id, currentUserId));
                    return (
                      <TouchableOpacity
                        key={e}
                        style={[styles.reactionBarBtn, on && styles.reactionBarBtnOn]}
                        onPress={() => handleReact(selectedMsgForAction, e)}
                        accessibilityLabel={`React ${e}`}
                      >
                        <Text style={styles.reactionBarEmoji}>{e}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </>
          )}
          <ActionRow
            first
            icon="corner-up-left"
            label="Reply"
            onPress={() => {
              setActionSheetVisible(false);
              if (selectedMsgForAction) handleStartReply(selectedMsgForAction);
            }}
          />
          {!!copyableText(selectedMsgForAction) && (
            <ActionRow icon="copy" label="Copy" onPress={handleCopyMessage} />
          )}
          {canSaveSelectedSticker && (
            <ActionRow icon="smile" label="Add to my stickers" onPress={handleSaveSticker} />
          )}
          {canStarOrPin(selectedMsgForAction) && (
            <ActionRow
              icon={selectedStarred ? 'star-filled' : 'star'}
              label={selectedStarred ? 'Remove star' : 'Star'}
              onPress={handleToggleStar}
            />
          )}
          {canStarOrPin(selectedMsgForAction) && !(isGroup && !isGroupMember) && (
            <ActionRow icon="pin" label={selectedPinned ? 'Unpin' : 'Pin for everyone'} onPress={handleTogglePin} />
          )}
          {canForward(selectedMsgForAction) && (
            <ActionRow icon="corner-up-right" label="Forward" onPress={handleForwardMessage} />
          )}
          {isPlainTextMessage(selectedMsgForAction) && (
            <ActionRow icon="share-2" label="Share text" onPress={handleShareMessage} />
          )}
          {selectedMsgForAction?.sender === 'me' && isPlainTextMessage(selectedMsgForAction) && (
            <ActionRow icon="edit-2" label="Edit message" onPress={handleTriggerEdit} />
          )}
          <ActionRow icon="trash-2" label="Delete for me" color={theme.danger} onPress={() => handleDeleteMessageAction(false)} />
          {selectedMsgForAction?.sender === 'me' && (
            <ActionRow icon="trash" label="Delete for everyone" color={theme.danger} onPress={() => handleDeleteMessageAction(true)} />
          )}
        </ScrollView>
      </Sheet>

      {/* ============ contact profile ============ */}
      {!isGroup && (
        <ContactProfileSheet
          visible={profileOpen}
          chat={chat}
          name={contactName}
          avatarColor={avatarColor}
          messages={messages}
          onClose={() => setProfileOpen(false)}
          onAudio={() => {
            setProfileOpen(false);
            startCall(false);
          }}
          onVideo={() => {
            setProfileOpen(false);
            startCall(true);
          }}
          muted={mute.muted}
          muteLabel={mute.label}
          onToggleMute={handleToggleMute}
          blocked={blocked}
          onToggleBlock={blocked ? confirmUnblock : confirmBlock}
          onReport={() => {
            setProfileOpen(false);
            setTimeout(() => setReportOpen(true), 350);
          }}
          onSearch={() => {
            setProfileOpen(false);
            setSearchOpen(true);
          }}
          // One modal at a time: let the sheet slide away before the next one opens
          onOpenImage={(uri) => {
            setProfileOpen(false);
            setTimeout(() => setFullImageViewerUrl(uri), 350);
          }}
          onWallpaper={() => {
            setProfileOpen(false);
            setTimeout(() => setVibeModalVisible(true), 350);
          }}
          onViewStories={(group) => {
            setProfileOpen(false);
            navigation.navigate('Updates', { storyRequest: { kind: 'open', group, at: Date.now() } });
          }}
        />
      )}
      {!isGroup && (
        <ReportSheet
          visible={reportOpen}
          person={blockPerson}
          onClose={() => setReportOpen(false)}
          onDone={({ blocked: nowBlocked }) =>
            showToast(nowBlocked ? `Reported and blocked ${contactName}` : `Thanks, ${contactName} was reported`)
          }
        />
      )}

      {/* ============ edit message ============ */}
      <Sheet visible={editModalVisible} onClose={() => setEditModalVisible(false)} avoidKeyboard>
        <Text style={styles.sheetTitle}>Edit message</Text>
        <TextInput
          style={[styles.modalInput, { marginTop: 14 }]}
          value={editInputText}
          onChangeText={setEditInputText}
          multiline
          autoFocus
        />
        <View style={styles.rowCenter}>
          <TouchableOpacity style={styles.cancelBtn} onPress={() => setEditModalVisible(false)}>
            <Text style={styles.cancelBtnText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.primaryBtn, { flex: 1, backgroundColor: theme.success }]} onPress={handleSaveEditedMessage}>
            <Text style={[styles.primaryBtnText, styles.primaryBtnTextOnColor]}>Save changes</Text>
          </TouchableOpacity>
        </View>
      </Sheet>

      {/* ============ attachments ============ */}
      <Sheet visible={attachmentSheetVisible} onClose={() => setAttachmentSheetVisible(false)}>
        <Text style={styles.sheetTitle}>Share</Text>
        <Text style={styles.sheetSubtitle}>Photos, videos, documents, love signals and more</Text>
        <View style={styles.attachGrid}>
          {attachItems.map((a) => (
            <PressScale key={a.key} style={styles.attachOption} scaleTo={0.9} onPress={a.onPress} accessibilityRole="button" accessibilityLabel={a.label}>
              <View style={[styles.attachCircle, { backgroundColor: theme.attachments[a.key].bg }]}>
                <CustomIcon name={a.icon} size={22} color={theme.attachments[a.key].ink} />
              </View>
              <Text style={styles.attachLabel}>{a.label}</Text>
            </PressScale>
          ))}
        </View>
      </Sheet>

      {/* ============ flash capsule ============ */}
      <Sheet visible={flashModalVisible} onClose={() => setFlashModalVisible(false)} avoidKeyboard>
        <View style={styles.rowCenter}>
          <CustomIcon name="zap" size={22} color={theme.brand} style={{ marginRight: 8 }} />
          <Text style={styles.sheetTitle}>Send a flash capsule</Text>
        </View>
        <View style={styles.flashTypeRow}>
          {[
            { key: 'peek', label: 'Peek (5s)', icon: 'zap' },
            { key: 'secret', label: 'Secret tap', icon: 'lock' },
          ].map((t) => (
            <TouchableOpacity
              key={t.key}
              style={[styles.flashTypeBtn, flashType === t.key && styles.flashTypeBtnActive]}
              onPress={() => setFlashType(t.key)}
            >
              <CustomIcon name={t.icon} size={16} color={flashType === t.key ? accent.amber : theme.muted} style={{ marginRight: 6 }} />
              <Text style={[styles.flashTypeText, flashType === t.key && styles.activeAccentText]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <TextInput
          style={styles.modalInput}
          placeholder="Type your secret message…"
          placeholderTextColor={theme.placeholder}
          multiline
          value={flashInput}
          onChangeText={setFlashInput}
        />
        <TouchableOpacity style={styles.primaryBtn} onPress={handleSendFlashCapsule}>
          <Text style={styles.primaryBtnText}>Send flash drop</Text>
        </TouchableOpacity>
      </Sheet>

      {/* ============ split bill ============ */}
      <Sheet visible={splitModalVisible} onClose={() => setSplitModalVisible(false)} avoidKeyboard>
        <View style={styles.rowCenter}>
          <CustomIcon name="file-text" size={22} color={theme.success} style={{ marginRight: 8 }} />
          <Text style={styles.sheetTitle}>Split an expense</Text>
        </View>
        <TextInput
          style={[styles.modalSingleInput, { marginTop: 14 }]}
          placeholder="What was it for? (Dinner, movie…)"
          placeholderTextColor={theme.placeholder}
          value={splitTitle}
          onChangeText={setSplitTitle}
        />
        <TextInput
          style={styles.modalSingleInput}
          placeholder="Total amount (₹)"
          placeholderTextColor={theme.placeholder}
          keyboardType="numeric"
          value={splitAmount}
          onChangeText={setSplitAmount}
        />
        <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: theme.success }]} onPress={handleSendSplitBill}>
          <Text style={[styles.primaryBtnText, styles.primaryBtnTextOnColor]}>Send split card</Text>
        </TouchableOpacity>
      </Sheet>

      {/* ============ chat vibe ============ */}
      <Sheet visible={vibeModalVisible} onClose={() => setVibeModalVisible(false)}>
        <Text style={styles.sheetTitle}>Choose a chat theme</Text>
        <Text style={styles.sheetSubtitle}>Changes the wallpaper of this conversation</Text>
        {canShareVibe && (
          <TouchableOpacity
            style={styles.vibeShareRow}
            activeOpacity={0.7}
            onPress={() => setShareVibe((v) => !v)}
            accessibilityRole="switch"
            accessibilityState={{ checked: shareVibe }}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.vibeTitle}>Set it for both of you</Text>
              <Text style={styles.vibeShareHint}>
                {shareVibe ? `${contactName} gets the same theme` : 'Only you see the new theme'}
              </Text>
            </View>
            <Switch
              value={shareVibe}
              onValueChange={setShareVibe}
              trackColor={{ true: theme.brand, false: theme.track }}
              thumbColor="#FFFFFF"
            />
          </TouchableOpacity>
        )}
        <ScrollView style={styles.vibeList} showsVerticalScrollIndicator={false}>
        {AMBIENT_VIBES.map((vibe, i) => {
          const active = currentVibe.id === vibe.id;
          const prevVibe = AMBIENT_VIBES[i - 1];
          // "Couple themes 💕" above the first couple theme, "More themes" after the last one
          const heading = vibe.couple && !prevVibe?.couple
            ? 'Couple themes 💕'
            : !vibe.couple && prevVibe?.couple
              ? 'More themes'
              : null;
          return (
            <React.Fragment key={vibe.id}>
              {heading && <Text style={styles.vibeHeading}>{heading}</Text>}
              <TouchableOpacity
                style={[styles.vibeCard, active && styles.vibeCardActive]}
                onPress={() => chooseVibe(vibe)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <View style={[styles.vibeSwatch, { backgroundColor: vibe.id === 'default' ? theme.chatBg : vibe.bg }]}>
                  <CustomIcon name={vibe.icon} size={16} color={vibe.color} />
                </View>
                <Text style={[styles.vibeLabel, active && styles.activeAccentText]}>{vibe.label}</Text>
                {active && <CustomIcon name="check" size={18} color={theme.brandStrong} />}
              </TouchableOpacity>
            </React.Fragment>
          );
        })}
        </ScrollView>
      </Sheet>

      {/* ============ stickers ============ */}
      <StickerTray visible={stickerTrayVisible} onClose={() => setStickerTrayVisible(false)} onSend={sendSticker} />

      {/* ============ love signals ============ */}
      <Sheet visible={loveSheetVisible} onClose={() => setLoveSheetVisible(false)}>
        <Text style={styles.sheetTitle}>Send some love 💕</Text>
        <Text style={styles.sheetSubtitle}>{`${contactName} sees it with a little animation`}</Text>
        {LOVE_SIGNAL_ORDER.map((id) => {
          const signal = LOVE_SIGNALS[id];
          return (
            <TouchableOpacity
              key={id}
              style={styles.loveOption}
              onPress={() => sendLoveSignal(id)}
              accessibilityRole="button"
              accessibilityLabel={signal.menu}
            >
              <Text style={styles.loveOptionEmoji}>{id === 'thinking' ? '💭' : signal.emoji}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.vibeTitle}>{signal.menu}</Text>
                {/* exactly what they will get, e.g. "☀️ Good morning, Kutty" or "☀️ Good morning" */}
                <Text style={styles.vibeShareHint}>{loveSignalText(id, isMyPerson ? loveNameFor(myCouple) : null)}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </Sheet>

      {/* ============ photo preview ============ */}
      <Modal visible={imagePreviewModalVisible} animationType="slide" onRequestClose={() => setImagePreviewModalVisible(false)}>
        <SafeAreaProvider>
          <KeyboardAvoider style={styles.previewContainer} bottomInset="safeArea">
            <StatusBar backgroundColor="#000000" barStyle="light-content" />
            <SafeAreaView edges={['top']} style={styles.previewHeader}>
              <TouchableOpacity onPress={() => setImagePreviewModalVisible(false)}>
                <CustomIcon name="x" size={24} color="#FFFFFF" />
              </TouchableOpacity>
              <Text style={styles.previewTitle}>
                {picked.length > 1
                  ? `Send ${picked.length} ${picked.some((p) => isVideoAsset(p.asset)) ? 'items' : 'photos'}`
                  : isVideoAsset(pickedImage)
                    ? 'Send video'
                    : 'Send photo'}
              </Text>
              {(canShareVibe || isGroup) && !viewOnce && !isVideoAsset(pickedImage) ? (
                <TouchableOpacity
                  style={[styles.polaroidToggle, polaroid && styles.polaroidToggleOn]}
                  onPress={() => setPolaroid((v) => !v)}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: polaroid }}
                  accessibilityLabel="Send as a polaroid"
                >
                  <Text style={[styles.polaroidToggleText, polaroid && styles.polaroidToggleTextOn]}>Polaroid 💌</Text>
                </TouchableOpacity>
              ) : (
                <View style={{ width: 24 }} />
              )}
            </SafeAreaView>
            <View style={styles.previewCanvas}>
              {pickedImage?.uri && isVideoAsset(pickedImage) ? (
                videoPlayerAvailable() ? (
                  <VideoPlayer
                    key={pickedImage.uri}
                    source={{ uri: pickedImage.uri }}
                    style={styles.fill}
                    controls
                    paused
                    resizeMode="contain"
                  />
                ) : (
                  <View style={styles.previewVideoCard}>
                    <CustomIcon name="film" size={40} color={FIXED.white} />
                    <Text style={styles.previewVideoText}>
                      {[
                        pickedImage.duration ? fmtDuration(Math.round(pickedImage.duration)) : null,
                        formatBytes(pickedImage.fileSize),
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Video'}
                    </Text>
                  </View>
                )
              ) : (
                pickedImage?.uri && <ZoomableImage key={pickedImage.uri} uri={pickedImage.uri} />
              )}
            </View>
            {viewOnce && (
              <View style={styles.onceHint}>
                <ViewOnceMark size={16} />
                <Text style={styles.onceHintText}>
                  {picked.length > 1
                    ? `${contactName} can open each of them one time. Then they’re deleted for good.`
                    : `${contactName} can open it one time. Then it’s deleted for good.`}
                </Text>
              </View>
            )}
            {!!pickNote && <Text style={styles.previewNote}>{pickNote}</Text>}
            <ScrollView
              horizontal
              style={styles.previewStrip}
              contentContainerStyle={styles.previewStripContent}
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {picked.length > 1 &&
                picked.map((p, i) => {
                  const on = i === pickedIndex;
                  const what = `${isVideoAsset(p.asset) ? 'video' : 'photo'} ${i + 1}`;
                  return (
                    <TouchableOpacity
                      key={`${p.asset.uri || ''}_${i}`}
                      style={[styles.previewThumb, on && styles.previewThumbOn]}
                      onPress={() => (on ? removePicked(i) : setPickedIndex(i))}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={on ? `Remove ${what}` : `Show ${what}`}
                    >
                      {isVideoAsset(p.asset) ? (
                        <CustomIcon name="film" size={SIZE.icon} color={FIXED.white} />
                      ) : (
                        <Image source={{ uri: p.asset.uri }} style={styles.fill} resizeMode="cover" />
                      )}
                      {on && (
                        <View style={styles.previewThumbRemove}>
                          <CustomIcon name="trash-2" size={SIZE.icon} color={FIXED.white} />
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              {picked.length < MAX_PICKED && (
                <TouchableOpacity
                  style={styles.previewThumb}
                  onPress={() => handleOpenPhotoPicker(false, 'add')}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Add more photos"
                >
                  <CustomIcon name="plus" size={SIZE.iconLg} color={FIXED.white} />
                </TouchableOpacity>
              )}
            </ScrollView>
            <SafeAreaView edges={['bottom']} style={styles.previewBottom}>
              <TouchableOpacity
                style={styles.previewTool}
                onPress={() => handleOpenPhotoPicker(false, 'swap')}
                accessibilityLabel="Choose another photo or video"
              >
                <CustomIcon name="image" size={21} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.previewTool}
                onPress={() => handleOpenPhotoPicker(true, 'swap')}
                accessibilityLabel="Take another photo"
              >
                <CustomIcon name="camera" size={21} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={styles.previewCaptionWrap}>
                <TextInput
                  style={styles.previewCaptionInput}
                  placeholder="Add a caption…"
                  placeholderTextColor="rgba(255,255,255,0.6)"
                  value={imageCaption}
                  onChangeText={setImageCaption}
                />
              </View>
              {!isGroup && (
                // View once (WhatsApp's "1"): 1:1 chats only
                <TouchableOpacity
                  style={[styles.previewTool, viewOnce && styles.onceToggleOn]}
                  onPress={() => {
                    setViewOnce((v) => !v);
                    setPolaroid(false);
                  }}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: viewOnce }}
                  accessibilityLabel="View once"
                  accessibilityHint="They can open it one time, then it's deleted"
                >
                  <ViewOnceMark size={22} color={viewOnce ? theme.brandText : FIXED.white} />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.previewSend}
                onPress={handleSendPicked}
                accessibilityRole="button"
                accessibilityLabel={viewOnce ? 'Send, view once' : 'Send'}
              >
                <CustomIcon name="send" size={20} color={theme.brandText} />
              </TouchableOpacity>
            </SafeAreaView>
          </KeyboardAvoider>
        </SafeAreaProvider>
      </Modal>

      {/* ============ full image viewer ============ */}
      <Modal visible={!!fullImageViewerUrl} animationType="fade" onRequestClose={() => setFullImageViewerUrl(null)}>
        <SafeAreaProvider>
          <View style={styles.viewerContainer}>
            <StatusBar backgroundColor="#000000" barStyle="light-content" />
            {/* The photo fills the whole screen, so it sits in the true centre */}
            <View style={styles.viewerCanvas}>
              {/* Pinch with two fingers / double-tap to zoom (components/ZoomableImage) */}
              {fullImageViewerUrl && <ZoomableImage key={fullImageViewerUrl} uri={fullImageViewerUrl} testID="photo-viewer" />}
            </View>
            {/* Close and Save float over the photo */}
            <SafeAreaView edges={['top']} style={styles.viewerTop}>
              <TouchableOpacity
                onPress={() => setFullImageViewerUrl(null)}
                style={styles.viewerBtn}
                accessibilityLabel="Close photo"
              >
                <CustomIcon name="x" size={22} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveViewerPhoto}
                style={styles.viewerBtn}
                disabled={viewerSave === 'saving'}
                accessibilityLabel={Platform.OS === 'ios' ? 'Save or share photo' : 'Save photo to gallery'}
              >
                {viewerSave === 'saving' ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <CustomIcon name={viewerSave === 'saved' ? 'check' : 'download'} size={21} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            </SafeAreaView>
            {(viewerSave === 'saved' || !!viewerSave?.error) && (
              <FadeIn offset={8} duration={200} style={styles.viewerNotice} key={viewerSave === 'saved' ? 'ok' : 'err'}>
                <Text style={styles.viewerNoticeText}>
                  {viewerSave === 'saved' ? 'Saved to your gallery' : viewerSave.error}
                </Text>
              </FadeIn>
            )}
          </View>
        </SafeAreaProvider>
      </Modal>

      {/* ============ videos and view-once photos / videos ============ */}
      <VideoViewer uri={videoToPlay} onClose={() => setVideoToPlay(null)} />
      <ViewOnceViewer media={onceViewing} onClose={closeViewOnce} />

      {/* ============ chat vault ============ */}
      <Modal visible={vaultVisible} animationType="slide" onRequestClose={() => setVaultVisible(false)}>
        <SafeAreaProvider>
          <View style={styles.vaultContainer}>
            <StatusBar backgroundColor={DARK.surface} barStyle="light-content" />
            <SafeAreaView edges={['top', 'left', 'right']} style={styles.vaultHeader}>
              <View style={styles.rowCenter}>
                <CustomIcon name="lock" size={22} color={DARK.brand} style={{ marginRight: 8 }} />
                <Text style={styles.vaultTitle}>Chat vault</Text>
              </View>
              <TouchableOpacity onPress={() => setVaultVisible(false)} style={{ padding: 6 }}>
                <CustomIcon name="x" size={22} color={DARK.headerText} />
              </TouchableOpacity>
            </SafeAreaView>

            <ScrollView style={{ flex: 1, padding: 16 }} keyboardShouldPersistTaps="handled">
              <Text style={styles.vaultSection}>Shared checklist</Text>
              <View style={styles.vaultInputRow}>
                <TextInput
                  style={styles.vaultInput}
                  placeholder="Add a shared task…"
                  placeholderTextColor={DARK.muted}
                  value={newTaskInput}
                  onChangeText={setNewTaskInput}
                  onSubmitEditing={handleAddVaultTask}
                />
                <TouchableOpacity style={styles.vaultAddBtn} onPress={handleAddVaultTask}>
                  <CustomIcon name="plus" size={18} color={theme.brandText} />
                </TouchableOpacity>
              </View>
              {vaultTasks.map((t) => (
                <TouchableOpacity key={t.id} style={styles.vaultTask} onPress={() => handleToggleVaultTask(t.id)}>
                  <CustomIcon
                    name={t.done ? 'check-circle' : 'circle'}
                    size={20}
                    color={t.done ? DARK.success : DARK.muted}
                    style={{ marginRight: 10 }}
                  />
                  <Text style={[styles.vaultTaskText, t.done && styles.vaultTaskDone]}>{t.title}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </SafeAreaProvider>
      </Modal>
    </SafeAreaView>
  );
}

/* ------------------------------- styles ------------------------------ */
