import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  StatusBar,
  Animated,
  Share,
  Linking,
  Pressable,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import CustomIcon from '../components/CustomIcon';
import GlassBackdrop from '../components/GlassBackdrop';
import HeaderBack from '../components/HeaderBack';
import { tabBarClearance, FAB_GAP } from '../components/tabBarLayout';
import KeyboardAvoider from '../components/KeyboardAvoider';
import {
  getMeetingsApi,
  createMeetingApi,
  updateMeetingApi,
  deleteMeetingApi,
  checkMeetingConflictsApi,
  MEETING_OFFLINE_MESSAGE,
} from '../services/api';
import { localStorageService } from '../services/localStorage';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { serverDate } from '../services/time';
import { appAlert } from '../services/dialog';
import { FONTS } from '../theme/fonts';
import { TYPE } from '../theme/theme';

/* ----------------------------- constants ----------------------------- */

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DURATIONS = [15, 30, 45, 60, 90, 120];
const TITLE_PRESETS = ['1:1 sync', 'Project review', 'Team standup', 'Client call'];
const TIME_PRESETS = [
  { h: '09', m: '00', ap: 'AM' },
  { h: '11', m: '00', ap: 'AM' },
  { h: '02', m: '00', ap: 'PM' },
  { h: '04', m: '30', ap: 'PM' },
];
const DEFAULT_LOCATION = 'Flick Virtual Room';

/* ------------------------------ helpers ------------------------------ */

const getLocalDateString = (d = new Date()) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// "2026-10-22" becomes a local Date, or null when invalid
const parseDateStr = (str) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || '').trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
};

const addDays = (str, n) => {
  const d = parseDateStr(str) || new Date();
  d.setDate(d.getDate() + n);
  return getLocalDateString(d);
};

const prettyDate = (str, opts) => {
  const d = parseDateStr(str);
  return d ? d.toLocaleDateString([], opts) : 'Pick a date';
};

const meetingDateKey = (m) => {
  if (!m?.start_time) return null;
  const d = serverDate(m.start_time);
  return isNaN(d.getTime()) ? String(m.start_time).slice(0, 10) : getLocalDateString(d);
};

const formatMeetingTime = (iso) => {
  if (!iso) return '';
  const d = serverDate(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
};

const meetingEndMs = (m) => {
  const start = serverDate(m.start_time).getTime();
  if (m.end_time) {
    const e = serverDate(m.end_time).getTime();
    if (!isNaN(e)) return e;
  }
  return start + (m.duration_minutes || 30) * 60000;
};

// live / soon / later / done, with a friendly label
const getMeetingState = (m, now) => {
  const start = serverDate(m.start_time).getTime();
  if (isNaN(start)) return { key: 'later', label: null };
  const end = meetingEndMs(m);
  if (now >= start && now < end) return { key: 'live', label: 'Live now' };
  if (now >= end) return { key: 'done', label: 'Ended' };
  const mins = Math.max(1, Math.round((start - now) / 60000));
  if (mins < 60) return { key: 'soon', label: `In ${mins} min` };
  if (mins < 24 * 60) {
    const h = Math.floor(mins / 60);
    const r = mins % 60;
    return { key: 'later', label: `In ${h}h${r ? ` ${r}m` : ''}` };
  }
  return { key: 'later', label: null };
};

// turns the form fields into a start and end Date, or null when something is invalid
const buildRange = (dateStr, hourStr, minStr, ampm, durationMins) => {
  const day = parseDateStr(dateStr);
  let h = parseInt(hourStr, 10);
  const mn = parseInt(minStr, 10);
  if (!day || !(h >= 1 && h <= 12) || !(mn >= 0 && mn <= 59)) return null;
  if (ampm === 'PM' && h < 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, mn);
  return { start, end: new Date(start.getTime() + durationMins * 60000) };
};

const pad2 = (v) => String(v).padStart(2, '0');

// A "Location or room link" that is a web address doubles as the meeting's Join link
const isWebLink = (text) => /^https?:\/\/\S+$/i.test(String(text || '').trim());

// Grows the small card and sheet icon buttons' touch area to about 44px
const ICON_HIT_SLOP = { top: 6, bottom: 6, left: 4, right: 4 };
const CLOSE_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

/* ---------------------------- small pieces --------------------------- */

function Field({ label, children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.field}>
      <Text style={styles.inputLabel}>{label}</Text>
      {children}
    </View>
  );
}

function Chip({ label, active, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

/* ------------------------------- screen ------------------------------ */

export default function MeetingsScreen({ navigation, route }) {
  // All hooks run unconditionally, in the same order, on every render.
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [selectedDate, setSelectedDate] = useState(() => getLocalDateString());
  const [currentMonth, setCurrentMonth] = useState(() => new Date());
  const [calExpanded, setCalExpanded] = useState(true);
  const [meetings, setMeetings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // form state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [meetingDate, setMeetingDate] = useState(() => getLocalDateString());
  const [startHour, setStartHour] = useState('03');
  const [startMinute, setStartMinute] = useState('00');
  const [startAmPm, setStartAmPm] = useState('PM');
  const [durationMins, setDurationMins] = useState(30);
  const [location, setLocation] = useState(DEFAULT_LOCATION);
  const [saving, setSaving] = useState(false);
  const [conflictWarning, setConflictWarning] = useState(null);

  // toast
  const [toast, setToast] = useState('');
  const toastAnim = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef(null);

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

  // keeps "In 25 min" and "Live now" labels fresh
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  // jump to a date passed in through navigation
  useEffect(() => {
    const incoming = route?.params?.selectedDate;
    if (incoming) {
      setSelectedDate(incoming);
      const d = parseDateStr(incoming) || new Date(incoming);
      if (d && !isNaN(d.getTime())) setCurrentMonth(d);
    }
  }, [route?.params?.selectedDate]);

  /* ---- data ---- */
  const loadMeetings = useCallback(async () => {
    try {
      const cached = await localStorageService.getMeetingsLocal();
      if (cached && cached.length > 0) setMeetings(cached);
    } catch (_) { }
    // Show the calendar now; the server refresh below updates it in the background
    setLoading(false);

    try {
      const live = await getMeetingsApi();
      if (live && Array.isArray(live)) setMeetings(live);
    } catch (e) {
      console.warn('Failed to load meetings from cloud:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadMeetings();
    }, [loadMeetings])
  );

  const handleRefresh = () => {
    setRefreshing(true);
    loadMeetings();
  };

  /* ---- derived ---- */
  const activeMeetings = useMemo(
    () => meetings.filter((m) => m?.start_time && m.status !== 'CANCELLED'),
    [meetings]
  );

  const countByDate = useMemo(() => {
    const map = {};
    activeMeetings.forEach((m) => {
      const key = meetingDateKey(m);
      if (key) map[key] = (map[key] || 0) + 1;
    });
    return map;
  }, [activeMeetings]);

  const filteredMeetings = useMemo(
    () =>
      activeMeetings
        .filter((m) => meetingDateKey(m) === selectedDate)
        .sort((a, b) => serverDate(a.start_time).getTime() - serverDate(b.start_time).getTime()),
    [activeMeetings, selectedDate]
  );

  const nextMeeting = useMemo(
    () =>
      activeMeetings
        .filter((m) => meetingEndMs(m) > now)
        .sort((a, b) => serverDate(a.start_time).getTime() - serverDate(b.start_time).getTime())[0] || null,
    [activeMeetings, now]
  );

  const todayStr = getLocalDateString(new Date(now));

  /* ---- calendar helpers ---- */
  const focusDate = (dateStr) => {
    setSelectedDate(dateStr);
    const d = parseDateStr(dateStr);
    if (d) setCurrentMonth(d);
  };

  const handleJumpToToday = () => focusDate(getLocalDateString());

  const shiftCalendar = (dir) => {
    if (calExpanded) {
      setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + dir, 1));
    } else {
      focusDate(addDays(selectedDate, dir * 7));
    }
  };

  const titleDate = calExpanded ? currentMonth : parseDateStr(selectedDate) || currentMonth;

  const visibleDays = useMemo(() => {
    if (calExpanded) {
      const year = currentMonth.getFullYear();
      const month = currentMonth.getMonth();
      const lead = new Date(year, month, 1).getDay();
      const total = new Date(year, month + 1, 0).getDate();
      const cells = Array.from({ length: lead }, (_, i) => ({ key: `e${i}`, empty: true }));
      for (let day = 1; day <= total; day++) {
        cells.push({ key: `${year}-${pad2(month + 1)}-${pad2(day)}`, day, dateStr: `${year}-${pad2(month + 1)}-${pad2(day)}` });
      }
      return cells;
    }
    const sel = parseDateStr(selectedDate) || new Date();
    const start = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() - sel.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const dateStr = getLocalDateString(d);
      return { key: dateStr, day: d.getDate(), dateStr };
    });
  }, [calExpanded, currentMonth, selectedDate]);

  /* ---- form ---- */
  const resetForm = (dateStr) => {
    setTitle('');
    setDescription('');
    setMeetingDate(dateStr);
    setStartHour('03');
    setStartMinute('00');
    setStartAmPm('PM');
    setDurationMins(30);
    setLocation(DEFAULT_LOCATION);
    setConflictWarning(null);
  };

  const openCreateModal = () => {
    setEditingMeeting(null);
    resetForm(selectedDate);
    setModalVisible(true);
  };

  const openEditModal = (meeting) => {
    setEditingMeeting(meeting);
    setTitle(meeting.title || '');
    setDescription(meeting.description || '');
    setMeetingDate(meetingDateKey(meeting) || selectedDate);

    const dt = serverDate(meeting.start_time);
    if (!isNaN(dt.getTime())) {
      let h = dt.getHours();
      const ap = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      setStartHour(pad2(h));
      setStartMinute(pad2(dt.getMinutes()));
      setStartAmPm(ap);
    } else {
      setStartHour('03');
      setStartMinute('00');
      setStartAmPm('PM');
    }

    setDurationMins(meeting.duration_minutes || 30);
    setLocation(meeting.location || DEFAULT_LOCATION);
    setConflictWarning(null);
    setModalVisible(true);
  };

  const closeModal = () => setModalVisible(false);

  // live conflict check, debounced so it doesn't fire on every keystroke
  useEffect(() => {
    if (!modalVisible) return undefined;
    const range = buildRange(meetingDate, startHour, startMinute, startAmPm, durationMins);
    if (!range) {
      setConflictWarning(null);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await checkMeetingConflictsApi(
          range.start.toISOString(),
          range.end.toISOString(),
          editingMeeting?.id
        );
        if (cancelled) return;
        if (res?.has_conflict && res.conflicts?.length > 0) {
          const names = res.conflicts.map((c) => `“${c.title}”`).join(', ');
          setConflictWarning(`This overlaps with ${names}.`);
        } else {
          setConflictWarning(null);
        }
      } catch (_) {
        if (!cancelled) setConflictWarning(null);
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [modalVisible, meetingDate, startHour, startMinute, startAmPm, durationMins, editingMeeting]);

  // The join link to save: a typed http(s) location becomes the link; a link that came from
  // somewhere else (e.g. Flick Web) is kept; one that only came from the old location is cleared.
  const resolveMeetingLink = (loc) => {
    if (isWebLink(loc)) return loc;
    const prevLink = editingMeeting?.meeting_link || null;
    if (prevLink && prevLink !== editingMeeting?.location) return prevLink;
    // '' (not null) so the server clears it on update; null means "no link" on create
    return editingMeeting ? '' : null;
  };

  const handleSaveMeeting = () => {
    if (!title.trim()) {
      appAlert('Title needed', 'Give your meeting a title.');
      return;
    }
    const range = buildRange(meetingDate, startHour, startMinute, startAmPm, durationMins);
    if (!range) {
      appAlert('Check the time', 'Use an hour from 1 to 12 and minutes from 0 to 59.');
      return;
    }

    // Starting in the past is almost always a slip (wrong AM/PM or day): ask first. When editing,
    // only ask if the start time was changed, so renaming an old meeting doesn't nag.
    const startChanged =
      !editingMeeting || serverDate(editingMeeting.start_time).getTime() !== range.start.getTime();
    if (startChanged && range.start.getTime() < Date.now()) {
      appAlert(
        'This time has already passed',
        `${prettyDate(meetingDate, { weekday: 'short', month: 'short', day: 'numeric' })} at ${formatMeetingTime(
          range.start.toISOString()
        )} is in the past. Save it anyway?`,
        [
          { text: 'Change time', style: 'cancel' },
          { text: editingMeeting ? 'Save anyway' : 'Schedule anyway', onPress: () => saveMeeting(range) },
        ]
      );
      return;
    }
    saveMeeting(range);
  };

  const saveMeeting = async (range) => {
    setSaving(true);
    const loc = location.trim() || DEFAULT_LOCATION;
    const payload = {
      title: title.trim(),
      description: description.trim(),
      start_time: range.start.toISOString(),
      end_time: range.end.toISOString(),
      duration_minutes: durationMins,
      timezone: 'UTC',
      location: loc,
      // No placeholder link: Join only appears for meetings that have a real one
      meeting_link: resolveMeetingLink(loc),
      status: 'SCHEDULED',
    };

    try {
      // Both throw when offline or refused, and then nothing changes locally
      if (editingMeeting) await updateMeetingApi(editingMeeting.id, payload);
      else await createMeetingApi(payload);
      setModalVisible(false);
      focusDate(meetingDate);
      showToast(editingMeeting ? 'Meeting updated' : 'Meeting scheduled');
      loadMeetings();
    } catch (e) {
      // The sheet stays open with everything typed, so they can try again
      appAlert('Couldn’t save', e?.message || MEETING_OFFLINE_MESSAGE);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMeeting = (meeting) => {
    appAlert('Cancel this meeting?', `“${meeting.title}” will be removed from your agenda.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel meeting',
        style: 'destructive',
        onPress: async () => {
          // Removed from the list only once the server has deleted it
          try {
            await deleteMeetingApi(meeting.id);
            setMeetings((prev) => prev.filter((m) => m.id !== meeting.id));
            showToast('Meeting cancelled');
            loadMeetings();
          } catch (e) {
            appAlert('Couldn’t cancel the meeting', e?.message || MEETING_OFFLINE_MESSAGE);
          }
        },
      },
    ]);
  };

  const handleJoin = (meeting) => {
    if (!meeting?.meeting_link) return;
    Linking.openURL(meeting.meeting_link).catch(() => showToast('Couldn’t open the link'));
  };

  const handleShare = async (meeting) => {
    const when = `${prettyDate(meetingDateKey(meeting), { weekday: 'short', month: 'short', day: 'numeric' })}, ${formatMeetingTime(
      meeting.start_time
    )} to ${formatMeetingTime(meeting.end_time)}`;
    const link = meeting.meeting_link ? `\nJoin: ${meeting.meeting_link}` : '';
    try {
      await Share.share({ message: `${meeting.title}\n${when}${link}` });
    } catch (_) {
      showToast('Couldn’t open the share sheet');
    }
  };

  const cleanDigits = (v) => v.replace(/[^0-9]/g, '').slice(0, 2);
  const settleHour = () => {
    const n = parseInt(startHour, 10);
    setStartHour(pad2(Number.isNaN(n) ? 12 : Math.min(12, Math.max(1, n))));
  };
  const settleMinute = () => {
    const n = parseInt(startMinute, 10);
    setStartMinute(pad2(Number.isNaN(n) ? 0 : Math.min(59, Math.max(0, n))));
  };

  /* ------------------------------ render ------------------------------ */

  const nextState = nextMeeting ? getMeetingState(nextMeeting, now) : null;

  const renderDayCell = (cell) => {
    if (cell.empty) return <View key={cell.key} style={styles.dayEmpty} />;
    const isSelected = cell.dateStr === selectedDate;
    const isToday = cell.dateStr === todayStr;
    const count = countByDate[cell.dateStr] || 0;
    return (
      <TouchableOpacity
        key={cell.key}
        style={styles.dayCellWrap}
        activeOpacity={0.7}
        onPress={() => setSelectedDate(cell.dateStr)}
      >
        <View
          style={[
            styles.dayCell,
            isToday && !isSelected && styles.dayCellToday,
            isSelected && styles.dayCellSelected,
          ]}
        >
          <Text
            style={[
              styles.dayNumber,
              isToday && !isSelected && { color: theme.brandStrong, fontFamily: FONTS.heavy },
              isSelected && styles.dayNumberSelected,
            ]}
          >
            {cell.day}
          </Text>
          <View style={styles.dotRow}>
            {Array.from({ length: Math.min(count, 3) }).map((_, i) => (
              <View key={i} style={[styles.dot, isSelected && { backgroundColor: theme.brandText }]} />
            ))}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const stateColors = {
    live: { bg: theme.successSoft, fg: theme.success, bar: theme.success },
    soon: { bg: theme.brandSoft, fg: theme.brandStrong, bar: theme.brand },
    later: { bg: theme.surfaceAlt, fg: theme.muted, bar: theme.brand },
    done: { bg: theme.surfaceAlt, fg: theme.muted, bar: theme.track },
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
      <StatusBar barStyle={theme.statusBar} backgroundColor={theme.header} />

      {/* ------------ header ------------ */}
      <View style={styles.header}>
        <HeaderBack navigation={navigation} />
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Meetings</Text>
          <Text style={styles.headerSubtitle}>
            {prettyDate(selectedDate, { weekday: 'long', month: 'long', day: 'numeric' })}
          </Text>
        </View>
        <TouchableOpacity style={styles.todayButton} onPress={handleJumpToToday} activeOpacity={0.8}>
          <CustomIcon name="calendar" size={14} color={theme.brandText} />
          <Text style={styles.todayButtonText}>Today</Text>
        </TouchableOpacity>
      </View>

      {/* up next card */}
      {nextMeeting && (
        <TouchableOpacity
          style={styles.upNext}
          activeOpacity={0.85}
          onPress={() => focusDate(meetingDateKey(nextMeeting) || selectedDate)}
        >
          <View style={styles.upNextIcon}>
            <CustomIcon name="clock" size={18} color={theme.brandText} />
          </View>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.upNextLabel}>
              {nextState?.key === 'live' ? 'Happening now' : 'Up next'}
              {nextState?.label && nextState.key !== 'live' ? `  ·  ${nextState.label}` : ''}
            </Text>
            <Text style={styles.upNextTitle} numberOfLines={1}>
              {nextMeeting.title}
            </Text>
            <Text style={styles.upNextTime} numberOfLines={1}>
              {formatMeetingTime(nextMeeting.start_time)} to {formatMeetingTime(nextMeeting.end_time)}
            </Text>
          </View>
          {nextMeeting.meeting_link ? (
            <TouchableOpacity style={styles.upNextJoin} onPress={() => handleJoin(nextMeeting)} activeOpacity={0.85}>
              <CustomIcon name="video" size={15} color={theme.brandText} />
              <Text style={styles.upNextJoinText}>Join</Text>
            </TouchableOpacity>
          ) : (
            <CustomIcon name="chevron-right" size={18} color={theme.headerMuted} />
          )}
        </TouchableOpacity>
      )}

      {/* ------------ body ------------ */}
      <View style={styles.body}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingTop: 16, paddingBottom: 170 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={theme.brand} colors={[theme.brand]} progressBackgroundColor={theme.surface} />
          }
        >
          {/* calendar */}
          <View style={styles.calendarCard}>
            <View style={styles.calHeader}>
              <TouchableOpacity
                onPress={() => shiftCalendar(-1)}
                style={styles.calArrow}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={calExpanded ? 'Previous month' : 'Previous week'}
              >
                <CustomIcon name="chevron-left" size={20} color={theme.text} />
              </TouchableOpacity>
              <TouchableOpacity activeOpacity={0.7} onPress={() => setCalExpanded((v) => !v)} style={styles.calTitleBtn}>
                <Text style={styles.calTitle}>
                  {MONTHS_FULL[titleDate.getMonth()]} {titleDate.getFullYear()}
                </Text>
                <Text style={styles.calToggleHint}>{calExpanded ? 'Show week' : 'Show month'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => shiftCalendar(1)}
                style={styles.calArrow}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={calExpanded ? 'Next month' : 'Next week'}
              >
                <CustomIcon name="chevron-right" size={20} color={theme.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.weekdayRow}>
              {DAYS_SHORT.map((d) => (
                <Text key={d} style={styles.weekdayText}>
                  {d}
                </Text>
              ))}
            </View>
            <View style={styles.grid}>{visibleDays.map(renderDayCell)}</View>
          </View>

          {/* agenda header */}
          <View style={styles.agendaHeader}>
            <View style={styles.agendaTitleGroup}>
              <Text style={styles.agendaTitle}>Agenda</Text>
              <View style={styles.badgePill}>
                <Text style={styles.badgeText}>{filteredMeetings.length}</Text>
              </View>
            </View>
          </View>

          {/* meetings */}
          {loading ? (
            <View style={styles.loading}>
              <ActivityIndicator size="small" color={theme.brand} />
            </View>
          ) : filteredMeetings.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIcon}>
                <CustomIcon name="calendar" size={32} color={theme.brand} />
              </View>
              <Text style={styles.emptyTitle}>Nothing scheduled</Text>
              <Text style={styles.emptySub}>
                {selectedDate === todayStr ? 'Your day is clear.' : 'This day is clear.'} Schedule a meeting with the button below.
              </Text>
              <TouchableOpacity style={styles.emptyBtn} onPress={openCreateModal} activeOpacity={0.85}>
                <CustomIcon name="plus" size={16} color={theme.brandText} />
                <Text style={styles.emptyBtnText}>Schedule a meeting</Text>
              </TouchableOpacity>
            </View>
          ) : (
            filteredMeetings.map((item) => {
              const state = getMeetingState(item, now);
              const colors = stateColors[state.key];
              const startLabel = formatMeetingTime(item.start_time);
              return (
                <View key={String(item.id)} style={styles.meetingRow}>
                  <View style={styles.timeCol}>
                    <Text style={[styles.timeColMain, state.key === 'done' && { color: theme.muted }]}>
                      {startLabel.replace(/\s?(AM|PM)/i, '')}
                    </Text>
                    <Text style={styles.timeColSub}>{(startLabel.match(/AM|PM/i) || [''])[0]}</Text>
                  </View>

                  <View style={styles.meetingCard}>
                    <View style={[styles.cardAccent, { backgroundColor: colors.bar }]} />
                    <View style={styles.cardBody}>
                      <View style={styles.cardTop}>
                        <View style={styles.timeTag}>
                          <CustomIcon name="clock" size={13} color={theme.brandStrong} />
                          <Text style={styles.timeTagText}>
                            {startLabel} to {formatMeetingTime(item.end_time)}
                          </Text>
                        </View>
                        {!!state.label && (
                          <View style={[styles.statePill, { backgroundColor: colors.bg }]}>
                            <Text style={[styles.statePillText, { color: colors.fg }]}>{state.label}</Text>
                          </View>
                        )}
                      </View>

                      <Text style={[styles.meetingTitle, state.key === 'done' && { color: theme.muted }]} numberOfLines={2}>
                        {item.title}
                      </Text>
                      {!!item.description && (
                        <Text style={styles.meetingDesc} numberOfLines={2}>
                          {item.description}
                        </Text>
                      )}

                      {item.meeting_link ? (
                        <View style={styles.linkRow}>
                          <CustomIcon name="link" size={13} color={theme.info} />
                          <Text style={styles.linkText} numberOfLines={1}>
                            {item.meeting_link}
                          </Text>
                        </View>
                      ) : item.location ? (
                        <View style={styles.linkRow}>
                          <CustomIcon name="map-pin" size={13} color={theme.muted} />
                          <Text style={styles.locationText} numberOfLines={1}>
                            {item.location}
                          </Text>
                        </View>
                      ) : null}

                      <View style={styles.cardFooter}>
                        <View style={styles.durationChip}>
                          <Text style={styles.durationChipText}>{item.duration_minutes || 30} min</Text>
                        </View>
                        <View style={styles.footerActions}>
                          {!!item.meeting_link && state.key !== 'done' && (
                            <TouchableOpacity style={styles.joinBtn} onPress={() => handleJoin(item)} activeOpacity={0.85}>
                              <CustomIcon name="video" size={14} color={theme.brandText} />
                              <Text style={styles.joinBtnText}>Join</Text>
                            </TouchableOpacity>
                          )}
                          <TouchableOpacity
                            style={styles.iconBtn}
                            onPress={() => handleShare(item)}
                            hitSlop={ICON_HIT_SLOP}
                            accessibilityRole="button"
                            accessibilityLabel={`Share ${item.title}`}
                          >
                            <CustomIcon name="share-2" size={16} color={theme.muted} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.iconBtn}
                            onPress={() => openEditModal(item)}
                            hitSlop={ICON_HIT_SLOP}
                            accessibilityRole="button"
                            accessibilityLabel={`Edit ${item.title}`}
                          >
                            <CustomIcon name="edit" size={16} color={theme.muted} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.iconBtn}
                            onPress={() => handleDeleteMeeting(item)}
                            hitSlop={ICON_HIT_SLOP}
                            accessibilityRole="button"
                            accessibilityLabel={`Cancel ${item.title}`}
                          >
                            <CustomIcon name="trash" size={16} color={theme.danger} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>

      {/* ------------ floating button ------------ */}
      <TouchableOpacity
        style={[styles.fab, { bottom: tabBarClearance(insets) + FAB_GAP }]}
        activeOpacity={0.85}
        onPress={openCreateModal}
        accessibilityRole="button"
        accessibilityLabel="Schedule a meeting"
      >
        <CustomIcon name="plus" size={26} color={theme.brandText} />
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

      {/* ============ schedule / edit sheet ============ */}
      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={closeModal}>
        <KeyboardAvoider style={styles.modalRoot} bottomInset={insets.bottom}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeModal}>
            <View style={styles.modalBackdrop} />
          </Pressable>

          <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
            <View style={styles.grabber} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{editingMeeting ? 'Edit meeting' : 'New meeting'}</Text>
              <TouchableOpacity
                onPress={closeModal}
                style={styles.sheetClose}
                hitSlop={CLOSE_HIT_SLOP}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <CustomIcon name="close" size={20} color={theme.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {!!conflictWarning && (
                <View style={styles.conflictBanner}>
                  <Text style={styles.conflictText}>{conflictWarning}</Text>
                </View>
              )}

              <Field label="Title">
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Project review"
                  placeholderTextColor={theme.placeholder}
                  value={title}
                  onChangeText={setTitle}
                />
                <View style={styles.chipRow}>
                  {TITLE_PRESETS.map((p) => (
                    <Chip key={p} label={p} active={title === p} onPress={() => setTitle(p)} />
                  ))}
                </View>
              </Field>

              <Field label="Date">
                <View style={styles.dateStepper}>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => setMeetingDate((d) => addDays(d, -1))}
                    accessibilityRole="button"
                    accessibilityLabel="Previous day"
                  >
                    <CustomIcon name="chevron-left" size={20} color={theme.text} />
                  </TouchableOpacity>
                  <Text style={styles.dateStepperText}>
                    {prettyDate(meetingDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                  </Text>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => setMeetingDate((d) => addDays(d, 1))}
                    accessibilityRole="button"
                    accessibilityLabel="Next day"
                  >
                    <CustomIcon name="chevron-right" size={20} color={theme.text} />
                  </TouchableOpacity>
                </View>
                <View style={styles.chipRow}>
                  <Chip label="Today" active={meetingDate === todayStr} onPress={() => setMeetingDate(todayStr)} />
                  <Chip label="Tomorrow" active={meetingDate === addDays(todayStr, 1)} onPress={() => setMeetingDate(addDays(todayStr, 1))} />
                  <Chip label="Next week" active={meetingDate === addDays(todayStr, 7)} onPress={() => setMeetingDate(addDays(todayStr, 7))} />
                </View>
              </Field>

              <Field label="Start time">
                <View style={styles.timeRow}>
                  <TextInput
                    style={[styles.input, styles.timeInput]}
                    placeholder="03"
                    placeholderTextColor={theme.placeholder}
                    keyboardType="number-pad"
                    maxLength={2}
                    value={startHour}
                    onChangeText={(v) => setStartHour(cleanDigits(v))}
                    onBlur={settleHour}
                  />
                  <Text style={styles.colon}>:</Text>
                  <TextInput
                    style={[styles.input, styles.timeInput]}
                    placeholder="00"
                    placeholderTextColor={theme.placeholder}
                    keyboardType="number-pad"
                    maxLength={2}
                    value={startMinute}
                    onChangeText={(v) => setStartMinute(cleanDigits(v))}
                    onBlur={settleMinute}
                  />
                  <View style={styles.amPmGroup}>
                    {['AM', 'PM'].map((ap) => (
                      <TouchableOpacity
                        key={ap}
                        style={[styles.amPmBtn, startAmPm === ap && styles.amPmBtnActive]}
                        onPress={() => setStartAmPm(ap)}
                      >
                        <Text style={[styles.amPmText, startAmPm === ap && styles.amPmTextActive]}>{ap}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <View style={styles.chipRow}>
                  {TIME_PRESETS.map((t) => (
                    <Chip
                      key={`${t.h}${t.m}${t.ap}`}
                      label={`${parseInt(t.h, 10)}:${t.m} ${t.ap}`}
                      active={startHour === t.h && startMinute === t.m && startAmPm === t.ap}
                      onPress={() => {
                        setStartHour(t.h);
                        setStartMinute(t.m);
                        setStartAmPm(t.ap);
                      }}
                    />
                  ))}
                </View>
              </Field>

              <Field label="Duration">
                <View style={styles.chipRow}>
                  {DURATIONS.map((m) => (
                    <Chip
                      key={m}
                      label={m >= 60 ? `${m / 60 === Math.floor(m / 60) ? m / 60 : (m / 60).toFixed(1)} hr` : `${m} min`}
                      active={durationMins === m}
                      onPress={() => setDurationMins(m)}
                    />
                  ))}
                </View>
              </Field>

              <Field label="Location or room link">
                <TextInput
                  style={styles.input}
                  placeholder={DEFAULT_LOCATION}
                  placeholderTextColor={theme.placeholder}
                  value={location}
                  onChangeText={setLocation}
                />
                {isWebLink(location) && (
                  <Text style={styles.fieldHint}>This link gets a Join button on the meeting.</Text>
                )}
              </Field>

              <Field label="Agenda (optional)">
                <TextInput
                  style={[styles.input, styles.textArea]}
                  placeholder="Goals and topics to cover…"
                  placeholderTextColor={theme.placeholder}
                  multiline
                  value={description}
                  onChangeText={setDescription}
                />
              </Field>
            </ScrollView>

            <View style={styles.sheetFooter}>
              <TouchableOpacity style={styles.cancelBtn} onPress={closeModal}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleSaveMeeting} disabled={saving} activeOpacity={0.85}>
                {saving ? (
                  <ActivityIndicator size="small" color={theme.brandText} />
                ) : (
                  <Text style={styles.saveBtnText}>{editingMeeting ? 'Save changes' : 'Schedule meeting'}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoider>
      </Modal>
    </SafeAreaView>
  );
}

/* ------------------------------- styles ------------------------------ */

const makeStyles = (t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.header },

    /* header */
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 18,
      paddingTop: 10,
      paddingBottom: 14,
      backgroundColor: 'transparent', // the glowing GlassBackdrop shows through
    },
    headerTitle: { ...TYPE.title, color: t.headerText },
    headerSubtitle: { fontSize: 13, fontFamily: FONTS.semibold, color: t.headerMuted, marginTop: 2 },
    todayButton: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.brand,
      paddingHorizontal: 14,
      height: 36,
      borderRadius: 18,
    },
    todayButtonText: { color: t.brandText, fontSize: 13, fontFamily: FONTS.heavy, marginLeft: 6 },

    /* up next */
    upNext: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.glassStrong,
      borderWidth: 1,
      borderColor: t.glassBorder,
      marginHorizontal: 16,
      marginBottom: 16,
      padding: 14,
      borderRadius: 20,
    },
    upNextIcon: {
      width: 42,
      height: 42,
      borderRadius: 14,
      backgroundColor: t.brand,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: 12,
    },
    upNextLabel: { color: t.brand, fontSize: 12, fontFamily: FONTS.bold },
    upNextTitle: { color: t.headerText, fontSize: 16, fontFamily: FONTS.heavy, marginTop: 2 },
    upNextTime: { color: t.headerMuted, fontSize: 12, fontFamily: FONTS.regular, marginTop: 2 },
    upNextJoin: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.brand,
      paddingHorizontal: 14,
      height: 38,
      borderRadius: 19,
    },
    upNextJoinText: { color: t.brandText, fontFamily: FONTS.heavy, fontSize: 13, marginLeft: 6 },

    /* body */
    body: {
      flex: 1,
      backgroundColor: t.canvas,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      overflow: 'hidden',
    },

    /* calendar */
    calendarCard: {
      backgroundColor: t.surface,
      marginHorizontal: 16,
      borderRadius: 22,
      paddingVertical: 12,
      paddingHorizontal: 8,
      shadowColor: t.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 6,
      elevation: 2,
    },
    calHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, marginBottom: 8 },
    calArrow: { padding: 6 },
    calTitleBtn: { alignItems: 'center' },
    calTitle: { fontSize: 17, fontFamily: FONTS.heavy, color: t.text },
    calToggleHint: { fontSize: 11, fontFamily: FONTS.regular, color: t.muted, marginTop: 1 },
    weekdayRow: { flexDirection: 'row' },
    weekdayText: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 12, fontFamily: FONTS.semibold, color: t.muted, paddingBottom: 6 },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    dayEmpty: { width: `${100 / 7}%`, height: 46 },
    dayCellWrap: { width: `${100 / 7}%`, height: 46, alignItems: 'center', justifyContent: 'center' },
    dayCell: { width: 40, height: 42, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    dayCellToday: { borderWidth: 1.5, borderColor: t.brand },
    dayCellSelected: { backgroundColor: t.brand },
    dayNumber: { fontSize: 14, fontFamily: FONTS.semibold, color: t.text },
    dayNumberSelected: { color: t.brandText, fontFamily: FONTS.heavy },
    dotRow: { flexDirection: 'row', height: 5, marginTop: 2 },
    dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: t.brand, marginHorizontal: 1 },

    /* agenda */
    agendaHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 20,
      paddingTop: 22,
      paddingBottom: 10,
    },
    agendaTitleGroup: { flexDirection: 'row', alignItems: 'center' },
    agendaTitle: { fontSize: 18, fontFamily: FONTS.heavy, color: t.text },
    badgePill: { backgroundColor: t.border, paddingHorizontal: 9, paddingVertical: 2, borderRadius: 10, marginLeft: 8 },
    badgeText: { fontSize: 12, fontFamily: FONTS.heavy, color: t.text },
    loading: { paddingVertical: 40, alignItems: 'center' },

    emptyCard: {
      backgroundColor: t.surface,
      marginHorizontal: 16,
      borderRadius: 22,
      padding: 26,
      alignItems: 'center',
      marginTop: 4,
    },
    emptyIcon: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: t.brandSoft,
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 14,
    },
    emptyTitle: { fontSize: 17, fontFamily: FONTS.heavy, color: t.text, marginBottom: 6 },
    emptySub: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, textAlign: 'center', lineHeight: 19, marginBottom: 18 },
    emptyBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.brand,
      paddingHorizontal: 20,
      height: 44,
      borderRadius: 22,
    },
    emptyBtnText: { color: t.brandText, fontSize: 14, fontFamily: FONTS.heavy, marginLeft: 6 },

    meetingRow: { flexDirection: 'row', paddingHorizontal: 16, marginBottom: 12 },
    timeCol: { width: 52, paddingTop: 14, alignItems: 'flex-start' },
    timeColMain: { fontSize: 15, fontFamily: FONTS.heavy, color: t.text },
    timeColSub: { fontSize: 11, fontFamily: FONTS.bold, color: t.muted, marginTop: 1 },
    meetingCard: {
      flex: 1,
      flexDirection: 'row',
      backgroundColor: t.surface,
      borderRadius: 20,
      overflow: 'hidden',
      shadowColor: t.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 5,
      elevation: 2,
    },
    cardAccent: { width: 6 },
    cardBody: { flex: 1, padding: 14 },
    cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    timeTag: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
    timeTagText: { fontSize: 12, fontFamily: FONTS.bold, color: t.brandStrong, marginLeft: 5 },
    statePill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 9, marginLeft: 8 },
    statePillText: { fontSize: 11, fontFamily: FONTS.heavy },
    meetingTitle: { fontSize: 16, fontFamily: FONTS.heavy, color: t.text, marginBottom: 4 },
    meetingDesc: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, lineHeight: 18, marginBottom: 8 },
    linkRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
    linkText: { fontSize: 12, color: t.info, fontFamily: FONTS.semibold, marginLeft: 6, flexShrink: 1 },
    locationText: { fontSize: 12, fontFamily: FONTS.regular, color: t.muted, marginLeft: 6, flexShrink: 1 },
    cardFooter: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.border,
      paddingTop: 10,
      marginTop: 2,
    },
    durationChip: { backgroundColor: t.surfaceAlt, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
    durationChipText: { fontSize: 11, fontFamily: FONTS.bold, color: t.muted },
    footerActions: { flexDirection: 'row', alignItems: 'center' },
    joinBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.brand,
      paddingHorizontal: 12,
      height: 30,
      borderRadius: 15,
      marginRight: 6,
    },
    joinBtnText: { color: t.brandText, fontSize: 12, fontFamily: FONTS.heavy, marginLeft: 5 },
    iconBtn: { padding: 9 }, // 34px; ICON_HIT_SLOP takes the touch area to about 44px

    fab: {
      position: 'absolute',
      right: 20,
      width: 60,
      height: 60,
      borderRadius: 30,
      backgroundColor: t.brand,
      justifyContent: 'center',
      alignItems: 'center',
      shadowColor: t.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 6,
      elevation: 7,
    },

    toast: {
      position: 'absolute',
      alignSelf: 'center',
      backgroundColor: t.inverseSurface,
      paddingHorizontal: 18,
      paddingVertical: 11,
      borderRadius: 22,
    },
    toastText: { color: t.inverseText, fontSize: 14, fontFamily: FONTS.semibold },

    /* sheet */
    modalRoot: { flex: 1, justifyContent: 'flex-end' },
    modalBackdrop: { flex: 1, backgroundColor: t.overlay },
    sheet: {
      height: '90%',
      backgroundColor: t.elevated,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      paddingHorizontal: 20,
      paddingTop: 10,
    },
    grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: t.border, marginBottom: 12 },
    sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
    sheetTitle: { fontSize: 20, fontFamily: FONTS.heavy, color: t.text },
    sheetClose: { padding: 6 },
    conflictBanner: {
      backgroundColor: t.brandSoft,
      borderColor: t.brand,
      borderWidth: 1,
      padding: 11,
      borderRadius: 12,
      marginTop: 8,
    },
    conflictText: { fontSize: 13, fontFamily: FONTS.semibold, color: t.brandStrong },
    field: { marginTop: 16 },
    inputLabel: { fontSize: 13, fontFamily: FONTS.bold, color: t.text, marginBottom: 8 },
    fieldHint: { fontSize: 12, fontFamily: FONTS.regular, color: t.muted, marginTop: 6 },
    input: {
      backgroundColor: t.surfaceAlt,
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 14,
      paddingHorizontal: 14,
      height: 48,
      fontSize: 15, fontFamily: FONTS.regular,
      color: t.text,
    },
    textArea: { height: 84, paddingTop: 12, textAlignVertical: 'top' },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
    chip: {
      height: 32,
      paddingHorizontal: 13,
      borderRadius: 16,
      backgroundColor: t.surfaceAlt,
      justifyContent: 'center',
      marginRight: 8,
      marginBottom: 6,
    },
    chipActive: { backgroundColor: t.selected },
    chipText: { fontSize: 12, fontFamily: FONTS.bold, color: t.muted },
    chipTextActive: { color: t.selectedText },

    dateStepper: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: t.surfaceAlt,
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 14,
      height: 48,
    },
    stepBtn: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
    dateStepperText: { fontSize: 15, fontFamily: FONTS.bold, color: t.text },

    timeRow: { flexDirection: 'row', alignItems: 'center' },
    timeInput: { width: 64, textAlign: 'center', fontSize: 18, fontFamily: FONTS.heavy },
    colon: { fontSize: 20, fontFamily: FONTS.heavy, color: t.text, marginHorizontal: 8 },
    amPmGroup: { flexDirection: 'row', backgroundColor: t.surfaceAlt, borderRadius: 14, padding: 3, marginLeft: 12 },
    amPmBtn: { paddingHorizontal: 16, height: 40, borderRadius: 11, justifyContent: 'center' },
    amPmBtnActive: { backgroundColor: t.selected },
    amPmText: { fontSize: 13, fontFamily: FONTS.heavy, color: t.muted },
    amPmTextActive: { color: t.selectedText },

    sheetFooter: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      alignItems: 'center',
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.border,
    },
    cancelBtn: { paddingHorizontal: 18, height: 48, justifyContent: 'center' },
    cancelBtnText: { fontSize: 15, fontFamily: FONTS.bold, color: t.muted },
    saveBtn: {
      backgroundColor: t.brand,
      paddingHorizontal: 22,
      height: 48,
      borderRadius: 24,
      minWidth: 160,
      alignItems: 'center',
      justifyContent: 'center',
    },
    saveBtnText: { fontSize: 15, fontFamily: FONTS.heavy, color: t.brandText },
  });