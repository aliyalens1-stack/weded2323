/**
 * MarketplaceTabs — segmented control (All requests / Mine).
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useThemeContext } from '../../context/ThemeContext';
import type { Tab } from '../../lib/marketplace/types';

type Props = {
  tab: Tab;
  onChange: (next: Tab) => void;
};

export function MarketplaceTabs({ tab, onChange }: Props) {
  const { t } = useTranslation();
  const { colors } = useThemeContext();
  const isAll = tab === 'all';
  return (
    <View style={[styles.segment, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <TouchableOpacity
        testID="market-tab-all"
        onPress={() => onChange('all')}
        activeOpacity={0.85}
        style={[styles.item, isAll && { backgroundColor: colors.primary }]}
      >
        <Ionicons name="globe-outline" size={15} color={isAll ? '#000' : colors.text} />
        <Text style={[styles.text, { color: isAll ? '#000' : colors.text }]}>
          {t('service_marketplace.tab_all')}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        testID="market-tab-mine"
        onPress={() => onChange('mine')}
        activeOpacity={0.85}
        style={[styles.item, !isAll && { backgroundColor: colors.primary }]}
      >
        <Ionicons name="person-outline" size={15} color={!isAll ? '#000' : colors.text} />
        <Text style={[styles.text, { color: !isAll ? '#000' : colors.text }]}>
          {t('service_marketplace.tab_mine')}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  segment: {
    flexDirection: 'row', marginHorizontal: 16, marginBottom: 10,
    padding: 4, borderRadius: 12, borderWidth: 1, gap: 4,
  },
  item: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 9, borderRadius: 9,
  },
  text: { fontSize: 13, fontWeight: '700' },
});
