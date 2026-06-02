/**
 * StatsHero — exchange "ticker" with 4 metric cards (open / bids / cities / avg-budget).
 *
 * Designed to feel like a live trading dashboard, not a static screen.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useThemeContext } from '../../context/ThemeContext';
import type { Stats } from '../../lib/marketplace/types';

type CellProps = {
  icon: any;
  value: string | number;
  label: string;
  accent?: string;
  tone?: 'brand' | 'plain';
};

export function StatsHero({ stats }: { stats: Stats | null }) {
  const { t } = useTranslation();
  const { colors } = useThemeContext();

  // We don't know avg-budget from API yet — placeholder shows "—" until backend returns it.
  const avg: string =
    stats && (stats as any).avgBudget
      ? `${Math.round((stats as any).avgBudget)} €`
      : '—';

  return (
    <View style={styles.row}>
      <Cell
        icon="document-text-outline"
        value={stats?.openRequests ?? 0}
        label={t('service_marketplace.feed_stats_requests')}
        accent={colors.primary}
        tone="brand"
      />
      <Cell
        icon="trending-up-outline"
        value={stats?.totalBids ?? 0}
        label={t('service_marketplace.feed_stats_bids')}
      />
      <Cell
        icon="location-outline"
        value={stats?.cities ?? 0}
        label={t('service_marketplace.feed_stats_cities')}
      />
      <Cell
        icon="cash-outline"
        value={avg}
        label={t('service_marketplace.feed_stats_avg_budget', { defaultValue: 'ср. бюджет' })}
      />
    </View>
  );
}

function Cell({ icon, value, label, accent, tone }: CellProps) {
  const { colors } = useThemeContext();
  const bg = tone === 'brand' ? colors.primary + '14' : colors.card;
  const borderColor = tone === 'brand' ? colors.primary + '55' : colors.border;
  return (
    <View style={[styles.card, { backgroundColor: bg, borderColor }]}>
      <Ionicons name={icon} size={14} color={accent ?? colors.textSecondary} style={{ marginBottom: 4 }} />
      <Text style={[styles.num, { color: accent ?? colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
      <Text style={[styles.label, { color: colors.textSecondary }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, marginBottom: 12 },
  card: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
  },
  num: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  label: { fontSize: 10, marginTop: 2, fontWeight: '600' },
});
