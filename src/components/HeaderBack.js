/**
 * Back arrow for screens that open on top of the tabs (Settings, Status updates, Meetings).
 * Shows nothing when there is nowhere to go back to.
 */

import React from 'react';
import { TouchableOpacity } from 'react-native';
import CustomIcon from './CustomIcon';
import { useTheme } from '../theme/ThemeProvider';

export default function HeaderBack({ navigation, color, style }) {
  const theme = useTheme();
  if (!navigation?.canGoBack?.()) return null;
  return (
    <TouchableOpacity
      onPress={() => navigation.goBack()}
      style={[{ width: 40, height: 44, justifyContent: 'center', marginLeft: -6, marginRight: 4 }, style]}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Back"
    >
      <CustomIcon name="arrow-left" size={23} color={color || theme.headerText} />
    </TouchableOpacity>
  );
}
