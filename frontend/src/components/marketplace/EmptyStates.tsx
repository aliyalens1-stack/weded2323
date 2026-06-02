/**
 * Empty/auth-gate states for marketplace lists.
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useThemeContext } from '../../context/ThemeContext';

export function MineAuthGate({ onBrowsePublic }: { onBrowsePublic: () => void }) {
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useThemeContext();
  return (
    <View style={styles.wrap}>
      <Ionicons name="lock-closed-outline" size={56} color={colors.textMuted} />
      <Text style={[styles.title, { color: colors.text }]}>
        {t('service_marketplace.mine_auth_title')}
      </Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        {t('service_marketplace.mine_auth_sub')}
      </Text>
      <View style={styles.stackCol}>
        <TouchableOpacity
          testID="mine-auth-login"
          onPress={() => router.push('/login' as any)}
          style={[styles.ctaFull, { backgroundColor: colors.primary }]}
          activeOpacity={0.85}
        >
          <Text style={[styles.ctaText, { color: '#000' }]} numberOfLines={1}>
            {t('service_marketplace.auth_login')}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="mine-auth-register"
          onPress={() => router.push('/register' as any)}
          style={[styles.ctaFull, { backgroundColor: 'transparent', borderColor: colors.primary, borderWidth: 1, marginTop: 10 }]}
          activeOpacity={0.85}
        >
          <Text style={[styles.ctaText, { color: colors.primary }]} numberOfLines={1}>
            {t('service_marketplace.auth_register')}
          </Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity testID="mine-auth-browse" onPress={onBrowsePublic} style={{ marginTop: 18 }} activeOpacity={0.7}>
        <Text style={[styles.link, { color: colors.textSecondary }]}>
          {t('service_marketplace.mine_auth_browse')}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

export function MineEmpty({ onCreate }: { onCreate: () => void }) {
  const { t } = useTranslation();
  const { colors } = useThemeContext();
  return (
    <View style={styles.wrap}>
      <Ionicons name="document-text-outline" size={56} color={colors.textMuted} />
      <Text style={[styles.title, { color: colors.text }]}>
        {t('service_marketplace.my_empty')}
      </Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        {t('service_marketplace.my_empty_sub')}
      </Text>
      <TouchableOpacity
        testID="my-empty-create"
        onPress={onCreate}
        style={[styles.singleCta, { backgroundColor: colors.primary }]}
        activeOpacity={0.85}
      >
        <Ionicons name="add-circle" size={18} color="#000" />
        <Text style={[styles.ctaText, { color: '#000' }]}>{t('service_marketplace.my_create_cta')}</Text>
      </TouchableOpacity>
    </View>
  );
}

export function PublicEmpty({ hasFilters, onCreate, canCreate }: {
  hasFilters: boolean; onCreate: () => void; canCreate: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useThemeContext();
  return (
    <View style={styles.wrap}>
      <Ionicons name="search-outline" size={48} color={colors.textMuted} />
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        {hasFilters
          ? t('service_marketplace.feed_empty_filtered')
          : t('service_marketplace.feed_empty_zero')}
      </Text>
      {canCreate && (
        <TouchableOpacity
          testID="public-empty-create"
          onPress={onCreate}
          style={[styles.singleCta, { backgroundColor: colors.primary }]}
          activeOpacity={0.85}
        >
          <Ionicons name="add-circle" size={18} color="#000" />
          <Text style={[styles.ctaText, { color: '#000' }]}>
            {t('service_marketplace.feed_create_first')}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  title: { fontSize: 16, fontWeight: '700', textAlign: 'center', marginTop: 8 },
  body: { fontSize: 14, textAlign: 'center', lineHeight: 19 },
  row: { flexDirection: 'row', gap: 10, marginTop: 16, alignSelf: 'stretch', justifyContent: 'center' },
  stackCol: { marginTop: 20, alignSelf: 'stretch' },
  cta: { flex: 1, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 12, alignItems: 'center' },
  ctaFull: { paddingVertical: 14, paddingHorizontal: 20, borderRadius: 12, alignItems: 'center' },
  singleCta: { marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 12 },
  ctaText: { fontSize: 15, fontWeight: '700' },
  link: { fontSize: 13, fontWeight: '600' },
});
