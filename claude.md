## Design rules for Flick
- Personality: [3 words, e.g. playful, fast, warm]
- Inspiration: [1–2 apps you like]
- Use only values from src/theme/theme.ts — no hard-coded colors or spacing
- Wrap screens in SafeAreaView from react-native-safe-area-context
- Input bar must move with the keyboard on Android and iOS
- Message list: FlashList in chat mode (starts at the bottom, keeps position when older messages load), stable keys, memoized rows; bubbles max 78% width (SIZE.bubbleMaxWidth), group messages from the same sender (5-minute runs, time shown once per run)
- Every screen needs: empty, loading, error, sending/failed, long-message states
- Tap targets ≥ 44pt; support dark mode and large system fonts
- Animations: Reanimated, short and subtle (MOTION: 160 / 220 / 320 ms). Reanimated isn't installed yet: until it is, use the helpers in src/components/motion.js
- Reuse before writing new UI: Avatar, EmptyState, KeyboardAvoider, HeaderBack (src/components); MessageBubble, Composer (src/screens/chat)
- Type: TYPE (fixed) or t.type (follows the in-app text size); section labels use SECTION_LABEL

## Design check loop
After any UI change: wait for Fast Refresh, take a screenshot with the mobile MCP,
compare it against these rules, fix the problems. Max 3 rounds, then show me the final screenshot.