/**
 * Service Marketplace — entry screen (thin orchestrator).
 *
 * Composition of /src/components/marketplace/* + useMarketplaceFeed hook.
 * Renders public feed by default; «Мои заявки» tab guarded by auth.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, FlatList, ActivityIndicator, RefreshControl, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';

import { useThemeContext } from '../../src/context/ThemeContext';
import { useCity } from '../../src/context/CityContext';
import { useAuth } from '../../src/context/AuthContext';
import { api } from '../../src/services/api';
import { useTranslation } from 'react-i18next';
import { useMarketplaceFeed } from '../../src/hooks/useMarketplaceFeed';
import type { Category, FeedItem, Stats, Tab, Sort, Urgency } from '../../src/lib/marketplace/types';
import {
  AuthGateModal,
  MarketplaceHeader, MarketplaceTabs, MarketplaceFilters,
  CategoryRow, RequestCard, StatsHero, HowItWorks,
  MineAuthGate, MineEmpty, PublicEmpty,
} from '../../src/components/marketplace';

export default function ServiceMarketplaceScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useThemeContext();
  const { selectedCity } = useCity();
  const { user } = useAuth();

  // ── UI state ──────────────────────────────────────────────────────────────
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [queryDeb, setQueryDeb] = useState('');
  const [sort, setSort] = useState<Sort>('smart');
  const [urgency, setUrgency] = useState<Urgency | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [cityFilterOn, setCityFilterOn] = useState(false);
  const [authGate, setAuthGate] = useState(false);

  // Debounce query input
  useEffect(() => {
    const id = setTimeout(() => setQueryDeb(query.trim()), 350);
    return () => clearTimeout(id);
  }, [query]);

  // ── Public feed (hook) ────────────────────────────────────────────────────
  const feed = useMarketplaceFeed({
    sort,
    cityCode: cityFilterOn && selectedCity?.code ? selectedCity.code : null,
    category,
    urgency,
    query: queryDeb,
  });

  // ── Mine (auth-only, simple fetch — no pagination needed) ─────────────────
  const [mine, setMine] = useState<FeedItem[]>([]);
  const [mineLoading, setMineLoading] = useState(false);
  const loadMine = useCallback(async () => {
    if (!user) { setMine([]); return; }
    setMineLoading(true);
    try {
      const r = await api.get('/service-requests/me');
      setMine(r.data?.requests || []);
    } catch {
      setMine([]);
    } finally {
      setMineLoading(false);
    }
  }, [user]);

  // ── Static taxonomy + stats ───────────────────────────────────────────────
  const [categories, setCategories] = useState<Category[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => {
    api.get('/marketplace/categories').then(r => setCategories(r.data?.categories || [])).catch(() => {});
  }, []);
  const loadStats = useCallback(() => {
    api.get('/marketplace/feed/stats').then(r => setStats(r.data || null)).catch(() => {});
  }, []);

  // Refresh on focus + when entering Mine
  useFocusEffect(useCallback(() => {
    loadStats();
    if (tab === 'mine') loadMine();
  }, [loadStats, loadMine, tab]));

  // Reload Mine when switching tab/user
  useEffect(() => { if (tab === 'mine') loadMine(); }, [tab, loadMine]);

  // ── Computed ──────────────────────────────────────────────────────────────
  const activeFilters = useMemo(
    () => (cityFilterOn ? 1 : 0) + (category ? 1 : 0) + (urgency ? 1 : 0),
    [cityFilterOn, category, urgency],
  );

  const resetFilters = () => {
    setCategory(null); setUrgency(null); setCityFilterOn(false); setQuery('');
  };

  const handleCreate = () => {
    if (!user) { setAuthGate(true); return; }
    router.push('/service-marketplace/create' as any);
  };

  const openDetail = (item: FeedItem) => {
    const path = tab === 'mine'
      ? `/service-marketplace/${item.id}`
      : `/service-marketplace/public/${item.id}`;
    router.push(path as any);
  };

  // ── Renderers ─────────────────────────────────────────────────────────────
  const renderItem = ({ item }: { item: FeedItem }) => (
    <RequestCard item={item} onPress={() => openDetail(item)} />
  );

  const renderListHeader = () => {
    if (tab !== 'all') return null;
    return (
      <>
        <StatsHero stats={stats} />
        <MarketplaceFilters
          query={query} onQuery={setQuery}
          sort={sort} onSort={setSort}
          city={selectedCity ? { code: selectedCity.code, label: selectedCity.name || selectedCity.code } : null}
          cityActive={cityFilterOn}
          onToggleCity={() => setCityFilterOn(v => !v)}
          urgency={urgency} onUrgency={setUrgency}
          activeFiltersCount={activeFilters}
          onResetFilters={resetFilters}
        />
        <CategoryRow
          categories={categories}
          selected={category}
          onSelect={setCategory}
          counts={stats?.byCategory}
        />
      </>
    );
  };

  const showMineGate = tab === 'mine' && !user;
  const items = tab === 'mine' ? mine : feed.items;
  const loading = tab === 'mine' ? mineLoading : feed.loading;
  const refreshing = tab === 'mine' ? false : feed.refreshing;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <MarketplaceHeader
        title={t('service_marketplace.feed_title')}
        subtitle={t(tab === 'all' ? 'service_marketplace.feed_sub_public_long' : 'service_marketplace.feed_sub_mine', {
          defaultValue: tab === 'all'
            ? 'Открытый рынок: клиенты публикуют заявки, провайдеры делают ставки'
            : 'Заявки, созданные вашим аккаунтом',
        })}
        onCreate={handleCreate}
      />
      <MarketplaceTabs tab={tab} onChange={setTab} />

      {showMineGate ? (
        <MineAuthGate onBrowsePublic={() => setTab('all')} />
      ) : loading && items.length === 0 ? (
        <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>
      ) : items.length === 0 ? (
        tab === 'mine'
          ? <MineEmpty onCreate={handleCreate} />
          : <View style={{ flex: 1 }}>
              {renderListHeader()}
              {(activeFilters === 0 && !queryDeb) && <HowItWorks />}
              <PublicEmpty
                hasFilters={activeFilters > 0 || !!queryDeb}
                canCreate={!!user}
                onCreate={handleCreate}
              />
            </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(it) => it.id}
          renderItem={renderItem}
          ListHeaderComponent={renderListHeader()}
          contentContainerStyle={styles.listPad}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { if (tab === 'all') { feed.refresh(); loadStats(); } else loadMine(); }}
              tintColor={colors.primary}
            />
          }
          onEndReached={tab === 'all' ? feed.loadMore : undefined}
          onEndReachedThreshold={0.3}
          ListFooterComponent={tab === 'all' && feed.loadingMore ? (
            <View style={{ paddingVertical: 16 }}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : null}
        />
      )}

      <AuthGateModal visible={authGate} onClose={() => setAuthGate(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  listPad: { paddingHorizontal: 16, paddingBottom: 32, paddingTop: 4 },
});
