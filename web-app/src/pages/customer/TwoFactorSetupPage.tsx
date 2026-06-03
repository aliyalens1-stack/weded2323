// Ε.5 — TOTP 2FA setup page.
// Flow:
//   1. GET  /api/auth/2fa/status  → если enabled — показать disable / regenerate UI
//   2. POST /api/auth/2fa/setup/start → {qrPngBase64, secret, otpauthUri}
//   3. POST /api/auth/2fa/setup/confirm {code} → {enabled, recoveryCodes[]}
//   4. POST /api/auth/2fa/disable {password, code}
import { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, Loader2, Copy, AlertTriangle } from 'lucide-react';

interface Status {
  enabled: boolean;
  createdAt: string | null;
  lastVerifiedAt: string | null;
  recoveryCodesRemaining: number;
}

interface SetupPayload {
  secret: string;
  otpauthUri: string;
  qrPngBase64: string;
  issuer: string;
  account: string;
  digits: number;
  period: number;
}

export default function TwoFactorSetupPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<SetupPayload | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const token = () => localStorage.getItem('token') || '';

  const loadStatus = async () => {
    try {
      const r = await fetch('/api/auth/2fa/status', {
        headers: { Authorization: `Bearer ${token()}` },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setStatus(await r.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'failed');
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const startSetup = async () => {
    setError(null);
    setBusy(true);
    try {
      const r = await fetch('/api/auth/2fa/setup/start', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}` },
      });
      if (!r.ok) {
        const err = await r.json().catch(() => null);
        throw new Error(err?.message || `HTTP ${r.status}`);
      }
      setSetup(await r.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'failed');
    } finally {
      setBusy(false);
    }
  };

  const confirmSetup = async () => {
    setError(null);
    if (code.length !== 6) {
      setError('Введите 6-значный код из приложения');
      return;
    }
    setBusy(true);
    try {
      const r = await fetch('/api/auth/2fa/setup/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body: JSON.stringify({ code }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => null);
        throw new Error(err?.message || `HTTP ${r.status}`);
      }
      const d = await r.json();
      setRecoveryCodes(d.recoveryCodes || []);
      setSetup(null);
      setCode('');
      await loadStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'failed');
    } finally {
      setBusy(false);
    }
  };

  const disable2FA = async () => {
    setError(null);
    if (!password) {
      setError('Введите пароль');
      return;
    }
    if (code.length !== 6) {
      setError('Введите 6-значный код 2FA');
      return;
    }
    setBusy(true);
    try {
      const r = await fetch('/api/auth/2fa/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body: JSON.stringify({ password, code }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => null);
        throw new Error(err?.message || `HTTP ${r.status}`);
      }
      setPassword('');
      setCode('');
      await loadStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 md:px-6 py-10" data-testid="two-factor-setup-page">
      <h1 className="text-3xl font-extrabold mb-2">Двухфакторная аутентификация</h1>
      <p className="text-sm text-[var(--text-2)] mb-6">
        Добавьте второй фактор входа — одноразовый код из приложения Google Authenticator,
        Authy или 1Password. Это критично для admin-аккаунтов и сильно усложняет угон.
      </p>

      {error && (
        <div className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)] px-4 py-3 text-sm font-bold mb-4" data-testid="twofa-error">
          {error}
        </div>
      )}

      {!status && (
        <div className="rounded-2xl border border-[var(--border)] bg-white p-10 text-center">
          <Loader2 size={28} className="mx-auto animate-spin text-[var(--primary-h)]" />
        </div>
      )}

      {/* RECOVERY CODES BANNER (shown once after confirm) */}
      {recoveryCodes && recoveryCodes.length > 0 && (
        <section
          className="rounded-2xl border border-yellow-300 bg-yellow-50 p-5 mb-6"
          data-testid="twofa-recovery-codes"
        >
          <div className="flex items-start gap-2 mb-3">
            <AlertTriangle size={20} className="text-yellow-700 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="text-lg font-extrabold text-yellow-900">Сохраните recovery codes</h3>
              <p className="text-xs text-yellow-900">
                Показываем один раз. Если потеряете телефон — этими кодами вы войдёте.
              </p>
            </div>
          </div>
          <ul className="grid grid-cols-2 gap-2 font-mono text-sm">
            {recoveryCodes.map((rc) => (
              <li key={rc} className="bg-white rounded px-3 py-2 border border-yellow-200">{rc}</li>
            ))}
          </ul>
          <button
            onClick={() => navigator.clipboard.writeText(recoveryCodes.join('\n'))}
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-yellow-900 hover:text-yellow-700"
          >
            <Copy size={14} /> Скопировать все
          </button>
        </section>
      )}

      {/* STATUS: ENABLED → can disable */}
      {status?.enabled && !setup && (
        <section className="rounded-2xl border border-green-200 bg-white p-6" data-testid="twofa-enabled-block">
          <div className="flex items-start gap-2 mb-4">
            <ShieldCheck size={22} className="text-green-600 flex-shrink-0" />
            <div>
              <h3 className="text-lg font-extrabold">2FA включена</h3>
              <div className="text-xs text-[var(--text-2)]">
                Активирована {status.createdAt ? new Date(status.createdAt).toLocaleString() : '—'} ·
                Recovery codes: {status.recoveryCodesRemaining}
              </div>
            </div>
          </div>

          <div className="border-t border-[var(--border)] pt-4 mt-4">
            <h4 className="text-sm font-bold mb-2">Выключить 2FA</h4>
            <div className="grid gap-3">
              <input
                type="password"
                placeholder="Текущий пароль"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-[var(--border)] px-3 py-2"
                data-testid="twofa-disable-password"
              />
              <input
                placeholder="6-значный код 2FA"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                maxLength={6}
                className="w-full rounded-xl border border-[var(--border)] px-3 py-2 font-mono text-center text-lg tracking-widest"
                data-testid="twofa-disable-code"
              />
              <button
                onClick={disable2FA}
                disabled={busy}
                className="rounded-xl border border-[var(--danger)] text-[var(--danger)] font-bold px-4 py-2 hover:bg-[var(--danger-soft)] disabled:opacity-50"
                data-testid="twofa-disable-btn"
              >
                {busy ? <Loader2 size={16} className="inline animate-spin" /> : 'Выключить 2FA'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* STATUS: NOT ENABLED → can start setup */}
      {status && !status.enabled && !setup && (
        <section className="rounded-2xl border border-[var(--border)] bg-white p-6" data-testid="twofa-start-block">
          <div className="flex items-start gap-2 mb-4">
            <ShieldAlert size={22} className="text-yellow-600 flex-shrink-0" />
            <div>
              <h3 className="text-lg font-extrabold">2FA отключена</h3>
              <p className="text-xs text-[var(--text-2)]">
                Сейчас вход выполняется только по паролю. Рекомендуем включить TOTP.
              </p>
            </div>
          </div>
          <button
            onClick={startSetup}
            disabled={busy}
            className="rounded-xl bg-[var(--primary)] text-black font-bold px-6 py-3 hover:bg-[var(--primary-h)] disabled:opacity-50"
            data-testid="twofa-start-btn"
          >
            {busy ? <Loader2 size={16} className="inline animate-spin" /> : 'Включить 2FA'}
          </button>
        </section>
      )}

      {/* SETUP IN PROGRESS — show QR */}
      {setup && (
        <section className="rounded-2xl border border-[var(--border)] bg-white p-6" data-testid="twofa-qr-block">
          <h3 className="text-lg font-extrabold mb-3">Шаг 1. Отсканируйте QR в приложении</h3>
          <div className="bg-white border border-[var(--border)] p-3 inline-block rounded-xl mb-3">
            <img
              src={`data:image/png;base64,${setup.qrPngBase64}`}
              alt="TOTP QR"
              width={200}
              height={200}
              data-testid="twofa-qr-img"
            />
          </div>
          <div className="text-xs text-[var(--text-2)] mb-1">
            Или введите вручную:
          </div>
          <code className="block font-mono text-xs bg-[var(--bg-soft)] rounded px-2 py-1 mb-4" data-testid="twofa-secret">
            {setup.secret}
          </code>

          <h3 className="text-lg font-extrabold mb-3">Шаг 2. Введите код из приложения</h3>
          <input
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            maxLength={6}
            className="w-full rounded-xl border border-[var(--border)] px-3 py-3 font-mono text-center text-2xl tracking-widest mb-3"
            data-testid="twofa-confirm-code"
            autoFocus
          />
          <button
            onClick={confirmSetup}
            disabled={busy || code.length !== 6}
            className="rounded-xl bg-[var(--primary)] text-black font-bold px-6 py-3 hover:bg-[var(--primary-h)] disabled:opacity-50 w-full"
            data-testid="twofa-confirm-btn"
          >
            {busy ? <Loader2 size={16} className="inline animate-spin" /> : 'Подтвердить'}
          </button>
        </section>
      )}
    </div>
  );
}
