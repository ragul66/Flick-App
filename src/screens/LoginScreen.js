import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  Pressable,
  StatusBar,
  Platform,
  ScrollView,
  Animated,
  Easing,
  Modal,
  FlatList,
  Keyboard,
  Vibration,
  TouchableWithoutFeedback,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { sendOtpApi, verifyOtpApi, consumeSessionEndReason, SESSION_END } from '../services/api';
import { useTheme, useThemedStyles, BRAND } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { SPACE } from '../theme/theme';
import KeyboardAvoider, { KEYBOARD_MEASURED } from '../components/KeyboardAvoider';
import { FadeIn, prefersReducedMotion, useAppear, useSheetMotion } from '../components/motion';
import { LiquidBlob, LiquidButton } from '../components/liquid';

/* ----------------------------- Config ----------------------------- */

const APP_NAME = 'Flick';
const OTP_LENGTH = 6;
const RESEND_SECONDS = 30;

// iOS pads the bottom by the keyboard height; Android shrinks the view's height.
// Both work whether or not the Android window resizes itself (edge-to-edge or not).

const HERO_FULL = 290;
const HERO_COMPACT = 124;

// Fixed colours for the rose hero (same in light and dark mode).
// Everything below the hero follows the app theme.
const COLORS = {
  brand: BRAND,
  brandSoft: '#FB7185',
  ink: '#2D1B2E',
  onBrand: '#FFFFFF',
};

const COUNTRIES = [
  { code: 'IN', name: 'India', dial: '+91', flag: '🇮🇳', len: 10 },
  { code: 'US', name: 'United States', dial: '+1', flag: '🇺🇸', len: 10 },
  { code: 'GB', name: 'United Kingdom', dial: '+44', flag: '🇬🇧', len: 10 },
  { code: 'AE', name: 'United Arab Emirates', dial: '+971', flag: '🇦🇪', len: 9 },
  { code: 'SA', name: 'Saudi Arabia', dial: '+966', flag: '🇸🇦', len: 9 },
  { code: 'SG', name: 'Singapore', dial: '+65', flag: '🇸🇬', len: 8 },
  { code: 'AU', name: 'Australia', dial: '+61', flag: '🇦🇺', len: 9 },
  { code: 'CA', name: 'Canada', dial: '+1', flag: '🇨🇦', len: 10 },
  { code: 'DE', name: 'Germany', dial: '+49', flag: '🇩🇪', len: 10 },
  { code: 'BD', name: 'Bangladesh', dial: '+880', flag: '🇧🇩', len: 10 },
  { code: 'LK', name: 'Sri Lanka', dial: '+94', flag: '🇱🇰', len: 9 },
  { code: 'NP', name: 'Nepal', dial: '+977', flag: '🇳🇵', len: 10 },
  { code: 'PK', name: 'Pakistan', dial: '+92', flag: '🇵🇰', len: 10 },
];

/* ----------------------------- Helpers ----------------------------- */

const formatPhone = (digits, dial) => {
  if (dial === '+91') {
    return digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
  }
  return digits
    .replace(/^(\d{3})(\d)/, '$1 $2')
    .replace(/^(\d{3}) (\d{3})(\d)/, '$1 $2 $3');
};

const formatTimer = (s) => `0:${String(s).padStart(2, '0')}`;

// Vibration needs a permission on some Android builds; never let it crash the screen.
const safeVibrate = (ms) => {
  try {
    Vibration.vibrate(ms);
  } catch (_) { }
};

/* ------------------------- Small UI components ------------------------- */

// Gently bobbing wrapper used for the chat bubbles in the hero.
function Floating({ children, style, delay = 0, distance = 8, duration = 2200 }) {
  const y = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(y, {
          toValue: -distance,
          duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(y, {
          toValue: 0,
          duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    const run = Animated.sequence([Animated.delay(delay), loop]);
    run.start();
    return () => run.stop();
  }, [y, delay, distance, duration]);

  return (
    <Animated.View style={[{ position: 'absolute' }, style, { transform: [{ translateY: y }] }]}>
      {children}
    </Animated.View>
  );
}

// Blinking text cursor shown in the active OTP box.
function Caret() {
  const styles = useThemedStyles(makeStyles);
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0, duration: 500, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 500, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[styles.caret, { opacity }]} />;
}

// Primary button: liquid squash on press, wobble on release, melts into a spinner while loading.
function PrimaryButton({ title, onPress, loading, disabled }) {
  const theme = useTheme();
  return (
    <LiquidButton
      title={title}
      onPress={onPress}
      loading={loading}
      disabled={disabled}
      color={theme.brand}
      textColor={theme.brandText}
      shadowColor="#B07A00"
    />
  );
}

// One OTP box: pops when a digit lands, glows while it's the active box, and takes part in the
// ripple that runs across all six when the code is complete.
function OtpCell({ char, active, hasError, index, ripple }) {
  const styles = useThemedStyles(makeStyles);
  const pop = useRef(new Animated.Value(1)).current;
  const lift = useRef(new Animated.Value(0)).current;
  const glow = useAppear(active);
  const prevChar = useRef(char);

  useEffect(() => {
    if (char && !prevChar.current && !prefersReducedMotion()) {
      pop.setValue(0.7);
      Animated.spring(pop, { toValue: 1, damping: 7, stiffness: 300, mass: 0.6, useNativeDriver: true }).start();
    }
    prevChar.current = char;
  }, [char, pop]);

  useEffect(() => {
    if (!ripple || prefersReducedMotion()) return undefined;
    const anim = Animated.sequence([
      Animated.delay(index * 55),
      Animated.timing(lift, { toValue: -9, duration: 130, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(lift, { toValue: 0, damping: 7, stiffness: 260, useNativeDriver: true }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [ripple, index, lift]);

  return (
    <Animated.View style={{ transform: [{ translateY: lift }, { scale: pop }] }}>
      {/* soft halo around the active box */}
      <Animated.View
        pointerEvents="none"
        style={[styles.otpGlow, { opacity: glow, transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }]}
      />
      <View style={[styles.otpBox, !!char && styles.otpBoxFilled, active && styles.otpBoxActive, hasError && styles.otpBoxError]}>
        {char ? <Text style={styles.otpChar}>{char}</Text> : active ? <Caret /> : null}
      </View>
    </Animated.View>
  );
}

// Six boxes driven by one hidden input. Supports paste, SMS autofill and backspace.
function OtpBoxes({ value, onChange, inputRef, hasError }) {
  const styles = useThemedStyles(makeStyles);
  const [focused, setFocused] = useState(false);
  const complete = value.length === OTP_LENGTH;

  return (
    <Pressable onPress={() => inputRef.current?.focus()} style={styles.otpRow}>
      {Array.from({ length: OTP_LENGTH }).map((_, i) => (
        <OtpCell
          key={i}
          index={i}
          char={value[i]}
          active={focused && (i === value.length || (i === OTP_LENGTH - 1 && complete))}
          hasError={hasError}
          ripple={complete && !hasError}
        />
      ))}
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, OTP_LENGTH))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        autoFocus
        caretHidden
        style={styles.otpHiddenInput}
      />
    </Pressable>
  );
}

// Green tick that pops into the phone field once the number is complete.
function CompleteCheck({ visible }) {
  const styles = useThemedStyles(makeStyles);
  const v = useAppear(visible, { spring: { damping: 9, stiffness: 300, mass: 0.6, useNativeDriver: true } });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.completeCheck,
        {
          opacity: v,
          transform: [
            { scale: v },
            { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '0deg'] }) },
          ],
        },
      ]}
    >
      <Text style={styles.completeCheckText}>✓</Text>
    </Animated.View>
  );
}

// Bottom sheet for choosing the country code. Lifts above the keyboard while searching.
function CountryPicker({ visible, onClose, onSelect, selected }) {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [query, setQuery] = useState('');

  const data = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter((c) => c.name.toLowerCase().includes(q) || c.dial.includes(q));
  }, [query]);

  const close = () => {
    setQuery('');
    onClose();
  };
  const motion = useSheetMotion(visible);

  return (
    <Modal visible={motion.mounted} transparent animationType="none" onShow={motion.onShow} onRequestClose={close}>
      <KeyboardAvoider style={styles.modalWrap} bottomInset={insets.bottom}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close}>
          <Animated.View style={[styles.modalDim, motion.backdrop]} />
        </Pressable>
        <Animated.View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }, motion.sheet]}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>Choose your country</Text>
          <TextInput
            style={styles.sheetSearch}
            placeholder="Search country or code"
            placeholderTextColor={theme.placeholder}
            value={query}
            onChangeText={setQuery}
          />
          <FlatList
            data={data}
            keyExtractor={(item) => item.code}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={styles.sheetEmpty}>No country matches “{query}”.</Text>}
            renderItem={({ item }) => {
              const isSelected = item.code === selected.code;
              return (
                <TouchableOpacity
                  style={[styles.countryRow, isSelected && styles.countryRowSelected]}
                  activeOpacity={0.7}
                  onPress={() => {
                    onSelect(item);
                    close();
                  }}
                >
                  <Text style={styles.countryFlag}>{item.flag}</Text>
                  <Text style={styles.countryName}>{item.name}</Text>
                  <Text style={styles.countryDial}>{item.dial}</Text>
                </TouchableOpacity>
              );
            }}
          />
        </Animated.View>
      </KeyboardAvoider>
    </Modal>
  );
}

/* ----------------------------- Screen ----------------------------- */

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  // Shown once when the previous session was ended by the server rather than by the user
  const [notice] = useState(() =>
    consumeSessionEndReason() === SESSION_END.EXPIRED
      ? 'Your session has expired. Please log in again.'
      : ''
  );

  const [country, setCountry] = useState(COUNTRIES[0]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [phoneFocused, setPhoneFocused] = useState(false);
  const [step, setStep] = useState('phone'); // 'phone' | 'otp'
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const cardInset = Math.max(insets.bottom, SPACE.lg) + SPACE.sm;

  const otpRef = useRef(null);
  const verifyingRef = useRef(false);
  const scrollRef = useRef(null);

  // Animation values.
  // IMPORTANT: `keyboardProgress` drives layout (height, margins, font size), so it is
  // JS-driven. The others use the native driver (opacity / transform only). A single
  // Animated.View must never mix the two kinds, so every view below uses one kind only.
  const keyboardProgress = useRef(new Animated.Value(0)).current;
  const heroAnim = useRef(new Animated.Value(0)).current;
  const cardAnim = useRef(new Animated.Value(0)).current;
  const stepAnim = useRef(new Animated.Value(1)).current;
  const stepSlide = useRef(new Animated.Value(0)).current;
  // One shake per step: the phone field and the code boxes never share an animated value, so a
  // shake can't reach a view that was removed when the step changed
  const shakePhone = useRef(new Animated.Value(0)).current;
  const shakeOtp = useRef(new Animated.Value(0)).current;
  const stepRef = useRef('phone');
  const pulse = useRef(new Animated.Value(0)).current;
  const pulse2 = useRef(new Animated.Value(0)).current;
  const logoAnim = useRef(new Animated.Value(0)).current;
  const letterAnims = useRef(APP_NAME.split('').map(() => new Animated.Value(0))).current;
  const phoneHalo = useAppear(phoneFocused);

  const fullPhone = `${country.dial}${phone}`;
  const phoneComplete = phone.length === country.len;

  /* ---- Keyboard: compress the hero, then make sure the form is in view ---- */
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    let scrollTimer;

    const animateTo = (toValue, e, easing) =>
      Animated.timing(keyboardProgress, {
        toValue,
        duration: Platform.OS === 'ios' && e?.duration ? e.duration : 250,
        easing,
        useNativeDriver: false,
      }).start();

    const subShow = Keyboard.addListener(showEvent, (e) => {
      setKeyboardVisible(true);
      animateTo(1, e, Easing.out(Easing.cubic));
      // After the layout settles, scroll so the input and the button are visible.
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 320);
    });
    const subHide = Keyboard.addListener(hideEvent, (e) => {
      setKeyboardVisible(false);
      animateTo(0, e, Easing.inOut(Easing.cubic));
    });

    return () => {
      clearTimeout(scrollTimer);
      subShow.remove();
      subHide.remove();
    };
  }, [keyboardProgress]);

  /* ---- Entrance (runs once): the logo drops in like a drop of liquid, the name rises letter by
     letter, the card floats up; then two ripples keep spreading from the logo ---- */
  useEffect(() => {
    if (prefersReducedMotion()) {
      [heroAnim, cardAnim, logoAnim, ...letterAnims].forEach((v) => v.setValue(1));
      return undefined;
    }
    Animated.parallel([
      Animated.spring(logoAnim, { toValue: 1, damping: 8, stiffness: 110, mass: 0.9, useNativeDriver: true }),
      Animated.spring(heroAnim, { toValue: 1, damping: 14, stiffness: 120, delay: 120, useNativeDriver: true }),
      Animated.stagger(
        60,
        letterAnims.map((v) =>
          Animated.spring(v, { toValue: 1, damping: 10, stiffness: 190, delay: 280, useNativeDriver: true })
        )
      ),
      Animated.spring(cardAnim, { toValue: 1, damping: 15, stiffness: 110, mass: 1, delay: 220, useNativeDriver: true }),
    ]).start();

    const ripple = (v, delay) =>
      Animated.sequence([
        Animated.delay(delay),
        Animated.loop(
          Animated.timing(v, { toValue: 1, duration: 2400, easing: Easing.out(Easing.quad), useNativeDriver: true })
        ),
      ]);
    const loops = Animated.parallel([ripple(pulse, 600), ripple(pulse2, 1800)]);
    loops.start();
    return () => loops.stop();
    // runs once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---- Resend countdown ---- */
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  /* ---- Focus the OTP field when that step appears (backup for autoFocus) ---- */
  useEffect(() => {
    if (step !== 'otp') return undefined;
    const t = setTimeout(() => otpRef.current?.focus(), 350);
    return () => clearTimeout(t);
  }, [step]);

  /* ---- Auto-submit when all digits are entered ---- */
  useEffect(() => {
    if (step === 'otp' && otp.length === OTP_LENGTH) {
      handleVerifyOtp(otp);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otp]);

  /* ---- Helpers ---- */

  const triggerError = (message) => {
    setError(message);
    safeVibrate(60);
    const shake = stepRef.current === 'otp' ? shakeOtp : shakePhone;
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 7, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -7, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  };

  // The form slides out to one side and the next step flows in from the other (forward: from the
  // right; back: from the left), its parts arriving one after another.
  const transitionTo = (next) => {
    const dir = next === 'otp' ? 1 : -1;
    Animated.parallel([
      Animated.timing(stepAnim, { toValue: 0, duration: 150, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(stepSlide, { toValue: -40 * dir, duration: 150, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => {
      stepRef.current = next;
      setStep(next);
      stepSlide.setValue(48 * dir);
      Animated.parallel([
        Animated.timing(stepAnim, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.spring(stepSlide, { toValue: 0, damping: 15, stiffness: 170, useNativeDriver: true }),
      ]).start();
    });
  };

  const handlePhoneChange = (text) => {
    let digits = text.replace(/\D/g, '');
    const dialDigits = country.dial.replace('+', '');
    // Handles pasted numbers like +91 98765 43210
    if (digits.length > country.len && digits.startsWith(dialDigits)) {
      digits = digits.slice(dialDigits.length);
    }
    setPhone(digits.slice(0, country.len));
    if (error) setError('');
  };

  const handleSelectCountry = (c) => {
    setCountry(c);
    setPhone((p) => p.slice(0, c.len));
    setError('');
  };

  /* ---- Actions ---- */

  const requestOtp = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await sendOtpApi(fullPhone);
      // Only present when the server runs in test mode (DEV_MODE_EXPOSE_OTP)
      setDevOtp(res?.dev_otp || '');
      return true;
    } catch (err) {
      triggerError(err?.message || 'Could not send the code. Check your connection and try again.');
      return false;
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async () => {
    if (loading) return;
    if (!phoneComplete) {
      triggerError(`Enter a valid ${country.len}-digit mobile number.`);
      return;
    }
    const ok = await requestOtp();
    if (ok) {
      setOtp('');
      setResendIn(RESEND_SECONDS);
      transitionTo('otp');
    }
  };

  const handleResend = async () => {
    if (resendIn > 0 || loading) return;
    setOtp('');
    const ok = await requestOtp();
    if (ok) {
      setResendIn(RESEND_SECONDS);
      otpRef.current?.focus();
    }
  };

  const handleVerifyOtp = async (code) => {
    const value = (typeof code === 'string' ? code : otp).trim();
    if (value.length < OTP_LENGTH) {
      triggerError(`Enter the ${OTP_LENGTH}-digit code.`);
      return;
    }
    if (verifyingRef.current) return;

    verifyingRef.current = true;
    setLoading(true);
    setError('');

    try {
      // Stores the session; App then swaps to the signed-in screens
      // (profile setup for new accounts, chats for returning ones).
      await verifyOtpApi(fullPhone, value);
    } catch (err) {
      triggerError(err?.message || 'That code is incorrect. Check it and try again.');
      setOtp('');
      setTimeout(() => otpRef.current?.focus(), 150);
      // This screen unmounts on success, so only reset on failure
      verifyingRef.current = false;
      setLoading(false);
    }
  };

  const handleChangeNumber = () => {
    setError('');
    setOtp('');
    setDevOtp('');
    transitionTo('phone');
  };

  /* ---- Native-driven styles (opacity / transform only) ---- */

  const heroStyle = {
    opacity: heroAnim,
    transform: [{ scale: heroAnim.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
  };
  const cardStyle = {
    opacity: cardAnim,
    transform: [{ translateY: cardAnim.interpolate({ inputRange: [0, 1], outputRange: [70, 0] }) }],
  };
  const stepStyle = { opacity: stepAnim, transform: [{ translateX: stepSlide }] };
  const ringStyle = (v) => ({
    opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
    transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }],
  });
  // Drops in from above, squashes on landing and settles (the spring overshoots past 1)
  const logoStyle = {
    opacity: logoAnim.interpolate({ inputRange: [0, 0.3], outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [
      { translateY: logoAnim.interpolate({ inputRange: [0, 1], outputRange: [-70, 0] }) },
      { scaleX: logoAnim.interpolate({ inputRange: [0, 0.7, 1, 1.15], outputRange: [0.6, 0.9, 1, 1.1], extrapolate: 'clamp' }) },
      { scaleY: logoAnim.interpolate({ inputRange: [0, 0.7, 1, 1.15], outputRange: [0.6, 1.12, 1, 0.88], extrapolate: 'clamp' }) },
    ],
  };
  const letterStyle = (v) => ({
    opacity: v.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [
      { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) },
      { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
    ],
  });

  /* ---- JS-driven keyboard interpolations (layout) ---- */

  const kp = (outFull, outCompact) =>
    keyboardProgress.interpolate({ inputRange: [0, 1], outputRange: [outFull, outCompact] });

  const heroHeight = kp(HERO_FULL, HERO_COMPACT);
  const heroPaddingBottom = kp(40, 34);
  const logoBoxSize = kp(92, 46);
  const logoImageSize = kp(88, 42);
  const logoRadius = kp(24, 12);
  const logoMarginTop = kp(28, 6);
  const titleMarginTop = kp(14, 4);
  const titleFontSize = kp(34, 22);
  const dotSize = kp(9, 6);
  const dotMarginTop = kp(12, 8);
  const taglineHeight = kp(44, 0);
  const fadeOut = keyboardProgress.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [1, 0, 0],
  });

  /* ----------------------------- Render ----------------------------- */

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.brand} />

      {/* The card's bottom padding stays put; the avoider lets its safe-area part go behind the
          keyboard (no second layout change, so nothing jumps when it opens) */}
      <KeyboardAvoider style={styles.keyboardArea} bottomInset={cardInset - SPACE.lg}>
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          bounces={false}
          overScrollMode="never"
        >
          {/* ---------------- Hero ---------------- */}
          <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
            <Animated.View style={[styles.hero, { height: heroHeight, paddingBottom: heroPaddingBottom }]}>
              {/* Liquid blobs slowly flowing behind everything */}
              <LiquidBlob size={240} color={COLORS.brandSoft} opacity={0.65} duration={17000} style={{ top: -90, left: -80 }} />
              <LiquidBlob size={290} color={COLORS.brandSoft} opacity={0.5} duration={21000} delay={400} drift={-16} style={{ bottom: -150, right: -110 }} />
              <LiquidBlob size={120} color="#FFFFFF" opacity={0.18} duration={13000} delay={800} style={{ top: 70, right: -30 }} />

              {/* Chat bubbles: fade out when the keyboard opens (JS opacity wrapper) */}
              <Animated.View
                style={[StyleSheet.absoluteFill, { opacity: fadeOut }]}
                pointerEvents="none"
              >
                <Floating style={{ top: 18, left: 22 }} delay={0}>
                  <View style={[styles.miniBubble, styles.bubbleIn]}>
                    <View style={[styles.line, { width: 58, backgroundColor: '#D4D4D8' }]} />
                    <View style={[styles.line, { width: 38, marginTop: 5, backgroundColor: '#E4E4E7' }]} />
                  </View>
                </Floating>

                <Floating style={{ top: 52, right: 22 }} delay={500} distance={10}>
                  <View style={[styles.miniBubble, styles.bubbleOut]}>
                    <View style={[styles.line, { width: 50, backgroundColor: COLORS.brand }]} />
                    <Text style={styles.ticks}>✓✓</Text>
                  </View>
                </Floating>

                <Floating style={{ top: 138, left: 34 }} delay={900} distance={6}>
                  <View style={[styles.miniBubble, styles.bubbleIn, styles.typingBubble]}>
                    <View style={styles.typingDot} />
                    <View style={[styles.typingDot, { opacity: 0.6 }]} />
                    <View style={[styles.typingDot, { opacity: 0.3 }]} />
                  </View>
                </Floating>

                <Floating style={{ top: 150, right: 40 }} delay={300} distance={9}>
                  <View style={styles.reaction}>
                    <Text style={{ fontSize: 18, fontFamily: FONTS.regular }}>❤️</Text>
                  </View>
                </Floating>
              </Animated.View>

              {/* Logo.  Outer view = layout (JS).  Inner view = entrance (native). */}
              <Animated.View
                style={[styles.center, { width: logoBoxSize, height: logoBoxSize, marginTop: logoMarginTop }]}
              >
                <Animated.View style={[StyleSheet.absoluteFill, styles.center, logoStyle]}>
                  {/* Two ripples spreading out: fixed size, hidden while the keyboard is open */}
                  <Animated.View
                    style={[StyleSheet.absoluteFill, styles.center, { opacity: fadeOut }]}
                    pointerEvents="none"
                  >
                    <Animated.View style={[styles.logoRing, ringStyle(pulse)]} />
                    <Animated.View style={[styles.logoRing, styles.logoRingAbs, ringStyle(pulse2)]} />
                  </Animated.View>

                  <Animated.Image
                    source={require('../../assets/flick_logo.png')}
                    style={[styles.logo, { width: logoImageSize, height: logoImageSize, borderRadius: logoRadius }]}
                    resizeMode="cover"
                  />
                </Animated.View>
              </Animated.View>

              {/* Title.  Outer = margin (JS).  Inner = entrance (native). */}
              <Animated.View style={{ marginTop: titleMarginTop }}>
                <View style={styles.titleRow}>
                  {/* Letters rise one after another. Outer = entrance (native), inner = size (JS). */}
                  {APP_NAME.split('').map((ch, i) => (
                    <Animated.View key={i} style={letterStyle(letterAnims[i])}>
                      <Animated.Text style={[styles.title, { fontSize: titleFontSize }]}>{ch}</Animated.Text>
                    </Animated.View>
                  ))}
                  <Animated.View style={letterStyle(letterAnims[letterAnims.length - 1])}>
                    <Animated.View
                      style={[styles.titleDot, { width: dotSize, height: dotSize, marginTop: dotMarginTop }]}
                    />
                  </Animated.View>
                </View>
              </Animated.View>

              {/* Tagline.  Collapses to zero height so it never overlaps the card. */}
              <Animated.View style={{ height: taglineHeight, opacity: fadeOut, overflow: 'hidden' }}>
                <Animated.Text style={[styles.tagline, heroStyle]}>
                  Made for two hearts. Private, fast and full of love.
                </Animated.Text>
              </Animated.View>
            </Animated.View>
          </TouchableWithoutFeedback>

          {/* ---------------- Card ---------------- */}
          <Animated.View
            style={[
              styles.card,
              // Android 14 and older shrink the window for the keyboard instead: drop the safe area there
              { paddingBottom: !KEYBOARD_MEASURED && keyboardVisible ? SPACE.lg : cardInset },
              cardStyle,
            ]}
          >
            <Animated.View style={stepStyle}>
              {step === 'phone' ? (
                <>
                  {!!notice && (
                    <View style={styles.noticeBox}>
                      <Text style={styles.noticeText}>{notice}</Text>
                    </View>
                  )}
                  <FadeIn key="phone-head" delay={260}>
                    <Text style={styles.heading}>Welcome to {APP_NAME}</Text>
                    <Text style={styles.subheading}>
                      Enter your mobile number and we’ll text you a verification code.
                    </Text>
                  </FadeIn>

                  <FadeIn key="phone-input" delay={340}>
                  <Text style={styles.label}>Phone number</Text>
                  <Animated.View style={{ transform: [{ translateX: shakePhone }] }}>
                    {/* soft glow that grows around the field while you type */}
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.inputHalo,
                        {
                          opacity: phoneHalo,
                          transform: [{ scale: phoneHalo.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
                        },
                      ]}
                    />
                    <View
                      style={[
                        styles.inputContainer,
                        phoneFocused && styles.inputFocused,
                        !!error && styles.inputError,
                      ]}
                    >
                      <TouchableOpacity
                        style={styles.codeBox}
                        activeOpacity={0.7}
                        onPress={() => {
                          Keyboard.dismiss();
                          setPickerOpen(true);
                        }}
                      >
                        <Text style={styles.codeText}>
                          {country.flag} {country.dial}
                        </Text>
                        <Text style={styles.chevron}>▾</Text>
                      </TouchableOpacity>

                      <TextInput
                        style={styles.textInput}
                        placeholder="Mobile number"
                        placeholderTextColor={theme.placeholder}
                        keyboardType="number-pad"
                        textContentType="telephoneNumber"
                        autoComplete="tel"
                        value={formatPhone(phone, country.dial)}
                        onChangeText={handlePhoneChange}
                        onFocus={() => setPhoneFocused(true)}
                        onBlur={() => setPhoneFocused(false)}
                        returnKeyType="done"
                        onSubmitEditing={handleSendOtp}
                      />

                      <CompleteCheck visible={phoneComplete && !error} />
                      {phone.length > 0 && (
                        <TouchableOpacity onPress={() => setPhone('')} style={styles.clearBtn}>
                          <Text style={styles.clearBtnText}>✕</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </Animated.View>

                  {!!error && <Text style={styles.errorText}>{error}</Text>}
                  </FadeIn>

                  <View style={{ height: 8 }} />
                  <FadeIn key="phone-button" delay={420}>
                  <PrimaryButton
                    title="Send code"
                    onPress={handleSendOtp}
                    loading={loading}
                    disabled={!phoneComplete}
                  />
                  </FadeIn>

                  <Text style={styles.terms}>
                    By continuing you agree to our{' '}
                    <Text style={styles.termsLink}>Terms of Service</Text> and{' '}
                    <Text style={styles.termsLink}>Privacy Policy</Text>.
                  </Text>
                </>
              ) : (
                <>
                  <FadeIn key="otp-head" delay={80}>
                    <Text style={styles.heading}>Verify your number</Text>
                    <Text style={styles.subheading}>
                      We sent a {OTP_LENGTH}-digit code to{' '}
                      <Text style={styles.subheadingStrong}>
                        {country.dial} {formatPhone(phone, country.dial)}
                      </Text>
                    </Text>
                  </FadeIn>

                  {!!devOtp && (
                    <TouchableOpacity
                      style={styles.otpBanner}
                      activeOpacity={0.8}
                      onPress={() => setOtp(devOtp)}
                    >
                      <View style={styles.otpBannerLeft}>
                        <Text style={styles.otpBannerBadge}>Test code</Text>
                        <Text style={styles.otpBannerCode}>{devOtp}</Text>
                      </View>
                      <Text style={styles.otpBannerTap}>Tap to fill</Text>
                    </TouchableOpacity>
                  )}

                  <FadeIn key="otp-boxes" delay={160}>
                  <Animated.View style={{ transform: [{ translateX: shakeOtp }] }}>
                    <OtpBoxes
                      value={otp}
                      onChange={(t) => {
                        setOtp(t);
                        if (error) setError('');
                      }}
                      inputRef={otpRef}
                      hasError={!!error}
                    />
                  </Animated.View>
                  </FadeIn>

                  {!!error && <Text style={[styles.errorText, { textAlign: 'center' }]}>{error}</Text>}

                  <View style={{ height: 18 }} />
                  <FadeIn key="otp-button" delay={240}>
                    <PrimaryButton
                      title="Verify and log in"
                      onPress={() => handleVerifyOtp(otp)}
                      loading={loading}
                      disabled={otp.length < OTP_LENGTH}
                    />
                  </FadeIn>

                  <View style={styles.resendRow}>
                    {resendIn > 0 ? (
                      <Text style={styles.resendMuted}>
                        Resend code in <Text style={styles.resendTimer}>{formatTimer(resendIn)}</Text>
                      </Text>
                    ) : (
                      <TouchableOpacity onPress={handleResend} disabled={loading}>
                        <Text style={styles.resendLink}>Didn’t get it? Resend code</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <TouchableOpacity style={styles.backLink} onPress={handleChangeNumber}>
                    <Text style={styles.backLinkText}>← Change phone number</Text>
                  </TouchableOpacity>
                </>
              )}
            </Animated.View>

            {!keyboardVisible && (
              <View style={styles.footer}>
                <Text style={styles.footerText}>🔒 Your messages travel over a secure connection</Text>
              </View>
            )}
          </Animated.View>
        </ScrollView>
      </KeyboardAvoider>

      <CountryPicker
        visible={pickerOpen}
        selected={country}
        onClose={() => setPickerOpen(false)}
        onSelect={handleSelectCountry}
      />
    </SafeAreaView>
  );
}

/* ----------------------------- Styles ----------------------------- */

const makeStyles = (t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.brand },
    // The space the keyboard covers is white like the card (the iOS keyboard is see-through);
    // the scroll area stays rose so pulling down past the top shows the hero colour
    keyboardArea: { flex: 1, backgroundColor: t.surface },
    scroll: { backgroundColor: COLORS.brand },
    scrollContent: { flexGrow: 1 },
    center: { alignItems: 'center', justifyContent: 'center' },

    /* Hero */
    hero: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: COLORS.brand,
      overflow: 'hidden',
    },

    miniBubble: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 16,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.12,
      shadowRadius: 6,
      elevation: 3,
    },
    bubbleIn: { backgroundColor: '#FFFFFF', borderBottomLeftRadius: 4 },
    bubbleOut: { backgroundColor: COLORS.ink, borderBottomRightRadius: 4 },
    line: { height: 6, borderRadius: 3 },
    ticks: { color: COLORS.brand, fontSize: 10, fontFamily: FONTS.heavy, alignSelf: 'flex-end', marginTop: 4 },
    typingBubble: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 12 },
    typingDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.ink },
    reaction: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.12,
      shadowRadius: 6,
      elevation: 3,
    },

    logoRing: {
      width: 92,
      height: 92,
      borderRadius: 26,
      borderWidth: 2,
      borderColor: '#FFFFFF',
    },
    logoRingAbs: { position: 'absolute' },
    logo: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.2,
      shadowRadius: 10,
      elevation: 8,
    },
    titleRow: { flexDirection: 'row', alignItems: 'flex-start' },
    title: { fontFamily: FONTS.heavy, color: COLORS.onBrand, letterSpacing: 0.4 },
    titleDot: { borderRadius: 5, backgroundColor: COLORS.onBrand, marginLeft: 4 },
    tagline: {
      fontSize: 14.5,
      color: 'rgba(255,255,255,0.92)',
      marginTop: 4,
      textAlign: 'center',
      paddingHorizontal: 40,
      fontFamily: FONTS.semibold,
    },

    /* Card */
    card: {
      flexGrow: 1,
      backgroundColor: t.surface,
      borderTopLeftRadius: 36,
      borderTopRightRadius: 36,
      marginTop: -28,
      paddingHorizontal: 26,
      paddingTop: 30,
      justifyContent: 'space-between',
    },
    noticeBox: {
      backgroundColor: t.brandPale,
      borderWidth: 1,
      borderColor: t.brand,
      borderRadius: 12,
      paddingVertical: 10,
      paddingHorizontal: 14,
      marginBottom: 16,
    },
    noticeText: { color: t.brandStrong, fontSize: 13.5, fontFamily: FONTS.semibold },
    heading: { fontSize: 24, fontFamily: FONTS.heavy, color: t.text, letterSpacing: 0.2 },
    subheading: { fontSize: 14.5, fontFamily: FONTS.regular, color: t.muted, lineHeight: 21, marginTop: 6, marginBottom: 22 },
    subheadingStrong: { color: t.text, fontFamily: FONTS.bold },

    label: { fontSize: 13.5, fontFamily: FONTS.bold, color: t.text, marginBottom: 8 },
    inputContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.surfaceAlt,
      borderWidth: 1.5,
      borderColor: t.border,
      borderRadius: 16,
      height: 58,
      paddingHorizontal: 14,
    },
    inputFocused: { borderColor: t.brand, backgroundColor: t.surface },
    inputHalo: {
      position: 'absolute',
      top: -5,
      left: -5,
      right: -5,
      bottom: -5,
      borderRadius: 21,
      backgroundColor: `${t.brand}2E`,
    },
    completeCheck: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: t.success,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 4,
    },
    completeCheckText: { color: '#FFFFFF', fontSize: 13, fontFamily: FONTS.heavy },
    inputError: { borderColor: t.danger, backgroundColor: t.dangerSoft },
    codeBox: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingRight: 12,
      marginRight: 10,
      borderRightWidth: 1.5,
      borderRightColor: t.border,
      height: 30,
    },
    codeText: { fontSize: 16, fontFamily: FONTS.bold, color: t.text },
    chevron: { marginLeft: 6, color: t.muted, fontSize: 12, fontFamily: FONTS.regular },
    textInput: {
      flex: 1,
      fontSize: 17,
      fontFamily: FONTS.semibold,
      color: t.text,
      height: '100%',
      paddingVertical: 0,
      letterSpacing: 0.5,
    },
    clearBtn: { padding: 6 },
    clearBtnText: { color: t.placeholder, fontSize: 14, fontFamily: FONTS.bold },
    errorText: { color: t.danger, fontSize: 13, fontFamily: FONTS.semibold, marginTop: 10 },

    button: {
      backgroundColor: t.brand,
      height: 56,
      borderRadius: 16,
      justifyContent: 'center',
      alignItems: 'center',
      elevation: 3,
      shadowColor: t.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.15,
      shadowRadius: 6,
    },
    buttonDisabled: { opacity: 0.5, elevation: 0, shadowOpacity: 0 },
    buttonText: { color: t.brandText, fontSize: 16.5, fontFamily: FONTS.heavy, letterSpacing: 0.3 },

    terms: {
      fontSize: 12.5, fontFamily: FONTS.regular,
      color: t.muted,
      textAlign: 'center',
      lineHeight: 18,
      marginTop: 18,
      paddingHorizontal: 8,
    },
    termsLink: { color: t.text, fontFamily: FONTS.bold },

    /* OTP */
    otpRow: { flexDirection: 'row', justifyContent: 'space-between' },
    otpBox: {
      width: 46,
      height: 58,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: t.border,
      backgroundColor: t.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    otpBoxFilled: { backgroundColor: t.brandPale, borderColor: t.brand },
    otpBoxActive: { borderColor: t.brand, backgroundColor: t.surface },
    otpBoxError: { borderColor: t.danger, backgroundColor: t.dangerSoft },
    otpChar: { fontSize: 24, fontFamily: FONTS.heavy, color: t.text },
    otpGlow: {
      position: 'absolute',
      top: -5,
      left: -5,
      right: -5,
      bottom: -5,
      borderRadius: 18,
      backgroundColor: `${t.brand}38`,
    },
    caret: { width: 2, height: 24, borderRadius: 1, backgroundColor: t.text },
    otpHiddenInput: { ...StyleSheet.absoluteFill, opacity: 0 },

    otpBanner: {
      backgroundColor: t.brandPale,
      borderWidth: 1.5,
      borderColor: t.brand,
      borderRadius: 14,
      paddingVertical: 10,
      paddingHorizontal: 14,
      marginBottom: 18,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    otpBannerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    otpBannerBadge: {
      backgroundColor: t.brand,
      color: t.brandText,
      fontSize: 11,
      fontFamily: FONTS.heavy,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 6,
      overflow: 'hidden',
    },
    otpBannerCode: { fontSize: 18, fontFamily: FONTS.heavy, color: t.brandStrong, letterSpacing: 2 },
    otpBannerTap: { fontSize: 12, fontFamily: FONTS.bold, color: t.brandStrong },

    resendRow: { alignItems: 'center', marginTop: 18 },
    resendMuted: { color: t.muted, fontSize: 14, fontFamily: FONTS.semibold },
    resendTimer: { color: t.text, fontFamily: FONTS.heavy },
    resendLink: { color: t.text, fontSize: 14.5, fontFamily: FONTS.heavy, textDecorationLine: 'underline' },
    backLink: { alignItems: 'center', marginTop: 10, paddingVertical: 8 },
    backLinkText: { color: t.muted, fontSize: 13.5, fontFamily: FONTS.semibold },

    footer: { alignItems: 'center', marginTop: 26 },
    footerText: { fontSize: 13, color: t.muted, fontFamily: FONTS.semibold },

    /* Country picker */
    modalWrap: { flex: 1, justifyContent: 'flex-end' },
    modalDim: { flex: 1, backgroundColor: t.overlay },
    sheet: {
      maxHeight: '75%',
      backgroundColor: t.elevated,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      paddingHorizontal: 20,
      paddingTop: 10,
    },
    sheetHandle: {
      alignSelf: 'center',
      width: 42,
      height: 5,
      borderRadius: 3,
      backgroundColor: t.border,
      marginBottom: 14,
    },
    sheetTitle: { fontSize: 18, fontFamily: FONTS.heavy, color: t.text, marginBottom: 12 },
    sheetSearch: {
      height: 46,
      borderRadius: 14,
      backgroundColor: t.surfaceAlt,
      borderWidth: 1.5,
      borderColor: t.border,
      paddingHorizontal: 14,
      fontSize: 15, fontFamily: FONTS.regular,
      color: t.text,
      marginBottom: 8,
    },
    sheetEmpty: { textAlign: 'center', color: t.muted, marginTop: 24 },
    countryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 13,
      paddingHorizontal: 10,
      borderRadius: 12,
    },
    countryRowSelected: { backgroundColor: t.brandPale },
    countryFlag: { fontSize: 22, fontFamily: FONTS.regular, marginRight: 12 },
    countryName: { flex: 1, fontSize: 15.5, fontFamily: FONTS.semibold, color: t.text },
    countryDial: { fontSize: 15, fontFamily: FONTS.bold, color: t.muted },
  });