import { useEffect, useState } from 'react';
import api from '../../services/api';

type Purchase = {
  id: string;
  providerSlug?: string;
  amount?: number;
  currency?: string;
  status?: string;
  createdAt?: string;
  expiresAt?: string;
  zone?: string;
};

export default function BoostAuditPage() {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [chronoFor, setChronoFor] = useState<{ id: string; events: any[] } | null>(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const params: Record<string, string | number> = { limit: 100 };
      if (statusFilter) params.status = statusFilter;
      const res = await api.get('/admin/boost/purchases', { params });
      setPurchases(res.data.purchases ?? []);
      setTotal(res.data.total ?? 0);
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Failed to load');
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [statusFilter]);

  async function disable(slug: string) {
    if (!confirm(`Disable all boost rules for provider ${slug}?`)) return;
    try { await api.post(`/admin/boost/${slug}/disable`, { reason: 'admin_disable' }); load(); }
    catch (e: any) { alert(e?.response?.data?.detail || 'Failed'); }
  }
  async function refund(id: string) {
    if (!confirm('Issue refund for this purchase?')) return;
    try { await api.post(`/admin/boost/purchases/${id}/refund`, { reason: 'admin_refund' }); load(); }
    catch (e: any) { alert(e?.response?.data?.detail || 'Failed'); }
  }
  async function loadChrono(id: string) {
    try {
      const res = await api.get(`/admin/boost/purchases/${id}/chronology`);
      setChronoFor({ id, events: res.data.events ?? [] });
    } catch (e: any) { alert(e?.response?.data?.detail || 'Failed'); }
  }

  return (
    <div className="p-6" data-testid="boost-audit-page">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-100">Boost Audit</h1>
        <p className="text-slate-400 text-sm mt-1">{total} boost purchase(s). Audit, disable, refund.</p>
      </header>

      <div className="flex gap-2 mb-4">
        {['', 'active', 'expired', 'refunded'].map((s) => (
          <button key={s || 'all'} onClick={() => setStatusFilter(s)} data-testid={`boost-filter-${s || 'all'}`}
            className={`px-3 py-1.5 rounded text-sm ${statusFilter === s ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>
            {s || 'all'}
          </button>
        ))}
        <button onClick={load} className="ml-auto px-3 py-1.5 rounded text-sm bg-slate-700 text-slate-200 hover:bg-slate-600">Refresh</button>
      </div>

      {error && <div className="bg-red-900/30 border border-red-700 text-red-200 p-3 rounded mb-4">{error}</div>}
      {loading ? <div className="text-slate-400">Loading…</div> : purchases.length === 0 ? (
        <div className="text-slate-500 p-8 text-center bg-slate-800/30 rounded" data-testid="boost-empty">No boost purchases for this filter.</div>
      ) : (
        <div className="overflow-x-auto bg-slate-800/40 rounded border border-slate-700">
          <table className="w-full text-sm">
            <thead className="bg-slate-800 text-slate-400 text-xs uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Provider</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2 text-left">Zone</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-left">Created</th>
                <th className="px-3 py-2 text-left">Expires</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {purchases.map((p) => (
                <tr key={p.id} className="border-t border-slate-700 hover:bg-slate-800/60">
                  <td className="px-3 py-2 text-slate-200">{p.providerSlug || '—'}</td>
                  <td className="px-3 py-2 text-right text-slate-200">{p.amount != null ? `${p.amount} ${p.currency || ''}` : '—'}</td>
                  <td className="px-3 py-2 text-slate-400">{p.zone || '—'}</td>
                  <td className="px-3 py-2"><span className={`px-2 py-0.5 text-xs rounded ${p.status === 'active' ? 'bg-emerald-900/40 text-emerald-300' : p.status === 'refunded' ? 'bg-orange-900/40 text-orange-300' : 'bg-slate-700 text-slate-400'}`}>{p.status || '—'}</span></td>
                  <td className="px-3 py-2 text-xs text-slate-400">{p.createdAt ? new Date(p.createdAt).toLocaleDateString() : '—'}</td>
                  <td className="px-3 py-2 text-xs text-slate-400">{p.expiresAt ? new Date(p.expiresAt).toLocaleDateString() : '—'}</td>
                  <td className="px-3 py-2 text-right space-x-2">
                    <button onClick={() => loadChrono(p.id)} data-testid={`boost-chrono-${p.id}`} className="px-2 py-1 text-xs bg-slate-700 text-slate-200 rounded hover:bg-slate-600">View</button>
                    {p.providerSlug && p.status === 'active' && (
                      <button onClick={() => disable(p.providerSlug!)} data-testid={`boost-disable-${p.id}`} className="px-2 py-1 text-xs bg-slate-700 text-orange-200 rounded hover:bg-slate-600">Disable</button>
                    )}
                    {p.status !== 'refunded' && (
                      <button onClick={() => refund(p.id)} data-testid={`boost-refund-${p.id}`} className="px-2 py-1 text-xs bg-red-900/50 text-red-200 rounded hover:bg-red-900">Refund</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {chronoFor && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50" onClick={() => setChronoFor(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-lg p-6 max-w-xl w-full" onClick={(e) => e.stopPropagation()}>
            <header className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-slate-100">Boost Chronology</h2>
              <button onClick={() => setChronoFor(null)} className="text-slate-400 hover:text-slate-200">✕</button>
            </header>
            <div className="space-y-3 max-h-96 overflow-auto">
              {chronoFor.events.length === 0 ? (
                <div className="text-slate-500">No events.</div>
              ) : chronoFor.events.map((e, i) => (
                <div key={i} className="flex gap-3 text-sm">
                  <div className="w-2 h-2 mt-2 rounded-full bg-amber-500"></div>
                  <div className="flex-1">
                    <div className="text-slate-200 font-medium">{e.kind}</div>
                    <div className="text-xs text-slate-400">{e.at ? new Date(e.at).toLocaleString() : '—'}</div>
                    {e.reason && <div className="text-xs text-slate-500 mt-1">Reason: {e.reason}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
