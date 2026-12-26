/**
 * Love signals over the whole screen (services/loveSignals.js): hearts floating up for "Thinking of
 * you", 💋 for a kiss, a squeeze and a burst of hearts for a hug, flowers rising for good morning,
 * stars falling for good night. Also floating hearts when someone reacts ❤️ 😘 🥰… to my message.
 *
 * Mounted once at the app root; it also listens to the live connection, so a love signal from
 * someone shows on any screen of the app, not only inside their chat. Touches pass through
 * (pointerEvents="none"). With "Reduce motion" on, only the card shows.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Dimensions, Easing, StyleSheet, Text, View } from 'react-native';
import { chatSocket } from '../services/chatSocket';
import { getAuthSession } from '../services/api';
import { couple, nameFor } from '../services/couple';
import { loveSignals } from '../services/loveSignals';
import { isChatMuted } from '../services/chatMute';
import { LOVE_SIGNALS, isLoveReaction, isSameUser, loveSignalOf, reactionParticles } from '../screens/chat/chatHelpers';
import Teddy from './Teddy';
import { prefersReducedMotion } from './motion';
import { FONTS } from '../theme/fonts';

const COUNT = 16;

const parseMeta = (meta) => {
  if (!meta) return null;
  if (typeof meta === 'object') return meta;
  try {
    return JSON.parse(meta);
  } catch (_) {
    return null;
  }
};

/** The love signal in a live frame from someone else, or null. */
export function incomingLoveSignal(frame, myId) {
  if (frame?.type !== 'chat_message' || !frame.data) return null;
  const signal = loveSignalOf(parseMeta(frame.data.metadata));
  if (!signal) return null;
  return myId && isSameUser(frame.data.sender_id, myId) ? null : signal;
}

/** Kept for older callers: true for someone else's "Thinking of you". */
export const isIncomingThinkingOfYou = (frame, myId) => incomingLoveSignal(frame, myId)?.id === 'thinking';

/** Someone else reacted with a love emoji to a message I wrote. */
export function isLoveReactionToMe(frame, myId) {
  if (frame?.type !== 'message_reaction' || !frame.data) return false;
  const { emoji, user_id: reactor, sender_id: author } = frame.data;
  if (!emoji || !isLoveReaction(emoji) || !myId) return false;
  return isSameUser(author, myId) && !isSameUser(reactor, myId);
}

/** Start / end positions of each particle for a motion (exported for tests). */
export function makeParticles(motion, emojis, width, height) {
  const pick = (i) => emojis[i % emojis.length];
  return Array.from({ length: COUNT }, (_, i) => {
    const size = 22 + Math.random() * 20;
    if (motion === 'down') {
      // Stars drifting down from the top, slower and calmer
      return {
        key: `${Date.now()}_${i}`,
        emoji: pick(i),
        x0: Math.random() * (width - 40) + 4,
        y0: -50,
        dx: (Math.random() - 0.5) * 60,
        dy: height * (0.55 + Math.random() * 0.4),
        size: size * 0.85,
        delay: Math.random() * 900,
        duration: 2600 + Math.random() * 1200,
        endScale: 0.8 + Math.random() * 0.4,
      };
    }
    if (motion === 'hug') {
      // After the squeeze, hearts burst out from the middle in every direction
      const angle = (i / COUNT) * Math.PI * 2 + Math.random() * 0.3;
      const dist = 110 + Math.random() * 120;
      return {
        key: `${Date.now()}_${i}`,
        emoji: pick(i),
        x0: width / 2 - 16,
        y0: height / 2 - 16,
        dx: Math.cos(angle) * dist,
        dy: Math.sin(angle) * dist,
        size,
        delay: 450 + Math.random() * 200,
        duration: 1500 + Math.random() * 700,
        endScale: 1 + Math.random() * 0.4,
      };
    }
    return {
      key: `${Date.now()}_${i}`,
      emoji: pick(i),
      x0: Math.random() * (width - 40) + 4,
      y0: height + 10,
      dx: (Math.random() - 0.5) * 70,
      dy: -height * (0.55 + Math.random() * 0.35),
      size,
      delay: Math.random() * 600,
      duration: 2000 + Math.random() * 1200,
      endScale: 0.9 + Math.random() * 0.5,
    };
  });
}

function Particle({ spec }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(t, {
      toValue: 1,
      duration: spec.duration,
      delay: spec.delay,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [t, spec]);

  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [0, spec.dy] });
  const translateX = t.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, spec.dx * 0.55, spec.dx] });
  const opacity = t.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 0.9, 0] });
  const scale = t.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.4, 1, spec.endScale] });

  return (
    <Animated.Text
      style={[
        styles.particle,
        { left: spec.x0, top: spec.y0, fontSize: spec.size, opacity, transform: [{ translateX }, { translateY }, { scale }] },
      ]}
    >
      {spec.emoji}
    </Animated.Text>
  );
}

export default function LoveBurstHost() {
  const [burst, setBurst] = useState(null); // { id, kind, signal, name, particles }
  const card = useRef(new Animated.Value(0)).current;
  const squeeze = useRef(new Animated.Value(1)).current;
  const jolt = useRef(new Animated.Value(0)).current; // "I'm angry": the card shakes sideways
  const clearTimer = useRef(null);
  const seen = useRef(new Set());

  useEffect(() => {
    const show = ({ kind, name, signal, particles, at }) => {
      const def = LOVE_SIGNALS[signal] || LOVE_SIGNALS.thinking;
      const { width, height } = Dimensions.get('window');
      const calm = prefersReducedMotion();
      const motion = kind === 'reaction' ? 'up' : def.motion;
      const emojis = particles || def.particles;
      setBurst({ id: at, kind, def, name, motion, particles: calm ? [] : makeParticles(motion, emojis, width, height) });

      card.setValue(0);
      squeeze.setValue(1);
      jolt.setValue(0);
      if (kind === 'received') {
        const steps = [Animated.spring(card, { toValue: 1, damping: 12, stiffness: 180, mass: 0.7, useNativeDriver: true })];
        if (def.motion === 'hug' && !calm) {
          // The hug: the card squeezes in twice, like arms closing around you
          steps.push(
            Animated.sequence([
              Animated.timing(squeeze, { toValue: 0.86, duration: 160, useNativeDriver: true }),
              Animated.spring(squeeze, { toValue: 1.08, damping: 6, stiffness: 260, useNativeDriver: true }),
              Animated.timing(squeeze, { toValue: 0.9, duration: 150, useNativeDriver: true }),
              Animated.spring(squeeze, { toValue: 1, damping: 8, stiffness: 220, useNativeDriver: true }),
            ])
          );
        }
        if (def.shake && !calm) {
          const to = (toValue) => Animated.timing(jolt, { toValue, duration: 55, useNativeDriver: true });
          steps.push(Animated.sequence([to(-12), to(11), to(-9), to(7), to(-4), to(0), to(-8), to(6), to(0)]));
        }
        steps.push(Animated.delay(1300), Animated.timing(card, { toValue: 0, duration: 380, useNativeDriver: true }));
        Animated.sequence(steps).start();
      }
      clearTimeout(clearTimer.current);
      clearTimer.current = setTimeout(() => setBurst(null), motion === 'down' ? 4600 : 3800);
    };
    const offSignals = loveSignals.subscribe(show);

    // Someone else's love signal or love reaction arriving live (or by push while the app is open)
    const offSocket = chatSocket.addListener((frame) => {
      const myId = getAuthSession()?.user?.id;
      const signal = incomingLoveSignal(frame, myId);
      const reaction = !signal && isLoveReactionToMe(frame, myId);
      if (!signal && !reaction) return;
      const key = signal
        ? `m:${frame.data.message_id || frame.data.id || ''}`
        : `r:${frame.data.message_id}:${frame.data.user_id}:${frame.data.emoji}`;
      if (seen.current.has(key)) return;
      seen.current.add(key);
      if (seen.current.size > 300) seen.current.clear();
      // Not while the app is in the background: the notification says it there
      if (AppState.currentState !== 'active') return;
      const quiet = isChatMuted(frame.data.group_id || (signal ? frame.data.sender_id : frame.data.user_id));
      if (signal) loveSignals.burst('received', { signal: signal.id, name: nameFor(couple.get(), { id: frame.data.sender_id }, frame.data.sender_name || null), quiet });
      else loveSignals.burst('reaction', { particles: reactionParticles(frame.data.emoji), quiet });
    });

    return () => {
      offSignals();
      offSocket();
      clearTimeout(clearTimer.current);
    };
  }, [card, squeeze, jolt]);

  if (!burst) return null;
  const cardStyle = {
    opacity: card,
    transform: [
      { translateX: jolt },
      { scale: Animated.multiply(card.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }), squeeze) },
    ],
  };
  const { def } = burst;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityLiveRegion="polite">
      {burst.particles.map((spec) => (
        <Particle key={spec.key} spec={spec} />
      ))}
      {burst.kind === 'received' && (
        <View style={styles.cardWrap}>
          <Animated.View style={[styles.card, def.motion === 'down' && styles.cardNight, cardStyle]} accessibilityRole="text">
            <Teddy id={def.teddy} size={132} play playKey={burst.id} style={styles.cardTeddy} />
            <Text style={[styles.cardText, def.motion === 'down' && styles.cardTextNight]}>
              {burst.name ? def.from(burst.name) : def.title}
            </Text>
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  particle: { position: 'absolute' },
  cardWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  card: {
    alignItems: 'center',
    maxWidth: '80%',
    paddingHorizontal: 26,
    paddingVertical: 18,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.95)',
    shadowColor: '#E11D48',
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  cardNight: { backgroundColor: 'rgba(30,27,75,0.94)', shadowColor: '#6366F1' },
  cardTeddy: { marginBottom: 6 },
  cardText: { fontSize: 17, fontFamily: FONTS.bold, color: '#BE123C', textAlign: 'center' },
  cardTextNight: { color: '#E0E7FF' },
});
