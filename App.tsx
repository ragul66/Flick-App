import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Platform,
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Keyboard,
  Animated,
  Easing,
  Vibration,
  useWindowDimensions,
  Image,
  StatusBar,
  AppState,
  InteractionManager,
  Linking,
} from 'react-native';
import {
  CommonActions,
  NavigationContainer,
  createNavigationContainerRef,
  DefaultTheme,
  DarkTheme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import LoginScreen from './src/screens/LoginScreen';
import ChatListScreen from './src/screens/ChatListScreen';
import MeetingsScreen from './src/screens/MeetingsScreen';
import StatusScreen from './src/screens/StatusScreen';
import CallsScreen from './src/screens/CallsScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import UsScreen from './src/screens/UsScreen';
import MomentsScreen from './src/screens/MomentsScreen';
import MeScreen from './src/screens/MeScreen';
import ChatDetailScreen from './src/screens/ChatDetailScreen';
import ForwardScreen from './src/screens/ForwardScreen';
import SharedStickerHost from './src/components/SharedStickerHost';

// Sent when the phone registers itself (backend devices.py)
const APP_VERSION: string = require('./package.json').version;
import VoiceCallScreen from './src/screens/VoiceCallScreen';
import NewGroupScreen from './src/screens/NewGroupScreen';
import NewChatScreen from './src/screens/NewChatScreen';
import GroupInfoScreen from './src/screens/GroupInfoScreen';
import LinkedDevicesScreen from './src/screens/LinkedDevicesScreen';
import ChatBackupScreen from './src/screens/ChatBackupScreen';
import BlockedContactsScreen from './src/screens/BlockedContactsScreen';
import Ionicons from 'react-native-vector-icons/Ionicons';
import DetailsScreen from './src/screens/DetailsScreen';
import ErrorBoundary from './src/components/ErrorBoundary';
import LoveBurstHost from './src/components/LoveBurst';
import { tabBarBottom } from './src/components/tabBarLayout';
import { FONTS } from './src/theme/fonts';
import { RADIUS, SPACE, TYPE } from './src/theme/theme';
import { PreferencesProvider, usePreferences, useTheme, getPreferences, BRAND } from './src/theme/ThemeProvider';
import {
  loadPersistedAuthSession,
  registerDeviceApi,
  getMyProfileApi,
  getAuthSession,
  addAuthListener,
  syncPreferencesApi,
  renewSessionIfOld,
  BASE_URL,
} from './src/services/api';
import { chatSocket } from './src/services/chatSocket';
import { requestAppPermissions } from './src/services/permissions';
import { setupPushNotifications } from './src/services/notifications';
import { localStorageService } from './src/services/localStorage';
import { outbox } from './src/services/outbox';
import { DialogHost } from './src/services/dialog';
import { removeOldAiData } from './src/services/aiCleanup';
import { CHAT_BACKUP_LINK, runBackupIfDue, startBackupSchedule } from './src/services/backup';
import { startMessageInbox, stopMessageInbox } from './src/services/messageInbox';
import { startBlocking, stopBlocking } from './src/services/blocking';
import { LiquidBlob, GlassSheen } from './src/components/liquid';
import { prefersReducedMotion } from './src/components/motion';
import SwipeTabs from './src/components/SwipeTabs';

export const navigationRef = createNavigationContainerRef();

/** One screen per conversation: phone ids compare by their last 10 digits, groups by id. */
const chatKey = (chat: any): string => {
  const raw = String(chat?.id || chat?.phone_number || '');
  const digits = raw.replace(/\D/g, '');
  return /^[+\d\s()-]+$/.test(raw) && digits.length >= 10 ? digits.slice(-10) : raw;
};

/**
 * Opens a chat from a notification. Already looking at that chat: just load what's new. Another
 * chat open: the new one opens as its own screen (so two chats never share one screen's state).
 */
function openChatFromNotification(chat: any) {
  const current: any = navigationRef.getCurrentRoute();
  if (current?.name === 'ChatDetail' && chatKey(current.params?.chat) === chatKey(chat)) {
    navigationRef.dispatch({ ...CommonActions.setParams({ openedAt: Date.now() }), source: current.key });
    return;
  }
  (navigationRef as any).navigate('ChatDetail', { chat, openedAt: Date.now() });
}

// A notification tapped while the app was still starting: opened once navigation is ready
let pendingNotificationTap: any = null;
let notificationTapHandler: ((m: any) => void) | null = null;

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

/* ----------------------------- Config ----------------------------- */

const APP_NAME = 'Flick';
const MIN_SPLASH_MS = 900; // keeps the splash animation visible even on fast starts
// A chat backup that's due waits this long after the app opens, so it doesn't slow down loading chats
const BACKUP_CHECK_DELAY_MS = 20000;

const COLORS = {
  brand: BRAND,
  brandSoft: '#FB7185',
  ink: '#FFFFFF', // text and dots on the rose splash
  inkSoft: '#1E1E1E',
  muted: '#71717A',
  danger: '#EF4444',
};

// Floating pill navigation bar with breathing room on both sides
const TAB_COUNT = 5;
const TAB_PADDING_H = SPACE.sm;
// Follows the window (rotation, split screen, foldables) instead of the size at launch
const tabItemWidth = (windowWidth: number) =>
  Math.min(Math.floor((windowWidth - 2 * (SPACE.lg + SPACE.xs) - TAB_PADDING_H * 2) / TAB_COUNT), 62);

// Ionicons: [open tab, other tabs]
const TAB_ICONS: Record<string, [string, string]> = {
  Us: ['heart', 'heart-outline'],
  Chats: ['chatbubble-ellipses', 'chatbubble-ellipses-outline'],
  Moments: ['images', 'images-outline'],
  Calls: ['call', 'call-outline'],
  Me: ['person-circle', 'person-circle-outline'],
};

/* ----------------------------- Helpers ----------------------------- */

const sameUser = (a: any, b: any): boolean => {
  if (!a || !b) return false;
  const s1 = String(a).trim();
  const s2 = String(b).trim();
  if (s1 === s2) return true;
  const d1 = s1.replace(/\D/g, '');
  const d2 = s2.replace(/\D/g, '');
  if (d1 && d2) {
    if (d1 === d2) return true;
    if (d1.length >= 7 && d2.length >= 7) return d1.endsWith(d2) || d2.endsWith(d1);
  }
  return false;
};

const getMyId = (): string | undefined => {
  const session = getAuthSession();
  return session?.user?.id || session?.user?.phone_number || (chatSocket as any).userId;
};

/* ----------------------------- Splash ----------------------------- */

function LoadingDot({ delay }: { delay: number }) {
  const v = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 380, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 380, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    const run = Animated.sequence([Animated.delay(delay), loop]);
    run.start();
    return () => run.stop();
  }, [v, delay]);

  return (
    <Animated.View
      style={[
        styles.loadingDot,
        {
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.25] }) }],
        },
      ]}
    />
  );
}

function Splash({ leaving, onFinished }: { leaving: boolean; onFinished: () => void }) {
  const drop = useRef(new Animated.Value(0)).current; // logo falls in and squashes
  const letters = useRef(APP_NAME.split('').map(() => new Animated.Value(0))).current;
  const tagline = useRef(new Animated.Value(0)).current;
  const rippleA = useRef(new Animated.Value(0)).current;
  const rippleB = useRef(new Animated.Value(0)).current;
  const open = useRef(new Animated.Value(0)).current; // 0 → 1 while the splash opens into the app

  // Entrance: the logo drops like a drop of liquid and splashes (squash, then settle), the name
  // rises letter by letter, ripples spread from the logo
  useEffect(() => {
    if (prefersReducedMotion()) {
      [drop, tagline, ...letters].forEach((v) => v.setValue(1));
      return undefined;
    }
    Animated.parallel([
      Animated.spring(drop, { toValue: 1, damping: 7, stiffness: 120, mass: 0.9, useNativeDriver: true }),
      Animated.stagger(
        70,
        letters.map((v) => Animated.spring(v, { toValue: 1, damping: 10, stiffness: 200, delay: 320, useNativeDriver: true }))
      ),
      Animated.timing(tagline, { toValue: 1, duration: 420, delay: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();

    const ripple = (v: Animated.Value, delay: number) =>
      Animated.sequence([
        Animated.delay(delay),
        Animated.loop(Animated.timing(v, { toValue: 1, duration: 2000, easing: Easing.out(Easing.quad), useNativeDriver: true })),
      ]);
    const loops = Animated.parallel([ripple(rippleA, 420), ripple(rippleB, 1420)]);
    loops.start();
    return () => loops.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Exit: the logo swells towards you and the splash dissolves, opening into the app
  useEffect(() => {
    if (!leaving) return undefined;
    Animated.timing(open, {
      toValue: 1,
      duration: prefersReducedMotion() ? 1 : 520,
      easing: Easing.bezier(0.6, 0, 0.2, 1),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) onFinished();
    });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  const rippleStyle = (v: Animated.Value) => ({
    opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
    transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }) }],
  });

  return (
    <Animated.View
      style={[
        styles.splashContainer,
        { opacity: open.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 1, 0] }) },
      ]}
      pointerEvents={leaving ? 'none' : 'auto'}
    >
      <StatusBar backgroundColor={COLORS.brand} barStyle="light-content" />
      <LiquidBlob size={340} color={COLORS.brandSoft} opacity={0.6} duration={16000} style={{ top: -130, left: -120 }} />
      <LiquidBlob size={400} color={COLORS.brandSoft} opacity={0.5} duration={20000} drift={-18} style={{ bottom: -200, right: -150 }} />
      <LiquidBlob size={150} color="#FFFFFF" opacity={0.2} duration={12000} delay={300} style={{ top: '38%', left: -50 }} />

      <View style={styles.splashContent}>
        {/* Logo: drops in and squashes on landing, then swells open on exit */}
        <Animated.View
          style={{
            alignItems: 'center',
            justifyContent: 'center',
            opacity: drop.interpolate({ inputRange: [0, 0.25], outputRange: [0, 1], extrapolate: 'clamp' }),
            transform: [
              { translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-120, 0] }) },
              { scale: open.interpolate({ inputRange: [0, 1], outputRange: [1, 5] }) },
              { scaleX: drop.interpolate({ inputRange: [0, 0.7, 1, 1.15], outputRange: [0.6, 0.88, 1, 1.12], extrapolate: 'clamp' }) },
              { scaleY: drop.interpolate({ inputRange: [0, 0.7, 1, 1.15], outputRange: [0.6, 1.15, 1, 0.86], extrapolate: 'clamp' }) },
            ],
          }}
        >
          <Animated.View style={[styles.splashRing, rippleStyle(rippleA)]} />
          <Animated.View style={[styles.splashRing, rippleStyle(rippleB)]} />
          <View style={styles.splashLogoWrap}>
            {/* The same white heart as the phone's launch screen, so the hand-over is seamless */}
            <Image source={require('./assets/flick_mark.png')} style={styles.splashLogo} resizeMode="contain" />
          </View>
        </Animated.View>

        {/* Name: letters rise one after another; everything below fades as the app opens */}
        <Animated.View
          style={{
            alignItems: 'center',
            opacity: open.interpolate({ inputRange: [0, 0.3], outputRange: [1, 0], extrapolate: 'clamp' }),
          }}
        >
          <View style={styles.splashTitleRow}>
            {APP_NAME.split('').map((ch, i) => (
              <Animated.Text
                key={i}
                style={[
                  styles.splashTitle,
                  {
                    opacity: letters[i].interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }),
                    transform: [
                      { translateY: letters[i].interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) },
                      { scale: letters[i].interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) },
                    ],
                  },
                ]}
              >
                {ch}
              </Animated.Text>
            ))}
            <Animated.View
              style={[
                styles.splashDot,
                { transform: [{ scale: letters[letters.length - 1] }] },
              ]}
            />
          </View>
          <Animated.Text
            style={[
              styles.splashTagline,
              {
                opacity: tagline,
                transform: [{ translateY: tagline.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
              },
            ]}
          >
            Made for two hearts
          </Animated.Text>
        </Animated.View>
      </View>

      <Animated.View
        style={[
          styles.splashFooter,
          { opacity: open.interpolate({ inputRange: [0, 0.3], outputRange: [1, 0], extrapolate: 'clamp' }) },
        ]}
      >
        <View style={styles.loadingDots}>
          <LoadingDot delay={0} />
          <LoadingDot delay={150} />
          <LoadingDot delay={300} />
        </View>
        <Text style={styles.splashFooterText}>🔒 Secure connection</Text>
      </Animated.View>
    </Animated.View>
  );
}

/* ----------------------------- Tab bar ----------------------------- */

function TabBadge({ count }: { count: number }) {
  const theme = useTheme();
  const pop = useRef(new Animated.Value(1)).current;
  const prev = useRef(count);

  // Bounce when the count goes up
  useEffect(() => {
    if (count > prev.current) {
      Animated.sequence([
        Animated.timing(pop, { toValue: 1.4, duration: 120, useNativeDriver: true }),
        Animated.spring(pop, { toValue: 1, friction: 4, useNativeDriver: true }),
      ]).start();
    }
    prev.current = count;
  }, [count, pop]);

  return (
    <Animated.View style={[styles.badge, { borderColor: theme.tabBar, transform: [{ scale: pop }] }]}>
      <Text style={styles.badgeText} allowFontScaling={false}>
        {count > 99 ? '99+' : count}
      </Text>
    </Animated.View>
  );
}

function AnimatedTabItem({
  route,
  isFocused,
  onPress,
  onLongPress,
  activeColor,
  inactiveColor,
  iconName,
  badge,
  width,
}: any) {
  const scaleAnim = useRef(new Animated.Value(isFocused ? 1.05 : 0.95)).current;
  const opacityAnim = useRef(new Animated.Value(isFocused ? 1 : 0.65)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: isFocused ? 1.05 : 0.95,
        friction: 6,
        tension: 100,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: isFocused ? 1 : 0.65,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }, [isFocused, scaleAnim, opacityAnim]);

  const handlePressIn = () => {
    Animated.spring(scaleAnim, { toValue: 0.88, friction: 4, tension: 160, useNativeDriver: true }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scaleAnim, {
      toValue: isFocused ? 1.05 : 0.95,
      friction: 4,
      tension: 120,
      useNativeDriver: true,
    }).start();
  };

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={badge > 0 ? `${route.name}, ${badge} unread` : route.name}
      accessibilityState={isFocused ? { selected: true } : {}}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[styles.tabButton, { width }]}
      activeOpacity={1}
    >
      <Animated.View
        style={[styles.tabContent, { transform: [{ scale: scaleAnim }], opacity: opacityAnim }]}
      >
        <View>
          <Ionicons name={isFocused ? iconName[0] : iconName[1]} size={21} color={isFocused ? activeColor : inactiveColor} />
          {badge > 0 && <TabBadge count={badge} />}
        </View>
        <Text
          style={[
            styles.tabLabel,
            { color: isFocused ? activeColor : inactiveColor, fontFamily: isFocused ? FONTS.heavy : FONTS.semibold },
          ]}
          numberOfLines={1}
          // the bar has a fixed height: labels grow a little with the system font size, not without limit
          maxFontSizeMultiplier={1.2}
        >
          {route.name}
        </Text>
      </Animated.View>
    </TouchableOpacity>
  );
}

function FloatingTabBar({ state, navigation }: any) {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const itemWidth = tabItemWidth(useWindowDimensions().width);
  const [isKeyboardVisible, setKeyboardVisible] = useState(false);
  const [unreadChats, setUnreadChats] = useState(0);
  const slideAnim = useRef(new Animated.Value(state.index)).current;
  const stretchAnim = useRef(new Animated.Value(0)).current; // the pill stretches while it moves
  const keyboardFadeAnim = useRef(new Animated.Value(1)).current;

  // Once the app has settled, quietly mount the other tabs so the first visit to each is instant
  useEffect(() => {
    let cancelled = false;
    let timer: any;
    const task = InteractionManager.runAfterInteractions(() => {
      timer = setTimeout(() => {
        if (cancelled) return;
        state.routes.forEach((r: any, i: number) => {
          if (i !== state.index && !state.preloadedRouteKeys?.includes(r.key)) {
            navigation.dispatch(CommonActions.preload(r.name));
          }
        });
      }, 1500);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      task.cancel();
    };
    // only once, when the tabs first appear
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Slide the active pill under the focused tab like a drop of liquid: it stretches as it sets off,
  // then snaps back to round with a little wobble when it arrives
  useEffect(() => {
    if (prefersReducedMotion()) {
      slideAnim.setValue(state.index);
      return;
    }
    Animated.parallel([
      Animated.spring(slideAnim, { toValue: state.index, damping: 15, stiffness: 160, mass: 0.9, useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(stretchAnim, { toValue: 1, duration: 120, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(stretchAnim, { toValue: 0, damping: 7, stiffness: 220, useNativeDriver: true }),
      ]),
    ]).start();
  }, [state.index, slideAnim, stretchAnim]);

  // Hide the bar while the keyboard is open (it stays mounted, so there is no flicker)
  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => {
        setKeyboardVisible(true);
        Animated.timing(keyboardFadeAnim, { toValue: 0, duration: 150, useNativeDriver: true }).start();
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setKeyboardVisible(false);
        Animated.timing(keyboardFadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }).start();
      }
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [keyboardFadeAnim]);

  // Unread badge for the Chats tab: counts conversations with unread messages (not archived ones).
  // Reads the conversation cache that ChatListScreen keeps up to date.
  useEffect(() => {
    let mounted = true;
    let timer: any;

    const refresh = async () => {
      try {
        const list = await (localStorageService as any).getConversationListLocal(getMyId());
        if (!mounted || !Array.isArray(list)) return;
        const count = list.filter(
          (c: any) => c && c.unread > 0 && !c.archived
        ).length;
        setUnreadChats(count);
      } catch (_) { }
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 450); // let the chat list persist its update first
    };

    refresh();
    const removeListener = chatSocket.addListener((frame: any) => {
      const t = frame?.type;
      if (
        t === 'chat_message' ||
        t === 'group_message' ||
        t === 'ack_read' ||
        t === 'ack_sent' ||
        t === 'ack_delivered' ||
        t === 'chat_archived' ||
        t === 'read_sync'
      ) {
        schedule();
      }
    });

    return () => {
      mounted = false;
      clearTimeout(timer);
      removeListener();
    };
  }, [state.index]);

  // White bar: the open tab is a blush pill with a rose icon; the dark bar shows a soft rose one
  const activeColor = theme.dark ? theme.brand : theme.brandStrong;
  const inactiveColor = theme.tabInactive;

  const translateX = slideAnim.interpolate({
    inputRange: state.routes.map((_: any, i: number) => i),
    outputRange: state.routes.map((_: any, i: number) => i * itemWidth),
  });

  const bottomInset = tabBarBottom(insets);

  return (
    <Animated.View
      style={[
        styles.floatingWrapper,
        {
          bottom: bottomInset,
          opacity: keyboardFadeAnim,
          transform: [
            { translateY: keyboardFadeAnim.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) },
          ],
        },
      ]}
      pointerEvents={isKeyboardVisible ? 'none' : 'box-none'}
    >
      <View
        style={[
          styles.tabBarPill,
          {
            width: itemWidth * TAB_COUNT + TAB_PADDING_H * 2,
            backgroundColor: theme.tabBar,
            borderColor: theme.tabBarBorder,
            shadowOpacity: theme.dark ? 0.35 : 0.1,
          },
        ]}
      >
        <GlassSheen radius={36} strength={theme.dark ? 0.12 : 0.6} />
        <Animated.View
          style={[
            styles.activeIndicator,
            {
              width: itemWidth,
              transform: [
                { translateX },
                { scaleX: stretchAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] }) },
                { scaleY: stretchAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.84] }) },
              ],
            },
          ]}
        >
          <View style={[styles.activePillBackground, { backgroundColor: theme.dark ? `${theme.brand}2E` : theme.brandSoft }]} />
        </Animated.View>

        {state.routes.map((route: any, index: number) => {
          const isFocused = state.index === index;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          const onLongPress = () => {
            navigation.emit({ type: 'tabLongPress', target: route.key });
          };

          return (
            <AnimatedTabItem
              key={route.key}
              route={route}
              isFocused={isFocused}
              onPress={onPress}
              onLongPress={onLongPress}
              activeColor={activeColor}
              inactiveColor={inactiveColor}
              iconName={TAB_ICONS[route.name] || TAB_ICONS.Chats}
              badge={route.name === 'Chats' ? unreadChats : 0}
              width={itemWidth}
            />
          );
        })}
      </View>
    </Animated.View>
  );
}

// Wraps every tab page so it can be swiped to the next / previous tab
const swipeTabsLayout = ({ navigation, children }: { navigation: any; children: React.ReactNode }) => (
  <SwipeTabs navigation={navigation}>{children}</SwipeTabs>
);

function MainTabs() {
  return (
    <Tab.Navigator
      // The app always opens on Chats; Us is one tap (or swipe) to the left
      initialRouteName="Chats"
      tabBar={(props) => <FloatingTabBar {...props} />}
      // Swipe left / right anywhere on a tab to move to the next / previous tab
      screenLayout={swipeTabsLayout}
      screenOptions={{
        headerShown: false,
        // Tabs glide in from the side instead of a hard cut
        animation: 'shift',
        // Hidden tabs don't re-render on every incoming message; they catch up when shown
        freezeOnBlur: true,
      }}
    >
      {/* Flick for lovers: Us (our home) first; status updates, meetings and all settings open
          from Moments / Me & Us */}
      <Tab.Screen name="Us" component={UsScreen} />
      <Tab.Screen name="Chats" component={ChatListScreen} />
      <Tab.Screen name="Moments" component={MomentsScreen} />
      <Tab.Screen name="Calls" component={CallsScreen} />
      <Tab.Screen name="Me" component={MeScreen} />
    </Tab.Navigator>
  );
}

/* ----------------------------- Incoming calls ----------------------------- */

let lastIncomingCallId: string | null = null;
let lastIncomingCallTime = 0;

/**
 * Opens the call screen when a call offer arrives over the socket.
 * (New messages show no in-app banner; the chat list badge and push notifications cover them.)
 */
function IncomingCallHandler() {
  useEffect(() => {
    const removeListener = chatSocket.addListener((frame: any) => {
      const { type, data } = frame;
      if (type !== 'call_offer' || !data) return;

      const callerId = data.caller_id || data.sender_id;

      // Never ring on the caller's own device
      if (sameUser(callerId, getMyId())) return;

      // Ignore duplicate offers delivered within a few seconds
      const callId = String(data.call_id || data.id || '');
      const now = Date.now();
      if (callId && callId === lastIncomingCallId && now - lastIncomingCallTime < 4000) return;
      lastIncomingCallId = callId;
      lastIncomingCallTime = now;

      try {
        Vibration.vibrate([0, 400, 1000, 400, 1000, 400]);
      } catch (_) { }

      if (navigationRef.isReady()) {
        (navigationRef as any).navigate('VoiceCall', {
          contact: {
            id: data.caller_id,
            phone_number: data.caller_id,
            name: data.caller_name || `${APP_NAME} Contact`,
            avatar: data.caller_avatar || 'FK',
            avatar_url: data.caller_avatar_url,
            avatar_color: data.caller_color || COLORS.brand,
          },
          isOutgoing: false,
          incomingOffer: data,
        });
      }
    });
    return () => {
      removeListener();
    };
  }, []);

  return null;
}

/* ----------------------------- App ----------------------------- */

export default function App() {
  return (
    <PreferencesProvider>
      <AppContent />
    </PreferencesProvider>
  );
}

function AppContent() {
  const { theme, isDark, ready: prefsReady } = usePreferences();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [splashVisible, setSplashVisible] = useState(true);
  const [userToken, setUserToken] = useState<string | null>(null);
  const [needsProfileSetup, setNeedsProfileSetup] = useState(false);
  const activeTokenRef = useRef<string | null>(null);

  // The on-device AI is gone: free the space its downloaded model took (once, in the background)
  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => removeOldAiData());
    return () => task.cancel();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let splashTimer: any;
    let backupTimer: any;
    // Chat backup (services/backup.js): back up a little later if one is due (Android)
    const checkBackupSoon = () => {
      clearTimeout(backupTimer);
      backupTimer = setTimeout(() => {
        if (activeTokenRef.current) runBackupIfDue();
      }, BACKUP_CHECK_DELAY_MS);
    };

    // 1. Runtime permissions
    requestAppPermissions();

    // Tapping a push notification opens the right screen
    const handleNotificationTap = (remoteMessage: any) => {
      if (!remoteMessage?.data) return;
      const { type, sender_id, caller_id, caller_name, call_id, video, group_id, group_name } = remoteMessage.data;
      if (!navigationRef.isReady()) {
        pendingNotificationTap = remoteMessage; // the app is still starting: open it when ready
        return;
      }

      // Flick's own alert "Chat backup paused" (services/backup.js)
      if (type === 'chat_backup') {
        if (activeTokenRef.current) (navigationRef as any).navigate('ChatBackup');
        return;
      }

      if (type === 'incoming_call' && caller_id) {
        const cAvatar =
          remoteMessage.data?.caller_avatar || (caller_name ? caller_name.slice(0, 2).toUpperCase() : 'FK');
        const cColor = remoteMessage.data?.caller_color || COLORS.brand;
        const cAvatarUrl = remoteMessage.data?.caller_avatar_url || null;
        (navigationRef as any).navigate('VoiceCall', {
          contact: {
            id: caller_id,
            phone_number: caller_id,
            name: caller_name || `${APP_NAME} Contact`,
            avatar: cAvatar,
            avatar_color: cColor,
            avatar_url: cAvatarUrl,
          },
          isOutgoing: false,
          video: video === '1' || video === 'true',
          incomingOffer: {
            caller_id,
            caller_name,
            call_id,
            video,
            caller_avatar: cAvatar,
            caller_color: cColor,
            caller_avatar_url: cAvatarUrl,
          },
        });
      } else if (group_id) {
        openChatFromNotification({
          id: group_id,
          phone_number: '',
          name: group_name || remoteMessage.notification?.title || 'Group',
          avatar: (group_name || 'G').trim().split(/\s+/).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase(),
          avatar_color: remoteMessage.data?.group_avatar_color || COLORS.brand,
          is_group: true,
        });
      } else if (sender_id) {
        openChatFromNotification({
          id: sender_id,
          phone_number: sender_id,
          name: remoteMessage.notification?.title || `User ${sender_id.slice(-4)}`,
          avatar: (remoteMessage.notification?.title || 'PK').slice(0, 2).toUpperCase(),
        });
      }
    };
    notificationTapHandler = handleNotificationTap;

    // Flick's own alerts open a flick:// link when tapped (services/notificationTray.showAppAlert):
    // getInitialURL when the tap started the app, the 'url' event when it was already running
    const openAppLink = (url: string | null) => {
      if (url && url.startsWith(CHAT_BACKUP_LINK)) handleNotificationTap({ data: { type: 'chat_backup' } });
    };
    Linking.getInitialURL().then(openAppLink).catch(() => { });
    const linkSub = Linking.addEventListener('url', ({ url }) => openAppLink(url));

    // 2. Single place that reacts to login / logout / session expiry:
    //    swaps the navigator, opens or closes the socket, and registers push once per login.
    const applySession = (session: any) => {
      const token = session?.token || null;
      const user = session?.user;
      setUserToken(token);
      setNeedsProfileSetup(!!(token && session?.needsProfileSetup));

      if (!token) {
        activeTokenRef.current = null;
        stopMessageInbox();
        stopBlocking();
        chatSocket.disconnect();
        if (session?.reason === 'expired') {
          // Expired, not a real log-out: keep unsent messages; they're sent after logging back in
          outbox.suspend();
        } else {
          outbox.reset(); // logged out: unsent messages belong to the signed-out account
        }
        return;
      }

      const myId = user?.id || user?.phone_number;
      if (myId) {
        // Messages are saved on the phone as they arrive, also for chats that aren't open
        startMessageInbox(myId);
        startBlocking();
        chatSocket.connect(myId);
        outbox.init(myId); // resumes anything queued before the app was closed
      }

      if (activeTokenRef.current !== token) {
        activeTokenRef.current = token;
        // This phone is the account's phone (backend devices.py); retried on every start
        registerDeviceApi({ appVersion: APP_VERSION }).catch(() => { });
        setupPushNotifications(handleNotificationTap).catch(() => { });
        // The server enforces last seen / read receipts / push settings, so keep it in sync
        syncPreferencesApi(getPreferences());
        // Weekly chat backup: background checks, and one now if it's due
        startBackupSchedule();
        checkBackupSoon();
        // Stay signed in: a token older than a week is swapped for a fresh one (never expires in use)
        renewSessionIfOld();
      }
    };
    const unsubscribeAuth = addAuthListener(applySession);

    // 3. Restore a saved session
    async function checkAuth() {
      const startedAt = Date.now();
      try {
        const restored = await loadPersistedAuthSession();
        if (cancelled) return;
        applySession(restored);
        if (restored.token) {
          // Refresh the profile in the background; a 401 here signs the user out
          getMyProfileApi().catch(() => { });
        }
      } catch (err) {
        console.warn('checkAuth error:', err);
        setUserToken(null);
      } finally {
        // Keep the splash up for a minimum time so the animation can play
        const wait = Math.max(0, MIN_SPLASH_MS - (Date.now() - startedAt));
        splashTimer = setTimeout(() => {
          if (!cancelled) setBootstrapping(false);
        }, wait);
      }
    }
    checkAuth();

    // 4. Wake the free-tier server early (on launch and when the app returns to the foreground)
    //    so the first real request doesn't pay the cold start. The server keeps itself awake after that.
    const ping = () => {
      fetch(`${BASE_URL}/api/health`).catch(() => { });
    };
    ping();
    const appStateSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        ping();
        if (activeTokenRef.current) {
          checkBackupSoon();
          renewSessionIfOld();
        }
      }
    });

    return () => {
      cancelled = true;
      clearTimeout(splashTimer);
      clearTimeout(backupTimer);
      linkSub.remove();
      unsubscribeAuth();
      appStateSub.remove();
    };
  }, []);

  // Session restored and theme known: only then swap the splash for the app (no light/dark flash)
  const appReady = !bootstrapping && prefsReady;

  // As the splash opens, the app settles into place behind it (from slightly smaller)
  const reveal = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!appReady) return;
    Animated.spring(reveal, { toValue: 1, damping: 18, stiffness: 110, mass: 1, useNativeDriver: true }).start();
  }, [appReady, reveal]);
  const revealStyle = {
    flex: 1,
    transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
  };

  // Screen background during transitions, so switching screens never flashes white in dark mode
  const navTheme = useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: theme.brand,
        background: theme.canvas,
        card: theme.surface,
        text: theme.text,
        border: theme.border,
      },
    };
  }, [isDark, theme]);

  return (
    <SafeAreaProvider>
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        <ErrorBoundary>
          {appReady && (
            <Animated.View style={revealStyle}>
            <NavigationContainer
              ref={navigationRef}
              theme={navTheme}
              onReady={() => {
                if (pendingNotificationTap && notificationTapHandler) {
                  const tap = pendingNotificationTap;
                  pendingNotificationTap = null;
                  // after the first screen has settled
                  setTimeout(() => notificationTapHandler?.(tap), 300);
                }
              }}
            >
              {/* The key remounts the stack on login/logout so no screen from the other state survives */}
              <Stack.Navigator
                key={userToken ? 'signed-in' : 'signed-out'}
                initialRouteName={userToken ? (needsProfileSetup ? 'Details' : 'MainTabs') : 'Login'}
                // Screens glide in from the side with a little depth (the iOS-style slide, also on
                // Android) and can be swiped back
                screenOptions={{
                  headerShown: false,
                  animation: Platform.OS === 'android' ? 'ios_from_right' : 'default',
                  gestureEnabled: true,
                }}
              >
                {userToken ? (
                  // Signed in: new accounts start on profile setup, everyone else on the tabs
                  <>
                    <Stack.Screen name="MainTabs" component={MainTabs} />
                    <Stack.Screen name="ChatList" component={MainTabs} />
                    <Stack.Screen name="Home" component={MainTabs} />
                    <Stack.Screen name="Meetings" component={MeetingsScreen} />
                    <Stack.Screen name="Updates" component={StatusScreen} />
                    <Stack.Screen name="Settings" component={SettingsScreen} />
                    {/* getId: each conversation is its own screen, so opening another chat (e.g. from a
                        notification) never reuses this one's messages */}
                    <Stack.Screen
                      name="ChatDetail"
                      component={ChatDetailScreen}
                      getId={({ params }: any) => chatKey(params?.chat) || undefined}
                    />
                    {/* Pickers rise from the bottom, like a sheet */}
                    <Stack.Screen name="NewChat" component={NewChatScreen} options={{ animation: 'slide_from_bottom' }} />
                    <Stack.Screen name="NewGroup" component={NewGroupScreen} options={{ animation: 'slide_from_bottom' }} />
                    <Stack.Screen name="GroupInfo" component={GroupInfoScreen} />
                    <Stack.Screen name="Forward" component={ForwardScreen} options={{ animation: 'slide_from_bottom' }} />
                    <Stack.Screen name="LinkedDevices" component={LinkedDevicesScreen} />
                    <Stack.Screen name="ChatBackup" component={ChatBackupScreen} />
                    <Stack.Screen name="BlockedContacts" component={BlockedContactsScreen} />
                    <Stack.Screen
                      name="VoiceCall"
                      component={VoiceCallScreen}
                      // no swipe-to-close: a call must be ended (or declined) with its own buttons
                      options={{ animation: 'fade', presentation: 'fullScreenModal', gestureEnabled: false }}
                    />
                    <Stack.Screen name="Details" component={DetailsScreen} />
                  </>
                ) : (
                  // Signed out: only the login flow is reachable
                  <Stack.Screen name="Login" component={LoginScreen} />
                )}
              </Stack.Navigator>
              <IncomingCallHandler />
              {/* "Thinking of you" hearts over every screen (services/loveSignals.js) */}
              {userToken ? <LoveBurstHost /> : null}
              {/* Pictures shared to Flick from other apps: add as stickers or send to a chat */}
              {userToken ? (
                <SharedStickerHost
                  onSendToChat={(message: any) =>
                    navigationRef.isReady() &&
                    (navigationRef as any).navigate('Forward', { message, title: 'Send sticker to…' })
                  }
                />
              ) : null}
            </NavigationContainer>
            </Animated.View>
          )}
        </ErrorBoundary>

        {splashVisible && (
          <Splash leaving={appReady} onFinished={() => setSplashVisible(false)} />
        )}

        {/* The app's own pop-up dialogs (appAlert), themed instead of the system alert */}
        <DialogHost />
      </View>
    </SafeAreaProvider>
  );
}

/* ----------------------------- Styles ----------------------------- */

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },

  /* Splash */
  splashContainer: {
    ...StyleSheet.absoluteFill,
    zIndex: 100,
    backgroundColor: COLORS.brand,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  splashContent: { alignItems: 'center', justifyContent: 'center' },
  splashRing: {
    position: 'absolute',
    top: 0,
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  splashLogoWrap: { width: 96, height: 96, marginBottom: 18 },
  splashLogo: { width: 96, height: 96 },
  splashTitleRow: { flexDirection: 'row', alignItems: 'center' },
  splashTitle: { fontSize: 38, fontFamily: FONTS.heavy, color: COLORS.ink, letterSpacing: 0.5 },
  splashDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: COLORS.ink,
    marginLeft: 4,
    marginTop: 12,
  },
  splashTagline: { marginTop: 6, fontSize: 15, fontFamily: FONTS.semibold, color: 'rgba(255,255,255,0.92)' },
  splashFooter: { position: 'absolute', bottom: 52, alignItems: 'center' },
  loadingDots: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  loadingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.ink },
  splashFooterText: { fontSize: 12.5, fontFamily: FONTS.semibold, color: 'rgba(255,255,255,0.9)' },

  /* Floating tab bar */
  floatingWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBarPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 36,
    paddingHorizontal: TAB_PADDING_H,
    paddingVertical: SPACE.xs,
    height: 64,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.05)',
    elevation: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
  },
  activeIndicator: {
    position: 'absolute',
    left: TAB_PADDING_H,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activePillBackground: {
    position: 'absolute',
    top: 0,
    left: 2,
    right: 2,
    bottom: 0,
    borderRadius: 26,
  },
  tabButton: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    zIndex: 1,
  },
  tabContent: { alignItems: 'center', justifyContent: 'center' },
  tabLabel: { ...TYPE.micro, marginTop: SPACE.xxs },
  badge: {
    position: 'absolute',
    top: -SPACE.sm + SPACE.xxs,
    right: -SPACE.md,
    minWidth: SPACE.lg + SPACE.xxs,
    height: SPACE.lg + SPACE.xxs,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.xs,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  badgeText: { ...TYPE.micro, color: COLORS.ink, fontFamily: FONTS.heavy },

});