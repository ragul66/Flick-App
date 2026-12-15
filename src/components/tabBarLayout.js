import { SPACE } from '../theme/theme';

/**
 * Geometry of the bottom tab bar (TabBar.js): full width, fixed to the bottom of the screen. Shared so
 * that screens can keep FABs, toasts and list content clear of it on every device.
 */

export const TAB_BAR_HEIGHT = 64;

// Space under the tabs for the home indicator / Android's button bar
export const tabBarInset = (insets) => Math.max(insets?.bottom || 0, SPACE.xs);

// Space between the bottom of the screen and the top edge of the tab bar.
// Anything floating above the bar should sit at least this high.
export const tabBarClearance = (insets) => tabBarInset(insets) + TAB_BAR_HEIGHT;

// Gap between a floating action button and the top of the tab bar
export const FAB_GAP = 14;
