# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Add any project specific keep options here:

# WebRTC (@stream-io/react-native-webrtc) is called from native code: keep its classes in release builds
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**
# Looked up by name for the shared screen's sound (ScreenShareModule.kt)
-keep class com.oney.WebRTCModule.GetUserMediaImpl { *; }
-keep class com.oney.WebRTCModule.GetUserMediaImpl$TrackPrivate { *; }
