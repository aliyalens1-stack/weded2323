/**
 * Provider Workbench — semantic constants + i18n-reactive label factories.
 *
 * R3 reactivity discipline:
 *   - Module-level `i18n.t(...)` calls are FORBIDDEN here. They snapshot the
 *     wrong language because i18n may not be hydrated at module load.
 *   - Instead we expose `getStateGroups(t)` / `getContactLabels(t)` factories
 *     that the component calls at render time using its own useTranslation().
 */
import { tokens } from '../../theme/tokens';
import type { ProviderWorkItemState, ContactWho, TFn } from './types';

const C = tokens.colors;

/** Persona kind → English label. Stable identifier, not user-facing translation. */
export const KIND_LABEL: Record<string, string> = {
  inspector: 'Inspector',
  service_provider: 'Service Provider',
  dealer: 'Dealer',
  transport: 'Transport',
  transport_provider: 'Transport',
  customer: 'Customer',
  admin: 'Admin',
};

export interface StateGroupDescriptor {
  state: ProviderWorkItemState;
  label: string;
  helper: string;
}

/**
 * Build the ordered state-group list for the workbench scroll body.
 * Pass `t` from `useTranslation()` so labels stay reactive on language switch.
 */
export function getStateGroups(t: TFn): StateGroupDescriptor[] {
  return [
    { state: 'needs_response',    label: t('provider.zhdut_moego_otveta'),   helper: t('provider.prinyat_ili_otklonit') },
    { state: 'blocked',           label: t('provider.zablokirovano'),         helper: t('provider.nuzhen_kontakt') },
    { state: 'in_progress',       label: t('provider.sejchas_v_rabote'),      helper: t('provider.aktivnye_zakazy') },
    { state: 'on_site',           label: t('inspector.na_meste'),             helper: t('provider.mozhno_nachinat') },
    { state: 'en_route',          label: t('inspector.v_puti'),               helper: t('provider.edete_k_klientu') },
    { state: 'report_required',   label: t('provider.nuzhen_otchet'),         helper: t('provider.zapolnit_na_meste') },
    { state: 'awaiting_customer', label: t('provider.zhdem_klienta'),         helper: t('provider.klient_dolzhen_podtverdit') },
    { state: 'awaiting_review',   label: t('provider.na_proverke'),           helper: t('provider.platforma_proveryaet') },
    { state: 'scheduled',         label: t('provider.zaplanirovano'),         helper: t('provider.prinyato_bez_dejstvij_sejchas') },
    { state: 'awaiting_payout',   label: t('provider.zhdem_vyplatu'),         helper: t('provider.dengi_v_obrabotke') },
    { state: 'completed',         label: t('inspector.zaversheno'),            helper: t('provider.za_poslednie_24_chasa') },
  ];
}

/**
 * Status-dot colour map.
 * Semantic colours (brand/warning/error/success) are theme-invariant; neutral
 * states swap palette with `isDark`. The factory keeps both themes legible
 * without burning a hex code into the surface.
 */
export function stateColors(isDark: boolean): Record<ProviderWorkItemState, string> {
  const neutral = isDark ? C.subtextDark : C.subtextLight;
  return {
    needs_response:    C.warning,
    blocked:           C.error,
    in_progress:       C.success,
    on_site:           C.success,
    en_route:          C.success,
    report_required:   C.brand,
    awaiting_customer: neutral,
    awaiting_review:   neutral,
    scheduled:         neutral,
    awaiting_payout:   C.success,
    completed:         neutral,
  };
}

/** Contact CTA labels (R3 reactive). */
export function getContactLabels(t: TFn): Record<ContactWho, string> {
  return {
    customer: t('provider.svyazatsya_s_klientom'),
    support:  t('provider.napisat_v_podderzhku'),
    admin:    t('provider.svyazatsya_s_adminom'),
  };
}
