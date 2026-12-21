// Chat screen: one message row (text, photo, voice note, meeting card, reactions, ticks).

import React, { useMemo } from 'react';
import { ActivityIndicator, Text, View, TouchableOpacity, Image } from 'react-native';

import CustomIcon from '../../components/CustomIcon';

import { MiniAvatar, memberColor, systemEventText } from '../../components/GroupBits';

import { LIGHT, usePreferences, useTheme, useThemedStyles } from '../../theme/ThemeProvider';
import { FIXED, SPACE, scaledType } from '../../theme/theme';
import { PopIn } from '../../components/motion';
import { serverDate } from '../../services/time';
import { SwipeToReply } from './ChatControls';
import {
  WAVE_BARS,
  accents,
  clock,
  dayKey,
  dayLabel,
  fmtDuration,
  goMeetings,
  isSameUser,
  localDateString,
  makeWave,
  messageKey,
  renderStatusTicks,
  resolveImageUrl,
  sameRun,
  stripMd,
  wallInk,
  CHAT_THEME,
  PHOTO_STYLE_POLAROID,
  chatThemeNotice,
  loveSignalOf,
  loveSignalTitle,
  vibeBubbleMe,
} from './chatHelpers';
import { makeStyles } from './chatStyles';
import LetterTick from '../../components/LetterTick';
import LetterBubble from './LetterBubble';
import StickerArt from '../../components/StickerArt';
import { stickerOf } from '../../data/stickers';
import { OPEN_WHEN } from '../../services/loveContent';
import { openLink, splitLinks } from '../../services/links';
import { fileTypeColor, fileTypeLabel, formatBytes } from './chatHelpers';
import { ViewOnceMark } from './MediaViewers';

const STICKER_SIZE = 140;



/**
 * Cleans markdown so raw asterisks never reach the user:
 * leading "* " or "- " become bullet dots, **bold** renders bold, stray stars are removed.
 * Links are underlined and open on a tap; `onLongPress` keeps the bubble's menu working on them.
 */
// light stylesheet for callers outside a themed component (built lazily: makeStyles is defined further down)
let lightStylesCache = null;

export const getLightStyles = () => lightStylesCache || (lightStylesCache = makeStyles({ ...LIGHT, scale: 1, fs: (n) => n, type: scaledType((n) => n) }));

/** Text with its links tappable. `clean`: what happens to the words around them. Plain text stays a string. */
export const renderLinks = (text, st = getLightStyles(), onLongPress = undefined, clean = (t) => t) => {
  const parts = splitLinks(text);
  if (!parts.some((p) => p.url)) return clean(String(text));
  return parts.map((p, i) =>
    p.url ? (
      <Text
        key={`l_${i}`}
        style={st.linkText}
        onPress={() => openLink(p.url)}
        onLongPress={onLongPress}
        accessibilityRole="link"
        suppressHighlighting
      >
        {p.text}
      </Text>
    ) : (
      clean(p.text)
    )
  );
};

const withoutStars = (t) => t.replace(/\*/g, '');

export const renderFormattedMessageText = (text, isMe = false, st = getLightStyles(), onLongPress = undefined) => {
  if (!text) return null;

  let normalized = String(text)
    .replace(/^\s*[\*\-]\s+/gm, '• ')
    .replace(/\n\s*[\*\-]\s+/g, '\n• ');

  // drop the last unpaired ** so bold pairs line up
  const pairs = (normalized.match(/\*\*/g) || []).length;
  if (pairs % 2 !== 0) {
    const lastIdx = normalized.lastIndexOf('**');
    normalized = normalized.substring(0, lastIdx) + normalized.substring(lastIdx + 2);
  }

  if (!normalized.includes('**')) return renderLinks(normalized, st, onLongPress, withoutStars);

  return normalized.split('**').map((part, index) => {
    if (!withoutStars(part)) return null;
    const clean = renderLinks(part, st, onLongPress, withoutStars);
    if (index % 2 === 1) {
      return (
        <Text key={`b_${index}`} style={[st.boldMessageText, isMe && st.boldMessageTextMe]}>
          {clean}
        </Text>
      );
    }
    return <Text key={`t_${index}`}>{clean}</Text>;
  });
};

/* ----------------------------- constants ----------------------------- */

// One chip per emoji with how many people picked it (mine first-class: tap to remove)
export function ReactionChips({ reactions, myId, isMe, onToggle, onShowAll }) {
  const styles = useThemedStyles(makeStyles);
  const groups = [];
  for (const r of reactions) {
    let g = groups.find((x) => x.emoji === r.emoji);
    if (!g) groups.push((g = { emoji: r.emoji, count: 0, mine: false }));
    g.count += 1;
    if (isSameUser(r.user_id, myId)) g.mine = true;
  }
  return (
    <View style={[styles.reactionChips, isMe ? styles.reactionChipsMe : styles.reactionChipsThem]}>
      {groups.map((g) => (
        <TouchableOpacity
          key={g.emoji}
          activeOpacity={0.7}
          style={[styles.reactionChip, g.mine && styles.reactionChipMine]}
          onPress={() => onToggle(g.emoji)}
          onLongPress={onShowAll}
          hitSlop={{ top: 9, bottom: 9 }}
          accessibilityLabel={`${g.emoji} ${g.count}${g.mine ? ', yours: tap to remove' : ''}`}
        >
          <Text style={styles.reactionChipEmoji}>{g.emoji}</Text>
          {g.count > 1 && <Text style={styles.reactionChipCount}>{g.count}</Text>}
        </TouchableOpacity>
      ))}
    </View>
  );
}


export function AudioBubble({ item, isMe, playing, progress, speed = 0, onPlay, onNextSpeed }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const wave = useMemo(() => makeWave(item.id), [item.id]);
  const total =
    item.metadata?.seconds ||
    (() => {
      const parts = String(item.metadata?.duration || '0:06').split(':');
      return parts.length === 2 ? parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10) : 6;
    })();
  const shown = playing || progress > 0 ? fmtDuration(Math.floor(progress * total)) : item.metadata?.duration || fmtDuration(total);

  return (
    <View style={styles.audioRow}>
      <TouchableOpacity
        style={[styles.audioPlay, { backgroundColor: isMe ? theme.brand : theme.success }]}
        onPress={onPlay}
        activeOpacity={0.8}
        hitSlop={SPACE.xxs}
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Pause voice message' : 'Play voice message'}
      >
        <CustomIcon name={playing ? 'pause' : 'play'} size={17} color={theme.brandText} />
      </TouchableOpacity>
      <View style={styles.flexOne}>
        <View style={styles.waveRow}>
          {wave.map((h, i) => (
            <View
              key={i}
              style={[
                styles.waveBar,
                { height: h },
                (i + 1) / WAVE_BARS <= progress ? styles.waveBarPlayed : styles.waveBarPending,
              ]}
            />
          ))}
        </View>
        <Text style={styles.audioDuration}>{shown}</Text>
      </View>
      {/* While it plays: the speed, tap for the next one (1× → 1.5× → 2×) */}
      <View style={styles.audioSide}>
        {playing && speed > 0 ? (
          <TouchableOpacity
            style={[styles.audioSpeed, { backgroundColor: isMe ? theme.brand : theme.success }]}
            onPress={onNextSpeed}
            activeOpacity={0.8}
            hitSlop={SPACE.sm}
            accessibilityRole="button"
            accessibilityLabel={`Playing at ${speed} times speed. Tap to change`}
          >
            <Text style={styles.audioSpeedText} maxFontSizeMultiplier={1.2}>{`${speed}×`}</Text>
          </TouchableOpacity>
        ) : (
          <CustomIcon name="mic" size={15} color={theme.success} />
        )}
      </View>
    </View>
  );
}

export function MeetingCard({ meeting, action = 'meeting_scheduled', conflicts = [], navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  if (!meeting) return null;
  const a = accents(theme);
  const isCancelled = action === 'meeting_cancelled' || meeting.status === 'cancelled';
  const isRescheduled = action === 'meeting_rescheduled';

  let dateStr = 'Upcoming';
  let timeStr = '';
  const dt = serverDate(meeting.start_time);
  if (!isNaN(dt.getTime())) {
    dateStr = dt.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    timeStr = clock(dt);
    if (meeting.end_time) {
      const end = serverDate(meeting.end_time);
      if (!isNaN(end.getTime())) timeStr = `${timeStr} – ${clock(end)}`;
    }
  }

  return (
    <View style={[styles.meetingBox, isCancelled && styles.meetingBoxCancelled]}>
      <View style={styles.meetingTop}>
        <View style={styles.rowCenter}>
          <CustomIcon name="calendar" size={13} color={isCancelled ? theme.danger : a.orange} style={styles.iconGap} />
          <Text style={[styles.meetingTag, isCancelled && { color: theme.danger }]}>
            {isCancelled ? 'Cancelled' : isRescheduled ? 'Rescheduled' : 'Confirmed event'}
          </Text>
        </View>
        <View style={styles.durationBadge}>
          <Text style={styles.durationBadgeText}>{meeting.duration_minutes || 30} min</Text>
        </View>
      </View>

      <Text style={styles.meetingTitle}>{meeting.title || 'Flick meeting'}</Text>

      <View style={styles.meetingDetail}>
        <CustomIcon name="clock" size={13} color={theme.muted} style={styles.iconGap} />
        <Text style={styles.meetingDetailText}>
          {dateStr}  ·  {timeStr}
        </Text>
      </View>
      {!!meeting.location && (
        <View style={styles.meetingDetail}>
          <CustomIcon name="map-pin" size={13} color={theme.muted} style={styles.iconGap} />
          <Text style={styles.meetingDetailText} numberOfLines={1}>
            {meeting.location}
          </Text>
        </View>
      )}
      {!!meeting.meeting_link && (
        <View style={styles.meetingDetail}>
          <CustomIcon name="link" size={13} color={a.link} style={styles.iconGap} />
          <Text style={[styles.meetingDetailText, { color: a.link }]} numberOfLines={1}>
            {meeting.meeting_link}
          </Text>
        </View>
      )}
      {conflicts && conflicts.length > 0 && (
        <View style={styles.conflictBox}>
          <CustomIcon name="alert-circle" size={13} color={theme.danger} style={styles.iconGap} />
          <Text style={styles.conflictText}>Overlaps with “{conflicts[0].title || 'another event'}”</Text>
        </View>
      )}

      <TouchableOpacity
        style={styles.calendarBtn}
        activeOpacity={0.85}
        onPress={() =>
          goMeetings(navigation, {
            selectedDate: localDateString(meeting.start_time),
            date: meeting.start_time,
            selectedMeetingId: meeting.id,
          })
        }
      >
        <CustomIcon name="calendar" size={14} color={theme.brandText} style={styles.iconGap} />
        <Text style={styles.calendarBtnText}>View in calendar</Text>
      </TouchableOpacity>
    </View>
  );
}

export function MeetingsListCard({ meetings, navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  if (!meetings || !Array.isArray(meetings) || meetings.length === 0) return null;
  return (
    <View style={styles.meetingBox}>
      <View style={[styles.rowCenter, styles.cardHeading]}>
        <CustomIcon name="calendar" size={13} color={accents(theme).orange} style={styles.iconGap} />
        <Text style={styles.meetingTag}>Scheduled meetings ({meetings.length})</Text>
      </View>
      {meetings.map((m, idx) => {
        const dt = serverDate(m.start_time);
        const timeDisplay = isNaN(dt.getTime()) ? '' : clock(dt);
        return (
          <TouchableOpacity
            key={m.id || idx}
            style={styles.meetingListItem}
            activeOpacity={0.8}
            onPress={() =>
              goMeetings(navigation, {
                selectedDate: localDateString(m.start_time),
                date: m.start_time,
                selectedMeetingId: m.id,
              })
            }
          >
            <View style={styles.meetingBullet} />
            <View style={styles.flexOne}>
              <Text style={styles.meetingListTitle}>{m.title}</Text>
              <Text style={styles.meetingListTime}>
                {timeDisplay} ({m.duration_minutes || 30}m){m.location ? `  ·  ${m.location}` : ''}
              </Text>
            </View>
            <CustomIcon name="arrow-right" size={14} color={theme.muted} />
          </TouchableOpacity>
        );
      })}
      <TouchableOpacity style={styles.calendarBtn} activeOpacity={0.85} onPress={() => goMeetings(navigation, undefined)}>
        <CustomIcon name="calendar" size={14} color={theme.brandText} style={styles.iconGap} />
        <Text style={styles.calendarBtnText}>Open calendar</Text>
      </TouchableOpacity>
    </View>
  );
}

/** A shared file: its type, name and size; tapping opens it (see ChatDetailScreen openDocument). */
export function DocumentBubble({ item, isMe, sending, onOpen }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const meta = item.metadata || {};
  const name = meta.file_name || String(item.text || '').replace(/^📄\s*/, '') || 'Document';
  const label = fileTypeLabel(name);
  const details = [label, formatBytes(meta.size), sending ? 'Sending…' : null].filter(Boolean).join(' · ');
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onOpen}
      disabled={sending}
      accessibilityRole="button"
      accessibilityLabel={`Document ${name}, ${details}. Open`}
      style={[styles.docCard, isMe ? styles.docCardMe : styles.docCardThem]}
    >
      <View style={[styles.docIcon, { backgroundColor: fileTypeColor(label) }]}>
        <CustomIcon name="file-text" size={20} color={FIXED.white} />
      </View>
      <View style={styles.flexOne}>
        <Text style={[styles.docName, isMe && styles.messageTextMe]} numberOfLines={2}>
          {name}
        </Text>
        <Text style={styles.docMeta}>{details}</Text>
      </View>
      {sending ? (
        <ActivityIndicator size="small" color={theme.muted} />
      ) : (
        <CustomIcon name="download" size={18} color={theme.muted} />
      )}
    </TouchableOpacity>
  );
}

/** A video in the chat: a dark card with a play button, its length and size. Tap to play. */
export function VideoBubble({ item, isMe, sending, onOpen, onLongPress }) {
  const styles = useThemedStyles(makeStyles);
  const meta = item.metadata || {};
  const seconds = Math.round(Number(meta.duration) || 0);
  const details = [seconds > 0 ? fmtDuration(seconds) : null, formatBytes(meta.size)].filter(Boolean).join(' · ');
  return (
    <View>
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onOpen}
        disabled={sending}
        accessibilityRole="button"
        accessibilityLabel={`Video${details ? `, ${details}` : ''}. ${sending ? 'Sending' : 'Play'}`}
      >
        <View style={styles.videoCard}>
          <View style={styles.videoPlay}>
            {sending ? (
              <ActivityIndicator size="small" color={FIXED.white} />
            ) : (
              <CustomIcon name="play" size={26} color={FIXED.white} />
            )}
          </View>
          <View style={styles.videoInfo}>
            <CustomIcon name="video" size={13} color={FIXED.white} />
            {!!details && <Text style={styles.videoInfoText}>{details}</Text>}
          </View>
        </View>
      </TouchableOpacity>
      {!!meta.caption && (
        <Text style={[styles.imageCaption, isMe && styles.messageTextMe]}>{renderLinks(meta.caption, styles, onLongPress)}</Text>
      )}
    </View>
  );
}

/**
 * A view-once photo / video (WhatsApp's "1"): no preview in the chat. The receiver taps it to open
 * it one time; after that it says "Opened" for both. The sender can't open it at all.
 */
export function ViewOnceBubble({ item, isMe, sending, onOpen }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const meta = item.metadata || {};
  const isVideo = meta.type === 'video';
  const opened = !!meta.opened;
  const what = isVideo ? 'Video' : 'Photo';
  const label = opened ? 'Opened' : sending ? 'Sending…' : what;
  const color = opened ? theme.muted : isMe ? theme.bubbleMeText : theme.brandStrong;
  const canOpen = !isMe && !opened && !sending;
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onOpen}
      disabled={!canOpen && !isMe}
      accessibilityRole="button"
      accessibilityLabel={
        opened
          ? `View-once ${what.toLowerCase()}, opened`
          : isMe
            ? `View-once ${what.toLowerCase()} you sent`
            : `View-once ${what.toLowerCase()}. Open it one time`
      }
      style={styles.onceRow}
    >
      {sending ? <ActivityIndicator size="small" color={theme.muted} /> : <ViewOnceMark size={22} color={color} dim={opened} />}
      <Text style={[styles.onceText, { color }, opened && styles.onceTextOpened]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function MessageRow({
  item,
  prev,
  next,
  vibe,
  highlighted,
  starred = false,
  playing,
  progress,
  onLongPress,
  onReply,
  onFailedPress,
  onPlayAudio,
  voiceSpeed = 0,
  onNextVoiceSpeed,
  onOpenImage,
  onRevealFlash,
  onToggleSplit,
  onJumpToReply,
  onOpenDocument,
  onOpenVideo,
  onOpenViewOnce,
  mediaHidden,
  onRevealImage,
  unreadCount = 0,
  navigation,
  isGroup = false,
  myId,
  onReact,
  onShowReactions,
  onSendLove,
  animateIn = false,
}) {
  const theme = useTheme();
  const { prefs } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  const a = accents(theme);
  const ink = wallInk(vibe, theme);
  const isMe = item.sender === 'me';
  // Blue or grey is decided by the server per message, at the moment it was sent/read, so
  // changing the read-receipts setting later never repaints past ticks
  const s = (item.status || 'sent').toLowerCase();
  const isFailed = s === 'failed';
  // Still in the outbox (no network yet): tapping offers "Send now" / "Delete"
  const isUnsent = isFailed || s === 'queued';
  const showDay = !!item.ts && (!prev || !prev.ts || dayKey(prev.ts) !== dayKey(item.ts));
  // A run: one person's messages a few minutes apart (chatHelpers sameRun). Runs sit close
  // together, share one straight edge and show the time once, on their last bubble.
  const firstInGroup = showDay || !sameRun(prev, item, isGroup);
  const lastInGroup = !sameRun(item, next, isGroup);
  // Group chats label incoming bubbles with the member's name and avatar, like WhatsApp
  const showSender = isGroup && !isMe && item.sender === 'them';
  const senderColor = memberColor(item.senderId);

  const dayChip = showDay && (
    <View style={styles.dayChipWrap}>
      <View style={[styles.dayChip, vibe.dark && styles.dayChipDark]}>
        <Text style={[styles.dayChipText, { color: ink.chip }]}>{dayLabel(item.ts)}</Text>
      </View>
    </View>
  );

  // "You changed the chat theme to In love 💕": a centred notice, like the group events below
  if (item.metadata?.type === CHAT_THEME) {
    return (
      <View style={styles.systemRow}>
        {dayChip}
        <View style={styles.dayChipWrap}>
          <TouchableOpacity
            activeOpacity={0.8}
            onLongPress={() => onLongPress(item)}
            style={[styles.systemChip, vibe.dark && styles.dayChipDark]}
          >
            <Text style={[styles.systemChipText, { color: ink.chip }]}>{chatThemeNotice(item)}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // "Alice added Dan", "Bob left"…: a centred notice, not a bubble
  if (item.sender === 'system') {
    return (
      <View style={styles.systemRow}>
        {dayChip}
        <View style={styles.dayChipWrap}>
          <View style={[styles.systemChip, vibe.dark && styles.dayChipDark]}>
            <Text style={[styles.systemChipText, { color: ink.chip }]}>
              {systemEventText(item.metadata, item.text, myId)}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  const openMenu = () => onLongPress(item);
  const love = loveSignalOf(item.metadata);
  const isSticker = !!stickerOf(item.metadata);
  const isLetter = item.metadata?.type === OPEN_WHEN;
  const isLove = !!love || isLetter;
  const loveTitle = love ? loveSignalTitle(love, item.metadata) : '';
  // Couple themes tint my bubbles (rose / peach); every other vibe keeps the app's colour
  const meTint = isMe && !isLove && !isSticker ? vibeBubbleMe(vibe, theme) : null;
  const isFlash = item.metadata?.is_flash;
  const isSplit = item.metadata?.is_split;
  const isDocument = item.metadata?.type === 'document';
  const isVideo = item.metadata?.type === 'video';
  const isAudio =
    !isDocument && !isVideo && (item.metadata?.type === 'audio' ||
    String(item.text || '').includes('🎙️ Voice message') ||
    String(item.metadata?.media_url || '').includes('/audio/') ||
    String(item.metadata?.media_url || '').endsWith('.m4a'));
  const isImage =
    !isAudio &&
    !isDocument &&
    !isVideo &&
    (item.metadata?.type === 'image' ||
      (item.metadata?.media_url && !item.metadata?.type) ||
      String(item.text || '').startsWith('📷 Photo'));
  const hasMeetingCards = !!(item.metadata?.meeting || item.metadata?.meetings);
  // View once: a photo / video shown as "1 Photo" until it's opened, then "Opened"
  const isViewOnce = !!item.metadata?.view_once && (isImage || isVideo);
  const isPolaroid = isImage && !isViewOnce && item.metadata?.style === PHOTO_STYLE_POLAROID && !mediaHidden;
  // Each polaroid leans its own way (from its id), and keeps that tilt
  const polaroidTilt = `${(String(item.localKey || item.id || '').length + (isMe ? 1 : 0)) % 2 ? 2.5 : -2.5}deg`;
  // Plain text: the time tucks into the end of the last line instead of taking a line of its own
  const isPlainText =
    !!item.text && !isLetter && !isSticker && !isLove && !isDocument && !isAudio && !isImage && !isVideo && !isFlash && !isSplit && !hasMeetingCards;
  // Cards with their own shape (stickers, love cards, polaroids) keep their corners
  const shaped = !isSticker && !isLove && !isPolaroid;

  // Time: once per run (on its last bubble), and always on edited or not-yet-sent messages.
  // Ticks (the post box): on every message I sent, so each one shows its own status.
  const showTime = lastInGroup || isUnsent || s === 'sending' || !!item.is_edited;
  const showMeta = showTime || isMe || starred;
  const letterTick = isMe && prefs.letterTicks !== false && (s === 'sent' || s === 'delivered' || s === 'read');

  const tickStyle = isFailed
    ? styles.ticksFailed
    : s === 'read'
      ? styles.ticksRead
      : s === 'delivered'
        ? styles.ticksDelivered
        : styles.ticksSent;

  const metaContent = (
    <>
      {starred && (
        <View style={styles.starMark} accessible accessibilityLabel="Starred">
          <CustomIcon name="star-filled" size={12} color={theme.bubbleMeta} />
        </View>
      )}
      {item.is_edited && <Text style={styles.editedTag}>edited</Text>}
      {showTime && <Text style={styles.timeText}>{item.time}</Text>}
      {isMe &&
        (letterTick ? (
          // Love letters instead of ticks: closed → sealed with a heart → opened
          <View style={styles.letterTick}>
            <LetterTick
              status={s}
              color={s === 'delivered' ? theme.muted : theme.placeholder}
              heart={theme.brand}
              bg={meTint || theme.bubbleMe}
            />
          </View>
        ) : (
          <Text style={[styles.ticksText, tickStyle]}>{renderStatusTicks(s)}</Text>
        ))}
    </>
  );

  // Invisible text as wide as the time and ticks, at the end of the message: it keeps room for
  // them on the last line, or wraps to a line of its own when that line is full
  const NBSP = ' ';
  const metaSpacer = showMeta && isPlainText && (
    <Text style={styles.metaSpacer} accessibilityElementsHidden importantForAccessibility="no">
      {' '}
      {NBSP}
      {starred ? NBSP.repeat(5) : ''}
      {item.is_edited ? `edited${NBSP}${NBSP}` : ''}
      {showTime ? String(item.time || '').replace(/\s/g, NBSP) : ''}
      {isMe ? '    ' : ''}
    </Text>
  );

  const renderBody = () => {
    if (isLetter) return <LetterBubble item={item} isMe={isMe} />;
    if (isSticker) {
      return (
        <View accessibilityLabel={isMe ? 'You sent a sticker' : 'Sticker'}>
          <StickerArt sticker={item.metadata} size={STICKER_SIZE} tilt={isMe ? -6 : 6} placeholderColor={theme.placeholder} />
        </View>
      );
    }
    if (isLove) {
      return (
        <View style={styles.loveCard} accessibilityLabel={isMe ? `You sent: ${loveTitle}` : loveTitle}>
          <Text style={styles.loveEmoji}>{love.emoji}</Text>
          <Text style={styles.loveTitle}>{loveTitle}</Text>
          {!isMe && !!onSendLove && (
            <TouchableOpacity
              style={styles.loveBackBtn}
              onPress={() => onSendLove(love.backId || love.id)}
              hitSlop={SPACE.xs}
              accessibilityRole="button"
              accessibilityLabel={love.back}
            >
              <Text style={styles.loveBackText}>{love.back}</Text>
            </TouchableOpacity>
          )}
        </View>
      );
    }
    if (isViewOnce) {
      return <ViewOnceBubble item={item} isMe={isMe} sending={isUnsent || s === 'sending'} onOpen={() => onOpenViewOnce(item)} />;
    }
    if (isDocument) {
      return <DocumentBubble item={item} isMe={isMe} sending={isUnsent || s === 'sending'} onOpen={() => onOpenDocument(item)} />;
    }
    if (isVideo) {
      return <VideoBubble item={item} isMe={isMe} sending={isUnsent || s === 'sending'} onOpen={() => onOpenVideo(item)} onLongPress={openMenu} />;
    }
    if (isAudio) {
      return (
        <AudioBubble
          item={item}
          isMe={isMe}
          playing={playing}
          progress={progress}
          speed={voiceSpeed}
          onPlay={() => onPlayAudio(item)}
          onNextSpeed={onNextVoiceSpeed}
        />
      );
    }

    if (isImage) {
      const uri = resolveImageUrl(item.metadata?.media_url || item.metadata?.uri || item.metadata?.base64 || item.text);
      // auto-download off: incoming photos wait for a tap before loading
      if (uri && mediaHidden) {
        return (
          <View>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => onRevealImage(item.id)}
              accessibilityRole="button"
              accessibilityLabel="Load photo"
            >
              <View style={styles.imageWrap}>
                <View style={styles.imageFallback}>
                  <CustomIcon name="download" size={28} color={theme.muted} />
                  <Text style={styles.imageFallbackText}>Photo · Tap to load</Text>
                </View>
              </View>
            </TouchableOpacity>
            {!!item.metadata?.caption && (
              <Text style={[styles.imageCaption, isMe && styles.messageTextMe]}>
              {renderLinks(item.metadata.caption, styles, openMenu)}
            </Text>
            )}
          </View>
        );
      }
      if (isPolaroid && uri) {
        // An instant photo: white frame, tilted a little, handwritten caption, a heart sticker
        return (
          <View style={[styles.polaroid, { transform: [{ rotate: polaroidTilt }] }]}>
            <TouchableOpacity activeOpacity={0.9} onPress={() => onOpenImage(uri)} accessibilityLabel="Open polaroid photo">
              <Image source={{ uri }} style={styles.polaroidPhoto} resizeMode="cover" />
            </TouchableOpacity>
            <Text style={styles.polaroidCaption} numberOfLines={3}>
              {item.metadata?.caption || ' '}
            </Text>
            <Text style={styles.polaroidSticker} accessibilityElementsHidden importantForAccessibility="no">
              💖
            </Text>
          </View>
        );
      }
      return (
        <View>
          <TouchableOpacity activeOpacity={0.9} onPress={() => uri && onOpenImage(uri)} accessibilityLabel="Open photo">
            <View style={styles.imageWrap}>
              {uri ? (
                <Image source={{ uri }} style={styles.imageThumb} resizeMode="cover" />
              ) : (
                <View style={styles.imageFallback}>
                  <CustomIcon name="image" size={32} color={theme.placeholder} />
                  <Text style={styles.imageFallbackText}>Photo</Text>
                </View>
              )}
            </View>
          </TouchableOpacity>
          {!!item.metadata?.caption && (
            <Text style={[styles.imageCaption, isMe && styles.messageTextMe]}>
              {renderLinks(item.metadata.caption, styles, openMenu)}
            </Text>
          )}
        </View>
      );
    }

    if (isFlash) {
      return (
        <View>
          <View style={[styles.rowCenter, styles.cardHeading]}>
            <CustomIcon name="zap" size={16} color={theme.brand} style={styles.iconGap} />
            <Text style={styles.flashTitle}>
              {item.metadata.flash_type === 'peek'
                ? 'Peek and burn (5s)'
                : item.metadata.flash_type === 'secret'
                  ? 'Secret message'
                  : 'Time-lock capsule'}
            </Text>
          </View>
          {item.metadata.burned ? (
            <View style={styles.rowCenter}>
              <CustomIcon name="trash-2" size={14} color={theme.danger} style={styles.iconGap} />
              <Text style={styles.flashBurned}>Message expired and deleted</Text>
            </View>
          ) : !item.metadata.revealed && !isMe ? (
            <TouchableOpacity style={styles.flashReveal} onPress={() => onRevealFlash(item)} accessibilityRole="button">
              <CustomIcon name="lock" size={16} color={theme.brandText} style={styles.iconGap} />
              <Text style={styles.flashRevealText}>Tap to reveal</Text>
            </TouchableOpacity>
          ) : (
            <Text style={[styles.messageText, isMe && styles.messageTextMe]}>{renderFormattedMessageText(item.text, isMe, styles, openMenu)}</Text>
          )}
        </View>
      );
    }

    if (isSplit) {
      return (
        <View>
          <View style={[styles.rowCenter, styles.cardHeadingTight]}>
            <CustomIcon name="file-text" size={18} color={a.green} style={styles.iconGap} />
            <Text style={styles.splitTitle}>{item.metadata.title}</Text>
          </View>
          <Text style={styles.splitAmount}>₹{item.metadata.total_amount}</Text>
          <Text style={styles.splitSub}>Your share: ₹{item.metadata.per_person}</Text>
          <TouchableOpacity
            style={[styles.splitBtn, item.metadata.settled && styles.splitBtnSettled]}
            onPress={() => onToggleSplit(item.id)}
            accessibilityRole="button"
          >
            <CustomIcon name={item.metadata.settled ? 'check-circle' : 'check'} size={15} color={item.metadata.settled ? theme.success : theme.brandText} style={styles.iconGap} />
            <Text style={[styles.splitBtnText, item.metadata.settled && styles.splitBtnSettledText]}>{item.metadata.settled ? 'Settled' : 'Mark as paid'}</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View>
        {!!item.text && (
          <Text style={[styles.messageText, isMe && styles.messageTextMe]}>
            {renderFormattedMessageText(item.text, isMe, styles, openMenu)}
            {metaSpacer}
          </Text>
        )}
        {item.metadata?.meeting && (
          <MeetingCard
            meeting={item.metadata.meeting}
            action={item.metadata.action}
            conflicts={item.metadata.conflicts}
            navigation={navigation}
          />
        )}
        {item.metadata?.meetings && <MeetingsListCard meetings={item.metadata.meetings} navigation={navigation} />}
      </View>
    );
  };

  return (
    <View style={firstInGroup ? styles.rowFirstInRun : styles.rowInRun}>
      {dayChip}

      {/* Like WhatsApp: marks where the messages you hadn't read yet start (until you leave the chat) */}
      {unreadCount > 0 && (
        <View style={styles.unreadDivider} accessibilityRole="text">
          <Text style={styles.unreadDividerText}>
            {unreadCount === 1 ? '1 unread message' : `${unreadCount} unread messages`}
          </Text>
        </View>
      )}

      <SwipeToReply onReply={() => onReply(item)}>
        {/* A message that just arrived (or was just sent) grows in from its own side */}
        <PopIn from={isMe ? 'right' : 'left'} enabled={animateIn} animKey={messageKey(item)}>
        <View style={[styles.messageRow, isMe ? styles.rowRight : styles.rowLeft]}>
          {showSender &&
            (lastInGroup ? (
              // The member's avatar sits next to the last bubble of their run, like the time
              <MiniAvatar
                name={item.senderName}
                color={senderColor}
                url={item.senderAvatarUrl}
                size={28}
                style={styles.groupSenderAvatar}
              />
            ) : (
              <View style={styles.groupSenderSpacer} />
            ))}
          <View style={[styles.bubbleCol, isMe ? styles.bubbleColMe : styles.bubbleColThem]}>
          <TouchableOpacity
            activeOpacity={0.9}
            disabled={hasMeetingCards && !isUnsent}
            onPress={() => isUnsent && onFailedPress(item)}
            onLongPress={() => onLongPress(item)}
            delayLongPress={300}
            style={[
              styles.bubble,
              isMe ? styles.bubbleMe : styles.bubbleThem,
              meTint && { backgroundColor: meTint },
              isLove && styles.bubbleLove,
              shaped && (isMe ? styles.tailMe : styles.tailThem),
              shaped && !lastInGroup && (isMe ? styles.joinMe : styles.joinThem),
              isFlash && styles.bubbleFlash,
              isSplit && styles.bubbleSplit,
              (isImage || isVideo) && !isViewOnce && styles.bubbleImage,
              isPolaroid && styles.bubblePolaroid,
              isSticker && styles.bubbleSticker,
              !!item.reply_to && styles.bubbleWithReply,
              isFailed && styles.bubbleFailed,
              highlighted && styles.bubbleHighlight,
            ]}
          >
            {showSender && firstInGroup && (
              <Text style={[styles.groupSenderName, { color: senderColor }]} numberOfLines={1}>
                {item.senderName || 'Member'}
              </Text>
            )}
            {!!item.metadata?.forwarded && (
              <View style={styles.forwardedRow}>
                <CustomIcon name="forward" size={13} color={theme.muted} />
                <Text style={styles.forwardedText}>Forwarded</Text>
              </View>
            )}
            {!!item.reply_to && (
              <TouchableOpacity
                activeOpacity={0.8}
                style={[styles.replyQuote, isMe ? styles.replyQuoteMe : styles.replyQuoteThem]}
                onPress={() => item.reply_to && onJumpToReply(item.reply_to)}
                accessibilityRole="button"
                accessibilityLabel="Show the message this replies to"
              >
                <View style={[styles.replyBar, { backgroundColor: isMe ? theme.brand : theme.success }]} />
                <View style={styles.flexOne}>
                  <Text style={[styles.replyAuthor, { color: isMe ? a.amber : a.green }]} numberOfLines={1}>
                    {item.reply_to.sender || 'Replied message'}
                  </Text>
                  <Text style={styles.replyText} numberOfLines={2}>
                    {stripMd(item.reply_to.text)}
                  </Text>
                </View>
              </TouchableOpacity>
            )}

            {renderBody()}

            {showMeta &&
              (isPlainText ? (
                <View style={styles.metaInline} pointerEvents="none">
                  {metaContent}
                </View>
              ) : (
                <View style={[styles.metaRow, (isSticker || isPolaroid) && (isMe ? styles.stickerMetaMe : styles.stickerMetaThem)]}>
                  {metaContent}
                </View>
              ))}
          </TouchableOpacity>
          {item.reactions?.length > 0 && (
            <ReactionChips
              reactions={item.reactions}
              myId={myId}
              isMe={isMe}
              onToggle={(emoji) => onReact?.(item, emoji)}
              onShowAll={() => onShowReactions?.(item)}
            />
          )}
          {/* Not sent yet: say so in words under the bubble, not only with a red edge */}
          {isMe && isUnsent && (
            <TouchableOpacity
              style={styles.failedNote}
              onPress={() => onFailedPress(item)}
              hitSlop={{ top: SPACE.md, bottom: SPACE.md, left: SPACE.sm, right: SPACE.sm }}
              accessibilityRole="button"
              accessibilityLabel={isFailed ? 'Not sent. Tap to retry or delete' : 'Waiting for connection. Tap for options'}
            >
              <CustomIcon name={isFailed ? 'alert-circle' : 'clock'} size={12} color={isFailed ? theme.danger : theme.muted} />
              <Text style={isFailed ? styles.failedNoteText : styles.pendingNoteText}>
                {isFailed ? 'Not sent · Tap to retry' : 'Waiting for connection…'}
              </Text>
            </TouchableOpacity>
          )}
          </View>
        </View>
        </PopIn>
      </SwipeToReply>
    </View>
  );
}

// Only rows whose own data changed re-render (typing, ticks and new messages elsewhere don't
// repaint the whole chat). The callbacks passed in are stable, see rowHandlers below.
export const MemoMessageRow = React.memo(MessageRow);

/* ------------------------------- screen ------------------------------ */
