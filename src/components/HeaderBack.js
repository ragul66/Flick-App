/**
 * Back arrow for screens that open on top of the tabs (Settings, Status updates, Meetings).
 * Shows nothing when there is nowhere to go back to, or when the screen is itself a tab.
 */

import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import CustomIcon from './CustomIcon';
import { useTheme } from '../theme/ThemeProvider';
import { SIZE, SPACE } from '../theme/theme';

export default function HeaderBack({ navigation, color, style }) {
  const theme = useTheme();
  if (!navigation?.canGoBack?.() || navigation.getState?.()?.type === 'tab') return null;
  return (
    <TouchableOpacity
      onPress={() => navigation.goBack()}
      style={[styles.button, style]}
      accessibilityRole="button"
      accessibilityLabel="Back"
    >
      <CustomIcon name="arrow-left" size={SIZE.iconLg} color={color || theme.headerText} />
    </TouchableOpacity>
  );
}

// 44pt square; the arrow lines up with the screen's 16pt edge
const styles = StyleSheet.create({
  button: { width: SIZE.hit, height: SIZE.hit, justifyContent: 'center', marginLeft: -SPACE.sm, marginRight: SPACE.xs },
});
