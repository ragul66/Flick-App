/**
 * Flick for lovers type: Nunito (rounded, friendly) for the app and Caveat (handwriting) for love
 * notes, captions and nicknames. The files are in assets/fonts and linked natively (Android:
 * android/app/src/main/assets/fonts, iOS: Info.plist UIAppFonts + the Xcode project), so each
 * weight is its own family name and works the same on both platforms. Use these instead of
 * fontWeight: Android would fake a bold on top of an already bold file.
 *
 *   <Text style={{ fontFamily: FONTS.heavy }}>412 days</Text>
 */

export const FONTS = {
  regular: 'Nunito-Regular',
  semibold: 'Nunito-SemiBold',
  bold: 'Nunito-Bold',
  heavy: 'Nunito-ExtraBold',
  hand: 'Caveat-Bold',
};

export default FONTS;
