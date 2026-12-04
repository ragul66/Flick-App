/**
 * Top of the Calls tab when paired: a big "call my person" card (voice / video) and how long we
 * talked each day this week, from the call log on this phone.
 */

import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useThemedStyles } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { PressScale } from './motion';
import { MiniAvatar } from './GroupBits';
import CustomIcon from './CustomIcon';
import { getResolvedAvatarUrl } from '../services/api';
import { partnerFirstName, partnerName } from '../services/couple';
import { isSameUser } from '../screens/chat/chatHelpers';

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** Seconds we talked on each of the last 7 days (oldest first), and the total. */
export function talkWeek(callLogs, partnerId, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i);
    return { day: DAY_LETTERS[d.getDay()], seconds: 0, today: i === 6 };
  });
  for (const c of callLogs || []) {
    if (!partnerId || !(isSameUser(c.phone_number, partnerId) || isSameUser(c.id, partnerId))) continue;
    const ts = new Date(c.timestamp || c.started_at || 0).getTime();
    if (!ts || ts < start) continue;
    const idx = Math.floor((ts - start) / 86400000);
    if (idx >= 0 && idx < 7) days[idx].seconds += Number(c.duration_seconds) || 0;
  }
  return { days, total: days.reduce((s, d) => s + d.seconds, 0) };
}

export const talkText = (seconds) => {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  return `${h} h ${mins % 60} min`;
};

export default function PartnerCallCard({ couple, callLogs, onCall, online }) {
  const styles = useThemedStyles(makeStyles);
  const partner = couple?.partner || {};
  const first = partnerFirstName(couple);
  const week = useMemo(() => talkWeek(callLogs, partner.id), [callLogs, partner.id]);
  const max = Math.max(1, ...week.days.map((d) => d.seconds));

  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <View style={styles.ring}>
          <MiniAvatar
            name={partner.name}
            color={partner.avatar_color}
            url={partner.avatar_url ? getResolvedAvatarUrl(partner.avatar_url) : null}
            size={74}
          />
        </View>
        <Text style={styles.name}>{partnerName(couple)}</Text>
        <Text style={styles.sub}>{online ? 'Online now' : 'Call your person'}</Text>
        <View style={styles.btnRow}>
          <PressScale style={styles.voiceBtn} onPress={() => onCall(false)} accessibilityRole="button" accessibilityLabel={`Voice call ${first}`}>
            <CustomIcon name="phone" size={18} color={styles.voiceText.color} />
            <Text style={styles.voiceText}>Voice</Text>
          </PressScale>
          <PressScale style={styles.videoBtn} onPress={() => onCall(true)} accessibilityRole="button" accessibilityLabel={`Video call ${first}`}>
            <CustomIcon name="video" size={18} color={styles.videoText.color} />
            <Text style={styles.videoText}>Video</Text>
          </PressScale>
        </View>
      </View>

      <View style={styles.week} accessible accessibilityLabel={`This week you talked ${talkText(week.total)}`}>
        <View style={styles.weekHead}>
          <Text style={styles.weekTitle}>This week we talked</Text>
          <Text style={styles.weekTotal}>{talkText(week.total)}</Text>
        </View>
        <View style={styles.bars}>
          {week.days.map((d, i) => (
            <View key={i} style={styles.barCol}>
              <View style={[styles.bar, d.today && styles.barToday, { height: Math.max(4, Math.round((d.seconds / max) * 52)) }]} />
              <Text style={[styles.barDay, d.today && styles.barDayToday]}>{d.day}</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    wrap: { paddingHorizontal: 16, paddingTop: 12 },
    card: {
      backgroundColor: t.surface,
      borderRadius: 28,
      padding: 18,
      alignItems: 'center',
      shadowColor: t.brand,
      shadowOpacity: t.dark ? 0 : 0.12,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
      elevation: 3,
    },
    ring: { padding: 4, borderRadius: 44, borderWidth: 3, borderColor: t.brand },
    name: { fontFamily: FONTS.heavy, fontSize: 20, color: t.text, marginTop: 10 },
    sub: { fontFamily: FONTS.regular, fontSize: 13, color: t.muted },
    btnRow: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 14 },
    voiceBtn: {
      flex: 1,
      height: 50,
      borderRadius: 25,
      backgroundColor: t.brand,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    voiceText: { fontFamily: FONTS.heavy, fontSize: 15, color: t.brandText },
    videoBtn: {
      flex: 1,
      height: 50,
      borderRadius: 25,
      borderWidth: 1.5,
      borderColor: t.brand,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    videoText: { fontFamily: FONTS.heavy, fontSize: 15, color: t.brandStrong },
    week: { backgroundColor: t.brandSoft, borderRadius: 22, padding: 14, marginTop: 12 },
    weekHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
    weekTitle: { fontFamily: FONTS.heavy, fontSize: 15, color: t.text },
    weekTotal: { fontFamily: FONTS.heavy, fontSize: 17, color: t.brandStrong },
    bars: { flexDirection: 'row', alignItems: 'flex-end', height: 74, marginTop: 10, gap: 8 },
    barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
    bar: { width: '100%', maxWidth: 26, borderRadius: 6, backgroundColor: t.brand, opacity: 0.85 },
    barToday: { opacity: 1 },
    barDay: { fontFamily: FONTS.bold, fontSize: 11, color: t.muted, marginTop: 4 },
    barDayToday: { color: t.brandStrong },
  });
