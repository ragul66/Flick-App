/**
 * A full-screen photo you can zoom like in WhatsApp / the Photos app:
 *   - pinch with two fingers to zoom in and out (around the point between your fingers)
 *   - drag with one finger to look around while zoomed in
 *   - double-tap to zoom in there (2.5x), double-tap again to zoom back out
 * The photo can't be dragged off-screen, and pinching smaller than normal springs back.
 * Give it children instead of a `uri` to zoom something that isn't a photo (e.g. someone's initials).
 *
 * Plain React Native (PanResponder + Animated): no extra native library.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, PanResponder, StyleSheet, View } from 'react-native';

export const MIN_SCALE = 1;
export const MAX_SCALE = 5;
export const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 280;
const TAP_SLOP = 10; // a finger moving less than this is a tap, not a drag

/* ------------------------------ the maths (pure) ------------------------------ */

export const touchDistance = ([a, b]) => Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
export const touchMidpoint = ([a, b]) => ({ x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2 });

/** How big the photo is drawn ("contain": as large as fits, keeping its shape). */
export function fittedSize(image, box) {
  if (!image?.width || !image?.height || !box.width || !box.height) return { width: box.width, height: box.height };
  const k = Math.min(box.width / image.width, box.height / image.height);
  return { width: image.width * k, height: image.height * k };
}

/** Keeps the zoomed photo covering the screen: no empty band at an edge you dragged past. */
export function clampTranslate({ x, y }, scale, content, box) {
  const maxX = Math.max(0, (content.width * scale - box.width) / 2);
  const maxY = Math.max(0, (content.height * scale - box.height) / 2);
  return { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
}

/**
 * Zooming from `s0` to `s1` around `focal` (a point measured from the centre of the screen):
 * the spot under your fingers stays under your fingers.
 */
export function zoomAround(t0, s0, s1, focal) {
  const k = s1 / s0;
  return { x: focal.x - (focal.x - t0.x) * k, y: focal.y - (focal.y - t0.y) * k };
}

/* ------------------------------ the component ------------------------------ */

export default function ZoomableImage({ uri, children, style, onZoomChange, onError, testID }) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [imageSize, setImageSize] = useState(null);

  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  // The current values (Animated values can't be read synchronously in a gesture)
  const view = useRef({ scale: 1, x: 0, y: 0 });
  const gesture = useRef(null); // where the current gesture started
  const lastTap = useRef({ at: 0, x: 0, y: 0 });
  const live = useRef({ box, imageSize, onZoomChange });
  live.current = { box, imageSize, onZoomChange };

  useEffect(() => {
    let alive = true;
    setImageSize(null);
    if (uri) {
      Image.getSize(
        uri,
        (width, height) => alive && setImageSize({ width, height }),
        () => {}
      );
    }
    return () => {
      alive = false;
    };
  }, [uri]);

  const apply = (next, animate) => {
    const prevZoomed = view.current.scale > 1.01;
    view.current = next;
    if (animate) {
      Animated.parallel([
        Animated.spring(scale, { toValue: next.scale, useNativeDriver: true, friction: 7 }),
        Animated.spring(tx, { toValue: next.x, useNativeDriver: true, friction: 7 }),
        Animated.spring(ty, { toValue: next.y, useNativeDriver: true, friction: 7 }),
      ]).start();
    } else {
      scale.setValue(next.scale);
      tx.setValue(next.x);
      ty.setValue(next.y);
    }
    const zoomed = next.scale > 1.01;
    if (zoomed !== prevZoomed) live.current.onZoomChange?.(zoomed);
  };

  // Back to normal size whenever another photo is shown
  useEffect(() => {
    apply({ scale: 1, x: 0, y: 0 }, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  const content = () => fittedSize(live.current.imageSize, live.current.box);
  // A point on screen, measured from the centre of the viewer
  const fromCentre = (pageX, pageY, origin) => ({
    x: pageX - origin.x - live.current.box.width / 2,
    y: pageY - origin.y - live.current.box.height / 2,
  });

  const responder = useMemo(() => {
    const begin = (evt) => {
      const touches = evt.nativeEvent.touches || [];
      const first = touches[0] || evt.nativeEvent;
      const origin = gesture.current?.origin || {
        x: first.pageX - (first.locationX ?? first.pageX),
        y: first.pageY - (first.locationY ?? first.pageY),
      };
      gesture.current = {
        origin,
        fingers: touches.length,
        start: { ...view.current },
        distance: touches.length >= 2 ? touchDistance(touches) : 0,
        mid: touches.length >= 2 ? touchMidpoint(touches) : { x: first.pageX, y: first.pageY },
        startPoint: { x: first.pageX, y: first.pageY },
        moved: false,
        startedAt: Date.now(),
      };
    };

    const settle = (animate = true) => {
      const v = view.current;
      if (v.scale <= MIN_SCALE) {
        apply({ scale: MIN_SCALE, x: 0, y: 0 }, animate); // springs back from a pinch-out
        return;
      }
      const t = clampTranslate(v, v.scale, content(), live.current.box);
      apply({ scale: v.scale, ...t }, animate);
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (evt) => (evt.nativeEvent.touches || []).length >= 2 || view.current.scale > 1.01,
      onPanResponderTerminationRequest: () => view.current.scale <= 1.01,
      onPanResponderGrant: (evt) => begin(evt),
      onPanResponderMove: (evt) => {
        const touches = evt.nativeEvent.touches || [];
        // A second finger touched down (or one lifted): restart from where things are now
        if (!gesture.current || touches.length !== gesture.current.fingers) begin(evt);
        const g = gesture.current;
        if (touches.length >= 2) {
          g.moved = true;
          const s1 = Math.min(MAX_SCALE, Math.max(MIN_SCALE * 0.6, g.start.scale * (touchDistance(touches) / (g.distance || 1))));
          const mid = touchMidpoint(touches);
          const focal = fromCentre(g.mid.x, g.mid.y, g.origin);
          const t = zoomAround(g.start, g.start.scale, s1, focal);
          // ...and the photo follows the fingers as they move together
          apply({ scale: s1, x: t.x + (mid.x - g.mid.x), y: t.y + (mid.y - g.mid.y) }, false);
          return;
        }
        const p = touches[0] || evt.nativeEvent;
        const dx = p.pageX - g.startPoint.x;
        const dy = p.pageY - g.startPoint.y;
        if (Math.hypot(dx, dy) > TAP_SLOP) g.moved = true;
        if (view.current.scale > 1.01 && g.moved) {
          // Dragging a zoomed photo; a little give past the edges, settled on release
          const t = { x: g.start.x + dx, y: g.start.y + dy };
          const c = clampTranslate(t, view.current.scale, content(), live.current.box);
          apply({ scale: view.current.scale, x: c.x + (t.x - c.x) / 3, y: c.y + (t.y - c.y) / 3 }, false);
        }
      },
      onPanResponderRelease: (evt) => {
        const g = gesture.current;
        gesture.current = null;
        if (g && !g.moved && g.fingers <= 1) {
          const now = Date.now();
          const tap = { x: g.startPoint.x, y: g.startPoint.y };
          const near = Math.hypot(tap.x - lastTap.current.x, tap.y - lastTap.current.y) < 40;
          if (now - lastTap.current.at < DOUBLE_TAP_MS && near) {
            lastTap.current = { at: 0, x: 0, y: 0 };
            if (view.current.scale > 1.01) {
              apply({ scale: 1, x: 0, y: 0 }, true);
            } else {
              const focal = fromCentre(tap.x, tap.y, g.origin);
              const t = zoomAround({ x: 0, y: 0 }, 1, DOUBLE_TAP_SCALE, focal);
              apply({ scale: DOUBLE_TAP_SCALE, ...clampTranslate(t, DOUBLE_TAP_SCALE, content(), live.current.box) }, true);
            }
            return;
          }
          lastTap.current = { at: now, ...tap };
          return;
        }
        settle(true);
      },
      onPanResponderTerminate: () => {
        gesture.current = null;
        settle(true);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const zoom = { transform: [{ translateX: tx }, { translateY: ty }, { scale }] };

  return (
    <View
      testID={testID}
      style={[styles.fill, style]}
      onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      accessibilityLabel="Photo. Pinch or double-tap to zoom"
      {...responder.panHandlers}
    >
      {/* Not touchable itself: touches are then measured from this viewer, not from the photo, which
          moves and grows as it's zoomed */}
      <Animated.View pointerEvents="none" style={[styles.fill, styles.centre, zoom]}>
        {children || <Image source={{ uri }} resizeMode="contain" style={styles.fill} onError={onError} />}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, width: '100%', height: '100%', overflow: 'hidden' },
  centre: { alignItems: 'center', justifyContent: 'center' },
});
