import { Platform } from 'react-native';

/**
 * Geometry of the floating pill tab bar (rendered in App.tsx), shared so that
 * screens can keep FABs, toasts and list content clear of it on every device.
 */

export const TAB_BAR_HEIGHT = 64;

// Space between the bottom of the screen and the bottom edge of the tab bar
export const tabBarBottom = (insets) =>
  Math.max(insets?.bottom || 0, 12) + (Platform.OS === 'ios' ? 14 : 10);

// Space between the bottom of the screen and the top edge of the tab bar.
// Anything floating above the bar should sit at least this high.
export const tabBarClearance = (insets) => tabBarBottom(insets) + TAB_BAR_HEIGHT;

// Gap between a floating action button and the top of the tab bar
export const FAB_GAP = 14;
