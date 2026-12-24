/**
 * One of Flick's teddies (assets/teddies), by its id: <Teddy id="love_hugs" size={120} />.
 *
 * `play`: it moves a few times when it appears (a squeeze for a hug, a hop for "Yay!", a shiver for
 * "Freezing"), then rests, so a chat full of stickers stays calm and costs no battery. `playKey`
 * plays it again when it changes (lists reuse rows for other messages). Native driver only; with
 * "Reduce motion" on it stands still.
 */
import React, { useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';

import { teddyArt } from '../data/teddyArt';
import { prefersReducedMotion } from './motion';

// Each movement: how long one round takes, how many rounds, and where it is on the way (it always
// starts and ends at rest). Distances are a share of the teddy's size.
const MOVES = {
  hop: { ms: 760, rounds: 4, at: [0, 0.18, 0.5, 0.8, 1], y: [0, 0.02, -0.08, 0.015, 0], sy: [1, 0.94, 1.03, 0.95, 1] },
  beat: { ms: 1100, rounds: 4, at: [0, 0.2, 0.4, 0.6, 1], sx: [1, 1.07, 1, 1.05, 1], sy: [1, 1.07, 1, 1.05, 1] },
  squeeze: { ms: 1300, rounds: 4, at: [0, 0.3, 0.6, 1], sx: [1, 0.92, 0.94, 1], sy: [1, 1.04, 1.03, 1] },
  sway: { ms: 1700, rounds: 3, at: [0, 0.25, 0.75, 1], deg: [0, -4, 4, 0] },
  wiggle: { ms: 640, rounds: 5, at: [0, 0.25, 0.75, 1], deg: [0, -5, 5, 0] },
  shake: { ms: 300, rounds: 8, at: [0, 0.25, 0.75, 1], x: [0, -0.022, 0.022, 0] },
  breathe: { ms: 2400, rounds: 3, at: [0, 0.5, 1], sy: [1, 1.04, 1] },
};
const BY_KIND = { react: 'hop', love: 'beat', funny: 'wiggle', criminal: 'sway', mood: 'breathe', cute: 'hop', hello: 'sway', party: 'hop', x: 'breathe' };
const BY_TEDDY = {
  react_whatever: 'sway', react_nope: 'shake', react_hmm: 'sway', react_awkward: 'sway', react_idk: 'sway', react_omg: 'shake', react_nooo: 'shake', react_so_true: 'sway',
  love_hugs: 'squeeze', love_mine: 'squeeze', love_miss_you: 'breathe', love_only_you: 'sway', love_forever: 'sway',
  funny_dead: 'breathe', funny_bruh: 'breathe', funny_seriously: 'breathe', funny_popcorn: 'sway', funny_sus: 'sway', funny_actually: 'sway',
  criminal_busted: 'shake', criminal_freeze: 'shake', criminal_stole_heart: 'hop', criminal_innocent: 'breathe', criminal_locked_up: 'beat',
  mood_angry: 'shake', mood_freezing: 'shake', mood_crying: 'shake', mood_mind_blown: 'shake', mood_hungry: 'hop',
  cute_bear: 'squeeze', cute_koala: 'squeeze', cute_puppy: 'breathe', cute_penguin: 'sway', cute_butterflies: 'sway',
  hello_gn: 'breathe', hello_otw: 'hop', hello_sorry: 'breathe', hello_wyd: 'breathe', hello_home: 'hop',
  party_vibes: 'sway', party_lets_go: 'wiggle', party_cheers: 'sway', party_done: 'sway', party_ok: 'sway',
  x_happy: 'hop', x_thinking: 'sway',
};
/** The name of a teddy's movement (exported for tests). */
export const teddyMove = (id) => BY_TEDDY[id] || BY_KIND[String(id).split('_')[0]] || 'sway';

export default function Teddy({ id, size = 120, play = false, playKey, style }) {
  const t = useRef(new Animated.Value(0)).current;
  const art = teddyArt(id);
  const move = MOVES[teddyMove(id)];

  useEffect(() => {
    t.setValue(0);
    if (!play || !art || prefersReducedMotion()) return undefined;
    const anim = Animated.loop(Animated.timing(t, { toValue: 1, duration: move.ms, easing: Easing.linear, useNativeDriver: true }), {
      iterations: move.rounds,
    });
    anim.start();
    return () => {
      anim.stop();
      t.setValue(0);
    };
  }, [t, play, playKey, art, move]);

  if (!art) return null;
  const along = (values, unit = (v) => v) => t.interpolate({ inputRange: move.at, outputRange: values.map(unit) });
  const px = (v) => v * size;
  const transform = play
    ? [
        ...(move.x ? [{ translateX: along(move.x, px) }] : []),
        ...(move.y ? [{ translateY: along(move.y, px) }] : []),
        ...(move.deg ? [{ rotate: along(move.deg, (d) => `${d}deg`) }] : []),
        ...(move.sx ? [{ scaleX: along(move.sx) }] : []),
        ...(move.sy ? [{ scaleY: along(move.sy) }] : []),
      ]
    : [];
  return (
    <Animated.Image
      source={art}
      // The feet stay where they are: it leans and stretches from the ground up
      style={[{ width: size, height: size, transformOrigin: 'bottom', transform }, style]}
      resizeMode="contain"
      fadeDuration={0}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no"
      accessibilityIgnoresInvertColors
    />
  );
}
