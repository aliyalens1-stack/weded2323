import { useState, useEffect } from 'react';
import api from '../services/api';

type WorkerStatus = {
  worker_name: string;
  state: 'pending' | 'starting' | 'running' | 'stopping' | 'stopped' | 'failed' | 'exhausted';
  restart_count: number;
  started_at: string | null;
  last_tick_started_at: string | null;
  last_tick_finished_at: string | null;
  last_tick_duration_ms: number | null;
  last_error: string | null;
  last_error_at: string | null;
  active_instances: number;
};

const STATE_COLORS: Record<string, string> = {
  running: 'bg-green-100 text-green-800',
  starting: 'bg-blue-100 text-blue-800',
  pending: 'bg-gray-100 text-gray-800',
  stopping: 'bg-yellow-100 text-yellow-800',
  stopped: 'bg-gray-200 text-gray-700',
  failed: 'bg-red-100 text-red-800',
  exhausted: 'bg-red-200 text-red-900',
};

function timeAgo(iso: string | null): string {
  if (!iso) return '—';
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 1000) return `${ms}ms ago`;
  if (ms < 60000) return `${Math.floor(ms / 1000)}s ago`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m ago`;
  return `${Math.floor(ms / 3600000)}h ago`;
}

function WorkersPage() {
  const [workers, setWorkers] = useState<WorkerStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastFetched, setLastFetched] = useState<Date | null>(null);

  const load = async () => {
    try {
      const res = await api.get('/admin/workers/');
      setWorkers(res.data.workers || []);
      setLastFetched(new Date());
    } catch (e) {
      // toast handled by interceptor
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    if (!autoRefresh) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [autoRefresh]);

  return (
    <div className="p-6 max-w-6xl mx-auto" data-testid="workers-page">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold mb-1">Workers</h1>
          <p className="text-sm text-muted-foreground">
            Supervised polling worker telemetry (live). {workers.length} registered.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              data-testid="auto-refresh-toggle"
            />
            Auto-refresh (5s)
          </label>
          <button
            onClick={load}
            className="text-sm px-3 py-1 border rounded hover:bg-muted"
            data-testid="refresh-btn"
          >
            Refresh
          </button>
        </div>
      </div>

      {lastFetched && (
        <div className="text-xs text-muted-foreground mb-3">
          Last fetched: {lastFetched.toLocaleTimeString()}
        </div>
      )}

      {loading ? (
        <div className="text-center py-10">Loading...</div>
      ) : workers.length === 0 ? (
        <div className="text-center py-10 text-muted-foreground">No supervised workers registered.</div>
      ) : (
        <div className="space-y-4">
          {workers.map((w) => (
            <div key={w.worker_name} className="border rounded-lg p-5 bg-card" data-testid={`worker-card-${w.worker_name}`}>
              <div className="flex items-start justify-between mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold font-mono">{w.worker_name}</h2>
                    <span className={`text-xs px-2 py-0.5 rounded ${STATE_COLORS[w.state] || 'bg-gray-100'}`}>
                      {w.state.toUpperCase()}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded bg-blue-50 text-blue-800">
                      active: {w.active_instances}
                    </span>
                    {w.restart_count > 0 && (
                      <span className="text-xs px-2 py-0.5 rounded bg-yellow-100 text-yellow-800">
                        restarts: {w.restart_count}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    Started {timeAgo(w.started_at)} {w.started_at && `(${new Date(w.started_at).toLocaleString()})`}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                <div>
                  <div className="text-xs text-muted-foreground uppercase mb-1">Last tick started</div>
                  <div className="font-mono">{w.last_tick_started_at ? timeAgo(w.last_tick_started_at) : '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground uppercase mb-1">Last tick finished</div>
                  <div className="font-mono">{w.last_tick_finished_at ? timeAgo(w.last_tick_finished_at) : '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground uppercase mb-1">Tick duration</div>
                  <div className="font-mono">
                    {w.last_tick_duration_ms !== null ? `${w.last_tick_duration_ms.toFixed(2)} ms` : '—'}
                  </div>
                </div>
              </div>

              {w.last_error && (
                <div className="mt-4 p-3 rounded bg-red-50 border border-red-200 text-sm" data-testid={`worker-error-${w.worker_name}`}>
                  <div className="font-semibold text-red-800 mb-1">Last error ({timeAgo(w.last_error_at)})</div>
                  <code className="text-xs text-red-900 break-all">{w.last_error}</code>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default WorkersPage;
