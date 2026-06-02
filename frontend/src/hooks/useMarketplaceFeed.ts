/**
 * useMarketplaceFeed — loading state machine for marketplace feed.
 *
 * Encapsulates: pagination, filters/sort, debounced search, refresh, infinite
 * scroll. Single hook → keep screens dumb and testable.
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import type { FeedItem, Sort, Urgency } from '../lib/marketplace/types';

export type FeedFilters = {
  sort: Sort;
  cityCode: string | null;
  category: string | null;
  urgency: Urgency | null;
  query: string;
};

export type UseMarketplaceFeedResult = {
  items: FeedItem[];
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  load: (reset?: boolean) => Promise<void>;
  refresh: () => void;
  loadMore: () => void;
};

const PAGE_LIMIT = 20;

export function useMarketplaceFeed(filters: FeedFilters): UseMarketplaceFeedResult {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  const buildParams = useCallback((nextPage: number) => {
    const p: Record<string, any> = { sort: filters.sort, page: nextPage, limit: PAGE_LIMIT };
    if (filters.cityCode) p.city = filters.cityCode;
    if (filters.category) p.category = filters.category;
    if (filters.urgency) p.urgency = filters.urgency;
    if (filters.query) p.q = filters.query;
    return p;
  }, [filters.sort, filters.cityCode, filters.category, filters.urgency, filters.query]);

  const load = useCallback(async (reset = true) => {
    const nextPage = reset ? 1 : page + 1;
    if (reset) setLoading(true); else setLoadingMore(true);
    try {
      const r = await api.get('/marketplace/feed', { params: buildParams(nextPage) });
      const list: FeedItem[] = r.data?.items || [];
      setItems(prev => (reset ? list : [...prev, ...list]));
      setHasMore(!!r.data?.hasMore);
      setPage(nextPage);
    } catch {
      if (reset) setItems([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, [buildParams, page]);

  useEffect(() => {
    load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.sort, filters.cityCode, filters.category, filters.urgency, filters.query]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    load(true);
  }, [load]);

  const loadMore = useCallback(() => {
    if (hasMore && !loadingMore && !loading) load(false);
  }, [hasMore, loadingMore, loading, load]);

  return { items, loading, refreshing, loadingMore, hasMore, load, refresh, loadMore };
}
