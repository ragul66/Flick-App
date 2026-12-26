import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import CustomIcon from '../../components/CustomIcon';
import { PressScale } from '../../components/motion';
import { screenShare } from '../../services/screenShare';
import { DARK, FW, RADIUS, SHADOW, SIZE, SPACE, TYPE } from '../../theme/theme';

/**
 * "Share with Maya", before your phone asks for its own confirmation:
 *   <ShareSheet visible name="Maya" facesToo onClose onStart={({ wholeScreen, sound }) => …} />
 * Dark like the video call it opens over. `facesToo` false: the other side runs an older Flick.
 */
export default function ShareSheet({ visible, name, facesToo, onClose, onStart }) {
  const insets = useSafeAreaInsets();
  const oneApp = screenShare.oneAppSupported;
  const [wholeScreen, setWholeScreen] = useState(!oneApp);
  const [sound, setSound] = useState(screenShare.soundSupported);

  useEffect(() => {
    if (!visible) return;
    setWholeScreen(!oneApp);
    setSound(screenShare.soundSupported);
  }, [visible, oneApp]);

  return (
    <Modal visible={!!visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <ScrollView
            bounces={false}
            contentContainerStyle={[
              styles.content,
              {
                paddingBottom: insets.bottom + SPACE.xl,
                paddingLeft: insets.left + SPACE.xl,
                paddingRight: insets.right + SPACE.xl,
              },
            ]}
          >
            <Text style={styles.title} accessibilityRole="header">
              Share with {name}
            </Text>

            <View style={styles.choices} accessibilityRole="radiogroup">
              {oneApp && (
                <Choice
                  icon="smartphone"
                  title="One app"
                  tag="Safest"
                  text={`${name} sees only the movie app. Your messages stay hidden.`}
                  chosen={!wholeScreen}
                  onPress={() => setWholeScreen(false)}
                />
              )}
              <Choice
                icon="monitor"
                title="Whole screen"
                text={`${name} sees everything on your screen, also messages that pop up.`}
                chosen={wholeScreen}
                onPress={() => setWholeScreen(true)}
              />
            </View>

            {screenShare.soundSupported ? (
              <Pressable
                style={styles.sound}
                onPress={() => setSound((v) => !v)}
                accessibilityRole="switch"
                accessibilityState={{ checked: sound }}
                accessibilityLabel="Movie sound"
              >
                <CustomIcon name="headphones" size={SIZE.icon} color={DARK.textSecondary} />
                <View style={styles.soundText}>
                  <Text style={styles.choiceTitle}>Movie sound</Text>
                  <Text style={styles.choiceText}>{name} hears the movie too. Wear headphones, so it doesn’t echo.</Text>
                </View>
                <Switch
                  value={sound}
                  onValueChange={setSound}
                  trackColor={{ false: DARK.track, true: DARK.brand }}
                  thumbColor={DARK.text}
                  importantForAccessibility="no-hide-descendants"
                />
              </Pressable>
            ) : (
              <Text style={styles.note}>Your phone’s Android version can’t share the movie’s sound, only the picture.</Text>
            )}

            <Text style={styles.note}>
              Netflix and other paid movie apps don’t allow sharing: {name} would see a black picture.
            </Text>
            {!facesToo && (
              <Text style={styles.note}>
                {name}’s Flick is an older version. The movie may look cut off there, and your face won’t show next to it.
              </Text>
            )}

            <PressScale style={styles.start} onPress={() => onStart({ wholeScreen, sound })} accessibilityRole="button">
              <Text style={styles.startText}>Start sharing</Text>
            </PressScale>
            <Text style={styles.foot}>Your phone asks you to confirm next, every time.</Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Choice({ icon, title, tag, text, chosen, onPress }) {
  return (
    <Pressable
      style={[styles.choice, chosen && styles.choiceOn]}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: chosen }}
      accessibilityLabel={`${title}${tag ? `, ${tag}` : ''}. ${text}`}
    >
      <CustomIcon name={icon} size={SIZE.iconLg} color={chosen ? DARK.brandStrong : DARK.textSecondary} />
      <View style={styles.choiceBody}>
        <View style={styles.choiceHead}>
          <Text style={styles.choiceTitle}>{title}</Text>
          {!!tag && <Text style={styles.tag}>{tag}</Text>}
        </View>
        <Text style={styles.choiceText}>{text}</Text>
      </View>
      <View style={[styles.radio, chosen && styles.radioOn]}>
        {chosen && <CustomIcon name="check" size={SIZE.iconSm} color={DARK.brandText} />}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: DARK.overlay },
  sheet: {
    maxHeight: '92%',
    backgroundColor: DARK.surface,
    borderTopLeftRadius: RADIUS.xxl,
    borderTopRightRadius: RADIUS.xxl,
    ...SHADOW.lg(DARK),
  },
  content: { paddingTop: SPACE.xl },
  title: { ...TYPE.title, color: DARK.text, marginBottom: SPACE.lg },
  choices: { gap: SPACE.md },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: SIZE.hit,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 2,
    borderColor: DARK.surfaceAlt,
    backgroundColor: DARK.surfaceAlt,
  },
  choiceOn: { borderColor: DARK.brand },
  choiceBody: { flex: 1 },
  choiceHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: SPACE.sm },
  choiceTitle: { ...TYPE.callout, color: DARK.text },
  choiceText: { ...TYPE.subhead, color: DARK.textSecondary, marginTop: SPACE.xxs },
  tag: {
    ...TYPE.caption,
    ...FW.bold,
    color: DARK.brandStrong,
    backgroundColor: DARK.brandPill,
    paddingHorizontal: SPACE.sm,
    paddingVertical: SPACE.xxs,
    borderRadius: RADIUS.sm,
    overflow: 'hidden',
  },
  radio: {
    width: SIZE.badge,
    height: SIZE.badge,
    borderRadius: RADIUS.pill,
    borderWidth: 2,
    borderColor: DARK.track,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { backgroundColor: DARK.brand, borderColor: DARK.brand },
  sound: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: SIZE.hit,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.lg,
  },
  soundText: { flex: 1 },
  note: { ...TYPE.footnote, color: DARK.muted, marginBottom: SPACE.md },
  start: {
    minHeight: SIZE.button,
    marginTop: SPACE.xs,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
    borderRadius: RADIUS.lg,
    backgroundColor: DARK.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startText: { ...TYPE.callout, color: DARK.brandText },
  foot: { ...TYPE.footnote, color: DARK.muted, textAlign: 'center', marginTop: SPACE.md },
});
