/**
 * Format request budget for display. Auto-swaps min/max if entered backwards.
 * Returns `null` when no budget data is available.
 */
import i18n from '../../i18n';

export type Budget = { min?: number; max?: number; currency: string } | undefined | null;

export function formatBudget(b: Budget): string | null {
  if (!b) return null;
  const cur = b.currency === 'EUR' ? '€' : (b.currency || '€');
  let { min, max } = b;
  if (min != null && max != null && min > max) [min, max] = [max, min];

  if (min != null && max != null && min !== max) {
    return i18n.t('service_marketplace.budget_range', { from: `${cur}${min}`, to: `${cur}${max}` });
  }
  if (max != null) return i18n.t('service_marketplace.budget_up_to', { amount: `${cur}${max}` });
  if (min != null) return i18n.t('service_marketplace.budget_from', { amount: `${cur}${min}` });
  return null;
}
