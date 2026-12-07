/**
 * Us: the home of Flick for lovers.
 *
 * Not paired yet: "Find your person": my invite code to share, or their code to join, plus our
 * anniversary and what I call them (backend couple_routes.py).
 *
 * Paired: days together, my person's presence, mood and local time, one-tap love signals, the
 * anniversary countdown, today's question, and "open when" letters. Love signals, answers and
 * letters are normal chat messages (services/couple.js sendToPartner), so they work offline, by
 * push and on Flick Web, and show in the chat too.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Circle, Path } from 'react-native-svg';

import { usePreferences, useThemedStyles } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { SIZE, SPACE } from '../theme/theme';
import { tabBarClearance } from '../components/tabBarLayout';
import { PressScale, FadeIn } from '../components/motion';
import { CoupleAvatars, DateField, HEART_PATH, HeartbeatDot, LoveSheet } from '../components/LoveBits';
import {
  anniversaryProgress,
  couple as coupleStore,
  daysTogether,
  formatDay,
  isoDay,
  loveNameFor,
  nextAnniversary,
  partnerChat,
  partnerFirstName,
  partnerName,
  partnerTime,
  sendToPartner,
  useCouple,
} from '../services/couple';
import {
  DAILY_ANSWER,
  MOODS,
  OPEN_WHEN,
  OPEN_WHEN_TITLES,
  answerOf,
  dailyAnswerText,
  moodText,
  openWhenText,
  questionOfDay,
} from '../services/loveContent';
import { LOVE_SIGNALS, LOVE_SIGNAL_ORDER, isSameUser, loveSignalMetadata, loveSignalText } from './chat/chatHelpers';
import { loveSignals } from '../services/loveSignals';
import { chatSocket } from '../services/chatSocket';
import { localStorageService } from '../services/localStorage';
import { getAuthSession } from '../services/api';

const SIGNAL_EMOJI = { thinking: '💭', hug: '🤗', kiss: '😘', morning: '☀️', night: '🌙', angry: '😠', sorry: '🥺' };
const SIGNAL_LABEL = { thinking: 'Thinking', hug: 'Hug', kiss: 'Kiss', morning: 'Morning', night: 'Night', angry: 'Angry', sorry: 'Sorry' };
const SEALS = ['#E11D48', '#7C3AED', '#B45309', '#0F766E', '#BE185D'];

const parseMeta = (meta) => {
  if (!meta) return null;
  if (typeof meta === 'object') return meta;
  try {
    return JSON.parse(meta);
  } catch (_) {
    return null;
  }
};

const myId = () => getAuthSession()?.user?.id || '';
const lettersKey = () => `@flick_letters_v1:${myId()}`;
const openedKey = () => `@flick_letters_opened_v1:${myId()}`;
const nudgeKey = () => `@flick_daily_nudge_v1:${myId()}`;

/* ====================================================================== */

export default function UsScreen({ navigation }) {
  const { theme } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { couple, loading, refresh } = useCouple();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  const paired = couple.status === 'paired';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar backgroundColor={theme.canvas} barStyle={theme.statusBar} />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: tabBarClearance(insets) + 24 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.brand}
            colors={[theme.brand]}
            progressBackgroundColor={theme.elevated}
          />
        }
      >
        <View style={styles.topBar}>
          <Text style={styles.wordmark} accessibilityRole="header">
            Flick
          </Text>
          {paired && (
            <PressScale
              style={styles.roundBtn}
              onPress={() => navigation.navigate('ChatDetail', { chat: partnerChat(couple) })}
              accessibilityRole="button"
              accessibilityLabel={`Open chat with ${partnerName(couple)}`}
            >
              <ChatIcon color={theme.brandStrong} />
            </PressScale>
          )}
        </View>

        {loading ? (
          <ActivityIndicator color={theme.brand} style={{ marginTop: 80 }} />
        ) : paired ? (
          <PairedHome couple={couple} navigation={navigation} />
        ) : (
          <Pairing couple={couple} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/* =============================== pairing =============================== */

function Pairing({ couple }) {
  const { theme } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  const [code, setCode] = useState('');
  const [anniversary, setAnniversary] = useState(null);
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [inviteError, setInviteError] = useState('');

  // My own code: made once, then kept until I pair (or cancel)
  const makeInvite = useCallback(async () => {
    setInviteError('');
    const res = await coupleStore.createInvite();
    if (res.error) setInviteError(res.error);
  }, []);
  useEffect(() => {
    if (couple.status === 'none') makeInvite();
  }, [couple.status, makeInvite]);

  const shareCode = () => {
    if (!couple.code) return;
    Share.share({
      message: `Let's pair on Flick 💕 Open Flick, go to Us and enter my code: ${couple.code}`,
    }).catch(() => {});
  };

  const join = async () => {
    if (!code.trim() || busy) return;
    setBusy(true);
    setError('');
    const res = await coupleStore.join(code, { anniversary, nickname: nickname.trim() || null });
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    Vibration.vibrate(30);
    loveSignals.burst('sent', { signal: 'thinking' });
  };

  return (
    <FadeIn>
      <View style={styles.pairHead}>
        <Svg width={140} height={78} viewBox="0 0 140 78" accessibilityLabel="Two circles joined by a heart">
          <Circle cx={48} cy={39} r={34} fill={theme.brandSoft} />
          <Circle cx={92} cy={39} r={34} fill={theme.dark ? '#3A2558' : '#EDE4F7'} fillOpacity={0.9} />
          <Path d="M70 58s-13-8-16.5-15.5C51 37 54.6 31 60.4 31c4 0 6.8 2.1 9.6 5.4 2.8-3.3 5.6-5.4 9.6-5.4 5.8 0 9.4 6 6.9 11.5C83 50 70 58 70 58z" fill={theme.brand} />
        </Svg>
        <Text style={styles.pairTitle} accessibilityRole="header">
          Find your person
        </Text>
        <Text style={styles.pairSub}>Pair with the one you love. Your space is only for the two of you.</Text>
      </View>

      <View style={[styles.card, styles.cardRaised]}>
        <Text style={styles.eyebrow}>YOUR INVITE CODE</Text>
        {couple.code ? (
          <Text style={styles.code} selectable accessibilityLabel={`Your code ${couple.code.split('').join(' ')}`}>
            {couple.code}
          </Text>
        ) : inviteError ? (
          <Text style={styles.errorText}>{inviteError}</Text>
        ) : (
          <ActivityIndicator color={theme.brand} style={{ alignSelf: 'flex-start', marginVertical: 10 }} />
        )}
        {couple.code ? (
          <PressScale style={styles.primaryBtn} onPress={shareCode} accessibilityRole="button">
            <Text style={styles.primaryBtnText}>Share my code</Text>
          </PressScale>
        ) : inviteError ? (
          <PressScale style={styles.outlineBtn} onPress={makeInvite} accessibilityRole="button">
            <Text style={styles.outlineBtnText}>Try again</Text>
          </PressScale>
        ) : null}
        {couple.status === 'waiting' && (
          <Text style={styles.hint}>When they enter it, you're paired. This page updates by itself.</Text>
        )}
      </View>

      <View style={styles.orRow}>
        <View style={styles.orLine} />
        <Text style={styles.orText}>or join theirs</Text>
        <View style={styles.orLine} />
      </View>

      <Text style={styles.label}>Their code</Text>
      <TextInput
        value={code}
        onChangeText={(v) => setCode(v.toUpperCase())}
        placeholder="e.g. FLK-4T7P"
        placeholderTextColor={theme.placeholder}
        autoCapitalize="characters"
        autoCorrect={false}
        style={styles.input}
        accessibilityLabel="Their code"
      />
      <Text style={styles.label}>Our anniversary (optional)</Text>
      <DateField value={anniversary} onChange={setAnniversary} style={styles.input} accessibilityLabel="Our anniversary" />
      <Text style={styles.label}>What do you call them? (optional)</Text>
      <TextInput
        value={nickname}
        onChangeText={setNickname}
        placeholder="Babe, Kutty, Jaan…"
        placeholderTextColor={theme.placeholder}
        maxLength={40}
        style={[styles.input, styles.inputHand]}
        accessibilityLabel="What do you call them"
      />
      {!!error && <Text style={styles.errorText}>{error}</Text>}
      <PressScale
        style={[styles.bigBtn, (!code.trim() || busy) && styles.btnDisabled]}
        onPress={join}
        disabled={!code.trim() || busy}
        accessibilityRole="button"
        accessibilityLabel="Pair us"
        accessibilityState={{ disabled: !code.trim() || busy }}
      >
        {busy ? <ActivityIndicator color={theme.brandText} /> : <Text style={styles.bigBtnText}>♥  Pair us</Text>}
      </PressScale>
      <Text style={[styles.hint, { textAlign: 'center' }]}>You can still chat with friends and groups after pairing.</Text>
    </FadeIn>
  );
}

/* ============================== paired home ============================== */

function PairedHome({ couple, navigation }) {
  const { theme } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  const me = getAuthSession()?.user || {};
  const partner = couple.partner || {};
  const first = partnerFirstName(couple);
  const [online, setOnline] = useState(false);
  const [typing, setTyping] = useState(false);
  const [now, setNow] = useState(new Date());
  const [messages, setMessages] = useState([]);
  const [letters, setLetters] = useState([]);
  const [opened, setOpened] = useState({});
  const [moodOpen, setMoodOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [letterOpen, setLetterOpen] = useState(null); // a received letter being read
  const [writeOpen, setWriteOpen] = useState(false);
  const typingTimer = useRef(null);
  const sentAt = useRef(0);

  /* ---- what's in our chat: today's answers and letters ---- */
  const loadChat = useCallback(async () => {
    if (!partner.id) return;
    const list = await localStorageService.getMessagesLocal(partner.id, 400).catch(() => []);
    setMessages(list || []);
    const received = (list || [])
      .filter((m) => m.sender !== 'me' && parseMeta(m.metadata)?.type === OPEN_WHEN)
      .map((m) => ({ id: String(m.id), ts: m.ts || 0, ...parseMeta(m.metadata) }));
    try {
      const saved = JSON.parse((await AsyncStorage.getItem(lettersKey())) || '[]');
      const byId = new Map(saved.map((l) => [l.id, l]));
      received.forEach((l) => byId.set(l.id, l));
      const all = [...byId.values()].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 60);
      setLetters(all);
      AsyncStorage.setItem(lettersKey(), JSON.stringify(all)).catch(() => {});
      setOpened(JSON.parse((await AsyncStorage.getItem(openedKey())) || '{}'));
    } catch (_) {
      setLetters(received);
    }
  }, [partner.id]);

  useFocusEffect(
    useCallback(() => {
      loadChat();
      setNow(new Date());
      if (partner.id) chatSocket.queryPresence(partner.id);
      const tick = setInterval(() => setNow(new Date()), 30000);
      return () => clearInterval(tick);
    }, [loadChat, partner.id])
  );

  // Live: presence, typing, and new answers / letters from my person
  useEffect(() => {
    const isPartner = (id) => isSameUser(id, partner.id) || isSameUser(id, partner.phone_number);
    const off = chatSocket.addListener(({ type, data }) => {
      if (!data) return;
      if (type === 'presence_update' && [data.user_id, ...(data.aliases || [])].some(isPartner)) setOnline(!!data.is_online);
      else if (type === 'online_users_snapshot') setOnline((data.online_user_ids || []).some(isPartner));
      else if (type === 'typing_start' && isPartner(data.sender_id)) {
        setOnline(true);
        setTyping(true);
        clearTimeout(typingTimer.current);
        typingTimer.current = setTimeout(() => setTyping(false), 3500);
      } else if (type === 'typing_stop' && isPartner(data.sender_id)) setTyping(false);
      else if (type === 'chat_message' && isPartner(data.sender_id)) {
        const meta = parseMeta(data.metadata);
        if (meta?.type !== DAILY_ANSWER && meta?.type !== OPEN_WHEN) return;
        const msg = {
          id: String(data.message_id || data.id || Date.now()),
          text: data.content || data.text || '',
          sender: 'them',
          ts: Date.now(),
          metadata: meta,
        };
        setMessages((prev) => (prev.some((m) => String(m.id) === msg.id) ? prev : [...prev, msg]));
        if (meta.type === OPEN_WHEN) {
          setLetters((prev) => {
            if (prev.some((l) => l.id === msg.id)) return prev;
            const next = [{ id: msg.id, ts: msg.ts, ...meta }, ...prev];
            AsyncStorage.setItem(lettersKey(), JSON.stringify(next)).catch(() => {});
            return next;
          });
        }
      }
    });
    return () => {
      off();
      clearTimeout(typingTimer.current);
    };
  }, [partner.id, partner.phone_number]);

  /* ---- love signals ---- */
  const sendSignal = (id) => {
    const t = Date.now();
    if (t - sentAt.current < 3000) return; // one at a time, not a flood
    sentAt.current = t;
    Vibration.vibrate(20);
    loveSignals.burst('sent', { signal: id });
    const name = loveNameFor(couple);
    sendToPartner(couple, loveSignalText(id, name), loveSignalMetadata(id, name));
  };

  /* ---- today's question ---- */
  const today = isoDay(now);
  const question = questionOfDay(now);
  const answers = useMemo(() => {
    const todays = messages.filter((m) => {
      const meta = parseMeta(m.metadata);
      return meta?.type === DAILY_ANSWER && meta.day === today;
    });
    return {
      mine: todays.find((m) => m.sender === 'me') || null,
      theirs: todays.find((m) => m.sender !== 'me') || null,
    };
  }, [messages, today]);

  const days = daysTogether(couple.anniversary, now);
  const next = nextAnniversary(couple.anniversary, now);
  const theirTime = partnerTime(couple.partner_tz, now);
  const theirMood = moodText(couple.partner_mood);
  const myMood = moodText(couple.my_mood);

  return (
    <>
      {/* ---- us ---- */}
      <FadeIn>
        <View style={[styles.card, styles.cardRaised]}>
          <View style={styles.heroRow}>
            <CoupleAvatars
              me={{ name: me.username || 'Me', url: me.avatar_url, color: me.avatar_color }}
              partner={{ name: partner.name, url: partner.avatar_url, color: partner.avatar_color }}
              size={62}
            />
            <View style={styles.heroText}>
              <Text style={styles.names} numberOfLines={1}>
                {(me.username || 'You').split(' ')[0]} & {first}
              </Text>
              {days ? (
                <>
                  <Text style={styles.days} accessibilityLabel={`${days} days together`}>
                    {days} {days === 1 ? 'day' : 'days'}
                  </Text>
                  <Text style={styles.since}>together since {formatDay(couple.anniversary)}</Text>
                </>
              ) : (
                <Pressable onPress={() => setDateOpen(true)} accessibilityRole="button" hitSlop={8}>
                  <Text style={styles.addDate}>+ Add your anniversary</Text>
                </Pressable>
              )}
            </View>
          </View>
          <View style={styles.divider} />
          <View style={styles.statusRow}>
            <View style={styles.statusLeft}>
              <HeartbeatDot color={online ? theme.brand : theme.track} beating={online} />
              <View style={{ flexShrink: 1 }}>
                <Text style={styles.statusTitle} numberOfLines={1}>
                  {typing ? `${first} is writing you a letter…` : online ? `${first} is online` : `${first} is away`}
                </Text>
                <Text style={styles.statusSub} numberOfLines={1}>
                  {theirMood ? `Mood: ${theirMood}` : 'No mood shared yet'}
                </Text>
              </View>
            </View>
            {!!theirTime && (
              <View style={styles.timeBox}>
                <Text style={styles.timeLabel}>Their time</Text>
                <Text style={styles.timeValue}>{theirTime}</Text>
              </View>
            )}
          </View>
          <PressScale style={styles.moodChip} onPress={() => setMoodOpen(true)} accessibilityRole="button">
            <Text style={styles.moodChipText}>{myMood ? `Your mood: ${myMood}` : 'How are you feeling? Share your mood'}</Text>
          </PressScale>
        </View>
      </FadeIn>

      {/* ---- love signals ---- */}
      <Text style={styles.sectionTitle}>Send some love</Text>
      {/* Seven signals: a row that scrolls sideways on narrow phones */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.signalScroll}
        contentContainerStyle={styles.signalRow}
      >
        {LOVE_SIGNAL_ORDER.map((id) => (
          <PressScale
            key={id}
            style={styles.signal}
            scaleTo={0.88}
            onPress={() => sendSignal(id)}
            accessibilityRole="button"
            accessibilityLabel={LOVE_SIGNALS[id].menu}
          >
            <View style={styles.signalCircle}>
              <Text style={styles.signalEmoji}>{SIGNAL_EMOJI[id]}</Text>
            </View>
            <Text style={styles.signalLabel}>{SIGNAL_LABEL[id]}</Text>
          </PressScale>
        ))}
      </ScrollView>

      {/* ---- countdown ---- */}
      {next && (
        <View style={[styles.card, styles.blushCard]}>
          <View style={styles.countRow}>
            <Text style={styles.countTitle}>Our anniversary</Text>
            <Text style={styles.countDays}>
              {next.days === 0 ? 'today! 🎉' : next.days === 1 ? 'tomorrow' : `in ${next.days} days`}
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.round(anniversaryProgress(couple.anniversary, now) * 100)}%` }]} />
          </View>
          <Text style={styles.countSub}>
            {formatDay(couple.anniversary, { year: false })} · {next.years} {next.years === 1 ? 'year' : 'years'} together
          </Text>
        </View>
      )}

      {/* ---- today's question ---- */}
      <DailyQuestion couple={couple} question={question} today={today} answers={answers} onSent={(m) => setMessages((p) => [...p, m])} />

      {/* ---- open when letters ---- */}
      <Text style={styles.sectionTitle}>Open when…</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.letterRow}>
        <PressScale style={[styles.letter, styles.letterWrite]} onPress={() => setWriteOpen(true)} accessibilityRole="button">
          <Text style={styles.letterPlus}>+</Text>
          <Text style={styles.letterWriteText}>Write one for {first}</Text>
        </PressScale>
        {letters.map((l, i) => (
          <PressScale
            key={l.id}
            style={[styles.letter, opened[l.id] && styles.letterOpened]}
            onPress={() => {
              setLetterOpen(l);
              if (!opened[l.id]) {
                const nextOpened = { ...opened, [l.id]: Date.now() };
                setOpened(nextOpened);
                AsyncStorage.setItem(openedKey(), JSON.stringify(nextOpened)).catch(() => {});
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={`Letter: open when ${l.title}${opened[l.id] ? ', opened' : ''}`}
          >
            <Svg width={132} height={26} viewBox="0 0 132 26" style={StyleSheet.absoluteFill}>
              <Path d="M0 0 L66 22 L132 0" fill={theme.brandSoft} stroke={theme.border} />
            </Svg>
            <View style={[styles.seal, { backgroundColor: SEALS[i % SEALS.length] }]} />
            <Text style={styles.letterText} numberOfLines={2}>
              {l.title}
            </Text>
          </PressScale>
        ))}
      </ScrollView>
      {letters.length === 0 && <Text style={styles.hint}>Letters {first} writes for you will wait here, sealed.</Text>}

      {/* ---- sheets ---- */}
      <MoodSheet visible={moodOpen} current={couple.my_mood} onClose={() => setMoodOpen(false)} />
      <DateSheet visible={dateOpen} couple={couple} onClose={() => setDateOpen(false)} />
      <LoveSheet visible={!!letterOpen} title={letterOpen ? `Open when ${letterOpen.title}` : ''} onClose={() => setLetterOpen(null)}>
        <Text style={styles.letterBody}>{letterOpen?.letter || ''}</Text>
        <Text style={styles.letterFrom}>— {first}</Text>
      </LoveSheet>
      <WriteLetterSheet visible={writeOpen} couple={couple} onClose={() => setWriteOpen(false)} />
    </>
  );
}

/* ---------------------------- today's question ---------------------------- */

function DailyQuestion({ couple, question, today, answers, onSent }) {
  const { theme } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  const first = partnerFirstName(couple);
  const [text, setText] = useState('');
  const [nudged, setNudged] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(nudgeKey())
      .then((v) => setNudged(v === today))
      .catch(() => {});
  }, [today]);

  const send = async () => {
    const answer = text.trim();
    if (!answer) return;
    const metadata = { type: DAILY_ANSWER, day: today, question };
    const body = dailyAnswerText(question, answer);
    setText('');
    onSent({ id: `local_${Date.now()}`, text: body, sender: 'me', ts: Date.now(), metadata });
    await sendToPartner(couple, body, metadata);
  };

  const nudge = async () => {
    setNudged(true);
    AsyncStorage.setItem(nudgeKey(), today).catch(() => {});
    await sendToPartner(couple, `💭 Today's question is waiting for you: ${question}`);
  };

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>TODAY'S QUESTION</Text>
      <Text style={styles.question}>{question}</Text>
      {answers.mine ? (
        <>
          <View style={styles.answerBox}>
            <Text style={styles.answerWho}>You</Text>
            <Text style={styles.answerText}>{answerOf(answers.mine)}</Text>
          </View>
          {answers.theirs ? (
            <View style={[styles.answerBox, styles.answerTheirs]}>
              <Text style={styles.answerWho}>{first}</Text>
              <Text style={styles.answerText}>{answerOf(answers.theirs)}</Text>
            </View>
          ) : (
            <View style={styles.answerRow}>
              <Text style={styles.statusSub}>{first} hasn't answered yet</Text>
              {!nudged && (
                <PressScale style={styles.smallOutline} onPress={nudge} accessibilityRole="button">
                  <Text style={styles.smallOutlineText}>Nudge</Text>
                </PressScale>
              )}
            </View>
          )}
        </>
      ) : (
        <>
          {answers.theirs && <Text style={styles.statusSub}>{first} answered. Answer to see theirs 💕</Text>}
          <View style={styles.answerInputRow}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Your answer…"
              placeholderTextColor={theme.placeholder}
              style={[styles.input, styles.answerInput]}
              multiline
              maxLength={400}
              accessibilityLabel="Your answer"
            />
            <PressScale
              style={[styles.sendBtn, !text.trim() && styles.btnDisabled]}
              onPress={send}
              disabled={!text.trim()}
              accessibilityRole="button"
              accessibilityLabel="Send answer"
            >
              <Text style={styles.sendBtnText}>Send</Text>
            </PressScale>
          </View>
        </>
      )}
    </View>
  );
}

/* --------------------------------- sheets --------------------------------- */

function MoodSheet({ visible, current, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const pick = (label) => {
    onClose();
    coupleStore.update({ mood: current === label ? null : label });
  };
  return (
    <LoveSheet visible={visible} title="How are you feeling?" onClose={onClose}>
      <View style={styles.moodGrid}>
        {MOODS.map((m) => (
          <PressScale
            key={m.id}
            style={[styles.moodOption, current === m.label && styles.moodOptionOn]}
            onPress={() => pick(m.label)}
            accessibilityRole="button"
            accessibilityState={{ selected: current === m.label }}
          >
            <Text style={styles.moodEmoji}>{m.emoji}</Text>
            <Text style={styles.moodLabel}>{m.label}</Text>
          </PressScale>
        ))}
      </View>
      <Text style={styles.hint}>Your person sees it on their Us screen.</Text>
    </LoveSheet>
  );
}

export function DateSheet({ visible, couple, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const [value, setValue] = useState(couple.anniversary || null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (visible) {
      setValue(couple.anniversary || null);
      setError('');
    }
  }, [visible, couple.anniversary]);
  const save = async () => {
    const res = await coupleStore.update({ anniversary: value });
    if (res.error) setError(res.error);
    else onClose();
  };
  return (
    <LoveSheet visible={visible} title="Our anniversary" onClose={onClose}>
      <DateField value={value} onChange={setValue} style={styles.input} autoFocus accessibilityLabel="Anniversary date" />
      {!!error && <Text style={styles.errorText}>{error}</Text>}
      <PressScale style={[styles.bigBtn, !value && styles.btnDisabled]} disabled={!value} onPress={save} accessibilityRole="button">
        <Text style={styles.bigBtnText}>Save</Text>
      </PressScale>
    </LoveSheet>
  );
}

function WriteLetterSheet({ visible, couple, onClose }) {
  const { theme } = usePreferences();
  const styles = useThemedStyles(makeStyles);
  const [title, setTitle] = useState(OPEN_WHEN_TITLES[0]);
  const [body, setBody] = useState('');
  useEffect(() => {
    if (visible) setBody('');
  }, [visible]);
  const send = async () => {
    const letter = body.trim();
    if (!letter) return;
    onClose();
    loveSignals.burst('sent', { signal: 'thinking', particles: ['💌', '💕', '💖', '✉️'] });
    await sendToPartner(couple, openWhenText(title), { type: OPEN_WHEN, title, letter });
  };
  return (
    <LoveSheet visible={visible} title="Write a letter" onClose={onClose}>
      <Text style={styles.label}>Open when…</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {OPEN_WHEN_TITLES.map((t) => (
          <PressScale
            key={t}
            style={[styles.chip, title === t && styles.chipOn]}
            onPress={() => setTitle(t)}
            accessibilityRole="button"
            accessibilityState={{ selected: title === t }}
          >
            <Text style={[styles.chipText, title === t && styles.chipTextOn]}>{t}</Text>
          </PressScale>
        ))}
      </ScrollView>
      <TextInput
        value={body}
        onChangeText={setBody}
        placeholder="Write from the heart…"
        placeholderTextColor={theme.placeholder}
        multiline
        maxLength={2000}
        style={[styles.input, styles.letterInput]}
        accessibilityLabel="Your letter"
      />
      <Text style={styles.hint}>It stays sealed on their Us screen until they open it.</Text>
      <PressScale style={[styles.bigBtn, !body.trim() && styles.btnDisabled]} disabled={!body.trim()} onPress={send} accessibilityRole="button">
        <Text style={styles.bigBtnText}>Seal & send 💌</Text>
      </PressScale>
    </LoveSheet>
  );
}

function ChatIcon({ color }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z" />
      <Path d={HEART_PATH} transform="translate(7.2 7.4) scale(0.4)" fill={color} stroke="none" />
    </Svg>
  );
}

/* ================================ styles ================================ */

export const makeStyles = (t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.canvas },
    // the same 16pt edge and 56pt title bar as Chats and Calls
    scroll: { paddingHorizontal: SPACE.lg },
    topBar: { height: SIZE.header, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    wordmark: { fontFamily: FONTS.hand, fontSize: 38, color: t.brand, includeFontPadding: false },
    roundBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: t.shadow,
      shadowOpacity: t.dark ? 0 : 0.08,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 2,
    },

    card: { backgroundColor: t.surface, borderRadius: 24, padding: 16, marginTop: 14 },
    cardRaised: {
      shadowColor: t.brand,
      shadowOpacity: t.dark ? 0 : 0.12,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
      elevation: 3,
    },
    blushCard: { backgroundColor: t.brandSoft },
    eyebrow: { fontFamily: FONTS.heavy, fontSize: 11.5, letterSpacing: 1.2, color: t.brandStrong },
    sectionTitle: { fontFamily: FONTS.heavy, fontSize: 17, color: t.text, marginTop: 22, marginBottom: 10 },
    hint: { fontFamily: FONTS.regular, fontSize: 13, color: t.muted, marginTop: 10, lineHeight: 18 },
    label: { fontFamily: FONTS.bold, fontSize: 13.5, color: t.text, marginTop: 14, marginBottom: 6 },
    errorText: { fontFamily: FONTS.semibold, fontSize: 13.5, color: t.danger, marginTop: 10 },
    divider: { height: 1, backgroundColor: t.divider, marginVertical: 14 },

    input: {
      minHeight: 48,
      borderRadius: 16,
      borderWidth: 1.5,
      borderColor: t.border,
      backgroundColor: t.surface,
      paddingHorizontal: 14,
      fontFamily: FONTS.semibold,
      fontSize: 15.5,
      color: t.text,
    },
    inputHand: { fontFamily: FONTS.hand, fontSize: 22 },

    primaryBtn: {
      height: 46,
      borderRadius: 23,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 12,
    },
    primaryBtnText: { fontFamily: FONTS.heavy, fontSize: 15, color: t.brandText },
    outlineBtn: {
      height: 44,
      borderRadius: 22,
      borderWidth: 1.5,
      borderColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 12,
    },
    outlineBtnText: { fontFamily: FONTS.heavy, fontSize: 15, color: t.brandStrong },
    bigBtn: {
      height: 54,
      borderRadius: 27,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 18,
      shadowColor: t.brand,
      shadowOpacity: t.dark ? 0 : 0.3,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
      elevation: 4,
    },
    bigBtnText: { fontFamily: FONTS.heavy, fontSize: 17, color: t.brandText },
    btnDisabled: { opacity: 0.45 },

    /* pairing */
    pairHead: { alignItems: 'center', marginTop: 4 },
    pairTitle: { fontFamily: FONTS.heavy, fontSize: 30, color: t.text, marginTop: 8 },
    pairSub: { fontFamily: FONTS.regular, fontSize: 15, color: t.muted, textAlign: 'center', marginTop: 6, lineHeight: 21 },
    code: { fontFamily: FONTS.heavy, fontSize: 32, letterSpacing: 5, color: t.text, marginTop: 6 },
    orRow: { flexDirection: 'row', alignItems: 'center', marginTop: 20 },
    orLine: { flex: 1, height: 1, backgroundColor: t.border },
    orText: { fontFamily: FONTS.bold, fontSize: 13, color: t.muted, marginHorizontal: 12 },

    /* hero */
    heroRow: { flexDirection: 'row', alignItems: 'center' },
    heroText: { marginLeft: 16, flex: 1 },
    names: { fontFamily: FONTS.bold, fontSize: 15, color: t.muted },
    days: { fontFamily: FONTS.heavy, fontSize: 34, color: t.brand, lineHeight: 40 },
    since: { fontFamily: FONTS.regular, fontSize: 13, color: t.muted },
    addDate: { fontFamily: FONTS.heavy, fontSize: 16, color: t.brandStrong, marginTop: 6 },
    statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    statusLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
    statusTitle: { fontFamily: FONTS.bold, fontSize: 14.5, color: t.text },
    statusSub: { fontFamily: FONTS.regular, fontSize: 13, color: t.muted },
    timeBox: { alignItems: 'flex-end', marginLeft: 10 },
    timeLabel: { fontFamily: FONTS.regular, fontSize: 12, color: t.muted },
    timeValue: { fontFamily: FONTS.bold, fontSize: 14.5, color: t.text },
    moodChip: {
      marginTop: 12,
      minHeight: 40,
      borderRadius: 20,
      backgroundColor: t.brandPale,
      paddingHorizontal: 14,
      justifyContent: 'center',
    },
    moodChipText: { fontFamily: FONTS.bold, fontSize: 13.5, color: t.brandStrong },

    /* signals */
    signalScroll: { flexGrow: 0, marginHorizontal: -6 },
    signalRow: { flexDirection: 'row', paddingHorizontal: 6, paddingBottom: 8 },
    signal: { alignItems: 'center', width: 62 },
    signalCircle: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: t.brand,
      shadowOpacity: t.dark ? 0 : 0.12,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 2,
    },
    signalEmoji: { fontSize: 26, fontFamily: FONTS.regular },
    signalLabel: { fontFamily: FONTS.bold, fontSize: 12, color: t.muted, marginTop: 6 },

    /* countdown */
    countRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
    countTitle: { fontFamily: FONTS.heavy, fontSize: 15.5, color: t.text },
    countDays: { fontFamily: FONTS.heavy, fontSize: 14, color: t.brandStrong },
    countSub: { fontFamily: FONTS.regular, fontSize: 12.5, color: t.muted, marginTop: 8 },
    progressTrack: { height: 7, borderRadius: 4, backgroundColor: t.surface, overflow: 'hidden', marginTop: 10 },
    progressFill: { height: 7, borderRadius: 4, backgroundColor: t.brand },

    /* question */
    question: { fontFamily: FONTS.hand, fontSize: 26, color: t.text, lineHeight: 30, marginTop: 6, marginBottom: 6 },
    answerBox: { backgroundColor: t.brandPale, borderRadius: 16, padding: 12, marginTop: 8 },
    answerTheirs: { backgroundColor: t.surfaceAlt },
    answerWho: { fontFamily: FONTS.heavy, fontSize: 12, color: t.brandStrong, marginBottom: 2 },
    answerText: { fontFamily: FONTS.semibold, fontSize: 15, color: t.text, lineHeight: 21 },
    answerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
    answerInputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 8 },
    answerInput: { flex: 1, paddingTop: 12, paddingBottom: 12, maxHeight: 120 },
    sendBtn: { height: 48, paddingHorizontal: 18, borderRadius: 24, backgroundColor: t.brand, alignItems: 'center', justifyContent: 'center' },
    sendBtnText: { fontFamily: FONTS.heavy, fontSize: 15, color: t.brandText },
    smallOutline: {
      height: 36,
      paddingHorizontal: 14,
      borderRadius: 18,
      borderWidth: 1.5,
      borderColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    smallOutlineText: { fontFamily: FONTS.heavy, fontSize: 13, color: t.brandStrong },

    /* letters */
    letterRow: { gap: 10, paddingRight: 20 },
    letter: {
      width: 132,
      height: 84,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: t.border,
      backgroundColor: t.surface,
      overflow: 'hidden',
      paddingTop: 30,
      paddingHorizontal: 10,
    },
    letterOpened: { opacity: 0.6 },
    letterWrite: { borderStyle: 'dashed', borderColor: t.brand, paddingTop: 12, alignItems: 'center' },
    letterPlus: { fontFamily: FONTS.heavy, fontSize: 24, color: t.brand, lineHeight: 28 },
    letterWriteText: { fontFamily: FONTS.bold, fontSize: 12.5, color: t.brandStrong, textAlign: 'center' },
    seal: { position: 'absolute', left: 58, top: 12, width: 16, height: 16, borderRadius: 8 },
    letterText: { fontFamily: FONTS.hand, fontSize: 19, color: t.text, lineHeight: 20 },
    letterBody: { fontFamily: FONTS.hand, fontSize: 24, color: t.text, lineHeight: 30 },
    letterFrom: { fontFamily: FONTS.hand, fontSize: 22, color: t.brandStrong, textAlign: 'right', marginTop: 10, marginBottom: 6 },
    letterInput: { minHeight: 140, textAlignVertical: 'top', paddingTop: 12, fontFamily: FONTS.hand, fontSize: 22, marginTop: 12 },
    chipRow: { gap: 8 },
    chip: { height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: t.surfaceAlt, justifyContent: 'center' },
    chipOn: { backgroundColor: t.brand },
    chipText: { fontFamily: FONTS.bold, fontSize: 13.5, color: t.text },
    chipTextOn: { color: t.brandText },

    /* mood */
    moodGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    moodOption: {
      width: '22%',
      flexGrow: 1,
      alignItems: 'center',
      paddingVertical: 10,
      borderRadius: 16,
      backgroundColor: t.surfaceAlt,
    },
    moodOptionOn: { backgroundColor: t.brandSoft, borderWidth: 1.5, borderColor: t.brand },
    moodEmoji: { fontSize: 26, fontFamily: FONTS.regular },
    moodLabel: { fontFamily: FONTS.bold, fontSize: 12, color: t.text, marginTop: 4, textAlign: 'center' },
  });
