/**
 * CategoryRow — horizontal chip row of marketplace categories.
 */
import React from 'react';
import { ScrollView, TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { useThemeContext } from '../../context/ThemeContext';
import { pickCategoryListTitle } from '../../lib/marketplace/category';
import type { Category } from '../../lib/marketplace/types';

type Props = {
  categories: Category[];
  selected: string | null;
  onSelect: (key: string | null) => void;
  /** Optional badge counts per category (e.g. open request count). */
  counts?: Record<string, number>;
};

export function CategoryRow({ categories, selected, onSelect, counts }: Props) {
  const { colors } = useThemeContext();
  if (categories.length === 0) return null;

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {categories.map((cat) => {
        const active = selected === cat.key;
        const count = counts?.[cat.key];
        const label = pickCategoryListTitle(cat, cat.key);
        return (
          <TouchableOpacity
            key={cat.key}
            testID={`market-cat-${cat.key}`}
            onPress={() => onSelect(active ? null : cat.key)}
            activeOpacity={0.8}
            style={[
              styles.chip,
              {
                backgroundColor: active ? colors.primary + '22' : colors.card,
                borderColor: active ? colors.primary : colors.border,
              },
            ]}
          >
            <Text style={styles.emoji}>{cat.emoji}</Text>
            <Text style={[styles.text, { color: colors.text }]} numberOfLines={1}>{label}</Text>
            {!!count && (
              <View style={[styles.count, { backgroundColor: colors.primary }]}>
                <Text style={styles.countText}>{count}</Text>
              </View>
            )}
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingBottom: 12, gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12, borderWidth: 1, maxWidth: 220 },
  emoji: { fontSize: 14 },
  text: { fontSize: 12, fontWeight: '600', maxWidth: 140 },
  count: { minWidth: 18, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 10, marginLeft: 2 },
  countText: { fontSize: 10, fontWeight: '700', color: '#000', textAlign: 'center' },
});
