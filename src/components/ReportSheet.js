import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import CustomIcon from './CustomIcon';
import { useTheme, useThemedStyles } from '../theme/ThemeProvider';
import { REPORT_REASONS, report } from '../services/blocking';
import { FONTS } from '../theme/fonts';

/**
 * "Report" for a person or a group, in the app's dialog style:
 *   <ReportSheet visible person={{ id, phone_number, name, avatar_url }} onClose onDone />
 *   <ReportSheet visible group={{ id, name }} onClose onDone onExitGroup />
 *
 * Pick a reason, optionally say more, and (ticked by default) also block the person / exit the
 * group. The server keeps the chat's last 10 messages for review; the person isn't told.
 * onDone({ blocked, exited }) runs after the report went through.
 */
export default function ReportSheet({
  visible,
  person,
  group,
  onClose,
  onDone,
  onExitGroup,
}) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [reason, setReason] = useState(null);
  const [details, setDetails] = useState('');
  const [alsoLeave, setAlsoLeave] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!visible) return;
    setReason(null);
    setDetails('');
    setAlsoLeave(true);
    setSending(false);
    setError(null);
  }, [visible]);

  const name =
    (group ? group.name : person?.name) ||
    (group ? 'this group' : 'this contact');
  const leaveLabel = group ? 'Also exit the group' : `Also block ${name}`;
  const canLeave = !group || !!onExitGroup; // someone who already left a group can still report it

  const submit = async () => {
    if (!reason || sending) return;
    setSending(true);
    setError(null);
    const res = await report({
      userId: group
        ? null
        : person?.id || person?.user_id || person?.phone_number,
      groupId: group ? group.id : null,
      reason,
      details: details.trim(),
      block: !group && alsoLeave,
      person,
    });
    if (!res.ok) {
      setSending(false);
      setError(
        res.error ||
          'Couldn’t send the report. Check your connection and try again.',
      );
      return;
    }
    let exited = false;
    if (group && canLeave && alsoLeave && onExitGroup)
      exited = !!(await onExitGroup());
    setSending(false);
    onClose?.();
    onDone?.({ blocked: !group && alsoLeave, exited });
  };

  return (
    <Modal
      visible={!!visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close"
        />
        <View style={styles.card} accessibilityViewIsModal>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.title}>Report {name}</Text>
            <Text style={styles.message}>
              {group
                ? 'The last 10 messages in this group are sent to Flick for review. No one in the group is told.'
                : `The last 10 messages ${name} sent you are sent to Flick for review. ${name} isn’t told.`}
            </Text>

            <View style={styles.options} accessibilityRole="radiogroup">
              {REPORT_REASONS.map(r => {
                const on = r.key === reason;
                return (
                  <TouchableOpacity
                    key={r.key}
                    style={[styles.option, on && styles.optionOn]}
                    activeOpacity={0.7}
                    onPress={() => setReason(r.key)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                  >
                    <View style={[styles.radio, on && styles.radioOn]}>
                      {on && (
                        <CustomIcon
                          name="check"
                          size={13}
                          color={theme.brandText}
                        />
                      )}
                    </View>
                    <Text
                      style={[styles.optionLabel, on && styles.optionLabelOn]}
                    >
                      {r.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TextInput
              style={styles.input}
              value={details}
              onChangeText={setDetails}
              placeholder="Tell us more (optional)"
              placeholderTextColor={theme.placeholder}
              multiline
              maxLength={1000}
              accessibilityLabel="More details"
            />

            {canLeave && (
              <TouchableOpacity
                style={styles.check}
                activeOpacity={0.7}
                onPress={() => setAlsoLeave(v => !v)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: alsoLeave }}
              >
                <View style={[styles.box, alsoLeave && styles.boxOn]}>
                  {alsoLeave && (
                    <CustomIcon
                      name="check"
                      size={13}
                      color={theme.brandText}
                    />
                  )}
                </View>
                <Text style={styles.checkLabel}>{leaveLabel}</Text>
              </TouchableOpacity>
            )}

            {!!error && <Text style={styles.error}>{error}</Text>}
          </ScrollView>

          <View style={styles.buttons}>
            <TouchableOpacity
              style={styles.button}
              onPress={onClose}
              accessibilityRole="button"
            >
              <Text style={[styles.buttonText, styles.buttonTextCancel]}>
                Cancel
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.button, !reason && styles.buttonOff]}
              onPress={submit}
              disabled={!reason || sending}
              accessibilityRole="button"
              accessibilityState={{ disabled: !reason || sending }}
            >
              {sending ? (
                <ActivityIndicator color={theme.danger} />
              ) : (
                <Text style={[styles.buttonText, styles.buttonTextDanger]}>
                  Report
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = t =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: t.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
    },
    card: {
      width: '100%',
      maxWidth: 380,
      maxHeight: '88%',
      backgroundColor: t.elevated,
      borderRadius: 24,
      paddingTop: 22,
      paddingHorizontal: 20,
      paddingBottom: 12,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: t.dark ? 0.5 : 0.18,
      shadowRadius: 24,
      elevation: 12,
    },
    title: {
      fontSize: t.fs(18),
      fontFamily: FONTS.heavy,
      color: t.text,
      marginBottom: 6,
    },
    message: {
      fontSize: t.fs(14), fontFamily: FONTS.regular,
      lineHeight: t.fs(20),
      color: t.muted,
      marginBottom: 8,
    },

    options: { marginTop: 6 },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 11,
      paddingHorizontal: 12,
      borderRadius: 14,
      marginBottom: 6,
      backgroundColor: t.surfaceAlt,
      borderWidth: 1.5,
      borderColor: 'transparent',
    },
    optionOn: { borderColor: t.danger, backgroundColor: t.dangerSoft },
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
    radioOn: { backgroundColor: t.danger, borderColor: t.danger },
    optionLabel: {
      flex: 1,
      fontSize: t.fs(15),
      fontFamily: FONTS.semibold,
      color: t.text,
    },
    optionLabelOn: { fontFamily: FONTS.heavy },

    input: {
      minHeight: 64,
      maxHeight: 120,
      marginTop: 6,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 14,
      backgroundColor: t.surfaceAlt,
      color: t.text,
      fontSize: t.fs(14.5), fontFamily: FONTS.regular,
      textAlignVertical: 'top',
    },
    check: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
    box: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: t.track,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },
    boxOn: { backgroundColor: t.danger, borderColor: t.danger },
    checkLabel: {
      flex: 1,
      fontSize: t.fs(15),
      fontFamily: FONTS.semibold,
      color: t.text,
    },
    error: { fontSize: t.fs(13.5), fontFamily: FONTS.regular, color: t.danger, marginBottom: 4 },

    buttons: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 },
    button: {
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 12,
      marginLeft: 4,
      minWidth: 72,
      alignItems: 'center',
    },
    buttonOff: { opacity: 0.4 },
    buttonText: { fontSize: t.fs(15), fontFamily: FONTS.heavy, color: t.brandStrong },
    buttonTextCancel: { color: t.muted, fontFamily: FONTS.bold },
    buttonTextDanger: { color: t.danger },
  });
