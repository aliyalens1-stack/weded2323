/**
 * BidModal — provider's inline bid form on /service-marketplace.
 *
 * POST /api/provider/service-requests/{id}/bids
 * Body: { price, currency, message, etaMinutes? }
 *
 * Mirrors the mobile Expo BidSheet so providers can respond without
 * leaving the public exchange page.
 */
import { useState, useEffect, useRef } from 'react';
import { X, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';

export type BidTarget = {
  id: string;
  title: string;
  category: string;
  city: string;
  urgency: string;
  budget?: { min?: number; max?: number; currency: string };
  categoryMeta?: { titleRu: string; titleEn: string; titleDe: string; emoji: string };
};

export default function BidModal({
  target, lang, onClose, onSuccess,
}: {
  target: BidTarget;
  lang: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { t } = useTranslation();
  const initialPrice = target.budget?.min ? Math.round((target.budget.min + (target.budget.max || target.budget.min)) / 2) : '';

  const [price, setPrice] = useState<number | ''>(initialPrice as any);
  const [eta, setEta] = useState<number | ''>(60);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  // ESC + click-outside close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !submitting) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [submitting, onClose]);

  const catTitle = lang === 'en' ? target.categoryMeta?.titleEn
    : lang === 'de' ? target.categoryMeta?.titleDe
    : target.categoryMeta?.titleRu;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (typeof price !== 'number' || price < 1) {
      setError(t('bid.error_price', { defaultValue: 'Укажите цену в евро' }) as string);
      return;
    }
    if (message.trim().length < 3) {
      setError(t('bid.error_message', { defaultValue: 'Опишите коротко, что готовы сделать' }) as string);
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/provider/service-requests/${target.id}/bids`, {
        price,
        currency: target.budget?.currency || 'EUR',
        message: message.trim(),
        etaMinutes: typeof eta === 'number' ? eta : undefined,
      });
      setDone(true);
      setTimeout(() => onSuccess(), 1200);
    } catch (err: any) {
      const detail = err?.response?.data?.detail || err?.response?.data?.message || err?.message;
      setError(typeof detail === 'string' ? detail : t('bid.error_generic', { defaultValue: 'Не удалось отправить ставку' }) as string);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      data-testid="bid-modal"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden"
      >
        <header className="flex items-start justify-between p-5 border-b border-[var(--border)]">
          <div className="min-w-0 pr-4">
            <div className="text-xs uppercase tracking-wider font-bold text-[var(--text-2)]">
              {catTitle} · {target.city}
            </div>
            <h2 className="font-extrabold text-lg mt-1 truncate">{target.title}</h2>
            {target.budget && (target.budget.min || target.budget.max) && (
              <div className="text-xs text-[var(--text-2)] mt-1">
                {t('bid.client_budget', { defaultValue: 'Бюджет клиента' })}:{' '}
                <span className="font-bold text-[var(--text)]">
                  {target.budget.min}{target.budget.max && target.budget.max !== target.budget.min ? `–${target.budget.max}` : ''} {target.budget.currency}
                </span>
              </div>
            )}
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="h-9 w-9 rounded-lg hover:bg-[var(--surface-soft)] flex items-center justify-center shrink-0 disabled:opacity-50"
            aria-label={t('common.close', { defaultValue: 'Закрыть' }) as string}
            data-testid="bid-modal-close"
          >
            <X size={18} />
          </button>
        </header>

        {done ? (
          <div className="p-8 text-center" data-testid="bid-modal-success">
            <CheckCircle2 size={48} className="text-emerald-500 mx-auto mb-3" />
            <div className="font-extrabold text-lg">
              {t('bid.success', { defaultValue: 'Ставка отправлена' })}
            </div>
            <div className="text-sm text-[var(--text-2)] mt-1">
              {t('bid.success_sub', { defaultValue: 'Клиент увидит её в течение нескольких секунд.' })}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
                  {t('bid.price', { defaultValue: 'Цена' })} ({target.budget?.currency || 'EUR'})
                </span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={price}
                  onChange={(e) => setPrice(e.target.value === '' ? '' : Number(e.target.value))}
                  className="mt-1 w-full h-11 rounded-lg border border-[var(--border)] bg-white px-3 text-base font-bold outline-none focus:border-[var(--primary)]"
                  required
                  data-testid="bid-modal-price"
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
                  {t('bid.eta', { defaultValue: 'ETA, мин' })}
                </span>
                <input
                  type="number"
                  min={5}
                  max={10080}
                  step={5}
                  value={eta}
                  onChange={(e) => setEta(e.target.value === '' ? '' : Number(e.target.value))}
                  className="mt-1 w-full h-11 rounded-lg border border-[var(--border)] bg-white px-3 text-base font-bold outline-none focus:border-[var(--primary)]"
                  data-testid="bid-modal-eta"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
                {t('bid.message', { defaultValue: 'Сообщение клиенту' })}
              </span>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                maxLength={1000}
                placeholder={t('bid.message_ph', { defaultValue: 'Коротко: что включено, когда сможете, опыт.' }) as string}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--primary)] resize-y"
                required
                data-testid="bid-modal-message"
              />
              <div className="text-[10px] text-[var(--text-2)] mt-1 text-right">{message.length}/1000</div>
            </label>

            {error && (
              <div className="flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-800" data-testid="bid-modal-error">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="flex-1 h-12 rounded-lg border border-[var(--border)] text-sm font-bold hover:bg-[var(--surface-soft)] disabled:opacity-50"
              >
                {t('common.cancel', { defaultValue: 'Отмена' })}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 h-12 rounded-lg bg-black text-white text-sm font-bold hover:bg-[#1f2937] flex items-center justify-center gap-2 disabled:opacity-50"
                data-testid="bid-modal-submit"
              >
                {submitting && <Loader2 size={16} className="animate-spin" />}
                {t('bid.submit', { defaultValue: 'Отправить ставку' })}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
