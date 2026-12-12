import React, { Component } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, StatusBar } from 'react-native';
import CustomIcon from './CustomIcon';
import { LIGHT, SHADOW, TYPE } from '../theme/theme';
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
      const t = this.props.theme || LIGHT;
      return (
        <View style={[styles.container, { backgroundColor: t.canvas }]}>
          <StatusBar backgroundColor={t.canvas} barStyle={t.statusBar} />
          <View style={styles.content}>
            <View style={[styles.iconCircle, { backgroundColor: t.dangerSoft }]}>
              <CustomIcon name="alert-triangle" size={42} color={t.danger} />
            </View>
            <Text style={[styles.title, { color: t.text }]}>Something went wrong</Text>
            <Text style={[styles.subtitle, { color: t.muted }]}>
              Flick encountered an unexpected glitch, but your data is safe. Tap below to reload.
            </Text>
            <TouchableOpacity
              style={[styles.retryBtn, { backgroundColor: t.brand }, SHADOW.sm(t)]}
              activeOpacity={0.8}
              onPress={this.handleRestart}
            >
              <CustomIcon name="refresh-cw" size={18} color={t.brandText} style={{ marginRight: 8 }} />
              <Text style={[styles.retryText, { color: t.brandText }]}>Reload Flick</Text>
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
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    ...TYPE.title,
    marginBottom: 10,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14, fontFamily: FONTS.regular,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 32,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 14,
  },
  retryText: {
    fontSize: 15,
    fontFamily: FONTS.bold,
  },
});
