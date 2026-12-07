// Chat screen: the bar at the bottom: "replying to" preview and the message input (or the
// voice-note recording bar, or a note when you've left the group).
import React from 'react';
import { Animated, Text, TextInput, TouchableOpacity, View } from 'react-native';
import CustomIcon from '../../components/CustomIcon';
import { FadeIn } from '../../components/motion';
import { SendMicButton } from './ChatControls';
import { fmtDuration, stripMd } from './chatHelpers';
import { MAX_VOICE_NOTE_SECONDS } from './useVoiceNotes';
import { SPACE } from '../../theme/theme';

/** The message being replied to, above the input, with an × to cancel. */
export function ReplyBar({ replyingTo, onCancel, styles, theme }) {
  if (!replyingTo) return null;
  return (
    <FadeIn key={String(replyingTo.id || '')} offset={8} duration={200} style={styles.replyPreview}>
      <View style={styles.replyPreviewBar} />
      <View style={styles.replyPreviewBody}>
        <Text style={styles.replyPreviewAuthor}>{replyingTo.sender}</Text>
        <Text style={styles.replyPreviewText} numberOfLines={1}>
          {stripMd(replyingTo.text)}
        </Text>
      </View>
      <TouchableOpacity onPress={onCancel} style={styles.replyCancel} accessibilityRole="button" accessibilityLabel="Cancel reply">
        <CustomIcon name="x" size={18} color={theme.muted} />
      </TouchableOpacity>
    </FadeIn>
  );
}

/**
 * The input bar. `bottomInset`: its padding below (the safe area; the chat screen's
 * KeyboardAvoider lets it slide behind the keyboard, so the bar never jumps on its own). `canWrite` false: a note that you're no longer in the group. `blocked` (an object
 * { name, onUnblock }): "You blocked …", tap to unblock. `recording.active`: the voice-note bar
 * (delete, timer, send) instead of the text input. `onOpenStickers`: the smiley that opens the
 * sticker tray.
 */
export function Composer({
  styles,
  theme,
  prefs,
  bottomInset,
  canWrite,
  blocked,
  inputText,
  onChangeText,
  onSubmitFromKeyboard,
  onFocus,
  onSend,
  onOpenAttachments,
  onOpenCamera,
  onOpenStickers,
  recording,
}) {
  if (blocked) {
    return (
      <TouchableOpacity
        style={[styles.leftGroupBar, { paddingBottom: bottomInset + SPACE.md }]}
        onPress={blocked.onUnblock}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`You blocked ${blocked.name}. Tap to unblock.`}
      >
        <Text style={styles.leftGroupText}>
          You blocked {blocked.name}. <Text style={styles.unblockLink}>Tap to unblock.</Text>
        </Text>
      </TouchableOpacity>
    );
  }
  if (!canWrite) {
    return (
      <View style={[styles.leftGroupBar, { paddingBottom: bottomInset + SPACE.md }]}>
        <Text style={styles.leftGroupText}>
          You can’t send messages to this group because you’re no longer a member.
        </Text>
      </View>
    );
  }
  if (recording.active) {
    return (
      // Same as the message bar: keep clear of Android's 3-button bar / the iPhone home indicator
      <View style={[styles.recordingBar, { marginBottom: bottomInset }]}>
        <TouchableOpacity
          style={styles.recordingCancel}
          onPress={recording.onCancel}
          accessibilityRole="button"
          accessibilityLabel="Delete voice message"
        >
          <CustomIcon name="trash-2" size={22} color={theme.danger} />
        </TouchableOpacity>
        <View style={styles.recordingCenter}>
          <Animated.View style={[styles.recordingDot, { transform: [{ scale: recording.pulse }] }]} />
          <Text style={styles.recordingTimer}>{fmtDuration(recording.seconds)}</Text>
          <Text style={styles.recordingHint} numberOfLines={1}>
            {/* the last minute: say when it sends by itself (useVoiceNotes MAX_VOICE_NOTE_SECONDS) */}
            {recording.seconds >= MAX_VOICE_NOTE_SECONDS - 60
              ? `Sends at ${fmtDuration(MAX_VOICE_NOTE_SECONDS)}`
              : 'Recording voice note…'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.recordingSend}
          onPress={recording.onSend}
          hitSlop={SPACE.xs}
          accessibilityRole="button"
          accessibilityLabel="Send voice message"
        >
          <CustomIcon name="send" size={20} color={theme.brandText} />
        </TouchableOpacity>
      </View>
    );
  }
  return (
    <View style={[styles.inputBar, { paddingBottom: bottomInset }]}>
      <View style={styles.inputWrapper}>
        <TouchableOpacity
          style={styles.inputIcon}
          onPress={onOpenAttachments}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Attach"
        >
          <CustomIcon name="paperclip" size={20} color={theme.muted} />
        </TouchableOpacity>
        <TextInput
          style={styles.textInput}
          placeholder="Message"
          placeholderTextColor={theme.placeholder}
          accessibilityLabel="Message"
          multiline
          submitBehavior={prefs.enterToSend ? 'submit' : undefined}
          returnKeyType={prefs.enterToSend ? 'send' : undefined}
          onSubmitEditing={prefs.enterToSend ? onSubmitFromKeyboard : undefined}
          value={inputText}
          onChangeText={onChangeText}
          onFocus={onFocus}
        />
        {!!onOpenStickers && (
          <TouchableOpacity
            style={styles.inputIcon}
            onPress={onOpenStickers}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Stickers"
          >
            <CustomIcon name="smile" size={20} color={theme.muted} />
          </TouchableOpacity>
        )}
        {!inputText && (
          <TouchableOpacity
            style={styles.inputIcon}
            onPress={onOpenCamera}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Camera"
          >
            <CustomIcon name="camera" size={20} color={theme.muted} />
          </TouchableOpacity>
        )}
      </View>

      <SendMicButton canSend={!!inputText.trim()} onSend={onSend} onRecord={recording.onStart} />
    </View>
  );
}
