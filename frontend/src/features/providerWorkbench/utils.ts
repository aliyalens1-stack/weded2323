/**
 * Provider Workbench — pure formatting helpers.
 *
 * Doctrine:
 *   - These helpers are pure functions. They depend ONLY on their explicit
 *     arguments (no module-level i18n access).
 *   - The `t` translation function is INJECTED — this keeps the helpers
 *     language-reactive (R3) and trivially testable.
 */
import type { ProviderWorkItem, TFn } from './types';

/** Relative time formatter ("5 min ago"). t is injected for i18n reactivity. */
export function formatRelative(iso: string, t: TFn): string {
  const ts = new Date(iso).getTime();
  if (!ts) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (seconds < 60) return t('provider.seconds_s_nazad', { seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t('provider.minutes_min_nazad', { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('provider.hours_ch_nazad', { hours });
  return t('provider.math_floor_hours_24_dn_nazad', { days: Math.floor(hours / 24) });
}

/**
 * Countdown formatter for SLA expectedActionBy timestamps.
 * Returns the localised "overdue" string when the deadline has passed.
 */
export function formatCountdown(iso: string | undefined, t: TFn): string | null {
  if (!iso) return null;
  const remain = Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 1000));
  if (remain <= 0) return t('provider.prosrocheno');
  const m = Math.floor(remain / 60);
  const s = remain % 60;
  return m === 0 ? `${s}s` : `${m}:${s.toString().padStart(2, '0')}`;
}

/** Compact human price line — currency + optional surge multiplier. */
export function formatPrice(p: ProviderWorkItem['priceShown']): string {
  return `${p.amount} ${p.currency}${p.surge && p.surge > 1 ? ` · x${p.surge.toFixed(2)}` : ''}`;
}

/** Returns the formatted "HH:mm · dd.MM" label for a scheduled-for ISO date, or null. */
export function formatScheduledLabel(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const hh = d.getHours().toString().padStart(2, '0');
  const mm = d.getMinutes().toString().padStart(2, '0');
  const dd = d.getDate().toString().padStart(2, '0');
  const mo = (d.getMonth() + 1).toString().padStart(2, '0');
  return `${hh}:${mm} · ${dd}.${mo}`;
}
