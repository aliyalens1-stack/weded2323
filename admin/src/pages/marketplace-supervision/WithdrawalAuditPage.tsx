import { useEffect, useState } from 'react';
import api from '../../services/api';

type Payout = {
  id: string;
  providerSlug?: string;
  providerId?: string;
  amount?: number;
  currency?: string;
  status?: string;
  requestedAt?: string;
  approvedAt?: string;
  paidAt?: string;
  cancelledAt?: string;
  failedAt?: string;
  reason?: string;
};

const STATUS_TABS = ['all', 'requested', 'approved', 'paid', 'cancelled', 'failed'] as const;

export default function WithdrawalAuditPage() {
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<typeof STATUS_TABS[number]>('all');

  async function load() {
    setLoading(true); setError(null);
    try {
      const params: Record<string, string | number> = { limit: 100 };
      if (tab !== 'all') params.status = tab;
      const res = await api.get('/admin/payouts', { params });
      const arr = res.data.payouts ?? res.data.items ?? res.data ?? [];
      setPayouts(Array.isArray(arr) ? arr : []);
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Failed to load');
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [tab]);

  async function act(id: string, action: 'approve' | 'hold' | 'release') {
    if (!confirm(`${action} payout ${id.slice(0, 8)}?`)) return;
    try { await api.post(`/admin/payouts/${id}/${action}`); load(); }
    catch (e: any) { alert(e?.response?.data?.detail || `Failed: ${action}`); }
  }

  return (
    <div className="p-6" data-testid="withdrawal-audit-page">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-100">Withdrawal Audit</h1>
        <p className="text-slate-400 text-sm mt-1">Provider payouts — requested / approved / paid / cancelled / failed.</p>
      </header>

      <div className="flex gap-2 mb-4">
        {STATUS_TABS.map((s) => (
          <button key={s} onClick={() => setTab(s)} data-testid={`withdrawal-tab-${s}`}
            className={`px-3 py-1.5 rounded text-sm ${tab === s ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>
            {s}
          </button>
        ))}
        <button onClick={load} className="ml-auto px-3 py-1.5 rounded text-sm bg-slate-700 text-slate-200 hover:bg-slate-600">Refresh</button>
      </div>

      {error && <div className="bg-red-900/30 border border-red-700 text-red-200 p-3 rounded mb-4">{error}</div>}
      {loading ? <div className="text-slate-400">Loading…</div> : payouts.length === 0 ? (
        <div className="text-slate-500 p-8 text-center bg-slate-800/30 rounded" data-testid="withdrawal-empty">No payouts for this filter.</div>
      ) : (
        <div className="overflow-x-auto bg-slate-800/40 rounded border border-slate-700">
          <table className="w-full text-sm">
            <thead className="bg-slate-800 text-slate-400 text-xs uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Payout</th>
                <th className="px-3 py-2 text-left">Provider</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-left">Requested</th>
                <th className="px-3 py-2 text-left">Paid</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {payouts.map((p) => (
                <tr key={p.id} className="border-t border-slate-700 hover:bg-slate-800/60">
                  <td className="px-3 py-2 font-mono text-xs text-slate-300">{p.id.slice(0, 8)}…</td>
                  <td className="px-3 py-2 text-slate-200">{p.providerSlug || p.providerId || '—'}</td>
                  <td className="px-3 py-2 text-right text-slate-200">{p.amount != null ? `${p.amount} ${p.currency || ''}` : '—'}</td>
                  <td className="px-3 py-2"><span className={`px-2 py-0.5 text-xs rounded ${
                    p.status === 'paid' ? 'bg-emerald-900/40 text-emerald-300' :
                    p.status === 'approved' ? 'bg-sky-900/40 text-sky-300' :
                    p.status === 'failed' ? 'bg-red-900/40 text-red-300' :
                    p.status === 'cancelled' ? 'bg-slate-700 text-slate-400' :
                    'bg-amber-900/40 text-amber-300'
                  }`}>{p.status || '—'}</span></td>
                  <td className="px-3 py-2 text-xs text-slate-400">{p.requestedAt ? new Date(p.requestedAt).toLocaleDateString() : '—'}</td>
                  <td className="px-3 py-2 text-xs text-slate-400">{p.paidAt ? new Date(p.paidAt).toLocaleDateString() : '—'}</td>
                  <td className="px-3 py-2 text-right space-x-1">
                    {p.status === 'requested' && (
                      <>
                        <button onClick={() => act(p.id, 'approve')} data-testid={`wd-approve-${p.id}`} className="px-2 py-1 text-xs bg-emerald-900/50 text-emerald-200 rounded hover:bg-emerald-900">Approve</button>
                        <button onClick={() => act(p.id, 'hold')} data-testid={`wd-hold-${p.id}`} className="px-2 py-1 text-xs bg-slate-700 text-orange-200 rounded hover:bg-slate-600">Hold</button>
                      </>
                    )}
                    {(p.status === 'approved' || p.status === 'failed') && (
                      <button onClick={() => act(p.id, 'release')} data-testid={`wd-release-${p.id}`} className="px-2 py-1 text-xs bg-sky-900/50 text-sky-200 rounded hover:bg-sky-900">Release</button>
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
