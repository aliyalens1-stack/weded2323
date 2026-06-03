/**
 * EmailDeliveryHealth — operational visibility block for Integrations page.
 *
 * Renders the existing `/api/admin/integrations/email/delivery-stats` payload
 * as 4 KPI cards + provider table + recent errors list. Deliberately NO
 * charts, trends, or BI dashboard surface — this is operational tooling.
 *
 * Owners can see, at one glance:
 *   • Success rate across all configured providers in selected window
 *   • Which provider is currently active (from auth_settings.emailProvider)
 *   • Auto-fallback events count (Resend→SendGrid→Mock chain trip count)
 *   • Time since last failure (or "Healthy" badge if zero failures)
 *   • Per-provider sent / failed / rate breakdown
 *   • Last 10 errors with timestamp, provider, purpose, error message
 *
 * Source of truth: `email_delivery_log` collection, aggregated server-side.
 */
type ByProvider = { provider: string; sent: number; ok: number; failed: number; rate: number };
type ByPurpose = { purpose: string; ok: number; failed: number };
type RecentError = { ts: string; provider_used: string; error: string; purpose: string; fallback?: boolean };
type FunnelCorr = { funnel: 'register' | 'password_reset' | string; provider: string; sent: number; completed: number; rate: number };
type DeliveryStats = {
  window_hours: number;
  by_provider: ByProvider[];
  by_purpose: ByPurpose[];
  fallback_events: number;
  health: {
    threshold: number;
    consecutive_failures: Record<string, number>;
    fallback_order: string[];
  };
  recent_errors: RecentError[];
  funnel_correlation?: FunnelCorr[];
};

interface Props {
  stats: DeliveryStats | null;
  statsLoading: boolean;
  statsWindow: number;
  setStatsWindow: (h: number) => void;
  onRefresh: () => void;
  sendTestTo: string;
  setSendTestTo: (v: string) => void;
  onSendTest: () => void;
  activeProvider?: string;
}

const WINDOW_OPTIONS = [
  { value: 24, label: '24h' },
  { value: 168, label: '7d' },
  { value: 720, label: '30d' },
];

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function timeAgo(iso: string): string {
  try {
    const dt = new Date(iso);
    const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
    if (diffSec < 60) return `${diffSec}s ago`;
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
  } catch {
    return '—';
  }
}

function aggregateRate(by: ByProvider[]): { rate: number; sent: number; failed: number } {
  const sent = by.reduce((a, b) => a + b.sent, 0);
  const failed = by.reduce((a, b) => a + b.failed, 0);
  const ok = by.reduce((a, b) => a + b.ok, 0);
  return { rate: sent > 0 ? ok / sent : 1, sent, failed };
}

export default function EmailDeliveryHealth({
  stats,
  statsLoading,
  statsWindow,
  setStatsWindow,
  onRefresh,
  sendTestTo,
  setSendTestTo,
  onSendTest,
  activeProvider,
}: Props) {
  const agg = stats ? aggregateRate(stats.by_provider) : { rate: 1, sent: 0, failed: 0 };
  const lastFailure = stats?.recent_errors?.[0];
  const consecutiveFailMax = stats
    ? Math.max(0, ...Object.values(stats.health?.consecutive_failures || {}))
    : 0;
  const overallHealthy = agg.sent === 0 || (agg.rate >= 0.95 && consecutiveFailMax < (stats?.health?.threshold ?? 3));

  return (
    <section
      className="mb-8 border rounded-lg p-5 bg-card"
      data-testid="email-delivery-health"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-semibold">Email Delivery Health</h2>
          <p className="text-xs text-muted-foreground">
            Resend → SendGrid → Mock fallback chain · auto-fallback after{' '}
            {stats?.health?.threshold ?? 3} consecutive failures
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex gap-1" data-testid="delivery-window-selector">
            {WINDOW_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setStatsWindow(opt.value)}
                data-testid={`delivery-window-${opt.label}`}
                className={`text-xs px-2.5 py-1 border rounded ${
                  statsWindow === opt.value ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-muted'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={statsLoading}
            data-testid="delivery-refresh-btn"
            className="text-sm px-3 py-1.5 border rounded hover:bg-muted disabled:opacity-50"
          >
            {statsLoading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5" data-testid="delivery-kpi-cards">
        <KpiCard
          label="Success Rate"
          value={agg.sent === 0 ? '—' : pct(agg.rate)}
          tone={agg.sent === 0 ? 'muted' : agg.rate >= 0.95 ? 'green' : agg.rate >= 0.8 ? 'amber' : 'red'}
          sub={`${agg.sent} sent · ${agg.failed} failed`}
          testId="kpi-success-rate"
        />
        <KpiCard
          label="Active Provider"
          value={activeProvider || 'mock'}
          tone="muted"
          sub={overallHealthy ? 'Healthy' : 'Degraded'}
          testId="kpi-active-provider"
        />
        <KpiCard
          label="Fallback Events"
          value={String(stats?.fallback_events ?? 0)}
          tone={stats?.fallback_events ? 'amber' : 'muted'}
          sub={`window ${statsWindow}h`}
          testId="kpi-fallback-events"
        />
        <KpiCard
          label="Last Failure"
          value={lastFailure ? timeAgo(lastFailure.ts) : 'None'}
          tone={lastFailure ? 'red' : 'green'}
          sub={lastFailure?.provider_used || 'all providers healthy'}
          testId="kpi-last-failure"
        />
      </div>

      {/* Send test bar */}
      <div className="flex flex-wrap items-center gap-2 mb-5 p-3 border rounded bg-muted/30">
        <span className="text-sm font-medium">Send test email:</span>
        <input
          type="email"
          value={sendTestTo}
          onChange={(e) => setSendTestTo(e.target.value)}
          placeholder="optional@example.com (defaults to admin)"
          className="flex-1 min-w-[200px] px-3 py-1.5 border rounded text-sm"
          data-testid="delivery-test-email-input"
        />
        <button
          type="button"
          onClick={onSendTest}
          data-testid="delivery-send-test-btn"
          className="text-sm px-3 py-1.5 border rounded bg-primary text-primary-foreground hover:bg-primary/90"
        >
          Send
        </button>
      </div>

      {/* Provider breakdown table */}
      {stats && stats.by_provider.length > 0 && (
        <div className="mb-5" data-testid="delivery-provider-table">
          <h3 className="text-sm font-semibold mb-2">By provider</h3>
          <div className="border rounded overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr className="text-left">
                  <th className="px-3 py-2 font-medium">Provider</th>
                  <th className="px-3 py-2 font-medium text-right">Sent</th>
                  <th className="px-3 py-2 font-medium text-right">Failed</th>
                  <th className="px-3 py-2 font-medium text-right">Rate</th>
                  <th className="px-3 py-2 font-medium text-right">Consecutive fails</th>
                </tr>
              </thead>
              <tbody>
                {stats.by_provider.map((p) => {
                  const consecutive = stats.health?.consecutive_failures?.[p.provider] ?? 0;
                  const isDegraded = consecutive >= (stats.health?.threshold ?? 3);
                  return (
                    <tr
                      key={p.provider}
                      className="border-t"
                      data-testid={`delivery-row-${p.provider}`}
                    >
                      <td className="px-3 py-2 font-mono">{p.provider}</td>
                      <td className="px-3 py-2 text-right">{p.sent}</td>
                      <td className="px-3 py-2 text-right">{p.failed}</td>
                      <td
                        className={`px-3 py-2 text-right font-medium ${
                          p.rate >= 0.95 ? 'text-green-700' : p.rate >= 0.8 ? 'text-amber-700' : 'text-red-700'
                        }`}
                      >
                        {pct(p.rate)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right ${
                          isDegraded ? 'text-red-700 font-medium' : 'text-muted-foreground'
                        }`}
                      >
                        {consecutive}
                        {isDegraded && ' (degraded)'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Purpose breakdown */}
      {stats && stats.by_purpose.length > 0 && (
        <div className="mb-5" data-testid="delivery-purpose-table">
          <h3 className="text-sm font-semibold mb-2">By purpose</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {stats.by_purpose.map((p) => {
              const total = p.ok + p.failed;
              const rate = total > 0 ? p.ok / total : 1;
              return (
                <div
                  key={p.purpose}
                  className="flex items-center justify-between text-sm px-3 py-2 border rounded"
                  data-testid={`delivery-purpose-${p.purpose}`}
                >
                  <span className="font-mono">{p.purpose}</span>
                  <span className="text-muted-foreground">
                    {p.ok} ok · {p.failed} failed ·{' '}
                    <span
                      className={
                        rate >= 0.95 ? 'text-green-700' : rate >= 0.8 ? 'text-amber-700' : 'text-red-700'
                      }
                    >
                      {pct(rate)}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Auth-funnel × delivery-provider correlation */}
      {stats && stats.funnel_correlation && stats.funnel_correlation.length > 0 && (
        <div className="mb-5" data-testid="delivery-funnel-correlation">
          <h3 className="text-sm font-semibold mb-2">
            Auth funnel completion by provider
          </h3>
          <p className="text-xs text-muted-foreground mb-2">
            Joins each verification/reset row with the delivery provider that handled its code, so
            you can see if a provider silently lowers funnel completion.
          </p>
          <div className="border rounded overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr className="text-left">
                  <th className="px-3 py-2 font-medium">Funnel</th>
                  <th className="px-3 py-2 font-medium">Provider</th>
                  <th className="px-3 py-2 font-medium text-right">Sent</th>
                  <th className="px-3 py-2 font-medium text-right">Completed</th>
                  <th className="px-3 py-2 font-medium text-right">Completion</th>
                </tr>
              </thead>
              <tbody>
                {stats.funnel_correlation.map((row, i) => (
                  <tr
                    key={`${row.funnel}-${row.provider}-${i}`}
                    className="border-t"
                    data-testid={`funnel-row-${row.funnel}-${row.provider}`}
                  >
                    <td className="px-3 py-2 font-mono">{row.funnel}</td>
                    <td className="px-3 py-2 font-mono">{row.provider}</td>
                    <td className="px-3 py-2 text-right">{row.sent}</td>
                    <td className="px-3 py-2 text-right">{row.completed}</td>
                    <td
                      className={`px-3 py-2 text-right font-medium ${
                        row.rate >= 0.6 ? 'text-green-700' : row.rate >= 0.3 ? 'text-amber-700' : 'text-red-700'
                      }`}
                    >
                      {pct(row.rate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recent errors */}
      <div data-testid="delivery-recent-errors">
        <h3 className="text-sm font-semibold mb-2">Recent errors</h3>
        {stats && stats.recent_errors.length === 0 ? (
          <div className="text-sm text-muted-foreground px-3 py-3 border rounded bg-green-50 text-green-800">
            No failures in the selected window.
          </div>
        ) : stats && stats.recent_errors.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {stats.recent_errors.map((e, i) => (
              <li
                key={i}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 border rounded bg-red-50/40"
                data-testid={`delivery-error-row-${i}`}
              >
                <span className="text-xs text-muted-foreground font-mono whitespace-nowrap">
                  {timeAgo(e.ts)}
                </span>
                <span className="text-xs px-1.5 py-0.5 rounded bg-card border font-mono">
                  {e.provider_used || 'unknown'}
                </span>
                <span className="text-xs px-1.5 py-0.5 rounded bg-card border text-muted-foreground">
                  {e.purpose}
                </span>
                {e.fallback && (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                    via fallback
                  </span>
                )}
                <span className="text-xs text-red-700 break-all flex-1 min-w-[200px]">
                  {(e.error || '').slice(0, 240) || '—'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-sm text-muted-foreground">No data — Refresh after enabling a provider.</div>
        )}
      </div>
    </section>
  );
}

function KpiCard({
  label,
  value,
  sub,
  tone,
  testId,
}: {
  label: string;
  value: string;
  sub?: string;
  tone: 'green' | 'amber' | 'red' | 'muted';
  testId: string;
}) {
  const toneClasses: Record<typeof tone, string> = {
    green: 'border-green-200 bg-green-50',
    amber: 'border-amber-200 bg-amber-50',
    red: 'border-red-200 bg-red-50',
    muted: 'border-border bg-card',
  };
  const valueColor: Record<typeof tone, string> = {
    green: 'text-green-800',
    amber: 'text-amber-800',
    red: 'text-red-800',
    muted: 'text-foreground',
  };
  return (
    <div className={`border rounded p-3 ${toneClasses[tone]}`} data-testid={testId}>
      <div className="text-xs text-muted-foreground mb-1">{label}</div>
      <div className={`text-xl font-bold capitalize ${valueColor[tone]}`}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground mt-1 truncate">{sub}</div>}
    </div>
  );
}
