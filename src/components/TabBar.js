/**
 * The bottom tab bar: Chats · Updates · Us · Calls · You. Full width and fixed, with a rose pill that
 * slides behind the open tab's icon.
 *
 * Chats shows how many conversations have unread messages; Updates shows a dot while someone has a
 * status I haven't watched. The bar hides while the keyboard is open. Screens keep clear of it with
 * tabBarClearance (tabBarLayout.js).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, InteractionManager, Keyboard, Platform, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { CommonActions } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '../theme/ThemeProvider';
import { FW, RADIUS, SIZE, SPACE, TYPE } from '../theme/theme';
import { getAuthSession, getStatusFeedApi } from '../services/api';
import { chatSocket } from '../services/chatSocket';
import { localStorageService } from '../services/localStorage';
import { syncEngine } from '../services/syncEngine';
import { prefersReducedMotion } from './motion';
import { TAB_BAR_HEIGHT, tabBarInset } from './tabBarLayout';

const PILL_WIDTH = 60;
const PILL_HEIGHT = 32;
const ICON = 23;

// By route name. Ionicons: [open tab, other tabs]; Updates has its own drawing (StatusIcon)
const TABS = {
  Chats: { label: 'Chats', icons: ['chatbubble-ellipses', 'chatbubble-ellipses-outline'] },
  Updates: { label: 'Updates' },
  Us: { label: 'Us', icons: ['heart', 'heart-outline'] },
  Calls: { label: 'Calls', icons: ['call', 'call-outline'] },
  Me: { label: 'You', icons: ['person', 'person-outline'] },
};

// These change which conversations are unread
const UNREAD_FRAMES = new Set(['chat_message', 'group_message', 'ack_read', 'ack_sent', 'ack_delivered', 'chat_archived', 'read_sync']);

const myId = () => {
  const user = getAuthSession()?.user;
  return user?.id || user?.phone_number;
};

/** A status: a dot inside a ring of segments, like the rings around people's photos. */
function StatusIcon({ color, size = ICON }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={9.2} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeDasharray="10.2 4.25" />
      <Circle cx={12} cy={12} r={3.8} fill="none" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

/** How many conversations have unread messages (not archived ones), from the list ChatListScreen saves. */
function useUnreadChats(tabIndex) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let mounted = true;
    let timer;
    const refresh = async () => {
      try {
        const list = await localStorageService.getConversationListLocal(myId());
        if (mounted && Array.isArray(list)) setCount(list.filter((c) => c && c.unread > 0 && !c.archived).length);
      } catch (_) {}
    };
    const refreshSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 450); // let the chat list save its update first
    };
    refresh();
    const offFrames = chatSocket.addListener((frame) => UNREAD_FRAMES.has(frame?.type) && refreshSoon());
    const offSync = syncEngine.addListener(refreshSoon); // chats that arrived while the app was closed
    return () => {
      mounted = false;
      clearTimeout(timer);
      offFrames();
      offSync();
    };
  }, [tabIndex]);
  return count;
}

/** Whether someone has a status I haven't watched. */
function useNewUpdates(tabIndex) {
  const [isNew, setIsNew] = useState(false);
  const feed = useRef([]);

  // Compares what's up with what I've watched on this phone
  const compare = useCallback(async () => {
    const seen = new Set(await localStorageService.getSeenStatusIdsLocal(myId()));
    return feed.current.some((person) => (person?.stories || []).some((s) => s?.id && !seen.has(String(s.id))));
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const data = await getStatusFeedApi();
      if (!Array.isArray(data?.contact_statuses)) return; // offline: keep what's shown
      feed.current = data.contact_statuses;
      const result = await compare();
      if (mounted) setIsNew(result);
    };
    load().catch(() => {});
    const off = chatSocket.addListener((frame) => {
      const reconnected = frame?.type === 'connection_status' && frame.data?.connected;
      if (reconnected || frame?.type === 'status_update') load().catch(() => {});
    });
    return () => {
      mounted = false;
      off();
    };
  }, [compare]);

  // Coming from the Updates tab: some have been watched
  useEffect(() => {
    let mounted = true;
    compare()
      .then((result) => mounted && setIsNew(result))
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [tabIndex, compare]);

  return isNew;
}

function Badge({ count }) {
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
    <Animated.View style={[styles.badge, { backgroundColor: theme.brand, transform: [{ scale: pop }] }]}>
      <Text style={[styles.badgeText, { color: theme.brandText }]} allowFontScaling={false}>
        {count > 99 ? '99+' : count}
      </Text>
    </Animated.View>
  );
}

function TabItem({ name, focused, width, badge, dot, onPress, onLongPress }) {
  const theme = useTheme();
  const scale = useRef(new Animated.Value(1)).current;
  const { label, icons } = TABS[name];
  const color = focused ? theme.brandStrong : theme.tabInactive;
  const pressTo = (toValue) => Animated.spring(scale, { toValue, friction: 5, tension: 160, useNativeDriver: true }).start();

  return (
    <TouchableOpacity
      accessibilityRole="tab"
      accessibilityLabel={badge > 0 ? `${label}, ${badge} unread` : dot ? `${label}, new` : label}
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => pressTo(0.9)}
      onPressOut={() => pressTo(1)}
      style={[styles.item, { width }]}
      activeOpacity={1}
    >
      <Animated.View style={[styles.iconBox, { transform: [{ scale }] }]}>
        {icons ? <Ionicons name={icons[focused ? 0 : 1]} size={ICON} color={color} /> : <StatusIcon color={color} />}
        {badge > 0 && <Badge count={badge} />}
        {dot && <View style={[styles.dot, { backgroundColor: theme.brand }]} />}
      </Animated.View>
      <Text
        style={[styles.label, focused && FW.heavy, { color }]}
        numberOfLines={1}
        // the bar has a fixed height: labels grow a little with the system font size, not without limit
        maxFontSizeMultiplier={1.2}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export default function TabBar({ state, navigation }) {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const itemWidth = useWindowDimensions().width / state.routes.length;
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const slide = useRef(new Animated.Value(state.index)).current;
  const stretch = useRef(new Animated.Value(0)).current; // the pill stretches while it moves
  const shown = useRef(new Animated.Value(1)).current;
  const unreadChats = useUnreadChats(state.index);
  const newUpdates = useNewUpdates(state.index);

  // Once the app has settled, quietly mount the other tabs so the first visit to each is instant
  useEffect(() => {
    let cancelled = false;
    let timer;
    const task = InteractionManager.runAfterInteractions(() => {
      timer = setTimeout(() => {
        if (cancelled) return;
        state.routes.forEach((r, i) => {
          if (i !== state.index && !state.preloadedRouteKeys?.includes(r.key)) navigation.dispatch(CommonActions.preload(r.name));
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

  // Slide the pill to the open tab: it stretches as it sets off, then settles
  useEffect(() => {
    if (prefersReducedMotion()) {
      slide.setValue(state.index);
      return;
    }
    Animated.parallel([
      Animated.spring(slide, { toValue: state.index, damping: 18, stiffness: 190, mass: 0.8, useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(stretch, { toValue: 1, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(stretch, { toValue: 0, damping: 12, stiffness: 220, useNativeDriver: true }),
      ]),
    ]).start();
  }, [state.index, slide, stretch]);

  // Hide the bar while the keyboard is open (it stays mounted, so there is no flicker)
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const move = (open) => () => {
      setKeyboardOpen(open);
      Animated.timing(shown, { toValue: open ? 0 : 1, duration: open ? 150 : 200, useNativeDriver: true }).start();
    };
    const subs = [
      Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', move(true)),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', move(false)),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [shown]);

  const press = (route, focused) => {
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
  };

  return (
    <Animated.View
      style={[
        styles.bar,
        {
          height: TAB_BAR_HEIGHT + tabBarInset(insets),
          backgroundColor: theme.surface,
          borderTopColor: theme.tabBarBorder,
          opacity: shown,
          transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) }],
        },
      ]}
      pointerEvents={keyboardOpen ? 'none' : 'auto'}
      accessibilityRole="tablist"
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.pill,
          {
            left: (itemWidth - PILL_WIDTH) / 2,
            backgroundColor: theme.brandPill,
            transform: [
              { translateX: Animated.multiply(slide, itemWidth) },
              { scaleX: stretch.interpolate({ inputRange: [0, 1], outputRange: [1, 1.2] }) },
            ],
          },
        ]}
      />
      {state.routes.map((route, i) => {
        const focused = state.index === i;
        return (
          <TabItem
            key={route.key}
            name={route.name}
            focused={focused}
            width={itemWidth}
            badge={route.name === 'Chats' ? unreadChats : 0}
            dot={route.name === 'Updates' && newUpdates && !focused}
            onPress={() => press(route, focused)}
            onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
          />
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', borderTopWidth: 1 },
  pill: { position: 'absolute', top: SPACE.sm, width: PILL_WIDTH, height: PILL_HEIGHT, borderRadius: RADIUS.pill },
  item: { height: TAB_BAR_HEIGHT, paddingTop: SPACE.sm, alignItems: 'center' },
  iconBox: { width: PILL_WIDTH, height: PILL_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  label: { ...TYPE.caption, marginTop: SPACE.xxs },
  badge: {
    position: 'absolute',
    top: -SPACE.xxs,
    right: SPACE.xs + SPACE.xxs,
    minWidth: SPACE.lg + SPACE.xxs,
    height: SPACE.lg + SPACE.xxs,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { ...TYPE.micro, ...FW.heavy },
  dot: { position: 'absolute', top: SPACE.xxs, right: SIZE.presence, width: SPACE.sm, height: SPACE.sm, borderRadius: RADIUS.pill },
});
