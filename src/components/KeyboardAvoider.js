import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, Keyboard, LayoutAnimation, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Keeps its bottom edge (a message bar, a form, a bottom sheet, a list) above the on-screen
 * keyboard, on screens and inside Modals. Use it in place of KeyboardAvoidingView:
 *
 *   <KeyboardAvoider style={{ flex: 1 }}>…</KeyboardAvoider>
 *
 * Give it a fixed or flex size (flex: 1, absoluteFill…): it adds bottom padding, which would
 * only grow a view that sizes to its content.
 *
 * `bottomInset`: empty space at the bottom of the content that may go behind the keyboard,
 * usually a sheet's safe-area padding (insets.bottom). Without it the sheet's buttons float
 * that far above the keyboard. "safeArea" uses the bottom inset of the SafeAreaProvider this
 * view sits in, i.e. exactly what a bottom SafeAreaView inside it adds (in a Modal, wrap the
 * Modal's content in a SafeAreaProvider).
 *
 * How: the view is measured on screen whenever the keyboard opens, changes height (emoji panel,
 * suggestion strip, another keyboard) or the view resizes, and padded by exactly the part the
 * keyboard covers. No offsets to keep in sync with headers, and a floating or split keyboard
 * covers nothing, so nothing is added.
 *  - iOS: the keyboard announces its move in advance, so the content slides with it.
 *  - Android 15+: apps are drawn edge-to-edge, so neither the activity window nor a Modal's
 *    window shrinks for the keyboard any more (adjustResize does nothing), and
 *    KeyboardAvoidingView's "height" mode remembers a stale height (the message bar stayed half
 *    behind the keyboard on Samsung phones).
 *  - Android 14 and older: the window still shrinks for the keyboard (adjustResize), so this is a
 *    plain View.
 */
const MEASURES = Platform.OS === 'ios' || (Platform.OS === 'android' && Platform.Version >= 35);

/**
 * True where this view does the avoiding itself (iOS, Android 15+). Where it's false (Android 14 and
 * older) the window shrinks for the keyboard instead, so content under it must drop its own
 * bottom safe-area padding while the keyboard is open.
 */
export const KEYBOARD_MEASURED = MEASURES;

// iOS reports the keyboard before it moves; Android only once it's there
const SHOW = Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow';
const HIDE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

export default function KeyboardAvoider({ bottomInset = 0, enabled = true, style, children, ...rest }) {
  if (!MEASURES) {
    return (
      <View style={style} {...rest}>
        {children}
      </View>
    );
  }
  return (
    <MeasuringAvoider bottomInset={bottomInset} enabled={enabled} style={style} {...rest}>
      {children}
    </MeasuringAvoider>
  );
}

/** The keyboard's frame, or null when it's closed (on iOS a closing frame ends below the screen). */
const openKeyboard = (e) => {
  const kb = e?.endCoordinates;
  if (!kb) return null;
  return kb.screenY >= Dimensions.get('screen').height - 1 ? null : kb;
};

function MeasuringAvoider({ bottomInset, enabled, style, onLayout, children, ...rest }) {
  const insets = useSafeAreaInsets();
  const ref = useRef(null);
  const keyboardRef = useRef(Keyboard.isVisible() ? Keyboard.metrics() : null);
  const overlapRef = useRef(0);
  const [overlap, setOverlap] = useState(0);

  // `motion`: the keyboard event's duration / easing, to move in step with it (iOS)
  const update = useCallback((motion) => {
    const apply = (value) => {
      if (value === overlapRef.current) return;
      if (motion?.duration) {
        LayoutAnimation.configureNext({
          duration: Math.max(motion.duration, 10),
          update: { duration: Math.max(motion.duration, 10), type: LayoutAnimation.Types[motion.easing] || 'keyboard' },
        });
      }
      overlapRef.current = value;
      setOverlap(value);
    };
    const kb = keyboardRef.current;
    if (!kb) {
      apply(0);
      return;
    }
    // measureInWindow and the keyboard's screenY both count from the top of the screen
    ref.current?.measureInWindow((x, y, width, height) => {
      if (keyboardRef.current !== kb || height === undefined) return; // the keyboard changed meanwhile
      apply(Math.max(0, Math.round(y + height - kb.screenY)));
    });
  }, []);

  useEffect(() => {
    // Also fires when the open keyboard changes height
    const show = Keyboard.addListener(SHOW, (e) => {
      keyboardRef.current = openKeyboard(e);
      update(e);
    });
    const hide = Keyboard.addListener(HIDE, (e) => {
      keyboardRef.current = null;
      update(e);
    });
    // Mounted while the keyboard is already open (a Modal opened from a focused input)
    if (keyboardRef.current) update();
    return () => {
      show.remove();
      hide.remove();
    };
  }, [update]);

  const handleLayout = useCallback(
    (e) => {
      // moved or resized (rotation, a header appearing, a sheet sliding in): re-measure
      if (keyboardRef.current) update();
      onLayout?.(e);
    },
    [update, onLayout]
  );

  const covered = bottomInset === 'safeArea' ? insets.bottom : bottomInset;
  const padding = enabled ? Math.max(0, overlap - covered) : 0;
  return (
    <View
      ref={ref}
      style={StyleSheet.compose(style, padding ? { paddingBottom: padding } : null)}
      onLayout={handleLayout}
      {...rest}
    >
      {children}
    </View>
  );
}
