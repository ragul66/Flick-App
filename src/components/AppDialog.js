import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import CustomIcon from './CustomIcon';
import { useThemedStyles, useTheme } from '../theme/ThemeProvider';
import { SHADOW, SIZE } from '../theme/theme';
import { FONTS } from '../theme/fonts';

/**
 * The app's own centered pop-up, used instead of the system alert and for option pickers.
 *
 *  - Confirmation / message: title, message, buttons [{ text, style: 'cancel' | 'destructive' | 'default', onPress }]
 *  - Picker: title, options [{ value, label, description? }], selected, onSelect(value)
 *
 * Tapping outside or pressing Android back closes it (and runs the 'cancel' button, if any).
 */
export default function AppDialog({
  visible,
  title,
  message,
  options,
  selected,
  onSelect,
  buttons,
  onClose,
}) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const scale = useRef(new Animated.Value(0.92)).current;
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    scale.setValue(0.92);
    fade.setValue(0);
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 7, tension: 120, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [visible, scale, fade]);

  const list = Array.isArray(buttons) && buttons.length ? buttons : options ? [] : [{ text: 'OK' }];
  const cancelBtn = list.find((b) => b.style === 'cancel');
  const dismiss = () => {
    onClose?.();
    cancelBtn?.onPress?.();
  };
  const press = (btn) => {
    onClose?.();
    btn.onPress?.();
  };
  // Short labels sit side by side (right-aligned); longer ones stack full width
  const stacked = list.length > 2 || list.reduce((n, b) => n + String(b.text || '').length, 0) > 22;

  return (
    <Modal visible={!!visible} transparent animationType="none" statusBarTranslucent onRequestClose={dismiss}>
      <Animated.View style={[styles.backdrop, { opacity: fade }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel="Close" />
        <Animated.View style={[styles.card, { opacity: fade, transform: [{ scale }] }]} accessibilityViewIsModal>
          {!!title && <Text style={styles.title}>{title}</Text>}
          {!!message && <Text style={styles.message}>{message}</Text>}

          {Array.isArray(options) && (
            <View style={styles.options}>
              {options.map((o) => {
                const isOn = o.value === selected;
                return (
                  <TouchableOpacity
                    key={String(o.value)}
                    style={[styles.option, isOn && styles.optionOn]}
                    activeOpacity={0.7}
                    onPress={() => {
                      onSelect?.(o.value);
                      onClose?.();
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isOn }}
                  >
                    <View style={[styles.radio, isOn && styles.radioOn]}>
                      {isOn && <CustomIcon name="check" size={13} color={theme.brandText} />}
                    </View>
                    <View style={styles.optionTextWrap}>
                      <Text style={[styles.optionLabel, isOn && styles.optionLabelOn]}>{o.label}</Text>
                      {!!o.description && <Text style={styles.optionDesc}>{o.description}</Text>}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {list.length > 0 && (
            <View style={[styles.buttons, stacked && styles.buttonsStacked]}>
              {list.map((b, i) => (
                <TouchableOpacity
                  key={`${b.text}-${i}`}
                  style={[styles.button, stacked && styles.buttonStacked, b.style === 'destructive' && stacked && styles.buttonDanger]}
                  activeOpacity={0.7}
                  onPress={() => press(b)}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.buttonText,
                      b.style === 'cancel' && styles.buttonTextCancel,
                      b.style === 'destructive' && styles.buttonTextDanger,
                    ]}
                  >
                    {b.text}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: t.overlay, justifyContent: 'center', alignItems: 'center', padding: 28 },
    card: {
      width: '100%',
      maxWidth: 360,
      backgroundColor: t.elevated,
      borderRadius: 24,
      paddingTop: 22,
      paddingHorizontal: 20,
      paddingBottom: 12,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.border,
      ...SHADOW.lg(t),
    },
    title: { fontSize: t.fs(18), fontFamily: FONTS.heavy, color: t.text, marginBottom: 6 },
    message: { fontSize: t.fs(14.5), fontFamily: FONTS.regular, lineHeight: t.fs(21), color: t.muted, marginBottom: 8 },

    options: { marginTop: 8, marginBottom: 4 },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      paddingHorizontal: 12,
      borderRadius: 14,
      marginBottom: 6,
      backgroundColor: t.surfaceAlt,
      borderWidth: 1.5,
      borderColor: 'transparent',
    },
    optionOn: { borderColor: t.brand, backgroundColor: t.brandPale },
    radio: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: t.track,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },
    radioOn: { backgroundColor: t.brand, borderColor: t.brand },
    optionTextWrap: { flex: 1 },
    optionLabel: { fontSize: t.fs(15.5), fontFamily: FONTS.semibold, color: t.text },
    optionLabelOn: { fontFamily: FONTS.heavy },
    optionDesc: { fontSize: t.fs(12.5), fontFamily: FONTS.regular, color: t.muted, marginTop: 2 },

    buttons: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10 },
    buttonsStacked: { flexDirection: 'column-reverse', alignItems: 'stretch' },
    button: { minHeight: SIZE.hit, justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, marginLeft: 4, minWidth: 64, alignItems: 'center' },
    buttonStacked: { marginLeft: 0, marginTop: 6, paddingVertical: 12, backgroundColor: t.surfaceAlt },
    buttonDanger: { backgroundColor: t.dangerSoft },
    buttonText: { fontSize: t.fs(15), fontFamily: FONTS.bold, color: t.brandStrong },
    buttonTextCancel: { color: t.muted, fontFamily: FONTS.bold },
    buttonTextDanger: { color: t.danger },
  });
