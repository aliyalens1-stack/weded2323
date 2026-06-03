// Ε.3 — Customer/Provider Disputes list
// Reads GET /api/disputes/my (returns array of dispute docs).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ChevronRight, Loader2, Inbox } from 'lucide-react';

interface Dispute {
  id: string;
  requestId: string;
  reason: string;
  status: 'open' | 'in_review' | 'resolved' | string;
  openedAt: string;
  resolvedAt: string | null;
  amount?: number | null;
  currency?: string;
  openedByRole?: 'customer' | 'provider';
  description?: string | null;
  resolution?: string | null;
}

const STATUS_STYLE: Record<string, string> = {
  open: 'bg-yellow-100 text-yellow-900',
  in_review: 'bg-blue-100 text-blue-900',
  resolved: 'bg-green-100 text-green-900',
};

export default function DisputesListPage() {
  const { t } = useTranslation();
  const [items, setItems] = useState<Dispute[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('token') || '';
    fetch('/api/disputes/my', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => setItems(Array.isArray(d) ? d : []))
      .catch((e) => setError(e instanceof Error ? e.message : 'failed'));
  }, []);

  return (
    <div className="mx-auto max-w-3xl px-4 md:px-6 py-10" data-testid="disputes-list-page">
      <h1 className="text-3xl font-extrabold mb-2" data-testid="disputes-title">
        {t('dispute.title')}
      </h1>
      <p className="text-sm text-[var(--text-2)] mb-6">
        {t('dispute.subtitle')}
      </p>

      {error && (
        <div
          className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)] px-4 py-3 text-sm font-bold mb-4"
          data-testid="disputes-error"
        >
          {error}
        </div>
      )}

      {!items && !error && (
        <div
          className="rounded-2xl border border-[var(--border)] bg-white p-10 text-center"
          data-testid="disputes-loading"
        >
          <Loader2 size={28} className="mx-auto animate-spin mb-3 text-[var(--primary-h)]" />
          <p className="text-sm text-[var(--text-2)]">{t('dispute.loading')}</p>
        </div>
      )}

      {items && items.length === 0 && (
        <div
          className="rounded-2xl border border-[var(--border)] bg-white p-10 text-center"
          data-testid="disputes-empty"
        >
          <Inbox size={32} className="mx-auto mb-3 text-[var(--text-2)]" />
          <h3 className="text-lg font-extrabold mb-1">{t('dispute.empty_title')}</h3>
          <p className="text-sm text-[var(--text-2)]">
            {t('dispute.empty_body')}
          </p>
        </div>
      )}

      {items && items.length > 0 && (
        <div className="grid gap-3" data-testid="disputes-list">
          {items.map((d) => (
            <Link
              key={d.id}
              to={`/dashboard/disputes/${d.id}`}
              className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[var(--shadow-card)] hover:border-[var(--primary)] transition flex items-start justify-between gap-3"
              data-testid={`dispute-card-${d.id}`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <AlertTriangle
                    size={16}
                    className={
                      d.status === 'resolved'
                        ? 'text-green-600'
                        : 'text-yellow-600'
                    }
                  />
                  <span className="text-sm font-bold">
                    {t(`dispute.reason.${d.reason}`, d.reason)}
                  </span>
                  <span
                    className={`ml-1 px-2 py-0.5 rounded text-xs font-bold uppercase ${
                      STATUS_STYLE[d.status] || 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {d.status}
                  </span>
                </div>
                {d.description && (
                  <div className="text-xs text-[var(--text-2)] mb-2 truncate">
                    {d.description}
                  </div>
                )}
                <div className="text-xs text-[var(--text-2)] flex items-center gap-3 flex-wrap">
                  <span>Заявка: <code className="font-mono">{d.requestId.slice(0, 8)}…</code></span>
                  {d.amount != null && (
                    <span>
                      Сумма: <strong>{d.amount} {d.currency || 'EUR'}</strong>
                    </span>
                  )}
                  <span>Открыт: {new Date(d.openedAt).toLocaleString()}</span>
                </div>
              </div>
              <ChevronRight size={18} className="text-[var(--text-2)] mt-1 flex-shrink-0" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
