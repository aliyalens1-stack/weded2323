/**
 * Provider Workbench — shared types for the modular workbench surface.
 *
 * These types are intentionally thin re-exports / aliases over the shared
 * domain contract. They live here so the workbench feature folder is
 * self-contained without dragging `@platform/domain/contracts/*` into every
 * leaf file.
 */
import type {
  ProviderWorkItem,
  ProviderWorkItemState,
  ProviderWorkItemActionVerb,
} from '@platform/domain/contracts/provider-work-item';

export type { ProviderWorkItem, ProviderWorkItemState, ProviderWorkItemActionVerb };

export interface ViewerPersona {
  displayName: string;
  kind: string;
  organizationName?: string | null;
  slug?: string | null;
}

export interface ConfirmState {
  itemId: string;
  verb: ProviderWorkItemActionVerb;
  label: string;
  serviceLabel: string;
}

export type ContactWho = 'customer' | 'support' | 'admin';

/** Translation function — keep loosely typed so callers can swap i18next / mock. */
export type TFn = (key: string, opts?: any) => string;
