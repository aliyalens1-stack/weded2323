// Ε.4 — Auto-Import status page (after submission)
// GET /api/auto-import/requests/{id} — returns full request with timeline events.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, CheckCircle2, Clock } from 'lucide-react';

interface AIRequest {
  id: string;
  userId: string;
  stage: string;
  car?: Record<string, unknown>;
  route?: Record<string, unknown>;
  budget?: Record<string, unknown>;
  timeline?: string;
  notes?: string | null;
  contact?: Record<string, unknown>;
  createdAt?: string;
  events?: Array<{ id: string; type: string; message?: string; createdAt: string }>;
  candidates?: unknown[];
  quote?: unknown;
}

const STAGE_LABEL: Record<string, string> = {
  new: 'Принято',
  reviewing: 'Менеджер рассматривает',
  sourcing: 'Подбор кандидатов',
  candidates_ready: 'Кандидаты готовы',
  inspecting: 'Осмотр',
  purchasing: 'Покупка',
  customs: 'Таможня',
  shipping: 'Доставка',
  delivered: 'Доставлено',
  cancelled: 'Отменено',
};

const STAGE_ORDER = ['new', 'reviewing', 'sourcing', 'candidates_ready', 'inspecting', 'purchasing', 'customs', 'shipping', 'delivered'];

export default function AutoImportStatusPage() {
  const { id } = useParams<{ id: string }>();
  const [req, setReq] = useState<AIRequest | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    const token = localStorage.getItem('token') || '';
    fetch(`/api/auto-import/requests/${id}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(setReq)
      .catch((e) => setError(e instanceof Error ? e.message : 'failed'));
  }, [id]);

  return (
    <div className="mx-auto max-w-3xl px-4 md:px-6 py-10" data-testid="auto-import-status-page">
      <Link
        to="/auto-import"
        className="inline-flex items-center gap-1 text-sm font-bold text-[var(--text-2)] hover:text-[var(--text)] mb-6"
      >
        <ArrowLeft size={16} /> Auto-Import
      </Link>

      {error && (
        <div className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)] px-4 py-3 text-sm font-bold mb-4">
          {error}
        </div>
      )}

      {!req && !error && (
        <div className="rounded-2xl border border-[var(--border)] bg-white p-10 text-center">
          <Loader2 size={28} className="mx-auto animate-spin text-[var(--primary-h)]" />
        </div>
      )}

      {req && (
        <>
          <header className="mb-6">
            <div className="text-xs font-bold uppercase text-[var(--primary-h)] mb-1">
              Auto-Import заявка
            </div>
            <h1 className="text-2xl font-extrabold mb-1">
              {(req.car as Record<string, unknown>)?.make as string || '—'}{' '}
              {(req.car as Record<string, unknown>)?.model as string || ''}
            </h1>
            <div className="text-xs text-[var(--text-2)]">
              Создана {req.createdAt ? new Date(req.createdAt).toLocaleString() : ''}
            </div>
          </header>

          {/* Stage progress */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-5 mb-5" data-testid="ai-stage-progress">
            <h2 className="text-sm font-bold uppercase text-[var(--text-2)] mb-3">Этап</h2>
            <div className="flex items-center justify-between gap-1 overflow-x-auto">
              {STAGE_ORDER.map((s, i) => {
                const currentIdx = STAGE_ORDER.indexOf(req.stage);
                const done = i <= currentIdx;
                const active = i === currentIdx;
                return (
                  <div key={s} className="flex flex-col items-center min-w-[70px]">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                        active
                          ? 'bg-[var(--primary)] text-black'
                          : done
                          ? 'bg-green-100 text-green-800'
                          : 'bg-gray-100 text-gray-400'
                      }`}
                    >
                      {done && !active ? <CheckCircle2 size={14} /> : i + 1}
                    </div>
                    <div className={`text-[10px] mt-1 text-center ${active ? 'font-bold' : 'text-[var(--text-2)]'}`}>
                      {STAGE_LABEL[s] || s}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Summary */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-5 mb-5">
            <h2 className="text-sm font-bold uppercase text-[var(--text-2)] mb-3">Параметры</h2>
            <div className="grid md:grid-cols-2 gap-3 text-sm">
              <Kv k="Откуда" v={
                Array.isArray((req.route as Record<string, unknown>)?.fromCountries)
                  ? ((req.route as Record<string, unknown>).fromCountries as string[]).join(', ').toUpperCase()
                  : '—'
              } />
              <Kv k="Куда" v={`${(req.route as Record<string, unknown>)?.toCountry as string || '—'} / ${(req.route as Record<string, unknown>)?.toCity as string || '—'}`} />
              <Kv k="Бюджет" v={`до ${(req.budget as Record<string, unknown>)?.max as number || '—'} EUR`} />
              <Kv k="Сроки" v={req.timeline || '—'} />
            </div>
          </section>

          {/* Timeline */}
          {req.events && req.events.length > 0 && (
            <section className="rounded-2xl border border-[var(--border)] bg-white p-5">
              <h2 className="text-sm font-bold uppercase text-[var(--text-2)] mb-3">События</h2>
              <ul className="space-y-3" data-testid="ai-timeline">
                {req.events.map((e) => (
                  <li key={e.id} className="flex items-start gap-3 text-sm">
                    <Clock size={14} className="text-[var(--text-2)] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="font-bold">{e.type}</div>
                      {e.message && <div className="text-[var(--text-2)] text-xs">{e.message}</div>}
                      <div className="text-[var(--text-2)] text-[10px] mt-0.5">
                        {new Date(e.createdAt).toLocaleString()}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(!req.events || req.events.length === 0) && (
            <div className="rounded-2xl border border-[var(--border)] bg-white p-5 text-sm text-[var(--text-2)] text-center">
              Заявка принята. Менеджер свяжется с вами в течение 24 часов.
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Kv({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-bold uppercase text-[var(--text-2)] mb-1">{k}</div>
      <div className="font-bold">{v}</div>
    </div>
  );
}
