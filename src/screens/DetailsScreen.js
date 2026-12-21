import React, { useState, useEffect, useRef } from 'react';
import {
    StyleSheet,
    Text,
    View,
    TextInput,
    TouchableOpacity,
    Pressable,
    Image,
    StatusBar,
    Keyboard,
    ScrollView,
    ActivityIndicator,
    Modal,
    Animated,
    Easing,
    BackHandler,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { launchImageLibrary, launchCamera } from 'react-native-image-picker';
import { askForCamera } from '../services/permissions';
import CustomIcon from '../components/CustomIcon';
import KeyboardAvoider from '../components/KeyboardAvoider';
import {
    updateProfileApi,
    setAuthSession,
    getAuthSession,
    markProfileSetupComplete,
    uploadImageApi,
} from '../services/api';
import { useTheme, useThemedStyles, BRAND, onColor } from '../theme/ThemeProvider';
import { appAlert } from '../services/dialog';
import { FONTS } from '../theme/fonts';
import { ProfilePhotoViewer } from './chat/MediaViewers';

/* ----------------------------- Config ----------------------------- */

const NAME_MAX = 30;
const QUOTE_MAX = 60;
const PHOTO_SIZE = 640; // sharp when someone opens the photo full screen
const DEFAULT_QUOTE = 'Hey there! I am using Flick.';

const AVATAR_COLORS = [
    BRAND, // Flick rose
    '#10B981', // Emerald
    '#3B82F6', // Blue
    '#8B5CF6', // Purple
    '#EC4899', // Pink
    '#F97316', // Orange
    '#14B8A6', // Teal
    '#27272A', // Slate
];
const DEFAULT_AVATAR_COLOR = AVATAR_COLORS[0];
// Profile pictures are a photo or your initials on your colour: that's all the server stores and
// other people see, so the editor offers nothing else (an emoji avatar was never saved or shown).
const ICON_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

/* ----------------------------- Helpers ----------------------------- */

const getInitials = (name) => {
    const trimmed = (name || '').trim();
    if (!trimmed) return 'PK';
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return trimmed.slice(0, 2).toUpperCase();
};


const toDataUri = (asset) =>
    asset.base64 ? `data:${asset.type || 'image/jpeg'};base64,${asset.base64}` : asset.uri;

/* ------------------------- Small UI components ------------------------- */

// Circle avatar: photo, or initials on the colour.
function Avatar({ size, color, url, name }) {
    return (
        <View
            style={{
                width: size,
                height: size,
                borderRadius: size / 2,
                backgroundColor: color,
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
            }}
        >
            {url ? (
                <Image source={{ uri: url }} style={{ width: size, height: size }} />
            ) : (
                <Text style={{ fontSize: size * 0.36, fontFamily: FONTS.heavy, color: onColor(color) }}>
                    {getInitials(name)}
                </Text>
            )}
        </View>
    );
}

function PrimaryButton({ title, iconName, onPress, loading }) {
    const styles = useThemedStyles(makeStyles);
    const theme = useTheme();
    const scale = useRef(new Animated.Value(1)).current;
    const animateTo = (v) =>
        Animated.spring(scale, { toValue: v, friction: 7, tension: 200, useNativeDriver: true }).start();

    return (
        <Animated.View style={{ transform: [{ scale }] }}>
            <Pressable
                onPress={onPress}
                onPressIn={() => animateTo(0.97)}
                onPressOut={() => animateTo(1)}
                disabled={loading}
                style={[styles.primaryButton, loading && { opacity: 0.7 }]}
            >
                {loading ? (
                    <ActivityIndicator color={theme.brandText} />
                ) : (
                    <View style={styles.buttonInner}>
                        <Text style={styles.primaryButtonText}>{title}</Text>
                        <CustomIcon name={iconName} size={18} color={theme.brandText} style={{ marginLeft: 8 }} />
                    </View>
                )}
            </Pressable>
        </Animated.View>
    );
}

/* ----------------------------- Screen ----------------------------- */

export default function DetailsScreen({ navigation, route }) {
    const insets = useSafeAreaInsets();
    const styles = useThemedStyles(makeStyles);
    const theme = useTheme();

    const initialUser = route.params?.user || getAuthSession()?.user || {};
    const isFromSettings = Boolean(route.params?.fromSettings);

    const phoneTail = initialUser.phone_number?.slice(-4) || '9999';
    const defaultName = `User ${phoneTail}`;

    // Snapshot of the starting values, used to detect unsaved changes.
    const snap = useRef({
        username:
            initialUser.username && !initialUser.username.startsWith('User ')
                ? initialUser.username
                : isFromSettings
                    ? initialUser.username || ''
                    : '',
        quote: initialUser.quote || DEFAULT_QUOTE,
        color: initialUser.avatar_color || DEFAULT_AVATAR_COLOR,
        url: initialUser.avatar_url || null,
    }).current;

    const [username, setUsername] = useState(snap.username);
    const [quote, setQuote] = useState(snap.quote);
    const [avatarColor, setAvatarColor] = useState(snap.color);
    const [avatarUrl, setAvatarUrl] = useState(snap.url);
    const [sheetOpen, setSheetOpen] = useState(false);
    const [photoOpen, setPhotoOpen] = useState(false); // the photo, full screen
    const pickedPhoto = useRef(null); // a photo chosen here: { base64, uri, ext }, plus its `url` once uploaded
    const [loading, setLoading] = useState(false);
    const [focused, setFocused] = useState(null); // 'name' | 'quote' | null

    const quoteRef = useRef(null);

    const dirty =
        username !== snap.username ||
        quote !== snap.quote ||
        avatarColor !== snap.color ||
        avatarUrl !== snap.url;

    // Animations
    const heroAnim = useRef(new Animated.Value(0)).current;
    const avatarAnim = useRef(new Animated.Value(0)).current;
    const cardAnim = useRef(new Animated.Value(0)).current;
    const pop = useRef(new Animated.Value(1)).current;
    const firstRender = useRef(true);

    useEffect(() => {
        Animated.parallel([
            Animated.timing(heroAnim, {
                toValue: 1,
                duration: 450,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
            }),
            Animated.timing(cardAnim, {
                toValue: 1,
                duration: 550,
                delay: 100,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
            }),
            Animated.spring(avatarAnim, {
                toValue: 1,
                friction: 5,
                tension: 70,
                delay: 300,
                useNativeDriver: true,
            }),
        ]).start();
    }, [heroAnim, cardAnim, avatarAnim]);

    // Small bounce whenever the avatar changes.
    useEffect(() => {
        if (firstRender.current) {
            firstRender.current = false;
            return;
        }
        Animated.sequence([
            Animated.timing(pop, { toValue: 1.1, duration: 110, useNativeDriver: true }),
            Animated.spring(pop, { toValue: 1, friction: 4, useNativeDriver: true }),
        ]).start();
    }, [avatarColor, avatarUrl, pop]);

    /* ---- Back / discard handling ---- */

    const confirmDiscard = () => {
        appAlert('Discard changes?', 'Your edits to this profile have not been saved.', [
            { text: 'Keep editing', style: 'cancel' },
            { text: 'Discard', style: 'destructive', onPress: () => navigation.goBack() },
        ]);
    };

    const handleBack = () => {
        if (isFromSettings && dirty && !loading) {
            confirmDiscard();
        } else {
            navigation.goBack();
        }
    };

    useEffect(() => {
        if (!isFromSettings) return undefined;
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (dirty && !loading) {
                confirmDiscard();
                return true;
            }
            return false;
        });
        return () => sub.remove();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isFromSettings, dirty, loading]);

    /* ---- Photo actions ---- */

    const handlePickResult = (result, failMessage) => {
        if (result.didCancel) return;
        if (result.errorCode) {
            const message =
                result.errorCode === 'permission'
                    ? 'Flick needs permission to use your photos or camera. You can turn it on in your phone settings.'
                    : result.errorMessage || failMessage;
            appAlert('Could not add photo', message);
            return;
        }
        const asset = result.assets?.[0];
        if (!asset) return;
        const ext = { 'image/png': 'png', 'image/webp': 'webp' }[asset.type] || 'jpg';
        pickedPhoto.current = { base64: asset.base64, uri: asset.uri, ext };
        setAvatarUrl(toDataUri(asset));
    };

    const photoOptions = {
        mediaType: 'photo',
        quality: 0.8,
        maxWidth: PHOTO_SIZE,
        maxHeight: PHOTO_SIZE,
        includeBase64: true,
    };

    const handlePickFromGallery = async () => {
        setSheetOpen(false);
        try {
            handlePickResult(await launchImageLibrary(photoOptions), 'Failed to pick image');
        } catch (e) {
            console.warn('Gallery pick error:', e);
        }
    };

    const handleTakePhoto = async () => {
        setSheetOpen(false);
        try {
            if (!(await askForCamera())) return;
            handlePickResult(await launchCamera(photoOptions), 'Failed to capture photo');
        } catch (e) {
            console.warn('Camera photo error:', e);
        }
    };

    const handleRemovePhoto = () => {
        setAvatarUrl(null);
        setSheetOpen(false);
    };

    // A photo chosen here is uploaded and the profile keeps its address (like Flick Web), so the photo
    // itself doesn't travel inside every chat list. If the upload fails, it's saved inside the profile.
    const photoToSave = async () => {
        const picked = pickedPhoto.current;
        if (!avatarUrl || !picked) return avatarUrl;
        if (!picked.url) {
            const uploaded = await uploadImageApi(picked.base64, picked.ext, { fileUri: picked.uri });
            picked.url = uploaded?.media_url;
        }
        return picked.url || avatarUrl;
    };

    /* ---- Save ---- */

    const navigateOnDone = () => {
        if (isFromSettings && navigation.canGoBack()) {
            navigation.goBack();
        } else {
            navigation.replace('MainTabs');
        }
    };

    // Keeps the edits on this device when the server can't be reached, and finishes onboarding
    const continueWithLocalProfile = async (localUser) => {
        await setAuthSession(getAuthSession()?.token, { ...initialUser, ...localUser });
        if (!isFromSettings) await markProfileSetupComplete();
        navigateOnDone();
    };

    const handleSaveProfile = async (skip = false) => {
        if (loading) return;
        Keyboard.dismiss();

        const finalUsername = skip
            ? username.trim() || initialUser.username || defaultName
            : username.trim() || defaultName;
        const finalQuote = quote.trim() || DEFAULT_QUOTE;
        const localUser = {
            username: finalUsername,
            avatar_color: avatarColor,
            avatar_url: avatarUrl,
            quote: finalQuote,
        };

        setLoading(true);
        try {
            localUser.avatar_url = await photoToSave();
            const updatedProfile = await updateProfileApi({
                username: finalUsername,
                avatar_color: avatarColor,
                quote: finalQuote,
                // Photo removed: '' deletes it. The server reads null as "not changed" and would keep it.
                avatar_url: localUser.avatar_url || (initialUser.avatar_url ? '' : null),
            });

            await setAuthSession(getAuthSession()?.token, {
                ...initialUser,
                ...updatedProfile,
                ...localUser,
            });
            if (!isFromSettings) await markProfileSetupComplete();
            navigateOnDone();
        } catch (err) {
            console.warn('Profile save failed:', err?.message || err);
            // The session may have just expired, in which case App is already showing Login
            if (!getAuthSession()?.token) return;
            const buttons = [
                { text: 'Try again', onPress: () => handleSaveProfile(skip) },
            ];
            buttons.unshift(
                isFromSettings
                    ? { text: 'Cancel', style: 'cancel' }
                    : { text: 'Continue anyway', onPress: () => continueWithLocalProfile(localUser) }
            );
            appAlert(
                'Couldn’t save your profile',
                isFromSettings
                    ? 'Check your connection and try again.'
                    : 'Check your connection and try again, or continue and update it later in Settings.',
                buttons
            );
        } finally {
            setLoading(false);
        }
    };

    /* ---- Derived styles ---- */

    const heroStyle = {
        opacity: heroAnim,
        transform: [{ translateY: heroAnim.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] }) }],
    };
    const cardStyle = {
        opacity: cardAnim,
        transform: [{ translateY: cardAnim.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }],
    };
    const avatarStyle = {
        opacity: avatarAnim,
        transform: [
            { scale: Animated.multiply(avatarAnim.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }), pop) },
        ],
    };

    const previewName = username.trim() || defaultName;
    const canGoBack = Boolean(navigation?.canGoBack && navigation.canGoBack());

    /* ----------------------------- Render ----------------------------- */

    return (
        <SafeAreaView style={styles.container} edges={['top']}>
            <StatusBar
                barStyle={theme.heroBar}
                backgroundColor={theme.hero}
            />

            {/* Top bar */}
            <View style={styles.topBar}>
                {canGoBack ? (
                    <TouchableOpacity
                        style={styles.backBtn}
                        onPress={handleBack}
                        activeOpacity={0.7}
                        hitSlop={4}
                        accessibilityRole="button"
                        accessibilityLabel="Back"
                    >
                        <CustomIcon name="arrow-left" size={22} color={theme.heroText} />
                    </TouchableOpacity>
                ) : (
                    <View style={{ width: 40 }} />
                )}

                {isFromSettings ? (
                    <TouchableOpacity
                        style={[styles.pill, styles.pillDark, !dirty && { opacity: 0.5 }]}
                        onPress={() => handleSaveProfile(false)}
                        disabled={!dirty || loading}
                        activeOpacity={0.8}
                    >
                        <Text style={[styles.pillText, styles.pillDarkText]}>Save</Text>
                    </TouchableOpacity>
                ) : (
                    <TouchableOpacity
                        style={styles.pill}
                        onPress={() => handleSaveProfile(true)}
                        disabled={loading}
                        activeOpacity={0.7}
                    >
                        <Text style={styles.pillText}>Skip for now</Text>
                    </TouchableOpacity>
                )}
            </View>

            <KeyboardAvoider style={{ flex: 1 }}>
                <ScrollView
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="on-drag"
                    bounces={false}
                    overScrollMode="never"
                >
                    {/* ---------------- Hero ---------------- */}
                    <View style={styles.hero}>
                        <View style={[styles.circle, styles.circleA]} />
                        <View style={[styles.circle, styles.circleB]} />

                        <Animated.View style={heroStyle}>
                            {!isFromSettings && (
                                <View style={styles.progressRow}>
                                    <View style={[styles.progressDot, styles.progressDotDone]} />
                                    <View style={[styles.progressDot, styles.progressDotActive]} />
                                    <Text style={styles.progressText}>Step 2 of 2</Text>
                                </View>
                            )}
                            <Text style={styles.mainHeading}>
                                {isFromSettings ? 'Edit your profile' : 'Set up your profile'}
                            </Text>
                            <Text style={styles.subHeading}>
                                {isFromSettings
                                    ? 'Update your name, quote or photo.'
                                    : 'Add a photo and a name so your friends know it’s you.'}
                            </Text>
                        </Animated.View>
                    </View>

                    {/* ---------------- Card ---------------- */}
                    <Animated.View
                        style={[styles.card, { paddingBottom: Math.max(insets.bottom, 16) + 12 }, cardStyle]}
                    >
                        {/* Avatar overlapping the top edge of the card */}
                        <View style={styles.avatarAnchor} pointerEvents="box-none">
                            <Animated.View style={avatarStyle}>
                                {/* The photo opens full screen; the camera changes it */}
                                <View style={styles.avatarRing}>
                                    <Pressable
                                        onPress={() => (avatarUrl ? setPhotoOpen(true) : setSheetOpen(true))}
                                        accessibilityRole="imagebutton"
                                        accessibilityLabel={avatarUrl ? 'View your profile photo' : 'Add a profile photo'}
                                    >
                                        <Avatar size={100} color={avatarColor} url={avatarUrl} name={previewName} />
                                    </Pressable>
                                    <Pressable
                                        onPress={() => setSheetOpen(true)}
                                        style={styles.cameraBadge}
                                        hitSlop={ICON_HIT_SLOP}
                                        accessibilityRole="button"
                                        accessibilityLabel="Change profile photo or colour"
                                    >
                                        <CustomIcon name="camera" size={15} color={theme.brandText} />
                                    </Pressable>
                                </View>
                            </Animated.View>
                        </View>

                        <TouchableOpacity onPress={() => setSheetOpen(true)} style={styles.changeAvatarBtn}>
                            <Text style={styles.changeAvatarText}>
                                {avatarUrl ? 'Change photo or colour' : 'Add photo or choose colour'}
                            </Text>
                        </TouchableOpacity>

                        {/* Display name */}
                        <View style={styles.labelRow}>
                            <Text style={styles.inputLabel}>Your name</Text>
                            <Text style={styles.charCount}>
                                {username.length}/{NAME_MAX}
                            </Text>
                        </View>
                        <View style={[styles.inputWrapper, focused === 'name' && styles.inputFocused]}>
                            <CustomIcon name="user" size={18} color={theme.muted} style={styles.inputIcon} />
                            <TextInput
                                style={styles.textInput}
                                placeholder="e.g. Alex Mercer"
                                placeholderTextColor={theme.placeholder}
                                value={username}
                                onChangeText={setUsername}
                                onFocus={() => setFocused('name')}
                                onBlur={() => setFocused(null)}
                                maxLength={NAME_MAX}
                                autoCapitalize="words"
                                returnKeyType="next"
                                onSubmitEditing={() => quoteRef.current?.focus()}
                            />
                            {username.length > 0 && (
                                <TouchableOpacity
                                    onPress={() => setUsername('')}
                                    style={styles.clearBtn}
                                    hitSlop={ICON_HIT_SLOP}
                                    accessibilityRole="button"
                                    accessibilityLabel="Clear name"
                                >
                                    <Text style={styles.clearBtnText}>✕</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                        {!username.trim() && !isFromSettings && (
                            <Text style={styles.helper}>Leave it blank and we’ll call you “{defaultName}”.</Text>
                        )}

                        {/* Quote */}
                        <View style={[styles.labelRow, { marginTop: 20 }]}>
                            <Text style={styles.inputLabel}>Flick quote</Text>
                            <Text style={styles.charCount}>
                                {quote.length}/{QUOTE_MAX}
                            </Text>
                        </View>
                        <View style={[styles.inputWrapper, focused === 'quote' && styles.inputFocused]}>
                            <CustomIcon name="quote" size={18} color={theme.muted} style={styles.inputIcon} />
                            <TextInput
                                ref={quoteRef}
                                style={styles.textInput}
                                placeholder="What’s on your mind?"
                                placeholderTextColor={theme.placeholder}
                                value={quote}
                                onChangeText={setQuote}
                                onFocus={() => setFocused('quote')}
                                onBlur={() => setFocused(null)}
                                maxLength={QUOTE_MAX}
                                returnKeyType="done"
                                onSubmitEditing={Keyboard.dismiss}
                            />
                            {quote.length > 0 && (
                                <TouchableOpacity
                                    onPress={() => setQuote('')}
                                    style={styles.clearBtn}
                                    hitSlop={ICON_HIT_SLOP}
                                    accessibilityRole="button"
                                    accessibilityLabel="Clear quote"
                                >
                                    <Text style={styles.clearBtnText}>✕</Text>
                                </TouchableOpacity>
                            )}
                        </View>

                        {/* Live preview */}
                        <Text style={styles.previewTitle}>How you’ll look in chats</Text>
                        <View style={styles.previewCard}>
                            <Avatar size={50} color={avatarColor} url={avatarUrl} name={previewName} />
                            <View style={styles.previewText}>
                                <View style={styles.previewTopRow}>
                                    <Text
                                        style={[styles.previewName, !username.trim() && styles.previewNameEmpty]}
                                        numberOfLines={1}
                                    >
                                        {previewName}
                                    </Text>
                                    <Text style={styles.previewTime}>Now</Text>
                                </View>
                                <Text style={styles.previewQuote} numberOfLines={1}>
                                    {quote.trim() || DEFAULT_QUOTE}
                                </Text>
                            </View>
                        </View>

                        {/* Action */}
                        <View style={{ marginTop: 24 }}>
                            <PrimaryButton
                                title={isFromSettings ? 'Save changes' : 'Enter Flick'}
                                iconName={isFromSettings ? 'check' : 'arrow-right'}
                                onPress={() => handleSaveProfile(false)}
                                loading={loading}
                            />
                        </View>

                        {!isFromSettings && (
                            <Text style={styles.footerNote}>You can change all of this later in Settings.</Text>
                        )}
                    </Animated.View>
                </ScrollView>
            </KeyboardAvoider>

            <ProfilePhotoViewer
                visible={photoOpen}
                name={previewName}
                url={avatarUrl}
                color={avatarColor}
                onClose={() => setPhotoOpen(false)}
                // One modal at a time: the photo closes before the sheet opens
                onEdit={() => {
                    setPhotoOpen(false);
                    setTimeout(() => setSheetOpen(true), 350);
                }}
            />

            {/* ---------------- Avatar sheet ---------------- */}
            <Modal
                visible={sheetOpen}
                animationType="slide"
                transparent
                onRequestClose={() => setSheetOpen(false)}
            >
                <Pressable style={styles.modalBackdrop} onPress={() => setSheetOpen(false)} />
                <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
                    <View style={styles.sheetHandle} />
                    <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Profile photo and colour</Text>
                            <TouchableOpacity
                                onPress={() => setSheetOpen(false)}
                                style={styles.modalCloseBtn}
                                hitSlop={ICON_HIT_SLOP}
                                accessibilityRole="button"
                                accessibilityLabel="Close"
                            >
                                <CustomIcon name="x" size={20} color={theme.text} />
                            </TouchableOpacity>
                        </View>

                        <View style={styles.modalPreview}>
                            <Animated.View style={{ transform: [{ scale: pop }] }}>
                                <Avatar size={88} color={avatarColor} url={avatarUrl} name={previewName} />
                            </Animated.View>
                        </View>

                        <View style={styles.photoActionsRow}>
                            <TouchableOpacity style={styles.photoAction} onPress={handlePickFromGallery} activeOpacity={0.8}>
                                <View style={[styles.photoActionIcon, { backgroundColor: theme.infoSoft }]}>
                                    <CustomIcon name="image" size={22} color={theme.info} />
                                </View>
                                <Text style={styles.photoActionText}>Gallery</Text>
                            </TouchableOpacity>

                            <TouchableOpacity style={styles.photoAction} onPress={handleTakePhoto} activeOpacity={0.8}>
                                <View style={[styles.photoActionIcon, { backgroundColor: theme.successSoft }]}>
                                    <CustomIcon name="camera" size={22} color={theme.success} />
                                </View>
                                <Text style={styles.photoActionText}>Camera</Text>
                            </TouchableOpacity>

                            {!!avatarUrl && (
                                <TouchableOpacity style={styles.photoAction} onPress={handleRemovePhoto} activeOpacity={0.8}>
                                    <View style={[styles.photoActionIcon, { backgroundColor: theme.dangerSoft }]}>
                                        <CustomIcon name="trash-2" size={22} color={theme.danger} />
                                    </View>
                                    <Text style={[styles.photoActionText, styles.photoActionTextDanger]}>Remove</Text>
                                </TouchableOpacity>
                            )}
                        </View>

                        {/* Without a photo, your initials show on this colour */}
                        <Text style={styles.sheetLabel}>Colour</Text>
                        <View style={styles.colorRow}>
                            {AVATAR_COLORS.map((col) => (
                                <TouchableOpacity
                                    key={col}
                                    style={[
                                        styles.colorCircle,
                                        { backgroundColor: col },
                                        avatarColor === col && styles.colorCircleSelected,
                                    ]}
                                    onPress={() => setAvatarColor(col)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Avatar colour ${AVATAR_COLORS.indexOf(col) + 1} of ${AVATAR_COLORS.length}`}
                                    accessibilityState={{ selected: avatarColor === col }}
                                >
                                    {avatarColor === col && <CustomIcon name="check" size={16} color={onColor(col)} />}
                                </TouchableOpacity>
                            ))}
                        </View>

                        <TouchableOpacity style={styles.modalDoneBtn} onPress={() => setSheetOpen(false)} activeOpacity={0.85}>
                            <Text style={styles.modalDoneText}>Done</Text>
                        </TouchableOpacity>
                    </ScrollView>
                </View>
            </Modal>
        </SafeAreaView>
    );
}

/* ----------------------------- Styles ----------------------------- */

const makeStyles = (t) => {
    const { hero, heroText: onHero, heroMuted: onHeroMuted } = t;

    return StyleSheet.create({
        container: { flex: 1, backgroundColor: hero },
        scrollContent: { flexGrow: 1 },

        /* Top bar */
        topBar: {
            height: 54,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            backgroundColor: hero,
        },
        backBtn: {
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.heroField,
        },
        pill: {
            paddingVertical: 8,
            paddingHorizontal: 16,
            borderRadius: 18,
            backgroundColor: t.heroField,
        },
        // White pill on the rose bar; brand pill on the dark bar
        pillDark: { backgroundColor: t.dark ? t.brand : t.header },
        pillText: { color: onHero, fontSize: 13.5, fontFamily: FONTS.bold },
        pillDarkText: { color: t.dark ? t.brandText : t.headerText },

        /* Hero */
        hero: {
            backgroundColor: hero,
            paddingHorizontal: 24,
            paddingTop: 6,
            paddingBottom: 78,
            overflow: 'hidden',
        },
        // Decorative circles: lighter rose on the rose hero, warm tint on the dark one
        circle: { position: 'absolute', borderRadius: 999, backgroundColor: t.heroGlowB },
        circleA: { width: 200, height: 200, top: -90, right: -60, opacity: 0.32 },
        circleB: { width: 160, height: 160, bottom: -70, left: -50, opacity: 0.24 },
        progressRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
        progressDot: { width: 22, height: 6, borderRadius: 3, marginRight: 5 },
        progressDotDone: { backgroundColor: onHero },
        progressDotActive: { backgroundColor: onHero },
        progressText: { marginLeft: 6, fontSize: 12.5, fontFamily: FONTS.bold, color: onHeroMuted },
        mainHeading: { fontSize: 28, fontFamily: FONTS.heavy, color: onHero, letterSpacing: -0.3 },
        subHeading: { fontSize: 14.5, color: onHeroMuted, marginTop: 6, lineHeight: 21, fontFamily: FONTS.semibold },

        /* Card */
        card: {
            flexGrow: 1,
            backgroundColor: t.surface,
            borderTopLeftRadius: 36,
            borderTopRightRadius: 36,
            paddingHorizontal: 24,
            paddingTop: 66,
        },
        avatarAnchor: {
            position: 'absolute',
            top: -56,
            left: 0,
            right: 0,
            alignItems: 'center',
        },
        avatarRing: {
            padding: 5,
            borderRadius: 60,
            backgroundColor: t.surface,
            shadowColor: t.shadow,
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.18,
            shadowRadius: 10,
            elevation: 8,
        },
        cameraBadge: {
            position: 'absolute',
            right: 2,
            bottom: 2,
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor: t.brand,
            borderWidth: 3,
            borderColor: t.surface,
            alignItems: 'center',
            justifyContent: 'center',
        },
        changeAvatarBtn: { alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 14, marginBottom: 22 },
        changeAvatarText: { color: t.text, fontSize: 14, fontFamily: FONTS.bold, textDecorationLine: 'underline' },

        /* Fields */
        labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
        inputLabel: { fontSize: 13.5, fontFamily: FONTS.bold, color: t.text },
        charCount: { fontSize: 12, color: t.placeholder, fontFamily: FONTS.semibold },
        inputWrapper: {
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: t.surfaceAlt,
            borderWidth: 1.5,
            borderColor: t.border,
            borderRadius: 16,
            paddingHorizontal: 14,
            height: 54,
        },
        inputFocused: { borderColor: t.brand, backgroundColor: t.surface },
        inputIcon: { marginRight: 10 },
        textInput: { flex: 1, fontSize: 15.5, color: t.text, fontFamily: FONTS.semibold, paddingVertical: 0, height: '100%' },
        clearBtn: { padding: 6 },
        clearBtnText: { fontSize: 14, color: t.placeholder, fontFamily: FONTS.bold },
        helper: { marginTop: 8, fontSize: 12.5, fontFamily: FONTS.regular, color: t.muted },

        /* Preview */
        previewTitle: { fontSize: 13.5, fontFamily: FONTS.bold, color: t.text, marginTop: 26, marginBottom: 10 },
        previewCard: {
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: t.surfaceAlt,
            borderRadius: 18,
            borderWidth: 1.5,
            borderColor: t.border,
            padding: 14,
        },
        previewText: { flex: 1, marginLeft: 12 },
        previewTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
        previewName: { flex: 1, fontSize: 16, fontFamily: FONTS.heavy, color: t.text, marginRight: 8 },
        previewNameEmpty: { color: t.muted },
        previewTime: { fontSize: 12, color: t.success, fontFamily: FONTS.bold },
        previewQuote: { fontSize: 13.5, fontFamily: FONTS.regular, color: t.muted, marginTop: 3 },

        /* Buttons */
        primaryButton: {
            backgroundColor: t.brand,
            height: 56,
            borderRadius: 16,
            justifyContent: 'center',
            alignItems: 'center',
            shadowColor: t.shadow,
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.12,
            shadowRadius: 10,
            elevation: 4,
        },
        buttonInner: { flexDirection: 'row', alignItems: 'center' },
        primaryButtonText: { color: t.brandText, fontSize: 16, fontFamily: FONTS.bold, letterSpacing: 0.3 },
        footerNote: { textAlign: 'center', marginTop: 16, fontSize: 12.5, fontFamily: FONTS.regular, color: t.muted },

        /* Sheet */
        modalBackdrop: { flex: 1, backgroundColor: t.overlay },
        sheet: {
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            maxHeight: '88%',
            backgroundColor: t.elevated,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingHorizontal: 22,
            paddingTop: 10,
        },
        sheetHandle: {
            alignSelf: 'center',
            width: 42,
            height: 5,
            borderRadius: 3,
            backgroundColor: t.border,
            marginBottom: 12,
        },
        modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
        modalTitle: { fontSize: 18, fontFamily: FONTS.heavy, color: t.text },
        modalCloseBtn: { padding: 4 },
        modalPreview: { alignItems: 'center', marginBottom: 18 },
        photoActionsRow: {
            flexDirection: 'row',
            justifyContent: 'center',
            gap: 24,
            paddingBottom: 18,
            marginBottom: 18,
            borderBottomWidth: 1,
            borderBottomColor: t.divider,
        },
        photoAction: { alignItems: 'center' },
        photoActionIcon: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
        photoActionText: { fontSize: 12.5, fontFamily: FONTS.semibold, color: t.textSecondary },
        photoActionTextDanger: { color: t.danger },
        sheetLabel: { fontSize: 13.5, fontFamily: FONTS.bold, color: t.text, marginBottom: 10 },
        colorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 24 },
        colorCircle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
        colorCircleSelected: { borderWidth: 3, borderColor: t.text },
        modalDoneBtn: {
            backgroundColor: t.brand,
            height: 52,
            borderRadius: 16,
            alignItems: 'center',
            justifyContent: 'center',
        },
        modalDoneText: { fontSize: 16, fontFamily: FONTS.heavy, color: t.brandText },
    });
};
