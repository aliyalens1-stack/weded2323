import { useEffect, useState } from 'react';
import api from '../../services/api';

type Decision = {
  providerSlug: string;
  ruleId: string;
  ruleName?: string;
  requestId?: string;
  bidId?: string;
  amount?: number;
  currency?: string;
  outcome: 'applied' | 'skipped' | 'won' | 'lost';
  decidedAt?: string;
  reason?: string;
};

const OUTCOMES = ['all', 'applied', 'won', 'lost', 'skipped'] as const;

export default function AutoBidAuditPage() {
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [meta, setMeta] = useState<{ rulesActive: number; rulesTotal: number; total: number }>({ rulesActive: 0, rulesTotal: 0, total: 0 });
  const [outcome, setOutcome] = useState<typeof OUTCOMES[number]>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const params: Record<string, string | number> = { limit: 150 };
      if (outcome !== 'all') params.outcome = outcome;
      const res = await api.get('/admin/auto-bid/decisions', { params });
      setDecisions(res.data.decisions ?? []);
      setMeta({ rulesActive: res.data.rulesActive ?? 0, rulesTotal: res.data.rulesTotal ?? 0, total: res.data.total ?? 0 });
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, [outcome]);

  return (
    <div className="p-6" data-testid="auto-bid-audit-page">
      <header className="mb-6 flex items-end gap-6">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100">Auto-Bid Audit</h1>
          <p className="text-slate-400 text-sm mt-1">Decision journal — why auto-bid applied, skipped, won, or lost.</p>
        </div>
        <div className="ml-auto flex gap-3 text-sm">
          <div className="px-3 py-2 bg-emerald-900/30 text-emerald-200 rounded">{meta.rulesActive} active rules</div>
          <div className="px-3 py-2 bg-slate-800 text-slate-300 rounded">{meta.rulesTotal} total rules</div>
          <div className="px-3 py-2 bg-amber-900/30 text-amber-200 rounded">{meta.total} decisions</div>
        </div>
      </header>

      <div className="flex gap-2 mb-4">
        {OUTCOMES.map((o) => (
          <button key={o} onClick={() => setOutcome(o)} data-testid={`autobid-outcome-${o}`} className={`px-3 py-1.5 rounded text-sm ${outcome === o ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>{o}</button>
        ))}
        <button onClick={load} className="ml-auto px-3 py-1.5 rounded text-sm bg-slate-700 text-slate-200 hover:bg-slate-600">Refresh</button>
      </div>

      {error && <div className="bg-red-900/30 border border-red-700 text-red-200 p-3 rounded mb-4">{error}</div>}
      {loading ? (
        <div className="text-slate-400">Loading…</div>
      ) : decisions.length === 0 ? (
        <div className="text-slate-500 p-8 text-center bg-slate-800/30 rounded" data-testid="autobid-empty">
          No auto-bid decisions recorded for this filter. (System is operational; providers haven't placed auto-bids yet.)
        </div>
      ) : (
        <div className="overflow-x-auto bg-slate-800/40 rounded border border-slate-700">
          <table className="w-full text-sm">
            <thead className="bg-slate-800 text-slate-400 text-xs uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Provider</th>
                <th className="px-3 py-2 text-left">Rule</th>
                <th className="px-3 py-2 text-left">Request</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2 text-left">Outcome</th>
                <th className="px-3 py-2 text-left">Reason</th>
                <th className="px-3 py-2 text-left">Decided</th>
              </tr>
            </thead>
            <tbody>
              {decisions.map((d, i) => (
                <tr key={`${d.bidId}-${i}`} className="border-t border-slate-700 hover:bg-slate-800/60">
                  <td className="px-3 py-2 text-slate-200">{d.providerSlug}</td>
                  <td className="px-3 py-2 text-xs text-slate-400">{d.ruleName || d.ruleId.slice(0, 8)}</td>
                  <td className="px-3 py-2 font-mono text-xs text-slate-300">{(d.requestId || '').toString().slice(0, 12)}</td>
                  <td className="px-3 py-2 text-right text-slate-200">{d.amount != null ? `${d.amount} ${d.currency || ''}` : '—'}</td>
                  <td className="px-3 py-2">
                    <span className={`px-2 py-0.5 text-xs rounded ${
                      d.outcome === 'won' ? 'bg-emerald-900/40 text-emerald-300' :
                      d.outcome === 'lost' ? 'bg-red-900/40 text-red-300' :
                      d.outcome === 'skipped' ? 'bg-slate-700 text-slate-400' :
                      'bg-sky-900/40 text-sky-300'
                    }`}>{d.outcome}</span>
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-400">{d.reason || '—'}</td>
                  <td className="px-3 py-2 text-xs text-slate-400">{d.decidedAt ? new Date(d.decidedAt).toLocaleString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
