/**
 * Notes (services/notes.js) where the people already are, with no row of their own in Chats:
 *
 *   <MyNoteButton couple={couple} />               my photo in the Chats header: write, change, delete
 *   <NoteBubble note={note} name="Priya" … />      someone's note, inside their own chat's row
 */

import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import Avatar from './Avatar';
import CustomIcon from './CustomIcon';
import { PressScale } from './motion';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { FW, RADIUS, SIZE, SPACE, TYPE } from '../theme/theme';
import { getAuthSession, getResolvedAvatarUrl } from '../services/api';
import { partnerName } from '../services/couple';
import { MAX_NOTE_CHARS, NOTE_FOR_EVERYONE, NOTE_FOR_PARTNER, notes as noteStore } from '../services/notes';
import { Sheet } from '../screens/chat/ChatControls';

// One line of text makes a bubble 34pt tall: a little extra above and below makes it 44pt to tap
const BUBBLE_HIT_SLOP = { top: 5, bottom: 5 };

/** Someone's note. `love`: it's my person's. Tapping it replies to it. */
export function NoteBubble({ note, name, love = false, onPress, onLongPress, style }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <PressScale
      scaleTo={0.97}
      style={[styles.bubble, love && styles.bubbleLove, style]}
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={BUBBLE_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={`${name}’s note: ${note.text}. Reply`}
    >
      <Text style={[styles.bubbleText, love && styles.bubbleTextLove]}>
        {note.text}
        {note.audience === NOTE_FOR_PARTNER ? <Text style={styles.onlyYou}>{'  only\u00A0you\u00A0♥'}</Text> : null}
      </Text>
    </PressScale>
  );
}

/** My photo: a "+" while I have no note, a rose ring while I have one. */
export function MyNoteButton({ couple, mine }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const me = getAuthSession()?.user || {};
  const myPerson = couple?.status === 'paired' ? partnerName(couple) : null;
  const close = () => setOpen(false);

  return (
    <>
      <PressScale
        style={[styles.me, mine && styles.meOn]}
        scaleTo={0.9}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={mine ? `Your note: ${mine.text}. Change it` : 'Share a note'}
      >
        <Avatar
          name={me.username || 'You'}
          color={me.avatar_color}
          url={me.avatar_url ? getResolvedAvatarUrl(me.avatar_url) : null}
          size={SIZE.hit - SPACE.sm}
        />
        {!mine && (
          <View style={styles.addBadge}>
            <CustomIcon name="plus" size={SPACE.md} color={theme.brandText} />
          </View>
        )}
      </PressScale>
      <Sheet visible={open} onClose={close} avoidKeyboard>
        {/* Mounted with the sheet, so it always starts from the note I have now */}
        <NoteForm mine={mine} myPerson={myPerson} onClose={close} />
      </Sheet>
    </>
  );
}

function NoteForm({ mine, myPerson, onClose }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  // A note that was only for someone I'm no longer paired with isn't offered to everyone
  const reusable = mine && (mine.audience !== NOTE_FOR_PARTNER || myPerson) ? mine : null;
  const [text, setText] = useState(reusable?.text || '');
  const [audience, setAudience] = useState(reusable?.audience || NOTE_FOR_EVERYONE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = !!text.trim() && !busy;

  const run = async (action) => {
    setBusy(true);
    setError('');
    const result = await action();
    setBusy(false);
    if (result.error) setError(result.error);
    else onClose();
  };

  const choices = [
    { id: NOTE_FOR_EVERYONE, label: 'Everyone I chat with' },
    { id: NOTE_FOR_PARTNER, label: `Only ${myPerson} ♥` },
  ];

  return (
    <View>
      <Text style={styles.title}>Your note</Text>
      <Text style={styles.hint}>People see it in their chat with you for 24 hours.</Text>
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={(v) => setText(v.replace(/\n/g, ' '))}
        placeholder="What’s on your mind?"
        placeholderTextColor={theme.placeholder}
        maxLength={MAX_NOTE_CHARS}
        multiline
        autoFocus
        accessibilityLabel="Your note"
      />
      <Text style={styles.counter}>
        {text.length}/{MAX_NOTE_CHARS}
      </Text>

      {!!myPerson && (
        <View style={styles.choices}>
          {choices.map((c) => {
            const on = audience === c.id;
            return (
              <PressScale
                key={c.id}
                style={[styles.choice, on && styles.choiceOn]}
                onPress={() => setAudience(c.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={c.label}
              >
                <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{c.label}</Text>
              </PressScale>
            );
          })}
        </View>
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}
      <PressScale
        style={[styles.primaryBtn, !ready && styles.disabled]}
        disabled={!ready}
        onPress={() => run(() => noteStore.share(text.trim(), audience))}
        accessibilityRole="button"
        accessibilityLabel="Share note"
      >
        <Text style={styles.primaryText}>{busy ? 'One moment…' : 'Share'}</Text>
      </PressScale>
      {!!mine && (
        <TouchableOpacity style={styles.deleteBtn} disabled={busy} onPress={() => run(noteStore.remove)} accessibilityRole="button">
          <Text style={styles.deleteText}>Delete note</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const makeStyles = (t) =>
  StyleSheet.create({
    // A speech bubble: its small corner points at the person
    bubble: {
      alignSelf: 'flex-start',
      marginTop: SPACE.sm,
      paddingHorizontal: SPACE.md,
      paddingVertical: SPACE.sm,
      borderRadius: RADIUS.lg,
      borderTopLeftRadius: RADIUS.xs,
      backgroundColor: t.surfaceAlt,
    },
    bubbleLove: { backgroundColor: t.loveBg },
    bubbleText: { ...t.type.footnote, color: t.text },
    bubbleTextLove: { color: t.loveInk },
    onlyYou: { ...t.type.caption, color: t.loveInk },

    me: { width: SIZE.hit, height: SIZE.hit, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
    meOn: { borderWidth: SPACE.xxs, borderColor: t.brand },
    addBadge: {
      position: 'absolute',
      right: 0,
      bottom: 0,
      width: SIZE.icon,
      height: SIZE.icon,
      borderRadius: RADIUS.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.brand,
      borderWidth: SPACE.xxs,
      borderColor: t.surface,
    },

    /* the sheet */
    title: { ...TYPE.title, color: t.text, marginBottom: SPACE.xs },
    hint: { ...t.type.footnote, color: t.muted },
    input: {
      ...t.type.body,
      color: t.text,
      minHeight: SIZE.input + SPACE.xl,
      marginTop: SPACE.lg,
      padding: SPACE.md,
      borderRadius: RADIUS.md,
      backgroundColor: t.surfaceAlt,
      textAlignVertical: 'top',
    },
    counter: { ...TYPE.caption, color: t.muted, alignSelf: 'flex-end', marginTop: SPACE.xs },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
    choice: {
      minHeight: SIZE.hit,
      justifyContent: 'center',
      paddingHorizontal: SPACE.lg,
      borderRadius: RADIUS.pill,
      backgroundColor: t.surfaceAlt,
    },
    choiceOn: { backgroundColor: t.selected },
    choiceText: { ...TYPE.subhead, ...FW.bold, color: t.textSecondary },
    choiceTextOn: { color: t.selectedText },
    error: { ...t.type.footnote, color: t.danger, marginTop: SPACE.md },
    primaryBtn: {
      alignSelf: 'stretch',
      minHeight: SIZE.button,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: SPACE.lg,
      borderRadius: RADIUS.lg,
      backgroundColor: t.brand,
    },
    disabled: { opacity: 0.45 },
    primaryText: { ...TYPE.callout, color: t.brandText },
    deleteBtn: { minHeight: SIZE.hit, alignItems: 'center', justifyContent: 'center', marginTop: SPACE.xs },
    deleteText: { ...TYPE.subhead, ...FW.bold, color: t.danger },
  });
