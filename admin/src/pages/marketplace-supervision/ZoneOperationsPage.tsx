import { useEffect, useState } from 'react';
import api from '../../services/api';

type Row = {
  city: string;
  openRequests: number;
  matched: number;
  noBids: number;
  noBidsPct: number;
  activeProviders: number;
  deadProviders: number;
  avgResponseMin: number | null;
  healthScore: 'healthy' | 'ok' | 'weak' | 'dead';
};

const HEALTH_COLOR: Record<string, string> = {
  healthy: 'bg-emerald-900/40 text-emerald-300 border-emerald-700',
  ok: 'bg-sky-900/40 text-sky-300 border-sky-700',
  weak: 'bg-orange-900/40 text-orange-300 border-orange-700',
  dead: 'bg-red-900/40 text-red-300 border-red-700',
};

export default function ZoneOperationsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [asOf, setAsOf] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const res = await api.get('/admin/zones/operations');
      setRows(res.data.rows ?? []);
      setAsOf(res.data.asOf || '');
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Failed to load');
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  return (
    <div className="p-6" data-testid="zone-operations-page">
      <header className="mb-6 flex items-end">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100">Zone Operations</h1>
          <p className="text-slate-400 text-sm mt-1">Marketplace health per city — 5-second triage view.</p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {asOf && <div className="text-xs text-slate-500">As of {new Date(asOf).toLocaleTimeString()}</div>}
          <button onClick={load} className="px-3 py-1.5 rounded text-sm bg-slate-700 text-slate-200 hover:bg-slate-600" data-testid="zone-refresh">Refresh</button>
        </div>
      </header>

      {error && <div className="bg-red-900/30 border border-red-700 text-red-200 p-3 rounded mb-4">{error}</div>}

      {loading ? (
        <div className="text-slate-400">Loading…</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="zone-cards">
          {rows.map((r) => (
            <div key={r.city} data-testid={`zone-card-${r.city}`} className={`p-5 rounded-lg border ${HEALTH_COLOR[r.healthScore] || HEALTH_COLOR.ok}`}>
              <div className="flex items-baseline justify-between mb-4">
                <h3 className="text-xl font-semibold">{r.city}</h3>
                <span className="text-xs uppercase tracking-wider font-bold">{r.healthScore}</span>
              </div>
              <div className="grid grid-cols-3 gap-3 text-sm">
                <Metric label="Open" value={r.openRequests} />
                <Metric label="Matched" value={r.matched} />
                <Metric label="No-Bids" value={`${r.noBids} (${r.noBidsPct}%)`} warn={r.noBidsPct > 30} />
                <Metric label="Active Providers" value={r.activeProviders} warn={r.activeProviders < 3} />
                <Metric label="Dead Providers" value={r.deadProviders} warn={r.deadProviders > 5} />
                <Metric label="Avg Response" value={r.avgResponseMin != null ? `${r.avgResponseMin}m` : '—'} warn={(r.avgResponseMin ?? 0) > 60} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, warn }: { label: string; value: number | string; warn?: boolean }) {
  return (
    <div className="bg-black/30 rounded p-2">
      <div className="text-xs opacity-70">{label}</div>
      <div className={`text-lg font-semibold mt-1 ${warn ? 'text-orange-300' : ''}`}>{value}</div>
    </div>
  );
}
