/**
 * RequestCard — single marketplace request row.
 */
import React from 'react';
import { TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useThemeContext } from '../../context/ThemeContext';
import { useTimeAgo } from '../../hooks/useTimeAgo';
import { formatBudget } from '../../lib/marketplace/formatBudget';
import { pickCategoryListTitle } from '../../lib/marketplace/category';
import { URGENCY_COLOR, STATUS_COLOR, CAT_EMOJI_FALLBACK, type FeedItem } from '../../lib/marketplace/types';

type Props = {
  item: FeedItem;
  onPress: () => void;
};

export function RequestCard({ item, onPress }: Props) {
  const { t } = useTranslation();
  const { colors } = useThemeContext();
  const timeAgo = useTimeAgo();

  const ucol = URGENCY_COLOR[item.urgency] || '#888';
  const scol = STATUS_COLOR[item.status] || '#3b82f6';
  const budget = formatBudget(item.budget);
  const emoji = item.categoryMeta?.emoji || CAT_EMOJI_FALLBACK[item.category] || '📋';
  const catTitle = pickCategoryListTitle(item.categoryMeta || {}, item.category);

  return (
    <TouchableOpacity
      testID={`req-${item.id}`}
      onPress={onPress}
      activeOpacity={0.85}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <View style={styles.header}>
        <Text style={styles.emoji}>{emoji}</Text>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {item.title || catTitle}
          </Text>
          <View style={styles.metaRow}>
            <Ionicons name="location-outline" size={11} color={colors.textSecondary} />
            <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
              {item.city} · {timeAgo(item.createdAt)}
            </Text>
          </View>
        </View>
        {item.urgency !== 'normal' && (
          <View style={[styles.urgencyBadge, { backgroundColor: ucol + '22', borderColor: ucol }]}>
            <Text style={[styles.urgencyText, { color: ucol }]}>
              {t(`service_marketplace.urgency_${item.urgency}`)}
            </Text>
          </View>
        )}
      </View>

      {!!item.description && (
        <Text style={[styles.desc, { color: colors.textSecondary }]} numberOfLines={2}>
          {item.description}
        </Text>
      )}

      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        {budget && (
          <View style={styles.chip}>
            <Ionicons name="cash-outline" size={13} color={colors.primary} />
            <Text style={[styles.chipText, { color: colors.text }]} numberOfLines={1}>{budget}</Text>
          </View>
        )}
        <View style={styles.chip}>
          <Ionicons name="chatbubble-ellipses-outline" size={13} color={colors.textSecondary} />
          <Text style={[styles.chipText, { color: colors.textSecondary }]}>
            {t(
              item.bidsCount === 1
                ? 'service_marketplace.responses_count_one'
                : 'service_marketplace.responses_count_other',
              { count: item.bidsCount },
            )}
          </Text>
        </View>
        <View style={{ flex: 1 }} />
        <View style={[styles.statusPill, { backgroundColor: scol + '22' }]}>
          <Text style={[styles.statusText, { color: scol }]} numberOfLines={1}>
            {t(`service_marketplace.status_${item.status}`)}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, borderRadius: 14, borderWidth: 1, marginBottom: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emoji: { fontSize: 28 },
  title: { fontSize: 15, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  meta: { fontSize: 12, flexShrink: 1 },
  urgencyBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1 },
  urgencyText: { fontSize: 11, fontWeight: '700' },
  desc: { fontSize: 13, marginTop: 10, lineHeight: 18 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, paddingTop: 10, borderTopWidth: 1, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  chipText: { fontSize: 12, fontWeight: '600' },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  statusText: { fontSize: 11, fontWeight: '700' },
});
