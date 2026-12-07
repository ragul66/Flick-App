import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import CustomIcon from '../components/CustomIcon';
import GlassBackdrop from '../components/GlassBackdrop';
import KeyboardAvoider from '../components/KeyboardAvoider';
import {
  GROUP_COLORS,
  MiniAvatar,
  initialsOf,
  isGroupChat,
} from '../components/GroupBits';
import {
  checkNumbersOnFlickApi,
  createGroupApi,
  getAuthSession,
} from '../services/api';
import { localStorageService } from '../services/localStorage';
import {
  displayName,
  getCachedContactsOnFlick,
  getContactsPermission,
  normalizePhone,
  syncContactsWithFlick,
} from '../services/contactSync';
import { appAlert } from '../services/dialog';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';
import { TYPE } from '../theme/theme';

const MAX_NAME = 60;

const personName = p => p.name || p.username || p.phone_number || 'Flick user';

/**
 * People you can add: everyone you have a chat with (not groups), plus
 * your phone contacts on Flick from the last contact check (named as in your contacts).
 */
async function loadPeople() {
  const { user } = getAuthSession();
  const [list, contacts] = await Promise.all([
    localStorageService.getConversationListLocal(user?.id),
    getCachedContactsOnFlick(),
  ]);
  const saved = new Map(contacts.map(c => [c.id, c]));
  const people = (list || [])
    .filter(
      c => c && c.id && !isGroupChat(c) && c.id !== user?.id,
    )
    .map(c => (saved.has(c.id) ? { ...c, name: displayName(saved.get(c.id)) } : c));
  for (const c of contacts) {
    if (c.id !== user?.id && !people.some(p => p.id === c.id)) {
      people.push({ ...c, name: displayName(c) });
    }
  }
  return people.sort((a, b) => personName(a).localeCompare(personName(b)));
}

export default function NewGroupScreen({ navigation }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState('pick'); // 'pick' | 'details'
  const [people, setPeople] = useState([]);
  const [selected, setSelected] = useState([]); // person objects, in the order picked
  const [query, setQuery] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(
    () => GROUP_COLORS[Math.floor(Math.random() * GROUP_COLORS.length)],
  );
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let alive = true;
    const reload = () =>
      loadPeople()
        .then(list => alive && setPeople(list))
        .catch(() => {});
    reload();
    // Refresh which contacts are on Flick (only if contact access was already given)
    getContactsPermission()
      .then(status => (status === 'granted' ? syncContactsWithFlick() : null))
      .then(result => result && reload())
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Hardware back on the details step returns to picking people
  useEffect(() => {
    if (step !== 'details') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setStep('pick');
      return true;
    });
    return () => sub.remove();
  }, [step]);

  const selectedIds = useMemo(
    () => new Set(selected.map(p => p.id)),
    [selected],
  );

  const toggle = useCallback(person => {
    setSelected(prev =>
      prev.some(p => p.id === person.id)
        ? prev.filter(p => p.id !== person.id)
        : [...prev, person],
    );
  }, []);

  const q = query.trim().toLowerCase();
  const digits = query.replace(/\D/g, '');
  const filtered = useMemo(
    () =>
      q
        ? people.filter(
            p =>
              personName(p).toLowerCase().includes(q) ||
              (digits && String(p.phone_number || '').includes(digits)),
          )
        : people,
    [people, q, digits],
  );

  // Typed a number that isn't in your chats: look it up on Flick
  const canLookUp = digits.length >= 10 && filtered.length === 0;
  const lookUpNumber = async () => {
    // Same rules as the rest of the app: a number with a country code (+44…, 0044…, 9198…) is
    // kept as typed; only a bare 10-digit number gets the default +91
    const phone = normalizePhone(query);
    if (!phone) {
      appAlert('Check the number', 'Enter a mobile number, with its country code if it isn’t +91.');
      return;
    }
    setLookingUp(true);
    try {
      let found;
      try {
        // Throws when the check itself fails, so "offline" isn't mistaken for "not on Flick"
        found = await checkNumbersOnFlickApi([phone]);
      } catch (e) {
        appAlert(
          'Couldn’t check that number',
          e?.status === 429
            ? 'You’ve checked a lot of numbers today. Try again tomorrow.'
            : 'You seem to be offline. Check your connection and try again.',
        );
        return;
      }
      const person = Array.isArray(found) ? found[0] : null;
      if (!person) {
        appAlert(
          'Not on Flick',
          `${phone} isn’t on Flick yet, so they can’t be added to a group.`,
        );
        return;
      }
      setPeople(prev =>
        prev.some(p => p.id === person.id) ? prev : [person, ...prev],
      );
      setSelected(prev =>
        prev.some(p => p.id === person.id) ? prev : [...prev, person],
      );
      setQuery('');
    } finally {
      setLookingUp(false);
    }
  };

  const create = async () => {
    const groupName = name.trim();
    if (!groupName) {
      appAlert(
        'Name your group',
        'Give the group a name so everyone knows what it’s about.',
      );
      return;
    }
    setCreating(true);
    const res = await createGroupApi({
      name: groupName,
      memberIds: selected.map(p => p.id),
      avatarColor: color,
    });
    setCreating(false);
    if (!res.ok) {
      appAlert(
        'Couldn’t create the group',
        res.error || 'Check your connection and try again.',
      );
      return;
    }
    const g = res.data;
    navigation.replace('ChatDetail', {
      chat: {
        id: g.id,
        phone_number: '',
        name: g.name,
        avatar: g.avatar,
        avatar_color: g.avatar_color,
        avatarColor: g.avatar_color,
        is_group: true,
        is_member: true,
        member_count: g.member_count,
        unread: 0,
      },
    });
  };

  /* ------------------------------ step 2 ------------------------------ */
  if (step === 'details') {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
        <StatusBar backgroundColor={theme.header} barStyle={theme.statusBar} />
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerBtn}
            onPress={() => setStep('pick')}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <CustomIcon name="arrow-left" size={22} color={theme.headerText} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>New group</Text>
            <Text style={styles.headerSub}>Add a name and icon</Text>
          </View>
        </View>

        <KeyboardAvoider style={styles.body} bottomInset={insets.bottom}>
          <ScrollView
            contentContainerStyle={styles.detailsBody}
            keyboardShouldPersistTaps="handled"
          >
            {/* The group icon is its name's first letters on the colour you pick */}
            <View style={[styles.bigIcon, { backgroundColor: color }]}>
              {name.trim() ? (
                <Text style={styles.bigIconText}>{initialsOf(name)}</Text>
              ) : (
                <CustomIcon name="users" size={40} color="#FFFFFF" />
              )}
            </View>
            <View style={styles.swatches}>
              {GROUP_COLORS.map(c => (
                <Pressable
                  key={c}
                  onPress={() => setColor(c)}
                  style={[
                    styles.swatch,
                    { backgroundColor: c },
                    c === color && styles.swatchActive,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Icon colour ${c}`}
                  accessibilityState={{ selected: c === color }}
                >
                  {c === color && (
                    <CustomIcon name="check" size={14} color="#FFFFFF" />
                  )}
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>Group name</Text>
            <View style={styles.nameBox}>
              <TextInput
                style={styles.nameInput}
                placeholder="e.g. Weekend plans"
                placeholderTextColor={theme.placeholder}
                value={name}
                onChangeText={t => setName(t.slice(0, MAX_NAME))}
                autoFocus
                maxLength={MAX_NAME}
                returnKeyType="done"
                onSubmitEditing={create}
              />
              <Text style={styles.counter}>{MAX_NAME - name.length}</Text>
            </View>

            <Text style={[styles.label, { marginTop: 22 }]}>
              Members · {selected.length + 1}
            </Text>
            <View style={styles.memberWrap}>
              <View style={styles.memberChip}>
                <MiniAvatar name="You" color={theme.brand} size={34} />
                <Text style={styles.memberChipName} numberOfLines={1}>
                  You
                </Text>
              </View>
              {selected.map(p => (
                <View key={p.id} style={styles.memberChip}>
                  <MiniAvatar
                    name={personName(p)}
                    color={p.avatar_color || p.avatarColor}
                    url={p.avatar_url}
                    size={34}
                  />
                  <Text style={styles.memberChipName} numberOfLines={1}>
                    {personName(p).split(' ')[0]}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>

          <View
            style={[
              styles.bottomBar,
              { paddingBottom: Math.max(insets.bottom, 12) + 4 },
            ]}
          >
            <TouchableOpacity
              style={[
                styles.primaryBtn,
                (!name.trim() || creating) && styles.primaryBtnDisabled,
              ]}
              onPress={create}
              disabled={!name.trim() || creating}
              activeOpacity={0.85}
            >
              {creating ? (
                <ActivityIndicator color={theme.brandText} />
              ) : (
                <>
                  <CustomIcon
                    name="check"
                    size={18}
                    color={theme.brandText}
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.primaryBtnText}>Create group</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoider>
      </SafeAreaView>
    );
  }

  /* ------------------------------ step 1 ------------------------------ */
  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <GlassBackdrop />
      <StatusBar backgroundColor={theme.header} barStyle={theme.statusBar} />
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={() => navigation.goBack()}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <CustomIcon name="arrow-left" size={22} color={theme.headerText} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>New group</Text>
          <Text style={styles.headerSub}>
            {selected.length ? `${selected.length} selected` : 'Add members'}
          </Text>
        </View>
      </View>

      <KeyboardAvoider style={styles.body}>
        {/* the Next button is positioned in this box, which ends at the keyboard */}
        <View style={styles.fill}>
          <View style={styles.searchWrap}>
            <View style={styles.searchBar}>
              <CustomIcon
                name="search"
                size={17}
                color={theme.muted}
                style={{ marginRight: 8 }}
              />
              <TextInput
                style={styles.searchInput}
                placeholder="Search name or enter a number"
                placeholderTextColor={theme.placeholder}
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
              />
              {!!query && (
                <TouchableOpacity
                  onPress={() => setQuery('')}
                  hitSlop={14}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                >
                  <CustomIcon name="x" size={17} color={theme.muted} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {selected.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.chipsScroll}
              contentContainerStyle={styles.chipsRow}
            >
              {selected.map(p => (
                <TouchableOpacity
                  key={p.id}
                  style={styles.selChip}
                  onPress={() => toggle(p)}
                  activeOpacity={0.8}
                >
                  <View>
                    <MiniAvatar
                      name={personName(p)}
                      color={p.avatar_color || p.avatarColor}
                      url={p.avatar_url}
                      size={44}
                    />
                    <View style={styles.selChipX}>
                      <CustomIcon name="x" size={10} color="#FFFFFF" />
                    </View>
                  </View>
                  <Text style={styles.selChipName} numberOfLines={1}>
                    {personName(p).split(' ')[0]}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          <FlatList
            data={filtered}
            keyExtractor={p => String(p.id)}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 110 + insets.bottom }}
            ListHeaderComponent={
              canLookUp ? (
                <TouchableOpacity
                  style={styles.lookupRow}
                  onPress={lookUpNumber}
                  disabled={lookingUp}
                  activeOpacity={0.8}
                >
                  <View style={styles.lookupIcon}>
                    {lookingUp ? (
                      <ActivityIndicator size="small" color={theme.brandText} />
                    ) : (
                      <CustomIcon
                        name="search"
                        size={18}
                        color={theme.brandText}
                      />
                    )}
                  </View>
                  <Text style={styles.lookupText}>
                    Find {query.trim()} on Flick
                  </Text>
                </TouchableOpacity>
              ) : null
            }
            ListEmptyComponent={
              canLookUp ? null : (
                <View style={styles.empty}>
                  <CustomIcon name="users" size={30} color={theme.muted} />
                  <Text style={styles.emptyTitle}>
                    {q ? 'No one found' : 'No contacts yet'}
                  </Text>
                  <Text style={styles.emptyText}>
                    {q
                      ? 'Type their full phone number to find them on Flick.'
                      : 'Your contacts on Flick and people you chat with show up here. You can also type a phone number above.'}
                  </Text>
                </View>
              )
            }
            renderItem={({ item }) => {
              const on = selectedIds.has(item.id);
              return (
                <Pressable
                  style={({ pressed }) => [
                    styles.personRow,
                    pressed && styles.personRowPressed,
                  ]}
                  onPress={() => toggle(item)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                >
                  <View>
                    <MiniAvatar
                      name={personName(item)}
                      color={item.avatar_color || item.avatarColor}
                      url={item.avatar_url}
                      size={46}
                    />
                    {on && (
                      <View style={styles.checkBadge}>
                        <CustomIcon
                          name="check"
                          size={11}
                          color={theme.brandText}
                        />
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1, marginLeft: 14 }}>
                    <Text style={styles.personName} numberOfLines={1}>
                      {personName(item)}
                    </Text>
                    <Text style={styles.personSub} numberOfLines={1}>
                      {item.phone_number || item.quote || ''}
                    </Text>
                  </View>
                  <View style={[styles.checkbox, on && styles.checkboxOn]}>
                    {on && (
                      <CustomIcon
                        name="check"
                        size={14}
                        color={theme.brandText}
                      />
                    )}
                  </View>
                </Pressable>
              );
            }}
          />

          {selected.length > 0 && (
            <TouchableOpacity
              style={[styles.fab, { bottom: Math.max(insets.bottom, 12) + 16 }]}
              onPress={() => setStep('details')}
              activeOpacity={0.85}
              accessibilityLabel="Next"
            >
              <CustomIcon name="arrow-right" size={24} color={theme.brandText} />
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoider>
    </SafeAreaView>
  );
}

const makeStyles = t =>
  StyleSheet.create({
    // Header colour behind the status bar; the page itself is white
    container: { flex: 1, backgroundColor: t.header },
    fill: { flex: 1 },
    body: { flex: 1, backgroundColor: t.surface },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: 'transparent', // the glowing GlassBackdrop shows through
      paddingHorizontal: 8,
      paddingVertical: 10,
    },
    headerBtn: { padding: 8, marginRight: 6 },
    headerTitle: { ...TYPE.title, color: t.headerText },
    headerSub: { fontSize: 12.5, fontFamily: FONTS.regular, color: t.headerMuted, marginTop: 1 },

    searchWrap: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.surfaceAlt,
      borderRadius: 14,
      paddingHorizontal: 12,
      height: 44,
    },
    searchInput: { flex: 1, color: t.text, fontSize: 15, fontFamily: FONTS.regular, paddingVertical: 0 },

    chipsScroll: { flexGrow: 0 },
    chipsRow: { paddingHorizontal: 12, paddingVertical: 8 },
    selChip: { alignItems: 'center', width: 64, marginHorizontal: 2 },
    selChipX: {
      position: 'absolute',
      right: -2,
      bottom: -2,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: t.muted,
      borderWidth: 2,
      borderColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    selChipName: { fontSize: 12, fontFamily: FONTS.regular, color: t.text, marginTop: 4, maxWidth: 60 },

    personRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    personRowPressed: { backgroundColor: t.surfaceAlt },
    personName: { fontSize: 16, fontFamily: FONTS.bold, color: t.text },
    personSub: { fontSize: 13, fontFamily: FONTS.regular, color: t.muted, marginTop: 2 },
    checkBadge: {
      position: 'absolute',
      right: -2,
      bottom: -2,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: t.brand,
      borderWidth: 2,
      borderColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkbox: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 2,
      borderColor: t.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: { backgroundColor: t.brand, borderColor: t.brand },

    lookupRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    lookupIcon: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 14,
    },
    lookupText: { fontSize: 15.5, fontFamily: FONTS.bold, color: t.text, flex: 1 },

    empty: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 32 },
    emptyTitle: {
      fontSize: 16,
      fontFamily: FONTS.heavy,
      color: t.text,
      marginTop: 12,
    },
    emptyText: {
      fontSize: 13.5, fontFamily: FONTS.regular,
      color: t.muted,
      textAlign: 'center',
      marginTop: 6,
      lineHeight: 19,
    },

    fab: {
      position: 'absolute',
      right: 20,
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: t.brand,
      alignItems: 'center',
      justifyContent: 'center',
      elevation: 6,
      shadowColor: t.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.25,
      shadowRadius: 6,
    },

    detailsBody: { padding: 20, alignItems: 'stretch' },
    bigIcon: {
      width: 104,
      height: 104,
      borderRadius: 52,
      alignSelf: 'center',
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 8,
    },
    bigIconText: { fontSize: 38, fontFamily: FONTS.heavy, color: '#FFFFFF' },
    swatches: {
      flexDirection: 'row',
      justifyContent: 'center',
      flexWrap: 'wrap',
      marginTop: 16,
      marginBottom: 24,
    },
    swatch: {
      width: 30,
      height: 30,
      borderRadius: 15,
      margin: 5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    swatchActive: { borderWidth: 3, borderColor: t.text },
    label: {
      fontSize: 12.5,
      fontFamily: FONTS.heavy,
      color: t.muted,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      marginBottom: 8,
    },
    nameBox: {
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: 2,
      borderBottomColor: t.brand,
      paddingBottom: 4,
    },
    nameInput: { flex: 1, fontSize: 18, fontFamily: FONTS.regular, color: t.text, paddingVertical: 6 },
    counter: { fontSize: 12, fontFamily: FONTS.regular, color: t.muted, marginLeft: 8 },
    memberWrap: { flexDirection: 'row', flexWrap: 'wrap' },
    memberChip: { alignItems: 'center', width: 64, marginBottom: 12 },
    memberChipName: { fontSize: 12, fontFamily: FONTS.regular, color: t.text, marginTop: 4, maxWidth: 60 },

    bottomBar: {
      paddingHorizontal: 20,
      paddingTop: 10,
      backgroundColor: t.surface,
      borderTopWidth: 1,
      borderTopColor: t.divider,
    },
    primaryBtn: {
      height: 52,
      borderRadius: 16,
      backgroundColor: t.brand,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryBtnDisabled: { opacity: 0.5 },
    primaryBtnText: { fontSize: 16, fontFamily: FONTS.heavy, color: t.brandText },
  });
