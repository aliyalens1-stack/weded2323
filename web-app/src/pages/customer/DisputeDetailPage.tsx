// Ε.3 — Customer/Provider Dispute detail
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, AlertTriangle, Clock, CheckCircle2, Loader2 } from 'lucide-react';

interface Dispute {
  id: string;
  requestId: string;
  paymentId: string;
  customerId: string;
  providerId: string;
  openedBy: string;
  openedByRole: 'customer' | 'provider';
  reason: string;
  description?: string | null;
  status: 'open' | 'in_review' | 'resolved';
  amount?: number | null;
  currency?: string;
  openedAt: string;
  resolvedAt: string | null;
  resolution?: 'release_to_provider' | 'partial_refund' | 'full_refund' | null;
  partialRefundPercent?: number | null;
  adminNote?: string | null;
  payoutAmount?: number | null;
  refundAmount?: number | null;
}

const REASON_LABEL: Record<string, string> = {
  not_completed: 'Работа не выполнена',
  quality_issue: 'Качество работы',
  no_show: 'Неявка',
  overcharge: 'Завышение цены',
  damage: 'Повреждение',
  wrong_service: 'Не та услуга',
  communication: 'Проблемы связи',
  other: 'Другое',
};

const RESOLUTION_LABEL: Record<string, string> = {
  release_to_provider: 'Решено в пользу исполнителя — выплата произведена',
  partial_refund: 'Частичный возврат',
  full_refund: 'Полный возврат клиенту',
};

export default function DisputeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Dispute | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    const token = localStorage.getItem('token') || '';
    fetch(`/api/disputes/${id}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => setD(data as Dispute))
      .catch((e) => setError(e instanceof Error ? e.message : 'failed'));
  }, [id]);

  return (
    <div className="mx-auto max-w-3xl px-4 md:px-6 py-10" data-testid="dispute-detail-page">
      <Link
        to="/dashboard/disputes"
        className="inline-flex items-center gap-1 text-sm font-bold text-[var(--text-2)] hover:text-[var(--text)] mb-6"
      >
        <ArrowLeft size={16} /> Все споры
      </Link>

      {error && (
        <div
          className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)] px-4 py-3 text-sm font-bold mb-4"
          data-testid="dispute-detail-error"
        >
          {error}
        </div>
      )}

      {!d && !error && (
        <div className="rounded-2xl border border-[var(--border)] bg-white p-10 text-center">
          <Loader2 size={28} className="mx-auto animate-spin mb-3 text-[var(--primary-h)]" />
          <p className="text-sm text-[var(--text-2)]">Загружаем…</p>
        </div>
      )}

      {d && (
        <article
          className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-[var(--shadow-card)]"
          data-testid="dispute-detail-card"
        >
          <header className="flex items-start justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <AlertTriangle
                  size={20}
                  className={d.status === 'resolved' ? 'text-green-600' : 'text-yellow-600'}
                />
                <h1 className="text-2xl font-extrabold" data-testid="dispute-title">
                  {REASON_LABEL[d.reason] || d.reason}
                </h1>
              </div>
              <div className="text-xs text-[var(--text-2)]">
                Спор открыт {new Date(d.openedAt).toLocaleString()} стороной «{d.openedByRole === 'customer' ? 'клиент' : 'исполнитель'}»
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded text-xs font-bold uppercase ${
                d.status === 'resolved'
                  ? 'bg-green-100 text-green-900'
                  : d.status === 'in_review'
                  ? 'bg-blue-100 text-blue-900'
                  : 'bg-yellow-100 text-yellow-900'
              }`}
              data-testid="dispute-status"
            >
              {d.status}
            </span>
          </header>

          {d.description && (
            <section className="mb-5">
              <h3 className="text-xs font-bold uppercase text-[var(--text-2)] mb-1">Описание</h3>
              <p className="text-sm whitespace-pre-line">{d.description}</p>
            </section>
          )}

          <section className="grid grid-cols-2 gap-4 mb-5">
            <div>
              <div className="text-xs font-bold uppercase text-[var(--text-2)] mb-1">Заявка</div>
              <Link
                to={`/dashboard/requests/${d.requestId}`}
                className="text-sm font-mono text-[var(--primary-h)] hover:underline"
              >
                {d.requestId.slice(0, 12)}…
              </Link>
            </div>
            <div>
              <div className="text-xs font-bold uppercase text-[var(--text-2)] mb-1">Сумма эскроу</div>
              <div className="text-sm font-bold">
                {d.amount != null ? `${d.amount} ${d.currency || 'EUR'}` : '—'}
              </div>
            </div>
          </section>

          {d.status !== 'resolved' && (
            <div
              className="rounded-xl border border-yellow-200 bg-yellow-50 p-4 text-sm text-yellow-900 flex items-start gap-2"
              data-testid="dispute-pending-banner"
            >
              <Clock size={18} className="flex-shrink-0 mt-0.5" />
              <div>
                <strong>Эскроу заморожен.</strong> Администратор рассматривает обращение и
                свяжется с обеими сторонами. Среднее время решения — 24–48 часов.
              </div>
            </div>
          )}

          {d.status === 'resolved' && d.resolution && (
            <div
              className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-900"
              data-testid="dispute-resolved-block"
            >
              <div className="flex items-start gap-2 mb-2">
                <CheckCircle2 size={18} className="flex-shrink-0 mt-0.5" />
                <strong>{RESOLUTION_LABEL[d.resolution] || d.resolution}</strong>
              </div>
              <div className="text-xs space-y-1">
                {d.refundAmount != null && d.refundAmount > 0 && (
                  <div>Возврат клиенту: <strong>{d.refundAmount} {d.currency || 'EUR'}</strong></div>
                )}
                {d.payoutAmount != null && d.payoutAmount > 0 && (
                  <div>Выплата исполнителю: <strong>{d.payoutAmount} {d.currency || 'EUR'}</strong></div>
                )}
                {d.partialRefundPercent != null && (
                  <div>Процент возврата: {d.partialRefundPercent}%</div>
                )}
                {d.adminNote && <div className="italic">Комментарий администратора: {d.adminNote}</div>}
                {d.resolvedAt && <div>Решено: {new Date(d.resolvedAt).toLocaleString()}</div>}
              </div>
            </div>
          )}
        </article>
      )}
    </div>
  );
}
