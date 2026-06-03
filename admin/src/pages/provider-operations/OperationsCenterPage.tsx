import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../services/api';

type Card = {
  slug: string;
  name?: string;
  city?: string;
  status: 'healthy' | 'slow' | 'dead' | 'overloaded';
  frozenByAdmin: boolean;
  online: boolean;
  verified: boolean;
  ratingAvg?: number;
  reviewsCount: number;
  activeJobs: number;
  avgResponseMin?: number;
  acceptanceRate?: number;
  qualityScore?: number;
  patterns: string[];
  received: number;
  opened: number;
  started: number;
  submitted: number;
  completed: number;
  openRate: number;
  submitRate: number;
  completionRate: number;
};

const STATUS_COLOR: Record<string, string> = {
  healthy: 'bg-emerald-900/40 text-emerald-300 border-emerald-700',
  slow: 'bg-orange-900/40 text-orange-300 border-orange-700',
  overloaded: 'bg-amber-900/40 text-amber-300 border-amber-700',
  dead: 'bg-red-900/40 text-red-300 border-red-700',
};

const STATUS_FILTERS = ['all', 'healthy', 'slow', 'overloaded', 'dead'] as const;

export default function OperationsCenterPage() {
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<typeof STATUS_FILTERS[number]>('all');
  const [search, setSearch] = useState('');
  const [city, setCity] = useState('');

  async function load() {
    setLoading(true); setError(null);
    try {
      const params: Record<string, string | number> = { limit: 100 };
      if (statusFilter !== 'all') params.status = statusFilter;
      if (search) params.search = search;
      if (city) params.city = city;
      const res = await api.get('/admin/provider-operations/cards', { params });
      setCards(res.data.cards ?? []);
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Failed to load');
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [statusFilter, city]);

  async function freeze(slug: string) {
    if (!confirm(`Freeze provider ${slug}? They will stop receiving matches.`)) return;
    try { await api.post(`/admin/provider-operations/${slug}/freeze`, { reason: 'admin_freeze' }); load(); }
    catch (e: any) { alert(e?.response?.data?.detail || 'Freeze failed'); }
  }
  async function unfreeze(slug: string) {
    if (!confirm(`Unfreeze provider ${slug}?`)) return;
    try { await api.post(`/admin/provider-operations/${slug}/unfreeze`, {}); load(); }
    catch (e: any) { alert(e?.response?.data?.detail || 'Unfreeze failed'); }
  }

  return (
    <div className="p-6" data-testid="provider-ops-center">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-100">Provider Operations Center</h1>
        <p className="text-slate-400 text-sm mt-1">Unified per-provider card view. Deterministic status rules — no ML, no scoring.</p>
      </header>

      <div className="flex flex-wrap gap-2 mb-4 items-center" data-testid="ops-filters">
        {STATUS_FILTERS.map((s) => (
          <button key={s} onClick={() => setStatusFilter(s)} data-testid={`ops-status-${s}`}
            className={`px-3 py-1.5 rounded text-sm ${statusFilter === s ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>
            {s}
          </button>
        ))}
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && load()}
          placeholder="Search name or slug…"
          data-testid="ops-search"
          className="px-3 py-1.5 rounded text-sm bg-slate-800 text-slate-200 placeholder-slate-500 border border-slate-700 focus:border-amber-500 outline-none"
        />
        <input
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder="City (slug)…"
          data-testid="ops-city"
          className="px-3 py-1.5 rounded text-sm bg-slate-800 text-slate-200 placeholder-slate-500 border border-slate-700 focus:border-amber-500 outline-none w-32"
        />
        <button onClick={load} className="ml-auto px-3 py-1.5 rounded text-sm bg-slate-700 text-slate-200 hover:bg-slate-600">Refresh</button>
        <Link to="/provider-operations/topology" className="px-3 py-1.5 rounded text-sm bg-slate-700 text-amber-300 hover:bg-slate-600">Topology View →</Link>
      </div>

      {error && <div className="bg-red-900/30 border border-red-700 text-red-200 p-3 rounded mb-4">{error}</div>}

      {loading ? (
        <div className="text-slate-400">Loading…</div>
      ) : cards.length === 0 ? (
        <div className="text-slate-500 p-8 text-center bg-slate-800/30 rounded" data-testid="ops-empty">No providers match this filter.</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="ops-cards">
          {cards.map((c) => (
            <div key={c.slug} data-testid={`ops-card-${c.slug}`} className={`p-5 rounded-lg border ${STATUS_COLOR[c.status]} ${c.frozenByAdmin ? 'opacity-60' : ''}`}>
              <div className="flex items-baseline justify-between mb-3">
                <div>
                  <h3 className="text-lg font-semibold text-slate-100">{c.name || c.slug}</h3>
                  <div className="text-xs text-slate-400">{c.slug} · {c.city || '—'}</div>
                </div>
                <div className="text-right">
                  <span className="text-xs uppercase tracking-wider font-bold">{c.status}</span>
                  {c.frozenByAdmin && <span className="block text-xs text-red-300 mt-1">❄ FROZEN</span>}
                </div>
              </div>

              <div className="grid grid-cols-5 gap-2 text-sm mb-3">
                <FMetric label="Received" value={c.received} />
                <FMetric label="Opened" value={`${c.opened} (${c.openRate}%)`} />
                <FMetric label="Started" value={c.started} />
                <FMetric label="Submitted" value={`${c.submitted} (${c.submitRate}%)`} />
                <FMetric label="Completed" value={`${c.completed} (${c.completionRate}%)`} />
              </div>

              <div className="flex gap-3 text-xs text-slate-300 mb-3">
                <div>⭐ {c.ratingAvg ?? '—'} ({c.reviewsCount})</div>
                <div>⏱ {c.avgResponseMin != null ? `${c.avgResponseMin}m avg` : '—'}</div>
                <div>🔧 {c.activeJobs} active</div>
                <div>{c.online ? '🟢 online' : '⚫ offline'}</div>
                <div>{c.verified ? '✅ verified' : ''}</div>
              </div>

              {c.patterns.length > 0 && (
                <div className="flex gap-1 mb-3">
                  {c.patterns.map((p) => (
                    <span key={p} className="px-2 py-0.5 text-xs rounded bg-black/30 text-orange-200">⚠ {p}</span>
                  ))}
                </div>
              )}

              <div className="flex gap-2 text-xs">
                <Link to={`/providers/${c.slug}`} className="px-2 py-1 bg-slate-700 text-slate-200 rounded hover:bg-slate-600" data-testid={`ops-profile-${c.slug}`}>Open Profile</Link>
                <Link to={`/supervision/bids?provider_slug=${c.slug}`} className="px-2 py-1 bg-slate-700 text-slate-200 rounded hover:bg-slate-600">Bids</Link>
                {!c.frozenByAdmin ? (
                  <button onClick={() => freeze(c.slug)} data-testid={`ops-freeze-${c.slug}`} className="px-2 py-1 bg-red-900/50 text-red-200 rounded hover:bg-red-900">Freeze</button>
                ) : (
                  <button onClick={() => unfreeze(c.slug)} data-testid={`ops-unfreeze-${c.slug}`} className="px-2 py-1 bg-emerald-900/50 text-emerald-200 rounded hover:bg-emerald-900">Unfreeze</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FMetric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="bg-black/30 rounded p-2">
      <div className="text-xs opacity-70">{label}</div>
      <div className="text-sm font-semibold mt-0.5">{value}</div>
    </div>
  );
}
