import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  StatusBar,
  Image,
  ScrollView,
  RefreshControl,
  Modal,
  TextInput,
  Animated,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets, SafeAreaProvider } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { launchImageLibrary, launchCamera } from 'react-native-image-picker';
import { askForCamera } from '../services/permissions';
import CustomIcon from '../components/CustomIcon';
import GlassBackdrop from '../components/GlassBackdrop';
import HeaderBack from '../components/HeaderBack';
import { tabBarClearance, FAB_GAP } from '../components/tabBarLayout';
import KeyboardAvoider from '../components/KeyboardAvoider';
import {
  getAuthSession,
  createStatusApi,
  getStatusFeedApi,
  markStatusViewedApi,
  deleteStatusApi,
  uploadImageApi,
  BASE_URL,
} from '../services/api';
import { chatSocket } from '../services/chatSocket';
import { nameFor, useCouple } from '../services/couple';
import { localStorageService } from '../services/localStorage';
import { useTheme, useThemedStyles, BRAND, avatarTint } from '../theme/ThemeProvider';
import { serverDate } from '../services/time';
import { appAlert } from '../services/dialog';
import { FONTS } from '../theme/fonts';
import { SHADOW, TYPE } from '../theme/theme';

/* ----------------------------- constants ----------------------------- */

// Avatar colours are saved with statuses, so they stay fixed in both themes.
const DEFAULT_AVATAR_COLOR = BRAND;
// The full-screen story viewer is a dark photo UI in both themes.
const VIEWER_DANGER = '#EF4444';

const BG_PALETTE = ['#1E293B', '#0F766E', '#1D4ED8', '#581C87', '#B45309', '#BE185D', '#047857', '#334155'];
const STORY_DURATION = 5000; // ms per slide
// Grows small icon buttons' touch area to roughly 44px without changing their look
const HIT_SLOP = { top: 6, bottom: 6, left: 6, right: 6 };
const PALETTE_HIT_SLOP = { top: 9, bottom: 9, left: 4, right: 4 }; // 26px dots sit 8px apart
const MAX_MEDIA = 10;

/* ------------------------------ helpers ------------------------------ */

const resolveStatusMediaUrl = (url) => {
  if (!url) return null;
  const s = String(url).trim();
  if (s.startsWith('/uploads/')) return `${BASE_URL}${s}`;
  if (
    s.startsWith('http://') ||
    s.startsWith('https://') ||
    s.startsWith('data:image') ||
    s.startsWith('file://') ||
    s.startsWith('content://')
  ) {
    return s;
  }
  if (s.startsWith('/')) return `${BASE_URL}${s}`;
  return s;
};

const formatStatusTime = (timeVal) => {
  if (!timeVal) return 'Just now';
  try {
    const d = serverDate(timeVal);
    if (!isNaN(d.getTime())) {
      const now = new Date();
      const diffSec = Math.floor((now.getTime() - d.getTime()) / 1000);
      if (diffSec >= 0 && diffSec < 60) return 'Just now';
      const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      if (d.toDateString() === now.toDateString()) return `Today, ${timeStr}`;
      if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${timeStr}`;
      const dateStr = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
      return `${dateStr}, ${timeStr}`;
    }
    // 24-hour strings like "19:08" become 12-hour
    const match = String(timeVal).match(/^(\d{1,2}):(\d{2})$/);
    if (match) {
      let h = parseInt(match[1], 10);
      const m = match[2];
      const ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return `Today, ${h}:${m} ${ampm}`;
    }
    return String(timeVal);
  } catch (_) {
    return 'Just now';
  }
};

const getInitials = (name, fallback = 'ME') => (name ? name.slice(0, 2).toUpperCase() : fallback);

// A contact's updates count as seen once every one of their stories has been watched
const isGroupSeen = (group, seenIds) =>
  (group?.stories || []).length > 0 && group.stories.every((st) => st?.id && seenIds.has(String(st.id)));

// Where to start a contact's stories: the first one not watched yet (or the first)
const firstUnseenIndex = (group, seenIds) => {
  const idx = (group?.stories || []).findIndex((st) => !st?.id || !seenIds.has(String(st.id)));
  return idx >= 0 ? idx : 0;
};

const POST_FAILED_TITLE = 'Couldn’t post your update';
const POST_FAILED_MESSAGE = 'Check your connection and try again.';

/* ---------------------------- small pieces --------------------------- */

function RingAvatar({ color, uri, initials, size = 56, ring, ringColor, badge }) {
  const theme = useTheme();
  const inner = size;
  const outer = size + 12;
  return (
    <View
      style={{
        width: outer,
        height: outer,
        borderRadius: outer / 2,
        borderWidth: 2.5,
        borderColor: ring ? ringColor || theme.brand : 'transparent',
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <View
        style={{
          width: inner,
          height: inner,
          borderRadius: inner / 2,
          backgroundColor: avatarTint(color, theme.dark).bg,
          overflow: 'hidden',
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        {uri ? (
          <Image source={{ uri: resolveStatusMediaUrl(uri) }} style={{ width: inner, height: inner }} />
        ) : (
          <Text style={{ color: avatarTint(color, theme.dark).fg, fontFamily: FONTS.heavy, fontSize: inner * 0.34 }}>
            {initials}
          </Text>
        )}
      </View>
      {badge}
    </View>
  );
}

function ActionTile({ icon, label, tint, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity style={styles.tile} activeOpacity={0.8} onPress={onPress}>
      <View style={[styles.tileIcon, { backgroundColor: `${tint}22` }]}>
        <CustomIcon name={icon} size={20} color={tint} />
      </View>
      <Text style={styles.tileLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

function GroupRow({ group, name, viewed, onPress }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const count = group.stories?.length || 0;
  return (
    <TouchableOpacity style={styles.statusRow} activeOpacity={0.75} onPress={onPress}>
      <RingAvatar
        color={group.avatarColor || DEFAULT_AVATAR_COLOR}
        uri={group.avatarUrl}
        initials={group.avatar || getInitials(group.userName, 'FK')}
        ring
        ringColor={viewed ? theme.track : theme.success}
      />
      <View style={styles.statusInfo}>
        <Text style={styles.statusName} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.statusSubtitle} numberOfLines={1}>
          {formatStatusTime(group.latestTime || group.stories?.[0]?.created_at || group.stories?.[0]?.timestamp)}
          {count > 1 ? `  ·  ${count} updates` : ''}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

/* ------------------------------- screen ------------------------------ */

export default function StatusScreen({ navigation, route }) {
  // All hooks run unconditionally, in the same order, on every render.
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const session = getAuthSession();
  const user = session?.user || {};
  const myColor = user.avatar_color || DEFAULT_AVATAR_COLOR;
  const myInitials = getInitials(user.username);

  // data
  const [myStatuses, setMyStatuses] = useState([]);
  const [contactStatuses, setContactStatuses] = useState([]);
  // Status ids already watched; saved per account so seen rings survive restarts
  const [seenIds, setSeenIds] = useState(() => new Set());
  const seenIdsRef = useRef(seenIds);
  const [refreshing, setRefreshing] = useState(false);

  // media editor
  const [editorVisible, setEditorVisible] = useState(false);
  const [selectedMediaList, setSelectedMediaList] = useState([]);
  const [activeMediaIndex, setActiveMediaIndex] = useState(0);

  // text composer
  const [textVisible, setTextVisible] = useState(false);
  const [newStatusText, setNewStatusText] = useState('');
  const [statusBgColor, setStatusBgColor] = useState(BG_PALETTE[0]);
  const [postingText, setPostingText] = useState(false);

  // story viewer
  const [viewerVisible, setViewerVisible] = useState(false);
  const [activeStoryGroup, setActiveStoryGroup] = useState(null);
  const { couple } = useCouple({ refresh: false });
  const posterName = (g) =>
    g?.isOwner ? g.userName : nameFor(couple, { id: g?.contactId, phone_number: g?.phone_number }, g?.userName);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [restartTick, setRestartTick] = useState(0);
  const [replyText, setReplyText] = useState('');

  // toast
  const [toast, setToast] = useState('');
  const toastAnim = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef(null);

  const progressAnim = useRef(new Animated.Value(0)).current;
  const progressValue = useRef(0);
  const markedViewed = useRef(new Set());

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

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  /* ---- seen statuses (persisted per signed-in user) ---- */
  const myUserId = user.id;
  // Every time the screen opens: a story may have been watched from a contact's profile meanwhile
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      localStorageService.getSeenStatusIdsLocal(myUserId).then((ids) => {
        if (!alive || !ids.length) return;
        setSeenIds((prev) => {
          const next = new Set([...prev, ...ids]);
          seenIdsRef.current = next;
          return next;
        });
      });
      return () => {
        alive = false;
      };
    }, [myUserId])
  );

  const markSeen = useCallback(
    (statusId) => {
      const id = statusId != null ? String(statusId) : '';
      if (!id || seenIdsRef.current.has(id)) return;
      // The ref updates now so the story timer (which can't re-read state) sees it immediately
      const next = new Set(seenIdsRef.current);
      next.add(id);
      seenIdsRef.current = next;
      setSeenIds(next);
      localStorageService.addSeenStatusIdsLocal(myUserId, [id]);
    },
    [myUserId]
  );

  /* ---- data loading ---- */
  const loadStatusData = useCallback(async () => {
    try {
      // A. own statuses from local cache (instant)
      const own = await localStorageService.getMyStatusesLocal();
      setMyStatuses(own || []);

      // B. live feed from the backend (null when offline: keep what's shown)
      const feed = await getStatusFeedApi();
      if (feed) {
        if (Array.isArray(feed.my_statuses)) {
          // The server's list is the truth (it drops expired and deleted ones)
          setMyStatuses(feed.my_statuses);
          localStorageService.saveMyStatusesLocal(feed.my_statuses);
        }
        setContactStatuses(Array.isArray(feed.contact_statuses) ? feed.contact_statuses : []);
      }
    } catch (e) {
      console.warn('Error loading status data:', e);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadStatusData();
    }, [loadStatusData])
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadStatusData();
    setRefreshing(false);
  };

  // live updates from peers
  useEffect(() => {
    const removeListener = chatSocket.addListener((frame) => {
      if (frame?.type === 'status_update') loadStatusData();
    });
    return () => {
      if (typeof removeListener === 'function') removeListener();
    };
  }, [loadStatusData]);

  /* ---- derived ---- */
  const { freshGroups, seenGroups } = useMemo(
    () => ({
      freshGroups: contactStatuses.filter((g) => !isGroupSeen(g, seenIds)),
      seenGroups: contactStatuses.filter((g) => isGroupSeen(g, seenIds)),
    }),
    [contactStatuses, seenIds]
  );

  /* ---------------------- media picker and editor --------------------- */

  const handleOpenMediaPicker = async (fromCamera = false, append = false) => {
    const existing = append ? selectedMediaList.length : 0;
    const remaining = MAX_MEDIA - existing;
    if (remaining <= 0) {
      showToast(`You can add up to ${MAX_MEDIA} items`);
      return;
    }

    // Photos only: videos can't be uploaded or played in the viewer yet
    const options = {
      mediaType: 'photo',
      selectionLimit: remaining,
      // Smaller files post quickly on a weak connection and still look sharp full screen
      quality: 0.75,
      maxWidth: 1280,
      maxHeight: 1280,
      includeBase64: true,
    };

    const callback = (res) => {
      if (res.didCancel || res.errorCode || !res.assets || res.assets.length === 0) return;

      const items = res.assets
        .filter((asset) => !asset.type?.includes('video'))
        .slice(0, remaining)
        .map((asset, idx) => ({
          id: `media_${Date.now()}_${idx}`,
          uri: asset.uri,
          base64: asset.base64,
          type: 'image',
          fileName: asset.fileName || `media_${idx + 1}`,
          caption: '',
        }));
      if (items.length === 0) return;

      if (append) {
        setSelectedMediaList((prev) => [...prev, ...items]);
        setActiveMediaIndex(existing);
      } else {
        setSelectedMediaList(items);
        setActiveMediaIndex(0);
      }
      setEditorVisible(true);
    };

    if (fromCamera) {
      if (await askForCamera()) launchCamera(options, callback);
    } else launchImageLibrary(options, callback);
  };

  const activeMedia = selectedMediaList[activeMediaIndex];

  const handleUpdateCaption = (text) => {
    setSelectedMediaList((prev) =>
      prev.map((m, i) => (i === activeMediaIndex ? { ...m, caption: text } : m))
    );
  };

  const closeEditor = () => {
    setEditorVisible(false);
    setSelectedMediaList([]);
    setActiveMediaIndex(0);
  };

  const handleRemoveMediaItem = (index) => {
    if (selectedMediaList.length <= 1) {
      closeEditor();
      return;
    }
    const filtered = selectedMediaList.filter((_, i) => i !== index);
    setSelectedMediaList(filtered);
    setActiveMediaIndex(Math.min(activeMediaIndex, filtered.length - 1));
  };

  // Saves statuses the server confirmed (with the server's id, so they can be deleted later)
  const rememberPosted = async (created) => {
    if (!created.length) return;
    const stamped = created.map((st) => ({ ...st, timestamp: Date.now() }));
    const updated = await localStorageService.addMyStatusesLocal(stamped);
    setMyStatuses(updated);
  };

  // Uploads each photo, then posts it. Nothing is shown as posted unless the server accepted it,
  // and a photo whose upload failed is never posted with its on-phone file:// path.
  const postMediaItems = async (items) => {
    showToast(items.length > 1 ? `Posting ${items.length} updates…` : 'Posting your update…');
    const created = [];
    const failedItems = [];
    for (const item of items) {
      try {
        const upRes = item.base64 ? await uploadImageApi(item.base64, 'jpg', { fileUri: item.uri }) : null;
        if (!upRes?.media_url) {
          failedItems.push(item);
          continue;
        }
        const status = await createStatusApi({
          type: 'image',
          media_url: upRes.media_url,
          caption: item.caption?.trim() || '',
        });
        if (status?.id) created.push(status);
        else failedItems.push(item);
      } catch (e) {
        failedItems.push(item);
        console.warn('[Status] posting failed:', e);
      }
    }
    await rememberPosted(created);

    if (failedItems.length === 0) {
      showToast(created.length > 1 ? `${created.length} updates posted` : 'Status posted');
      return;
    }
    appAlert(
      failedItems.length === items.length
        ? POST_FAILED_TITLE
        : `${failedItems.length} of ${items.length} updates weren’t posted`,
      POST_FAILED_MESSAGE,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Try again', onPress: () => postMediaItems(failedItems) },
      ]
    );
  };

  const handlePublishMediaStatuses = () => {
    if (selectedMediaList.length === 0) return;
    const listCopy = [...selectedMediaList];
    closeEditor();
    postMediaItems(listCopy);
  };

  /* ---------------------------- text status --------------------------- */

  const closeTextComposer = () => {
    setTextVisible(false);
    setNewStatusText('');
  };

  // The composer stays open (with the text) until the server accepts the update
  const handlePublishTextStatus = async () => {
    const captionText = newStatusText.trim();
    if (!captionText || postingText) return;

    setPostingText(true);
    const status = await createStatusApi({ type: 'text', caption: captionText, bg_gradient: statusBgColor });
    setPostingText(false);
    if (!status?.id) {
      appAlert(POST_FAILED_TITLE, `${POST_FAILED_MESSAGE} Your text is still here.`);
      return;
    }
    await rememberPosted([status]);
    closeTextComposer();
    showToast('Status posted');
  };

  /* ---------------------------- story viewer -------------------------- */

  // keep a live copy of the animated value so we can pause and resume
  useEffect(() => {
    const id = progressAnim.addListener(({ value }) => {
      progressValue.current = value;
    });
    return () => progressAnim.removeListener(id);
  }, [progressAnim]);

  const goToSlide = (index) => {
    progressAnim.setValue(0);
    progressValue.current = 0;
    setCurrentSlideIndex(index);
  };

  const restartSlide = () => {
    progressAnim.setValue(0);
    progressValue.current = 0;
    setRestartTick((t) => t + 1);
  };

  const openViewer = (group, startIndex = 0) => {
    progressAnim.setValue(0);
    progressValue.current = 0;
    setActiveStoryGroup(group);
    setCurrentSlideIndex(startIndex);
    setPaused(false);
    setReplyText('');
    setViewerVisible(true);
  };

  const handleOpenMyStories = () => {
    if (myStatuses.length === 0) {
      handleOpenMediaPicker(false);
      return;
    }
    openViewer({
      isOwner: true,
      userName: 'My Status',
      avatar: myInitials,
      avatarColor: myColor,
      avatarUrl: user.avatar_url,
      stories: myStatuses,
    });
  };

  const handleOpenContactStories = (group) => {
    openViewer(
      {
        isOwner: false,
        contactId: group.contactId,
        phone_number: group.phone_number,
        userName: group.userName,
        avatar: group.avatar,
        avatarColor: group.avatarColor,
        avatarUrl: group.avatarUrl,
        stories: group.stories,
      },
      firstUnseenIndex(group, seenIdsRef.current)
    );
  };

  // Another screen (a contact's profile) asked to play someone's stories: { kind: 'open', group }.
  // Handled once, then cleared.
  const storyRequest = route?.params?.storyRequest;
  useEffect(() => {
    if (!storyRequest) return;
    navigation.setParams({ storyRequest: undefined });
    if (storyRequest.kind === 'open' && storyRequest.group) handleOpenContactStories(storyRequest.group);
    // Only reacts to a new request; the handler is a plain function remade every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyRequest]);

  const handleCloseViewer = () => {
    progressAnim.stopAnimation();
    setViewerVisible(false);
    setActiveStoryGroup(null);
    setCurrentSlideIndex(0);
    setPaused(false);
    setReplyText('');
  };

  // When one contact's stories end, go on to the next contact with unwatched updates (in list
  // order, after the current one first), like other story apps; close only when none are left.
  const advanceToNextContactOrClose = () => {
    const current = activeStoryGroup;
    if (!current || current.isOwner) {
      handleCloseViewer();
      return;
    }
    const seen = seenIdsRef.current;
    const at = contactStatuses.findIndex((g) => g.contactId === current.contactId);
    const unseen = contactStatuses.filter((g) => g.contactId !== current.contactId && !isGroupSeen(g, seen));
    const next = unseen.find((g) => contactStatuses.indexOf(g) > at) || unseen[0];
    if (next) handleOpenContactStories(next);
    else handleCloseViewer();
  };

  // runs the 5-second progress bar for the current slide
  useEffect(() => {
    if (!viewerVisible || !activeStoryGroup?.stories?.length || paused) return undefined;

    const remaining = Math.max(150, STORY_DURATION * (1 - progressValue.current));
    const anim = Animated.timing(progressAnim, { toValue: 1, duration: remaining, useNativeDriver: false });

    anim.start(({ finished }) => {
      if (!finished) return;
      if (currentSlideIndex < activeStoryGroup.stories.length - 1) goToSlide(currentSlideIndex + 1);
      else advanceToNextContactOrClose();
    });

    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerVisible, activeStoryGroup, currentSlideIndex, paused, restartTick]);

  const activeStorySlide = activeStoryGroup?.stories?.[currentSlideIndex];

  // tell the server each contact slide was seen (once per slide), and remember it on this phone
  useEffect(() => {
    if (!viewerVisible || !activeStoryGroup || activeStoryGroup.isOwner) return;
    const id = activeStorySlide?.id;
    if (id) markSeen(id);
    if (id && !markedViewed.current.has(id)) {
      markedViewed.current.add(id);
      Promise.resolve(markStatusViewedApi(id)).catch(() => { });
    }
  }, [viewerVisible, activeStoryGroup, activeStorySlide, markSeen]);

  const handleNextSlide = () => {
    if (activeStoryGroup && currentSlideIndex < activeStoryGroup.stories.length - 1) {
      goToSlide(currentSlideIndex + 1);
    } else {
      advanceToNextContactOrClose();
    }
  };

  const handlePrevSlide = () => {
    if (currentSlideIndex > 0) goToSlide(currentSlideIndex - 1);
    else restartSlide();
  };

  const handleDeleteCurrentStatus = (statusId) => {
    setPaused(true);
    appAlert(
      'Delete this update?',
      'It will be removed for you and everyone who can see it.',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => setPaused(false) },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            // Delete on the server first: removing only the local copy would leave it visible to others
            const deleted = await deleteStatusApi(statusId);
            if (!deleted) {
              setPaused(false);
              appAlert('Couldn’t delete this update', 'Check your connection and try again.');
              return;
            }
            const updated = await localStorageService.deleteMyStatusLocal(statusId);
            if (updated) setMyStatuses(updated);
            handleCloseViewer();
            showToast('Status deleted');
          },
        },
      ]
    );
  };

  const handleSendReply = () => {
    const text = replyText.trim();
    if (!text || !activeStoryGroup) return;
    const group = activeStoryGroup;
    handleCloseViewer();
    const id = group.phone_number || group.contactId;
    navigation.navigate('ChatDetail', {
      chat: {
        id,
        phone_number: group.phone_number || id,
        name: group.userName,
        avatar: group.avatar,
        avatar_color: group.avatarColor,
      },
      initialText: text,
    });
  };

  /* ------------------------------ render ------------------------------ */

  const myLatest = myStatuses[0];
  const textFontSize = newStatusText.length > 120 ? 20 : newStatusText.length > 60 ? 24 : 30;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
      <StatusBar backgroundColor={theme.header} barStyle={theme.statusBar} />

      {/* ------------ header ------------ */}
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <HeaderBack navigation={navigation} />
          <Text style={styles.headerTitle}>Status updates</Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => handleOpenMediaPicker(true)}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Take a photo for your status"
          >
            <CustomIcon name="camera" size={20} color={theme.headerText} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => setTextVisible(true)}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Write a text status"
          >
            <CustomIcon name="edit-2" size={19} color={theme.headerText} />
          </TouchableOpacity>
        </View>
      </View>

      {/* ------------ body ------------ */}
      <View style={styles.contentBody}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingTop: 10, paddingBottom: 170 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[theme.brand]}
              tintColor={theme.brand}
            />
          }
        >
          {/* my status */}
          <TouchableOpacity style={styles.statusRow} activeOpacity={0.75} onPress={handleOpenMyStories}>
            <RingAvatar
              color={myColor}
              uri={user.avatar_url}
              initials={myInitials}
              ring={myStatuses.length > 0}
              ringColor={theme.success}
              badge={
                myStatuses.length === 0 ? (
                  <View style={styles.plusBadge}>
                    <CustomIcon name="plus" size={13} color="#FFFFFF" />
                  </View>
                ) : null
              }
            />
            <View style={styles.statusInfo}>
              <Text style={styles.statusName}>My status</Text>
              <Text style={styles.statusSubtitle} numberOfLines={1}>
                {myStatuses.length > 0
                  ? `${myStatuses.length} update${myStatuses.length > 1 ? 's' : ''}  ·  ${formatStatusTime(
                    myLatest?.created_at || myLatest?.timestamp || myLatest?.time
                  )}`
                  : 'Tap to add a status update'}
              </Text>
            </View>
            {myStatuses.length > 0 && (
              <CustomIcon name="chevron-right" size={18} color={theme.muted} />
            )}
          </TouchableOpacity>

          {/* quick create tiles */}
          <View style={styles.tileRow}>
            <ActionTile icon="camera" label="Camera" tint={theme.brand} onPress={() => handleOpenMediaPicker(true)} />
            <ActionTile icon="image" label="Gallery" tint={theme.info} onPress={() => handleOpenMediaPicker(false)} />
            <ActionTile icon="type" label="Text" tint={theme.success} onPress={() => setTextVisible(true)} />
          </View>

          {/* recent */}
          <Text style={styles.sectionHeading}>Recent updates</Text>
          {freshGroups.length === 0 && seenGroups.length === 0 ? (
            <View style={styles.emptyBox}>
              <CustomIcon name="circle" size={26} color={theme.placeholder} />
              <Text style={styles.emptyTitle}>No updates yet</Text>
              <Text style={styles.emptySub}>When your contacts post a status, it shows up here.</Text>
            </View>
          ) : null}
          {freshGroups.map((group) => (
            <GroupRow
              key={String(group.contactId)}
              group={group}
              name={posterName(group)}
              viewed={false}
              onPress={() => handleOpenContactStories(group)}
            />
          ))}

          {seenGroups.length > 0 && (
            <>
              <Text style={styles.sectionHeading}>Viewed updates</Text>
              {seenGroups.map((group) => (
                <GroupRow
                  key={String(group.contactId)}
                  group={group}
                  name={posterName(group)}
                  viewed
                  onPress={() => handleOpenContactStories(group)}
                />
              ))}
            </>
          )}

          <View style={styles.securityBox}>
            <CustomIcon name="lock" size={13} color={theme.success} style={{ marginRight: 6 }} />
            <Text style={styles.securityText}>Status updates disappear after 24 hours</Text>
          </View>
        </ScrollView>
      </View>

      {/* ------------ floating button: the camera icon opens the camera ------------ */}
      <TouchableOpacity
        style={[styles.mainFab, { bottom: tabBarClearance(insets) + FAB_GAP }]}
        activeOpacity={0.85}
        onPress={() => handleOpenMediaPicker(true)}
        accessibilityRole="button"
        accessibilityLabel="Take a photo for your status"
      >
        <CustomIcon name="camera" size={24} color={theme.brandText} />
      </TouchableOpacity>

      {/* ------------ toast ------------ */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.toast,
          {
            opacity: toastAnim,
            bottom: tabBarClearance(insets) + FAB_GAP + 76,
            transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
          },
        ]}
      >
        <Text style={styles.toastText}>{toast}</Text>
      </Animated.View>

      {/* ============ media editor ============ */}
      <Modal visible={editorVisible} animationType="slide" onRequestClose={closeEditor}>
        <SafeAreaProvider>
          <KeyboardAvoider style={styles.editorContainer} bottomInset="safeArea">
            <StatusBar backgroundColor="#000000" barStyle="light-content" />

            <SafeAreaView edges={['top']} style={styles.editorTopBar}>
              <TouchableOpacity
                onPress={closeEditor}
                style={styles.editorIconBtn}
                hitSlop={HIT_SLOP}
                accessibilityRole="button"
                accessibilityLabel="Discard and close"
              >
                <CustomIcon name="x" size={24} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={styles.counterPill}>
                <Text style={styles.editorCounterText}>
                  {selectedMediaList.length > 0 ? `${activeMediaIndex + 1} of ${selectedMediaList.length}` : ''}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => handleRemoveMediaItem(activeMediaIndex)}
                style={styles.editorIconBtn}
                hitSlop={HIT_SLOP}
                accessibilityRole="button"
                accessibilityLabel="Remove this photo"
              >
                <CustomIcon name="trash-2" size={20} color={theme.danger} />
              </TouchableOpacity>
            </SafeAreaView>

            <View style={styles.editorMediaCanvas}>
              {activeMedia && (
                <Image
                  source={{ uri: resolveStatusMediaUrl(activeMedia.uri) }}
                  style={styles.editorLargeImage}
                  resizeMode="contain"
                />
              )}
            </View>

            <View style={styles.thumbnailStripWrapper}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbnailStrip}>
                {selectedMediaList.map((item, idx) => (
                  <TouchableOpacity
                    key={item.id || idx}
                    style={[styles.thumbnailCard, idx === activeMediaIndex && styles.thumbnailCardActive]}
                    onPress={() => setActiveMediaIndex(idx)}
                  >
                    <Image source={{ uri: resolveStatusMediaUrl(item.uri) }} style={styles.thumbnailImage} />
                  </TouchableOpacity>
                ))}
                {selectedMediaList.length < MAX_MEDIA && (
                  <TouchableOpacity
                    style={styles.addMoreCard}
                    onPress={() => handleOpenMediaPicker(false, true)}
                    accessibilityRole="button"
                    accessibilityLabel="Add more photos"
                  >
                    <CustomIcon name="plus" size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                )}
              </ScrollView>
            </View>

            <SafeAreaView edges={['bottom']} style={styles.editorBottomBar}>
              <View style={styles.captionInputWrapper}>
                <TextInput
                  style={styles.captionInput}
                  placeholder="Add a caption…"
                  placeholderTextColor="rgba(255, 255, 255, 0.6)"
                  value={activeMedia?.caption || ''}
                  onChangeText={handleUpdateCaption}
                  multiline
                  maxLength={150}
                />
              </View>
              <TouchableOpacity
                style={styles.publishBtn}
                onPress={handlePublishMediaStatuses}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={selectedMediaList.length > 1 ? `Post ${selectedMediaList.length} updates` : 'Post update'}
              >
                <CustomIcon name="send" size={20} color={theme.brandText} />
                {selectedMediaList.length > 1 && (
                  <View style={styles.publishCount}>
                    <Text style={styles.publishCountText}>{selectedMediaList.length}</Text>
                  </View>
                )}
              </TouchableOpacity>
            </SafeAreaView>
          </KeyboardAvoider>
        </SafeAreaProvider>
      </Modal>

      {/* ============ story viewer ============ */}
      <Modal visible={viewerVisible} animationType="fade" onRequestClose={handleCloseViewer}>
        <SafeAreaProvider>
          <KeyboardAvoider
            style={[
              styles.storyViewerContainer,
              { backgroundColor: activeStorySlide?.type === 'text' ? activeStorySlide?.bgGradient || '#1E293B' : '#000000' },
            ]}
            bottomInset="safeArea"
          >
            <StatusBar backgroundColor="#000000" barStyle="light-content" />

            {/* slide content */}
            <View style={styles.storyCenterCanvas}>
              {activeStorySlide?.type === 'text' ? (
                <Text
                  style={[
                    styles.storyLargeText,
                    (activeStorySlide.caption || '').length > 120 && { fontSize: 20, lineHeight: 30 },
                  ]}
                >
                  {activeStorySlide.caption}
                </Text>
              ) : activeStorySlide?.uri ? (
                <Image
                  source={{ uri: resolveStatusMediaUrl(activeStorySlide.uri) }}
                  style={styles.storyFullImage}
                  resizeMode="contain"
                />
              ) : null}
            </View>

            {/* tap zones: tap = next or previous, hold = pause */}
            <View style={styles.tapZoneContainer}>
              <Pressable
                style={styles.tapZoneLeft}
                onPress={handlePrevSlide}
                onLongPress={() => { }}
                delayLongPress={250}
                onPressIn={() => setPaused(true)}
                onPressOut={() => setPaused(false)}
              />
              <Pressable
                style={styles.tapZoneRight}
                onPress={handleNextSlide}
                onLongPress={() => { }}
                delayLongPress={250}
                onPressIn={() => setPaused(true)}
                onPressOut={() => setPaused(false)}
              />
            </View>

            {/* top: progress bars and author */}
            <SafeAreaView edges={['top']} style={styles.storyTopSafe} pointerEvents="box-none">
              <View style={styles.segmentedProgressRow} pointerEvents="none">
                {activeStoryGroup?.stories?.map((slide, idx) => (
                  <View key={slide.id || idx} style={styles.segmentTrack}>
                    <Animated.View
                      style={[
                        styles.segmentFill,
                        idx < currentSlideIndex && { width: '100%' },
                        idx > currentSlideIndex && { width: '0%' },
                        idx === currentSlideIndex && {
                          width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                        },
                      ]}
                    />
                  </View>
                ))}
              </View>

              <View style={styles.storyHeader}>
                <View style={[styles.storyAvatar, { backgroundColor: activeStoryGroup?.avatarColor || DEFAULT_AVATAR_COLOR }]}>
                  {activeStoryGroup?.avatarUrl ? (
                    <Image source={{ uri: resolveStatusMediaUrl(activeStoryGroup.avatarUrl) }} style={styles.fill} />
                  ) : (
                    <Text style={styles.storyAvatarText}>{activeStoryGroup?.avatar || 'ST'}</Text>
                  )}
                </View>

                <View style={styles.storyHeaderInfo}>
                  <Text style={styles.storyAuthorName}>{posterName(activeStoryGroup)}</Text>
                  <Text style={styles.storyTimestamp}>
                    {formatStatusTime(activeStorySlide?.created_at || activeStorySlide?.timestamp || activeStorySlide?.time)}
                  </Text>
                </View>

                {activeStoryGroup?.isOwner && activeStorySlide?.id && (
                  <TouchableOpacity
                    onPress={() => handleDeleteCurrentStatus(activeStorySlide.id)}
                    style={styles.storyIconBtn}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityLabel="Delete this update"
                  >
                    <CustomIcon name="trash-2" size={20} color={VIEWER_DANGER} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={handleCloseViewer}
                  style={styles.storyIconBtn}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                >
                  <CustomIcon name="x" size={24} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            </SafeAreaView>

            {/* bottom: caption and reply or view count */}
            <View style={styles.storyBottom} pointerEvents="box-none">
              {activeStorySlide?.type !== 'text' && !!activeStorySlide?.caption && (
                <View style={styles.storyCaptionPill}>
                  <Text style={styles.storyCaptionPillText}>{activeStorySlide.caption}</Text>
                </View>
              )}

              <SafeAreaView edges={['bottom']} pointerEvents="box-none">
                {activeStoryGroup?.isOwner ? (
                  <View style={styles.ownerViewBar}>
                    <CustomIcon name="eye" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
                    <Text style={styles.ownerViewText}>
                      {activeStorySlide?.viewsCount || 0} view{(activeStorySlide?.viewsCount || 0) === 1 ? '' : 's'}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.storyReplyBox}>
                    <TextInput
                      style={styles.storyReplyInput}
                      placeholder="Reply to status…"
                      placeholderTextColor="rgba(255, 255, 255, 0.6)"
                      value={replyText}
                      onChangeText={setReplyText}
                      onFocus={() => setPaused(true)}
                      onBlur={() => setPaused(false)}
                      returnKeyType="send"
                      onSubmitEditing={handleSendReply}
                    />
                    <TouchableOpacity
                      style={[styles.storyReplyBtn, !replyText.trim() && { opacity: 0.4 }]}
                      onPress={handleSendReply}
                      disabled={!replyText.trim()}
                      accessibilityRole="button"
                      accessibilityLabel="Send reply"
                    >
                      <CustomIcon name="send" size={18} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                )}
              </SafeAreaView>
            </View>
          </KeyboardAvoider>
        </SafeAreaProvider>
      </Modal>

      {/* ============ text status composer ============ */}
      <Modal visible={textVisible} animationType="slide" onRequestClose={closeTextComposer}>
        <SafeAreaProvider>
          <KeyboardAvoider style={[styles.textStatusContainer, { backgroundColor: statusBgColor }]} bottomInset="safeArea">
            <StatusBar backgroundColor={statusBgColor} barStyle="light-content" />

            <SafeAreaView edges={['top']} style={styles.textStatusHeader}>
              <TouchableOpacity
                onPress={closeTextComposer}
                style={styles.editorIconBtn}
                hitSlop={HIT_SLOP}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <CustomIcon name="x" size={24} color="#FFFFFF" />
              </TouchableOpacity>
              <Text style={styles.charCount}>{newStatusText.length}/200</Text>
            </SafeAreaView>

            <View style={styles.textStatusInputWrapper}>
              <TextInput
                style={[styles.textStatusLargeInput, { fontSize: textFontSize, lineHeight: textFontSize * 1.35 }]}
                placeholder="Type a status…"
                placeholderTextColor="rgba(255, 255, 255, 0.5)"
                multiline
                autoFocus
                value={newStatusText}
                onChangeText={setNewStatusText}
                maxLength={200}
              />
            </View>

            <SafeAreaView edges={['bottom']} style={styles.textStatusBottom}>
              <View style={styles.paletteRow}>
                {BG_PALETTE.map((c, i) => (
                  <TouchableOpacity
                    key={c}
                    onPress={() => setStatusBgColor(c)}
                    style={[styles.paletteDot, { backgroundColor: c }, statusBgColor === c && styles.paletteDotActive]}
                    hitSlop={PALETTE_HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityLabel={`Background colour ${i + 1} of ${BG_PALETTE.length}`}
                    accessibilityState={{ selected: statusBgColor === c }}
                  />
                ))}
              </View>
              <TouchableOpacity
                style={[styles.textStatusSendBtn, (!newStatusText.trim() || postingText) && { opacity: 0.5 }]}
                onPress={handlePublishTextStatus}
                disabled={!newStatusText.trim() || postingText}
                accessibilityRole="button"
                accessibilityLabel="Post status"
                accessibilityState={{ busy: postingText, disabled: !newStatusText.trim() || postingText }}
              >
                {postingText ? (
                  <ActivityIndicator color={theme.brandText} />
                ) : (
                  <CustomIcon name="send" size={22} color={theme.brandText} />
                )}
              </TouchableOpacity>
            </SafeAreaView>
          </KeyboardAvoider>
        </SafeAreaProvider>
      </Modal>
    </SafeAreaView>
  );
}

/* ------------------------------- styles ------------------------------ */

const makeStyles = (t) => StyleSheet.create({
  container: { flex: 1, backgroundColor: t.header },
  fill: { width: '100%', height: '100%' },

  /* header */
  header: {
    height: 60,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'transparent', // the glowing GlassBackdrop shows through
  },
  headerTitle: { ...TYPE.title, color: t.headerText },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  iconBtn: { padding: 8, marginLeft: 8, borderRadius: 20, backgroundColor: t.glass, borderWidth: 1, borderColor: t.glassBorder },

  /* body */
  contentBody: {
    flex: 1,
    backgroundColor: t.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
    marginTop: 6,
  },
  sectionHeading: {
    fontSize: 13,
    fontFamily: FONTS.bold,
    color: t.muted,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 4,
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10 },
  statusInfo: { flex: 1, marginLeft: 12, paddingRight: 8 },
  statusName: { fontSize: 16, fontFamily: FONTS.bold, color: t.text, marginBottom: 2 },
  statusSubtitle: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted },
  plusBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: t.success,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: t.surface,
  },

  tileRow: { flexDirection: 'row', paddingHorizontal: 16, marginTop: 6 },
  tile: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: t.surfaceAlt,
    borderRadius: 18,
    paddingVertical: 14,
    marginHorizontal: 4,
  },
  tileIcon: { width: 42, height: 42, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
  tileLabel: { fontSize: 13, fontFamily: FONTS.bold, color: t.text },

  emptyBox: { alignItems: 'center', paddingVertical: 36, paddingHorizontal: 40 },
  emptyTitle: { fontSize: 16, fontFamily: FONTS.bold, color: t.text, marginTop: 10 },
  emptySub: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, textAlign: 'center', marginTop: 4 },

  securityBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 26, paddingHorizontal: 20 },
  securityText: { fontSize: 12, color: t.muted, fontFamily: FONTS.semibold },

  mainFab: {
    position: 'absolute',
    right: 20,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: t.brand,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOW.md(t),
  },

  toast: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: t.inverseSurface, // inverted toast pill
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 22,
  },
  toastText: { color: t.inverseText, fontSize: 14, fontFamily: FONTS.semibold },

  /* media editor */
  editorContainer: { flex: 1, backgroundColor: '#000000', justifyContent: 'space-between' },
  editorTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  editorIconBtn: { padding: 8 },
  counterPill: { backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16 },
  editorCounterText: { fontSize: 14, fontFamily: FONTS.bold, color: '#FFFFFF' },
  editorMediaCanvas: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8, overflow: 'hidden' },
  editorLargeImage: { width: '100%', height: '100%' },
  thumbnailStripWrapper: { height: 68, backgroundColor: 'rgba(0, 0, 0, 0.4)', justifyContent: 'center' },
  thumbnailStrip: { alignItems: 'center', paddingHorizontal: 12 },
  thumbnailCard: {
    width: 48,
    height: 48,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    marginRight: 8,
  },
  thumbnailCardActive: { borderColor: t.brand },
  thumbnailImage: { width: '100%', height: '100%' },
  addMoreCard: {
    width: 48,
    height: 48,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  editorBottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
  },
  captionInputWrapper: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    borderRadius: 24,
    paddingHorizontal: 16,
    minHeight: 46,
    justifyContent: 'center',
    marginRight: 12,
  },
  captionInput: { color: '#FFFFFF', fontSize: 15, fontFamily: FONTS.regular, paddingVertical: 8 },
  publishBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: t.brand,
    justifyContent: 'center',
    alignItems: 'center',
  },
  publishCount: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: t.ink,
    paddingHorizontal: 5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  publishCountText: { fontSize: 11, fontFamily: FONTS.heavy, color: t.inkText },

  /* story viewer */
  storyViewerContainer: { flex: 1, backgroundColor: '#000000' },
  tapZoneContainer: { ...StyleSheet.absoluteFill, flexDirection: 'row' },
  tapZoneLeft: { flex: 1 },
  tapZoneRight: { flex: 2 },
  storyTopSafe: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 12, paddingTop: 8 },
  segmentedProgressRow: { flexDirection: 'row', marginBottom: 10 },
  segmentTrack: {
    flex: 1,
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    borderRadius: 2,
    overflow: 'hidden',
    marginHorizontal: 2,
  },
  segmentFill: { height: '100%', backgroundColor: '#FFFFFF' },
  storyHeader: { flexDirection: 'row', alignItems: 'center' },
  storyAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
    overflow: 'hidden',
  },
  storyAvatarText: { color: '#FFFFFF', fontFamily: FONTS.heavy, fontSize: 14 },
  storyHeaderInfo: { flex: 1 },
  storyAuthorName: { color: '#FFFFFF', fontSize: 15, fontFamily: FONTS.bold },
  storyTimestamp: { color: 'rgba(255, 255, 255, 0.75)', fontSize: 12, fontFamily: FONTS.regular },
  storyIconBtn: { padding: 8 },
  storyCenterCanvas: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
  storyLargeText: { fontSize: 28, fontFamily: FONTS.heavy, color: '#FFFFFF', textAlign: 'center', lineHeight: 40 },
  storyFullImage: { width: '100%', height: '100%' },
  storyBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: 12 },
  storyCaptionPill: {
    alignSelf: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
    maxWidth: '90%',
    marginBottom: 12,
  },
  storyCaptionPillText: { color: '#FFFFFF', fontSize: 15, fontFamily: FONTS.semibold, textAlign: 'center' },
  ownerViewBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  ownerViewText: { color: '#FFFFFF', fontSize: 14, fontFamily: FONTS.semibold },
  storyReplyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderRadius: 26,
    paddingLeft: 18,
    paddingRight: 6,
    height: 50,
  },
  storyReplyInput: { flex: 1, color: '#FFFFFF', fontSize: 15, fontFamily: FONTS.regular },
  storyReplyBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },

  /* text composer */
  textStatusContainer: { flex: 1, justifyContent: 'space-between' },
  textStatusHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  charCount: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontFamily: FONTS.semibold },
  textStatusInputWrapper: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 },
  textStatusLargeInput: { fontFamily: FONTS.heavy, color: '#FFFFFF', textAlign: 'center', width: '100%' },
  textStatusBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  paletteRow: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', paddingRight: 12 },
  paletteDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    marginRight: 8,
    marginVertical: 4,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  paletteDotActive: { borderColor: '#FFFFFF', transform: [{ scale: 1.15 }] },
  textStatusSendBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: t.brand,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
  },
});