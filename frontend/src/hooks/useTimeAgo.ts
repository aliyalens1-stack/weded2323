/**
 * useTimeAgo — humanized relative timestamps with i18n.
 */
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

export function useTimeAgo() {
  const { t } = useTranslation();
  return useCallback((iso: string): string => {
    const diff = Date.now() - new Date(iso).getTime();
    const m = Math.floor(diff / 60000);
    if (m < 1) return t('service_marketplace.time_now');
    if (m < 60) return t('service_marketplace.time_min_ago', { n: m });
    const h = Math.floor(m / 60);
    if (h < 24) return t('service_marketplace.time_hr_ago', { n: h });
    const d = Math.floor(h / 24);
    return t('service_marketplace.time_day_ago', { n: d });
  }, [t]);
}
