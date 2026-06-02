/**
 * MarketplaceFilters — search + sort + city + urgency chips.
 * Horizontal scroll, no overlap.
 */
import React from 'react';
import { View, Text, TextInput, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useThemeContext } from '../../context/ThemeContext';
import { URGENCY_COLOR, type Sort, type Urgency } from '../../lib/marketplace/types';

type CityChip = { code: string; label: string };

type Props = {
  query: string;
  onQuery: (q: string) => void;
  sort: Sort;
  onSort: (s: Sort) => void;
  city: CityChip | null;
  cityActive: boolean;
  onToggleCity: () => void;
  urgency: Urgency | null;
  onUrgency: (u: Urgency | null) => void;
  activeFiltersCount: number;
  onResetFilters: () => void;
};

const SORT_OPTIONS: { key: Sort; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'smart',  icon: 'sparkles-outline' },
  { key: 'newest', icon: 'time-outline' },
  { key: 'budget', icon: 'cash-outline' },
];

export function MarketplaceFilters(p: Props) {
  const { t } = useTranslation();
  const { colors } = useThemeContext();
  return (
    <>
      <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Ionicons name="search" size={18} color={colors.textSecondary} />
        <TextInput
          testID="market-search"
          style={[styles.searchInput, { color: colors.text }]}
          placeholder={t('service_marketplace.feed_search_placeholder')}
          placeholderTextColor={colors.textMuted}
          value={p.query}
          onChangeText={p.onQuery}
          returnKeyType="search"
        />
        {p.query.length > 0 && (
          <TouchableOpacity onPress={() => p.onQuery('')} testID="market-search-clear">
            <Ionicons name="close-circle" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {SORT_OPTIONS.map((s) => {
          const active = p.sort === s.key;
          return (
            <Chip
              key={s.key}
              testID={`market-sort-${s.key}`}
              active={active}
              onPress={() => p.onSort(s.key)}
              activeBg={colors.primary}
              activeText="#000"
            >
              <Ionicons name={s.icon} size={13} color={active ? '#000' : colors.text} />
              <Text style={[styles.chipText, { color: active ? '#000' : colors.text }]}>
                {t(`service_marketplace.sort_${s.key}`)}
              </Text>
            </Chip>
          );
        })}

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        {p.city && (
          <Chip
            testID="market-filter-city"
            active={p.cityActive}
            onPress={p.onToggleCity}
            activeBg={colors.primary}
            activeText="#000"
          >
            <Ionicons name="location" size={13} color={p.cityActive ? '#000' : colors.text} />
            <Text style={[styles.chipText, { color: p.cityActive ? '#000' : colors.text }]}>
              {p.city.label}
            </Text>
          </Chip>
        )}

        {(['urgent', 'emergency'] as const).map((u) => {
          const active = p.urgency === u;
          const c = URGENCY_COLOR[u];
          return (
            <Chip
              key={u}
              testID={`market-urgency-${u}`}
              active={active}
              onPress={() => p.onUrgency(active ? null : u)}
              activeBg={c}
              activeText="#fff"
            >
              <Ionicons name="flash" size={13} color={active ? '#fff' : c} />
              <Text style={[styles.chipText, { color: active ? '#fff' : colors.text }]}>
                {t(`service_marketplace.urgency_${u}`)}
              </Text>
            </Chip>
          );
        })}

        {p.activeFiltersCount > 0 && (
          <TouchableOpacity
            testID="market-reset-filters"
            onPress={p.onResetFilters}
            activeOpacity={0.8}
            style={[styles.chip, { backgroundColor: 'transparent', borderColor: '#ef4444' }]}
          >
            <Ionicons name="close" size={13} color="#ef4444" />
            <Text style={[styles.chipText, { color: '#ef4444' }]}>
              {t('service_marketplace.reset_filters')}
            </Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </>
  );
}

function Chip({
  testID, active, onPress, activeBg, activeText, children,
}: {
  testID: string; active: boolean; onPress: () => void;
  activeBg: string; activeText: string; children: React.ReactNode;
}) {
  const { colors } = useThemeContext();
  return (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      activeOpacity={0.8}
      style={[styles.chip, {
        backgroundColor: active ? activeBg : colors.card,
        borderColor: active ? activeBg : colors.border,
      }]}
    >
      {children}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, marginHorizontal: 16, borderRadius: 12, borderWidth: 1 },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  chipRow: { paddingHorizontal: 16, paddingVertical: 10, gap: 8, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: '600' },
  divider: { width: 1, height: 18, marginHorizontal: 4 },
});
