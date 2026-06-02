/**
 * MarketplaceHeader — exchange-style header.
 *
 * Layout: back · title (with LIVE pulse) · "+ create"
 *         + descriptive subtitle row (what the marketplace is for).
 */
import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useThemeContext } from '../../context/ThemeContext';

type Props = {
  title: string;
  subtitle?: string;
  onCreate?: () => void;
  onBack?: () => void;
  /** Show LIVE pulse next to title (default true). */
  live?: boolean;
};

export function MarketplaceHeader({ title, subtitle, onCreate, onBack, live = true }: Props) {
  const router = useRouter();
  const { colors } = useThemeContext();

  // Pulse animation for LIVE dot
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!live) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [live, pulse]);

  const pulseScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.8] });
  const pulseOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] });

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <TouchableOpacity
          testID="market-back"
          onPress={() => (onBack ? onBack() : router.back())}
          style={[styles.iconBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          activeOpacity={0.7}
        >
          <Ionicons name="chevron-back" size={20} color={colors.text} />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>{title}</Text>
            {live && (
              <View style={styles.liveBadge} testID="market-live-badge">
                <View style={styles.liveDotWrap}>
                  <Animated.View
                    style={[
                      styles.livePulse,
                      { backgroundColor: '#22c55e', transform: [{ scale: pulseScale }], opacity: pulseOpacity },
                    ]}
                  />
                  <View style={[styles.liveDot, { backgroundColor: '#22c55e' }]} />
                </View>
                <Text style={styles.liveText}>LIVE</Text>
              </View>
            )}
          </View>
          {!!subtitle && (
            <Text style={[styles.sub, { color: colors.textSecondary }]} numberOfLines={2}>
              {subtitle}
            </Text>
          )}
        </View>

        {!!onCreate && (
          <TouchableOpacity
            testID="market-create"
            onPress={onCreate}
            style={[styles.iconBtn, { backgroundColor: colors.primary, borderColor: colors.primary }]}
            activeOpacity={0.7}
          >
            <Ionicons name="add" size={22} color="#000" />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBtn: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 18, fontWeight: '800', letterSpacing: -0.2 },
  sub: { fontSize: 11, marginTop: 2, lineHeight: 15 },
  liveBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 7, paddingVertical: 3,
    backgroundColor: 'rgba(34,197,94,0.14)',
    borderRadius: 999,
  },
  liveDotWrap: { width: 8, height: 8, alignItems: 'center', justifyContent: 'center' },
  livePulse: { position: 'absolute', width: 8, height: 8, borderRadius: 4 },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  liveText: { fontSize: 9, fontWeight: '800', color: '#22c55e', letterSpacing: 0.8 },
});
