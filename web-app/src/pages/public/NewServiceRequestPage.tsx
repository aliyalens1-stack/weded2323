/**
 * NewServiceRequestPage — customer creates a service request on the
 * exchange. POST /api/service-requests (auth required).
 *
 * Two-step: pick category → fill details (description / city / urgency /
 * budget). After success, redirect to /service-marketplace so the user
 * sees their request live and bids arriving.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, ArrowRight, CheckCircle2, AlertCircle, Loader2,
  Wrench, Truck, Droplets, Sparkles, BatteryCharging, Package,
  ShieldCheck, Target,
} from 'lucide-react';
import api from '../../services/api';
import { useAuthStore } from '../../stores/authStore';

type Category = {
  key: string;
  titleRu: string; titleEn: string; titleDe: string;
  emoji: string; minBudget: number; currency: string;
};

const ICONS: Record<string, JSX.Element> = {
  repair: <Wrench size={22} />, tow: <Truck size={22} />, wash: <Droplets size={22} />,
  detailing: <Sparkles size={22} />, battery: <BatteryCharging size={22} />, parts: <Package size={22} />,
  delivery: <Truck size={22} />, inspection: <ShieldCheck size={22} />, car_selection: <Target size={22} />,
};

const CITIES = ['Berlin', 'Hamburg', 'Munich', 'Frankfurt'];

export default function NewServiceRequestPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, token } = useAuthStore();
  const lang = (i18n.language || 'ru').slice(0, 2);

  const [categories, setCategories] = useState<Category[]>([]);
  const [step, setStep] = useState<1 | 2>(1);

  const [category, setCategory] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [city, setCity] = useState<string>('Berlin');
  const [urgency, setUrgency] = useState<'normal' | 'urgent' | 'emergency'>('normal');
  const [budgetMin, setBudgetMin] = useState<number | ''>('');
  const [budgetMax, setBudgetMax] = useState<number | ''>('');
  const [contactPhone, setContactPhone] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      navigate(`/login?next=${encodeURIComponent('/service-marketplace/new')}`, { replace: true });
    }
  }, [token, navigate]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data } = await api.get('/marketplace/categories');
        if (alive) setCategories(data.categories || []);
      } catch (e) {
        // best-effort
      }
    })();
    return () => { alive = false; };
  }, []);

  const meta = useMemo(() => categories.find(c => c.key === category), [categories, category]);

  function pickName(c: Category): string {
    if (lang === 'en') return c.titleEn;
    if (lang === 'de') return c.titleDe;
    return c.titleRu;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!category || description.trim().length < 3) {
      setError(t('newReq.error_incomplete', { defaultValue: 'Заполните категорию и описание' }) as string);
      return;
    }
    const budget = (typeof budgetMin === 'number' || typeof budgetMax === 'number')
      ? {
          min: typeof budgetMin === 'number' ? budgetMin : undefined,
          max: typeof budgetMax === 'number' ? budgetMax : undefined,
          currency: 'EUR',
        }
      : undefined;
    setSubmitting(true);
    try {
      await api.post('/service-requests', {
        category,
        title: title.trim() || undefined,
        description: description.trim(),
        city,
        urgency,
        budget,
        contactPhone: contactPhone.trim() || undefined,
      });
      navigate('/service-marketplace?created=1', { replace: true });
    } catch (err: any) {
      const detail = err?.response?.data?.detail || err?.response?.data?.message || err?.message;
      setError(typeof detail === 'string' ? detail : t('newReq.error_generic', { defaultValue: 'Не удалось создать заявку' }) as string);
    } finally {
      setSubmitting(false);
    }
  }

  if (!user) return null;

  return (
    <div className="min-h-screen bg-white" data-testid="new-service-request-page">
      {/* HEADER */}
      <section className="border-b border-[var(--border)] bg-white">
        <div className="mx-auto max-w-3xl px-4 md:px-6 py-6 flex items-center gap-3">
          <button
            onClick={() => step === 2 ? setStep(1) : navigate('/service-marketplace')}
            className="h-9 w-9 rounded-lg hover:bg-[var(--surface-soft)] flex items-center justify-center"
            aria-label={t('common.back', { defaultValue: 'Назад' }) as string}
            data-testid="newReq-back"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">
              {t('newReq.title', { defaultValue: 'Новая заявка в бирже' })}
            </h1>
            <p className="text-sm text-[var(--text-2)]">
              {step === 1
                ? t('newReq.step1', { defaultValue: 'Шаг 1 из 2 — выберите категорию' })
                : t('newReq.step2', { defaultValue: 'Шаг 2 из 2 — детали заявки' })}
            </p>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-3xl px-4 md:px-6 py-8">
        {step === 1 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="newReq-categories">
            {categories.map(c => (
              <button
                key={c.key}
                onClick={() => { setCategory(c.key); setStep(2); }}
                className={[
                  'rounded-xl border bg-white p-4 text-left hover:border-black hover:shadow-md transition flex flex-col gap-3',
                  category === c.key ? 'border-black ring-2 ring-black/10' : 'border-[var(--border)]',
                ].join(' ')}
                data-testid={`newReq-cat-${c.key}`}
              >
                <div className="flex items-center gap-3">
                  <div className="h-11 w-11 rounded-lg bg-[var(--primary)]/15 flex items-center justify-center">
                    {ICONS[c.key] || <span className="text-2xl">{c.emoji}</span>}
                  </div>
                  <div className="font-extrabold">{pickName(c)}</div>
                </div>
                <div className="text-xs text-[var(--text-2)]">
                  {t('newReq.min_budget', { defaultValue: 'Мин. бюджет' })}: {c.minBudget} {c.currency}
                </div>
              </button>
            ))}
          </div>
        )}

        {step === 2 && (
          <form onSubmit={handleSubmit} className="space-y-5" data-testid="newReq-form">
            {meta && (
              <div className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                <div className="h-10 w-10 rounded-lg bg-[var(--primary)]/15 flex items-center justify-center">
                  {ICONS[meta.key] || <span className="text-2xl">{meta.emoji}</span>}
                </div>
                <div>
                  <div className="font-extrabold">{pickName(meta)}</div>
                  <div className="text-xs text-[var(--text-2)]">
                    {t('newReq.min_budget', { defaultValue: 'Мин. бюджет' })}: {meta.minBudget} {meta.currency}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="ml-auto text-xs font-bold text-[var(--text-2)] hover:text-[var(--text)] underline"
                  data-testid="newReq-change-category"
                >
                  {t('newReq.change_category', { defaultValue: 'Сменить' })}
                </button>
              </div>
            )}

            <label className="block">
              <span className="text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
                {t('newReq.title_field', { defaultValue: 'Заголовок (необязательно)' })}
              </span>
              <input
                type="text"
                value={title}
                onChange={e => setTitle(e.target.value)}
                maxLength={120}
                placeholder={t('newReq.title_ph', { defaultValue: 'Коротко: что нужно' }) as string}
                className="mt-1 w-full h-11 rounded-lg border border-[var(--border)] bg-white px-3 text-base outline-none focus:border-[var(--primary)]"
                data-testid="newReq-title"
              />
            </label>

            <label className="block">
              <span className="text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
                {t('newReq.description', { defaultValue: 'Описание' })} *
              </span>
              <textarea
                value={description}
                onChange={e => setDescription(e.target.value)}
                rows={4}
                minLength={3}
                maxLength={2000}
                placeholder={t('newReq.description_ph', { defaultValue: 'Что делаем, какая машина, когда, нюансы.' }) as string}
                required
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--primary)] resize-y"
                data-testid="newReq-description"
              />
              <div className="text-[10px] text-[var(--text-2)] mt-1 text-right">{description.length}/2000</div>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
                  {t('newReq.city', { defaultValue: 'Город' })} *
                </span>
                <select
                  value={city}
                  onChange={e => setCity(e.target.value)}
                  className="mt-1 w-full h-11 rounded-lg border border-[var(--border)] bg-white px-3 text-base font-bold outline-none focus:border-[var(--primary)]"
                  data-testid="newReq-city"
                >
                  {CITIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
                  {t('newReq.urgency', { defaultValue: 'Срочность' })}
                </span>
                <select
                  value={urgency}
                  onChange={e => setUrgency(e.target.value as any)}
                  className="mt-1 w-full h-11 rounded-lg border border-[var(--border)] bg-white px-3 text-base font-bold outline-none focus:border-[var(--primary)]"
                  data-testid="newReq-urgency"
                >
                  <option value="normal">{t('newReq.urg_normal', { defaultValue: 'Обычная' })}</option>
                  <option value="urgent">{t('newReq.urg_urgent', { defaultValue: 'Срочно' })}</option>
                  <option value="emergency">{t('newReq.urg_emergency', { defaultValue: 'Аварийно' })}</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
                  {t('newReq.budget_min', { defaultValue: 'Бюджет от, EUR' })}
                </span>
                <input
                  type="number"
                  min={1}
                  value={budgetMin}
                  onChange={e => setBudgetMin(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder={meta ? String(meta.minBudget) : '—'}
                  className="mt-1 w-full h-11 rounded-lg border border-[var(--border)] bg-white px-3 text-base outline-none focus:border-[var(--primary)]"
                  data-testid="newReq-budget-min"
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
                  {t('newReq.budget_max', { defaultValue: 'Бюджет до, EUR' })}
                </span>
                <input
                  type="number"
                  min={1}
                  value={budgetMax}
                  onChange={e => setBudgetMax(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="—"
                  className="mt-1 w-full h-11 rounded-lg border border-[var(--border)] bg-white px-3 text-base outline-none focus:border-[var(--primary)]"
                  data-testid="newReq-budget-max"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
                {t('newReq.phone', { defaultValue: 'Телефон (откроется исполнителю после оплаты)' })}
              </span>
              <input
                type="tel"
                value={contactPhone}
                onChange={e => setContactPhone(e.target.value)}
                maxLength={32}
                placeholder="+49 …"
                className="mt-1 w-full h-11 rounded-lg border border-[var(--border)] bg-white px-3 text-base outline-none focus:border-[var(--primary)]"
                data-testid="newReq-phone"
              />
            </label>

            {error && (
              <div className="flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-800" data-testid="newReq-error">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="rounded-lg bg-[var(--primary)]/10 border border-[var(--primary)]/30 px-4 py-3 text-sm flex items-start gap-2">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--text)]" />
              <span>
                {t('newReq.escrow_hint', { defaultValue: 'После выбора bid вы оплачиваете через escrow. Деньги фиксируются на платформе, исполнителю выплачиваются только после завершения работы.' })}
              </span>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/service-marketplace')}
                disabled={submitting}
                className="flex-1 h-12 rounded-lg border border-[var(--border)] text-sm font-bold hover:bg-[var(--surface-soft)] disabled:opacity-50"
              >
                {t('common.cancel', { defaultValue: 'Отмена' })}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 h-12 rounded-lg bg-[var(--primary)] text-black text-sm font-bold hover:bg-[#facc15] flex items-center justify-center gap-2 disabled:opacity-50"
                data-testid="newReq-submit"
              >
                {submitting && <Loader2 size={16} className="animate-spin" />}
                {t('newReq.publish', { defaultValue: 'Опубликовать заявку' })} <ArrowRight size={16} />
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
