/**
 * Service Marketplace (Биржа услуг) — public web surface.
 *
 * Parity with Expo `/service-marketplace` exchange screen. Reads from
 * `/api/marketplace/{categories,feed/stats,feed}` (no auth required).
 *
 * Composition: hero + stats strip + category filter row + city/urgency
 * filters + scrollable list of open requests. Bidding requires login
 * and is delegated to the auth shell + provider workspace.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Search, MapPin, Clock, Flame, Filter as FilterIcon,
  Wrench, Truck, Droplets, Sparkles, BatteryCharging, Package,
  ShieldCheck, Target, Inbox, ArrowRight, Smartphone, Plus,
} from 'lucide-react';
import api from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import BidModal, { type BidTarget } from '../../components/BidModal';

type Category = {
  key: string;
  titleRu: string; titleEn: string; titleDe: string;
  emoji: string;
  minBudget: number;
  currency: string;
};

type ServiceItem = {
  id: string;
  category: string;
  title: string;
  description: string;
  city: string;
  urgency: 'normal' | 'urgent' | 'emergency';
  budget?: { min?: number; max?: number; currency: string };
  status: string;
  createdAt: string;
  bidsCount: number;
  categoryMeta?: { titleRu: string; titleEn: string; titleDe: string; emoji: string };
};

type Stats = {
  openRequests: number;
  totalBids: number;
  cities: number;
  byCategory: Record<string, number>;
};

const CATEGORY_ICONS: Record<string, JSX.Element> = {
  repair:        <Wrench size={20} />,
  tow:           <Truck size={20} />,
  wash:          <Droplets size={20} />,
  detailing:     <Sparkles size={20} />,
  battery:       <BatteryCharging size={20} />,
  parts:         <Package size={20} />,
  delivery:      <Truck size={20} />,
  inspection:    <ShieldCheck size={20} />,
  car_selection: <Target size={20} />,
};

const URGENCY_LABEL: Record<string, { ru: string; en: string; de: string; tone: string }> = {
  normal:    { ru: 'Обычная',  en: 'Normal',    de: 'Normal',    tone: 'bg-gray-100 text-gray-700' },
  urgent:    { ru: 'Срочно',   en: 'Urgent',    de: 'Dringend',  tone: 'bg-orange-100 text-orange-800' },
  emergency: { ru: 'Аварийно', en: 'Emergency', de: 'Notfall',   tone: 'bg-red-100 text-red-800' },
};

const CITIES = ['Berlin', 'Hamburg', 'Munich', 'Frankfurt'];

function relativeTime(iso: string, lang: string): string {
  const then = new Date(iso).getTime();
  const diff = Math.max(0, Date.now() - then);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return lang === 'en' ? 'just now' : lang === 'de' ? 'gerade eben' : 'только что';
  if (mins < 60) return lang === 'en' ? `${mins}m ago` : lang === 'de' ? `vor ${mins} Min` : `${mins} мин назад`;
  const h = Math.floor(mins / 60);
  if (h < 24) return lang === 'en' ? `${h}h ago` : lang === 'de' ? `vor ${h} Std` : `${h} ч назад`;
  const d = Math.floor(h / 24);
  return lang === 'en' ? `${d}d ago` : lang === 'de' ? `vor ${d} Tg` : `${d} д назад`;
}

function pickTitle(cat: Category | undefined, item: ServiceItem, lang: string): string {
  const meta = cat ? { ru: cat.titleRu, en: cat.titleEn, de: cat.titleDe } : item.categoryMeta
    ? { ru: item.categoryMeta.titleRu, en: item.categoryMeta.titleEn, de: item.categoryMeta.titleDe }
    : { ru: item.category, en: item.category, de: item.category };
  if (lang === 'en') return meta.en;
  if (lang === 'de') return meta.de;
  return meta.ru;
}

export default function ServiceMarketplacePage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, activeAccount } = useAuthStore();
  const lang = (i18n.language || 'ru').slice(0, 2);

  const isProvider = !!(
    user && (
      activeAccount?.kind === 'service_provider' ||
      activeAccount?.kind === 'inspector' ||
      user.role === 'provider_owner' ||
      user.role === 'provider_manager' ||
      user.role === 'inspector' ||
      user.role === 'admin'
    )
  );

  const [categories, setCategories] = useState<Category[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [items, setItems] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedCity, setSelectedCity] = useState<string | null>(null);
  const [selectedUrgency, setSelectedUrgency] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [bidTarget, setBidTarget] = useState<BidTarget | null>(null);
  const [recentlyBid, setRecentlyBid] = useState<Set<string>>(new Set());

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = { limit: 40, sort: 'smart' };
      if (selectedCategory) params.category = selectedCategory;
      if (selectedCity) params.city = selectedCity;
      if (selectedUrgency) params.urgency = selectedUrgency;
      if (query.trim()) params.q = query.trim();
      const { data } = await api.get('/marketplace/feed', { params });
      setItems(data.items || []);
    } catch (e: any) {
      setError(e?.response?.data?.message || e?.message || 'Failed to load feed');
    } finally {
      setLoading(false);
    }
  }, [selectedCategory, selectedCity, selectedUrgency, query]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [catsRes, statsRes] = await Promise.all([
          api.get('/marketplace/categories'),
          api.get('/marketplace/feed/stats'),
        ]);
        if (!alive) return;
        setCategories(catsRes.data.categories || []);
        setStats(statsRes.data || null);
      } catch (e) {
        // swallow — feed load will report a clearer error
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => { loadFeed(); }, [loadFeed]);

  const catByKey = useMemo(() => {
    const m: Record<string, Category> = {};
    categories.forEach(c => { m[c.key] = c; });
    return m;
  }, [categories]);

  const handleBid = (item: ServiceItem) => {
    if (!user) {
      navigate(`/login?next=${encodeURIComponent('/service-marketplace')}`);
      return;
    }
    if (!isProvider) {
      // Customer / dealer — direct them to creating their own request.
      navigate('/service-marketplace/new');
      return;
    }
    setBidTarget({
      id: item.id,
      title: item.title,
      category: item.category,
      city: item.city,
      urgency: item.urgency,
      budget: item.budget,
      categoryMeta: item.categoryMeta,
    });
  };

  const handleBidSuccess = () => {
    if (bidTarget) {
      setRecentlyBid((prev) => new Set(prev).add(bidTarget.id));
    }
    setBidTarget(null);
    loadFeed();
  };

  return (
    <div className="min-h-screen bg-white" data-testid="service-marketplace-page">
      {/* ── HERO ─── */}
      <section className="bg-gradient-to-br from-[#0b0b0d] to-[#1f1f23] text-white">
        <div className="mx-auto max-w-7xl px-4 md:px-6 py-12 md:py-16">
          <div className="grid gap-8 md:grid-cols-2 items-end">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-[var(--primary)]/15 text-[var(--primary)] px-3 py-1 text-xs font-bold uppercase tracking-wider mb-4">
                <Flame size={14} /> {t('biржа.live', { defaultValue: 'Live exchange' })}
              </div>
              <h1 className="text-4xl md:text-5xl font-extrabold leading-tight tracking-tight">
                {t('biржа.hero_title', { defaultValue: 'Биржа автоуслуг' })}
              </h1>
              <p className="mt-4 text-white/70 text-lg max-w-xl">
                {t('biржа.hero_sub', {
                  defaultValue:
                    'Прямые заявки от клиентов: ремонт, эвакуация, мойка, детейлинг, аккумулятор, запчасти, пригон, осмотр, подбор. Откликайтесь, выигрывайте торги, получайте выплаты через escrow.',
                })}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <a
                  href="#feed"
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--primary)] hover:bg-[#facc15] px-5 h-11 text-sm font-bold text-black"
                  data-testid="bирша-cta-feed"
                >
                  {t('biржа.browse_btn', { defaultValue: 'Смотреть открытые заявки' })} <ArrowRight size={16} />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      navigate(`/login?next=${encodeURIComponent('/service-marketplace/new')}`);
                    } else {
                      navigate('/service-marketplace/new');
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-white text-black hover:bg-gray-100 px-5 h-11 text-sm font-bold"
                  data-testid="bирша-cta-create"
                >
                  <Plus size={16} /> {t('biржа.create_request', { defaultValue: 'Подать заявку' })}
                </button>
                {!user && (
                  <a
                    href="/register?role=provider"
                    className="inline-flex items-center gap-2 rounded-lg border border-white/20 hover:bg-white/10 px-5 h-11 text-sm font-bold text-white"
                    data-testid="bирша-cta-become-provider"
                  >
                    {t('biржа.become_provider', { defaultValue: 'Стать исполнителем' })}
                  </a>
                )}
              </div>
            </div>

            {/* Stats strip */}
            {stats && (
              <div className="grid grid-cols-3 gap-3" data-testid="bирша-stats">
                <StatCard
                  value={stats.openRequests}
                  label={t('biржа.stat_open', { defaultValue: 'Открытых заявок' })}
                />
                <StatCard
                  value={stats.totalBids}
                  label={t('biржа.stat_bids', { defaultValue: 'Активных ставок' })}
                />
                <StatCard
                  value={stats.cities}
                  label={t('biржа.stat_cities', { defaultValue: 'Городов' })}
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ── CATEGORY ROW ─── */}
      <section className="border-b border-[var(--border)] bg-white sticky top-16 z-30">
        <div className="mx-auto max-w-7xl px-4 md:px-6 py-4 flex gap-2 overflow-x-auto" data-testid="bирша-category-row">
          <CategoryChip
            active={selectedCategory === null}
            onClick={() => setSelectedCategory(null)}
            icon={<Inbox size={18} />}
            label={t('biржа.cat_all', { defaultValue: 'Все' })}
            count={stats?.openRequests}
            testid="cat-all"
          />
          {categories.map(cat => (
            <CategoryChip
              key={cat.key}
              active={selectedCategory === cat.key}
              onClick={() => setSelectedCategory(cat.key)}
              icon={CATEGORY_ICONS[cat.key] || <span>{cat.emoji}</span>}
              label={lang === 'en' ? cat.titleEn : lang === 'de' ? cat.titleDe : cat.titleRu}
              count={stats?.byCategory?.[cat.key]}
              testid={`cat-${cat.key}`}
            />
          ))}
        </div>
      </section>

      {/* ── FILTERS ─── */}
      <section className="mx-auto max-w-7xl px-4 md:px-6 pt-5">
        <div className="flex flex-wrap items-center gap-3" data-testid="bирша-filters">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-2)]" />
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t('biржа.search_ph', { defaultValue: 'Поиск по заявкам…' }) as string}
              className="w-full h-11 pl-10 pr-3 rounded-lg border border-[var(--border)] bg-white text-sm outline-none focus:border-[var(--primary)]"
              data-testid="bирша-search-input"
            />
          </div>

          <SelectChip
            label={t('biржа.filter_city', { defaultValue: 'Город' })}
            value={selectedCity}
            options={CITIES.map(c => ({ value: c, label: c }))}
            onChange={setSelectedCity}
            testid="bирша-filter-city"
          />
          <SelectChip
            label={t('biржа.filter_urgency', { defaultValue: 'Срочность' })}
            value={selectedUrgency}
            options={Object.keys(URGENCY_LABEL).map(k => ({
              value: k,
              label: lang === 'en' ? URGENCY_LABEL[k].en : lang === 'de' ? URGENCY_LABEL[k].de : URGENCY_LABEL[k].ru,
            }))}
            onChange={setSelectedUrgency}
            testid="bирша-filter-urgency"
          />

          {(selectedCategory || selectedCity || selectedUrgency || query) && (
            <button
              onClick={() => { setSelectedCategory(null); setSelectedCity(null); setSelectedUrgency(null); setQuery(''); }}
              className="inline-flex items-center gap-1 h-11 px-3 text-sm text-[var(--text-2)] hover:text-[var(--text)]"
              data-testid="bирша-clear-filters"
            >
              <FilterIcon size={14} /> {t('biржа.clear', { defaultValue: 'Сбросить' })}
            </button>
          )}
        </div>
      </section>

      {/* ── FEED ─── */}
      <section id="feed" className="mx-auto max-w-7xl px-4 md:px-6 py-8">
        {loading && (
          <div className="py-20 flex justify-center" data-testid="bирша-loading">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--primary)]" />
          </div>
        )}

        {!loading && error && (
          <div className="py-12 text-center text-red-600 font-bold" data-testid="bирша-error">{error}</div>
        )}

        {!loading && !error && items.length === 0 && (
          <div className="py-20 text-center text-[var(--text-2)]" data-testid="bирша-empty">
            <Inbox size={32} className="mx-auto mb-3 opacity-50" />
            <div className="font-bold">{t('biржа.empty', { defaultValue: 'Нет открытых заявок по выбранным фильтрам' })}</div>
            <button
              onClick={() => { setSelectedCategory(null); setSelectedCity(null); setSelectedUrgency(null); setQuery(''); }}
              className="mt-4 text-sm text-[var(--primary)] hover:underline"
            >
              {t('biржа.reset_filters', { defaultValue: 'Сбросить фильтры' })}
            </button>
          </div>
        )}

        {!loading && !error && items.length > 0 && (
          <div className="grid gap-3" data-testid="bирша-feed-list">
            {items.map(item => {
              const cat = catByKey[item.category];
              const urg = URGENCY_LABEL[item.urgency] || URGENCY_LABEL.normal;
              const urgLabel = lang === 'en' ? urg.en : lang === 'de' ? urg.de : urg.ru;
              return (
                <article
                  key={item.id}
                  className="group rounded-xl border border-[var(--border)] bg-white p-4 md:p-5 hover:border-[var(--primary)] hover:shadow-lg transition"
                  data-testid={`bирша-card-${item.id}`}
                >
                  <div className="flex items-start gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[var(--primary)]/10 text-[var(--text)]">
                      {CATEGORY_ICONS[item.category] || <span className="text-2xl">{cat?.emoji}</span>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-2)]">
                          {pickTitle(cat, item, lang)}
                        </span>
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${urg.tone}`}>
                          {item.urgency !== 'normal' && <Flame size={10} />} {urgLabel}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--text-2)]">
                          <MapPin size={12} /> {item.city}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--text-2)]">
                          <Clock size={12} /> {relativeTime(item.createdAt, lang)}
                        </span>
                      </div>
                      <h3 className="font-bold text-base md:text-lg mb-1 truncate">{item.title}</h3>
                      <p className="text-sm text-[var(--text-2)] line-clamp-2">{item.description}</p>
                    </div>

                    <div className="text-right shrink-0">
                      {item.budget && (item.budget.min || item.budget.max) && (
                        <div className="font-extrabold text-lg">
                          {item.budget.min}{item.budget.max && item.budget.max !== item.budget.min ? `–${item.budget.max}` : ''} {item.budget.currency}
                        </div>
                      )}
                      <div className="text-xs text-[var(--text-2)] mt-1">
                        {item.bidsCount} {t('biржа.bids', { defaultValue: 'ставок' })}
                      </div>
                      <button
                        onClick={() => handleBid(item)}
                        disabled={recentlyBid.has(item.id)}
                        className="mt-3 inline-flex items-center gap-1 rounded-lg bg-black text-white px-4 h-9 text-xs font-bold hover:bg-[#1f2937] disabled:opacity-40 disabled:cursor-not-allowed"
                        data-testid={`bирша-bid-${item.id}`}
                      >
                        {recentlyBid.has(item.id)
                          ? t('biржа.bid_sent', { defaultValue: 'Ставка отправлена' })
                          : !user
                            ? t('biржа.login_to_bid', { defaultValue: 'Войти и откликнуться' })
                            : isProvider
                              ? t('biржа.respond', { defaultValue: 'Откликнуться' })
                              : t('biржа.create_request_short', { defaultValue: 'Подать свою заявку' })}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ── MOBILE APP NUDGE ─── */}
      <section className="bg-[var(--surface-soft)] border-y border-[var(--border)]">
        <div className="mx-auto max-w-7xl px-4 md:px-6 py-10 flex flex-wrap items-center gap-6 justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--primary)] text-black">
              <Smartphone size={22} />
            </div>
            <div>
              <div className="font-extrabold text-lg">
                {t('biржа.app_title', { defaultValue: 'Биржа всегда с собой — в мобильном приложении' })}
              </div>
              <div className="text-sm text-[var(--text-2)]">
                {t('biржа.app_sub', { defaultValue: 'Push-уведомления о новых заявках, авто-bid, гео-фильтр, чат с клиентом.' })}
              </div>
            </div>
          </div>
          <a
            href="/mobile-app"
            className="inline-flex items-center gap-2 rounded-lg bg-black text-white px-5 h-11 text-sm font-bold hover:bg-[#1f2937]"
            data-testid="bирша-app-cta"
          >
            {t('biржа.get_app', { defaultValue: 'Скачать приложение' })} <ArrowRight size={16} />
          </a>
        </div>
      </section>

      {bidTarget && (
        <BidModal
          target={bidTarget}
          lang={lang}
          onClose={() => setBidTarget(null)}
          onSuccess={handleBidSuccess}
        />
      )}
    </div>
  );
}

function StatCard({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-xl bg-white/10 backdrop-blur p-4 border border-white/10">
      <div className="text-3xl font-extrabold text-[var(--primary)]">{value}</div>
      <div className="text-xs text-white/70 mt-1">{label}</div>
    </div>
  );
}

function CategoryChip({
  active, onClick, icon, label, count, testid,
}: {
  active: boolean; onClick: () => void; icon: JSX.Element; label: string; count?: number; testid?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={[
        'inline-flex items-center gap-2 rounded-full px-4 h-10 text-sm font-bold whitespace-nowrap transition',
        active
          ? 'bg-black text-white border border-black'
          : 'bg-white text-[var(--text)] border border-[var(--border)] hover:border-black',
      ].join(' ')}
      data-testid={testid}
    >
      {icon}
      <span>{label}</span>
      {typeof count === 'number' && count > 0 && (
        <span className={`text-[10px] font-bold rounded-full px-1.5 py-0.5 ${active ? 'bg-white/20 text-white' : 'bg-[var(--primary)]/20 text-[var(--text)]'}`}>{count}</span>
      )}
    </button>
  );
}

function SelectChip({
  label, value, options, onChange, testid,
}: {
  label: string;
  value: string | null;
  options: { value: string; label: string }[];
  onChange: (v: string | null) => void;
  testid?: string;
}) {
  return (
    <select
      value={value || ''}
      onChange={e => onChange(e.target.value || null)}
      className="h-11 rounded-lg border border-[var(--border)] bg-white px-3 text-sm font-bold outline-none focus:border-[var(--primary)]"
      data-testid={testid}
    >
      <option value="">{label}</option>
      {options.map(o => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}
