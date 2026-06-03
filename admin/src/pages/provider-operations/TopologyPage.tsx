import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../services/api';

type Row = {
  city: string;
  total: number;
  healthy: number;
  slow: number;
  dead: number;
  overloaded: number;
  frozen: number;
  openRequests: number;
  noBidRequests: number;
};

export default function TopologyPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [asOf, setAsOf] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const res = await api.get('/admin/provider-operations/topology');
      setRows(res.data.rows ?? []);
      setAsOf(res.data.asOf || '');
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Failed to load');
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  return (
    <div className="p-6" data-testid="provider-topology-page">
      <header className="mb-6 flex items-end gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100">Provider Topology</h1>
          <p className="text-slate-400 text-sm mt-1">Per-city supply diagnosis — see if problem is matching or supply in 5 seconds.</p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {asOf && <div className="text-xs text-slate-500">As of {new Date(asOf).toLocaleTimeString()}</div>}
          <Link to="/provider-operations" className="px-3 py-1.5 rounded text-sm bg-slate-700 text-amber-300 hover:bg-slate-600">← Card View</Link>
          <button onClick={load} className="px-3 py-1.5 rounded text-sm bg-slate-700 text-slate-200 hover:bg-slate-600">Refresh</button>
        </div>
      </header>

      {error && <div className="bg-red-900/30 border border-red-700 text-red-200 p-3 rounded mb-4">{error}</div>}

      {loading ? (
        <div className="text-slate-400">Loading…</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="topology-cards">
          {rows.map((r) => {
            const supplyIssue = r.dead > r.healthy;
            const matchingIssue = r.noBidRequests > 0 && r.healthy > 3;
            const diagnosis = supplyIssue ? '⚠ Supply problem' : matchingIssue ? '⚠ Matching problem' : '✓ Healthy';
            const diagnosisClass = supplyIssue ? 'text-red-300' : matchingIssue ? 'text-orange-300' : 'text-emerald-300';
            return (
              <div key={r.city} data-testid={`topology-card-${r.city}`} className="p-5 rounded-lg bg-slate-800/40 border border-slate-700">
                <div className="flex items-baseline justify-between mb-4">
                  <h3 className="text-xl font-semibold text-slate-100">{r.city}</h3>
                  <span className={`text-sm font-medium ${diagnosisClass}`}>{diagnosis}</span>
                </div>
                <div className="grid grid-cols-3 gap-3 text-sm mb-3">
                  <TMetric label="Total" value={r.total} />
                  <TMetric label="Healthy" value={r.healthy} color="emerald" />
                  <TMetric label="Slow" value={r.slow} color="orange" />
                  <TMetric label="Overloaded" value={r.overloaded} color="amber" />
                  <TMetric label="Dead" value={r.dead} color="red" />
                  <TMetric label="Frozen" value={r.frozen} color="slate" />
                </div>
                <div className="border-t border-slate-700 pt-3 grid grid-cols-2 gap-3 text-sm">
                  <TMetric label="Open Requests" value={r.openRequests} />
                  <TMetric label="No-Bid Requests" value={r.noBidRequests} color={r.noBidRequests > 0 ? 'orange' : undefined} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TMetric({ label, value, color }: { label: string; value: number; color?: string }) {
  const cls = color === 'emerald' ? 'text-emerald-300' :
    color === 'orange' ? 'text-orange-300' :
    color === 'amber' ? 'text-amber-300' :
    color === 'red' ? 'text-red-300' :
    color === 'slate' ? 'text-slate-400' :
    'text-slate-200';
  return (
    <div className="bg-black/20 rounded p-2">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-lg font-semibold mt-0.5 ${cls}`}>{value}</div>
    </div>
  );
}
