import { useEffect, useState } from 'react';
import api from '../../services/api';

type Bid = {
  id: string;
  requestId?: string;
  providerSlug?: string;
  amount?: number;
  currency?: string;
  status?: string;
  createdAt?: string;
  etaMin?: number;
  _suspiciousReason?: string;
};

const STATUS_FILTERS = ['all', 'active', 'accepted', 'withdrawn', 'expired', 'suspicious'] as const;
type StatusFilter = typeof STATUS_FILTERS[number];

export default function BidAuditPage() {
  const [bids, setBids] = useState<Bid[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = { limit: 100 };
      if (status !== 'all') params.status = status;
      const res = await api.get('/admin/bids', { params });
      setBids(res.data.bids ?? []);
      setTotal(res.data.total ?? 0);
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [status]);

  async function forceWithdraw(rid: string, bidId: string) {
    if (!confirm('Force-withdraw this bid?')) return;
    try {
      await api.post(`/admin/service-requests/${rid}/bids/${bidId}/withdraw`, { reason: 'admin_force_withdraw' });
      load();
    } catch (e: any) {
      alert(e?.response?.data?.detail || 'Withdraw failed');
    }
  }

  return (
    <div className="p-6" data-testid="bid-audit-page">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-100">Bid Audit</h1>
        <p className="text-slate-400 text-sm mt-1">
          Cross-request marketplace bid visibility. {total} total bid(s) matching filter.
        </p>
      </header>

      <div className="flex gap-2 mb-4" data-testid="bid-audit-filters">
        {STATUS_FILTERS.map((s) => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            data-testid={`bid-filter-${s}`}
            className={`px-3 py-1.5 rounded text-sm font-medium transition ${
              status === s ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {s}
          </button>
        ))}
        <button onClick={load} className="ml-auto px-3 py-1.5 rounded text-sm bg-slate-700 text-slate-200 hover:bg-slate-600" data-testid="bid-refresh">
          Refresh
        </button>
      </div>

      {error && <div className="bg-red-900/30 border border-red-700 text-red-200 p-3 rounded mb-4">{error}</div>}

      {status === 'suspicious' && (
        <div className="bg-amber-900/20 border border-amber-700 text-amber-200 p-3 rounded mb-4 text-xs" data-testid="bid-suspicious-hint">
          ℹ️ "Suspicious" filter is applied <strong>to current page slice only</strong> (limit {100}). To audit suspicious bids comprehensively, paginate through pages or use specific provider_slug filter.
        </div>
      )}

      {loading ? (
        <div className="text-slate-400" data-testid="bid-loading">Loading…</div>
      ) : bids.length === 0 ? (
        <div className="text-slate-500 p-8 text-center bg-slate-800/30 rounded" data-testid="bid-empty">
          No bids match current filter.
        </div>
      ) : (
        <div className="overflow-x-auto bg-slate-800/40 rounded border border-slate-700">
          <table className="w-full text-sm" data-testid="bid-table">
            <thead className="bg-slate-800 text-slate-400 text-xs uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Bid</th>
                <th className="px-3 py-2 text-left">Request</th>
                <th className="px-3 py-2 text-left">Provider</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2 text-right">ETA</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-left">Created</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {bids.map((b) => (
                <tr key={b.id} className="border-t border-slate-700 hover:bg-slate-800/60">
                  <td className="px-3 py-2 font-mono text-xs text-slate-300">{b.id.slice(0, 8)}…</td>
                  <td className="px-3 py-2 font-mono text-xs text-slate-300">{(b.requestId || '').toString().slice(0, 12)}…</td>
                  <td className="px-3 py-2 text-slate-200">{b.providerSlug || '—'}</td>
                  <td className="px-3 py-2 text-right text-slate-200">{b.amount != null ? `${b.amount} ${b.currency || ''}` : '—'}</td>
                  <td className="px-3 py-2 text-right text-slate-400">{b.etaMin != null ? `${b.etaMin}m` : '—'}</td>
                  <td className="px-3 py-2">
                    <span className={`px-2 py-0.5 text-xs rounded ${
                      b.status === 'accepted' ? 'bg-emerald-900/40 text-emerald-300' :
                      b.status === 'withdrawn' ? 'bg-slate-700 text-slate-400' :
                      b.status === 'expired' ? 'bg-orange-900/40 text-orange-300' :
                      'bg-sky-900/40 text-sky-300'
                    }`}>{b.status || 'unknown'}</span>
                    {b._suspiciousReason && (
                      <span className="ml-2 px-2 py-0.5 text-xs rounded bg-red-900/40 text-red-300" title={b._suspiciousReason}>
                        ⚠ {b._suspiciousReason}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-400">{b.createdAt ? new Date(b.createdAt).toLocaleString() : '—'}</td>
                  <td className="px-3 py-2 text-right">
                    {b.status === 'active' && b.requestId && (
                      <button
                        onClick={() => forceWithdraw(String(b.requestId), b.id)}
                        data-testid={`bid-withdraw-${b.id}`}
                        className="px-2 py-1 text-xs bg-red-900/50 hover:bg-red-900 text-red-200 rounded"
                      >
                        Force Close
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
