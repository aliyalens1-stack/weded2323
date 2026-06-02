/**
 * Auto-Import (concierge EU → post-Soviet car import) — typed API client.
 *
 * Domain is NOT the open marketplace: there are no provider bids, no
 * auction, no fake quotes. Platform managers curate candidate cars and
 * issue a single all-in final price; customer accepts → escrow → delivery.
 * See backend/app/auto_import/*.
 */
import { api } from './api';

export type ImportStage =
  | 'new'
  | 'reviewing'
  | 'sourcing'
  | 'candidates_ready'
  | 'inspecting'
  | 'purchasing'
  | 'customs'
  | 'shipping'
  | 'delivered'
  | 'cancelled';

export type Timeline = 'asap' | '1_month' | '2_3_months' | 'flexible';

export type CarSpec = {
  make?: string;
  model?: string;
  yearFrom?: number;
  yearTo?: number;
  bodyType?: string;
  fuel?: string;
  transmission?: string;
  maxMileageKm?: number;
};

export type Route = {
  fromCountries: string[];
  toCountry: string;
  toCity: string;
  toAddress?: string;
};

export type Budget = {
  currency: 'EUR' | 'USD';
  min?: number;
  max: number;
  includeFees: boolean;
};

export type Contact = {
  phone: string;
  telegram?: string;
  preferredChannel: 'chat' | 'phone' | 'telegram' | 'email';
};

export type CreateImportPayload = {
  car: CarSpec;
  route: Route;
  budget: Budget;
  timeline: Timeline;
  referenceLinks?: string[];
  notes?: string;
  contact: Contact;
};

export type Candidate = {
  id: string;
  title: string;
  price: number;
  currency: string;
  year?: number;
  mileageKm?: number;
  sourceCountry?: string;
  sellerCity?: string;
  sourceUrl?: string;
  photos: string[];
  pros: string[];
  cons: string[];
  addedAt: string;
  selected: boolean;
};

export type Quote = {
  candidateId: string;
  carPrice: number;
  customs: number;
  excise: number;
  vat: number;
  transport: number;
  serviceFee: number;
  currency: string;
  etaDays?: number;
  issuedAt: string;
  acceptedAt?: string | null;
};

export type ImportEvent = {
  id: string;
  type: string;
  fromStage?: string | null;
  toStage?: string | null;
  actorRole?: string | null;
  message?: string | null;
  payload?: Record<string, any>;
  createdAt: string;
};

export type ImportRequest = {
  id: string;
  userId: string;
  stage: ImportStage;
  car: CarSpec;
  route: Route;
  budget: Budget;
  timeline: Timeline;
  referenceLinks: string[];
  notes?: string;
  contact: Contact;
  candidates: Candidate[];
  selectedCandidateId?: string | null;
  quote?: Quote | null;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  timeline_events?: ImportEvent[];
  timeline?: ImportEvent[];
};

export type Catalogue = {
  stages: ImportStage[];
  bodyTypes: string[];
  fuelTypes: string[];
  transmissions: string[];
  timelines: Timeline[];
  sourceCountries: string[];
  destinationCountries: string[];
};

export const AutoImport = {
  catalogue: async (): Promise<Catalogue> => {
    const r = await api.get('/auto-import/catalogue');
    return r.data;
  },
  create: async (payload: CreateImportPayload): Promise<ImportRequest> => {
    const r = await api.post('/auto-import/requests', payload);
    return r.data;
  },
  my: async (): Promise<{ items: ImportRequest[]; count: number }> => {
    const r = await api.get('/auto-import/requests/my');
    return r.data;
  },
  get: async (id: string): Promise<ImportRequest> => {
    const r = await api.get(`/auto-import/requests/${id}`);
    return r.data;
  },
  cancel: async (id: string, reason?: string): Promise<ImportRequest> => {
    const r = await api.post(`/auto-import/requests/${id}/cancel`, { reason });
    return r.data;
  },
  selectCandidate: async (id: string, candidateId: string): Promise<ImportRequest> => {
    const r = await api.post(`/auto-import/requests/${id}/candidates/${candidateId}/select`);
    return r.data;
  },
  acceptQuote: async (id: string): Promise<ImportRequest> => {
    const r = await api.post(`/auto-import/requests/${id}/quote/accept`);
    return r.data;
  },
  addNote: async (id: string, message: string): Promise<ImportRequest> => {
    const r = await api.post(`/auto-import/requests/${id}/notes`, { message });
    return r.data;
  },
};

// ── UI helpers ─────────────────────────────────────────────────────────────
export const STAGE_ORDER: ImportStage[] = [
  'new', 'reviewing', 'sourcing', 'candidates_ready',
  'inspecting', 'purchasing', 'customs', 'shipping', 'delivered',
];

export const STAGE_INFO: Record<ImportStage, { ru: string; en: string; sub: string }> = {
  new:              { ru: 'Заявка принята',     en: 'Submitted',         sub: 'Менеджер скоро свяжется' },
  reviewing:        { ru: 'Изучаем требования', en: 'Reviewing',         sub: 'Уточняем детали' },
  sourcing:         { ru: 'Подбираем авто',     en: 'Sourcing',          sub: 'Сканируем рынок ЕС' },
  candidates_ready: { ru: 'Варианты готовы',    en: 'Candidates ready',  sub: 'Выберите подходящий' },
  inspecting:       { ru: 'TÜV-инспекция',      en: 'Inspecting',        sub: 'Очный осмотр выбранного авто' },
  purchasing:       { ru: 'Выкуп',              en: 'Purchasing',        sub: 'Оформляем покупку у продавца' },
  customs:          { ru: 'Растаможка',         en: 'Customs',           sub: 'Документы и пошлины' },
  shipping:         { ru: 'В пути',             en: 'Shipping',          sub: 'Везём к вам' },
  delivered:        { ru: 'Доставлено',         en: 'Delivered',         sub: 'Авто у вас' },
  cancelled:        { ru: 'Отменено',           en: 'Cancelled',         sub: '' },
};

export const COUNTRY_FLAG: Record<string, string> = {
  DE: '🇩🇪', NL: '🇳🇱', BE: '🇧🇪', FR: '🇫🇷', IT: '🇮🇹', ES: '🇪🇸',
  AT: '🇦🇹', CZ: '🇨🇿', PL: '🇵🇱', SE: '🇸🇪', DK: '🇩🇰', FI: '🇫🇮',
  IE: '🇮🇪', PT: '🇵🇹', CH: '🇨🇭', LU: '🇱🇺', GB: '🇬🇧',
  UA: '🇺🇦', BY: '🇧🇾', MD: '🇲🇩', GE: '🇬🇪', AM: '🇦🇲', AZ: '🇦🇿',
  KZ: '🇰🇿', KG: '🇰🇬', UZ: '🇺🇿', TJ: '🇹🇯', BG: '🇧🇬', RO: '🇷🇴',
  RS: '🇷🇸', AL: '🇦🇱', MK: '🇲🇰', ME: '🇲🇪', BA: '🇧🇦', XK: '🇽🇰',
  LT: '🇱🇹', LV: '🇱🇻', EE: '🇪🇪', RU: '🇷🇺',
};

export const COUNTRY_NAME_RU: Record<string, string> = {
  DE: 'Германия', NL: 'Нидерланды', BE: 'Бельгия', FR: 'Франция',
  IT: 'Италия', ES: 'Испания', AT: 'Австрия', CZ: 'Чехия', PL: 'Польша',
  SE: 'Швеция', DK: 'Дания', FI: 'Финляндия', IE: 'Ирландия',
  PT: 'Португалия', CH: 'Швейцария', LU: 'Люксембург', GB: 'Великобритания',
  UA: 'Украина', BY: 'Беларусь', MD: 'Молдова', GE: 'Грузия',
  AM: 'Армения', AZ: 'Азербайджан', KZ: 'Казахстан', KG: 'Кыргызстан',
  UZ: 'Узбекистан', TJ: 'Таджикистан', BG: 'Болгария', RO: 'Румыния',
  RS: 'Сербия', AL: 'Албания', MK: 'Северная Македония', ME: 'Черногория',
  BA: 'Босния', XK: 'Косово', LT: 'Литва', LV: 'Латвия', EE: 'Эстония', RU: 'Россия',
};
