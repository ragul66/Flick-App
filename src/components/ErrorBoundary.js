import React, { Component } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, StatusBar } from 'react-native';
import CustomIcon from './CustomIcon';
import { getPreferences, DARK, BRAND } from '../theme/ThemeProvider';
import { FONTS } from '../theme/fonts';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[Flick ErrorBoundary] Caught unhandled error:', error, errorInfo);
  }

  handleRestart = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={[styles.container, getPreferences().appearance === 'dark' && { backgroundColor: DARK.header }]}>
          <StatusBar backgroundColor={getPreferences().appearance === 'dark' ? DARK.header : '#121212'} barStyle="light-content" />
          <View style={styles.content}>
            <View style={styles.iconCircle}>
              <CustomIcon name="alert-triangle" size={42} color={BRAND} />
            </View>
            <Text style={styles.title}>Something went wrong</Text>
            <Text style={styles.subtitle}>
              Flick encountered an unexpected glitch, but your data is safe. Tap below to reload.
            </Text>
            <TouchableOpacity
              style={styles.retryBtn}
              activeOpacity={0.8}
              onPress={this.handleRestart}
            >
              <CustomIcon name="refresh-cw" size={18} color="#121212" style={{ marginRight: 8 }} />
              <Text style={styles.retryText}>Reload Flick</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#121212',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  content: {
    alignItems: 'center',
    maxWidth: 360,
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: `${BRAND}1F`,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: `${BRAND}4D`,
  },
  title: {
    fontSize: 22,
    fontFamily: FONTS.bold,
    color: '#FFFFFF',
    marginBottom: 10,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14, fontFamily: FONTS.regular,
    color: '#A1A1AA',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 32,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BRAND,
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 14,
    elevation: 3,
  },
  retryText: {
    fontSize: 15,
    fontFamily: FONTS.bold,
    color: '#121212',
  },
});
