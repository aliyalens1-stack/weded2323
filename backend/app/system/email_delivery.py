"""app.system.email_delivery — provider-agnostic transactional email adapter.

Routes outgoing email through the provider chosen in the admin integrations
panel. Auth V2.1 uses this so that switching from MOCK → Resend → SendGrid
requires zero code changes — only saving keys in the existing admin UI.

Adapters
========
- mock     : logs the message, never hits network. Returns `mocked=True`.
- resend   : POST https://api.resend.com/emails with the stored api_key.
- sendgrid : POST https://api.sendgrid.com/v3/mail/send.

Resilience
==========
- Auto-fallback: if the configured provider fails N consecutive times
  (default 3), subsequent sends transparently switch to the next available
  provider in the chain `resend → sendgrid → mock`. State lives in
  `_consecutive_failures` (process-local) + `email_delivery_log` (durable).
- Delivery log: every send writes one row into `email_delivery_log`
  ({timestamp, provider_attempted, provider_used, purpose, ok, error, ...})
  for the admin "Delivery rate by provider" dashboard.

Config source of truth
======================
Two records in `integration_credentials` (the same store used for Stripe etc.):

  provider="auth_settings"
    payload = {
      "emailProvider": "mock" | "resend" | "sendgrid",
      "authDevMode":   "true" | "false",
      "googleAuthEnabled": "true" | "false",
      "appleAuthEnabled":  "true" | "false",
      "fromEmail": "noreply@asearch.experts",
      "fromName":  "A|SEARCH EXPERTS",
    }

  provider="resend"
    payload = { "api_key": "re_...", "from_email": "noreply@..." }

If no `auth_settings` record exists, defaults to MOCK + devMode=true (preview).
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Optional

import httpx

from app.core.db import db as _db
from app.integrations import credentials_service

logger = logging.getLogger(__name__)

# ────────────── Fallback chain + failure tracking ──────────────
_FALLBACK_THRESHOLD = 3   # N consecutive failures before auto-fallback
_FALLBACK_ORDER = ["resend", "sendgrid", "mock"]
_consecutive_failures: dict[str, int] = {}  # provider → failures since last success


def _next_provider_after(provider: str) -> str:
    """Return the next provider in the chain after `provider`. Loops to 'mock'."""
    try:
        idx = _FALLBACK_ORDER.index(provider)
    except ValueError:
        return "mock"
    return _FALLBACK_ORDER[idx + 1] if idx + 1 < len(_FALLBACK_ORDER) else "mock"


def _bump_failures(provider: str) -> int:
    _consecutive_failures[provider] = _consecutive_failures.get(provider, 0) + 1
    n = _consecutive_failures[provider]
    if n == _FALLBACK_THRESHOLD:
        logger.warning(
            "email_delivery: provider=%s hit %d consecutive failures — "
            "future sends will auto-fallback to %s",
            provider, n, _next_provider_after(provider),
        )
    return n


def _reset_failures(provider: str) -> None:
    if _consecutive_failures.get(provider):
        _consecutive_failures.pop(provider, None)


def get_failure_state() -> dict:
    """Snapshot for admin dashboard."""
    return {
        "threshold": _FALLBACK_THRESHOLD,
        "consecutive_failures": dict(_consecutive_failures),
        "fallback_order": list(_FALLBACK_ORDER),
    }


async def _log_attempt(
    *,
    provider_attempted: str,
    provider_used: str,
    purpose: str,
    recipient: str,
    ok: bool,
    error: Optional[str] = None,
    message_id: Optional[str] = None,
    fallback: bool = False,
) -> None:
    """Persist one delivery attempt into `email_delivery_log` for dashboards."""
    try:
        await _db.email_delivery_log.insert_one({
            "ts": datetime.now(timezone.utc),
            "provider_attempted": provider_attempted,
            "provider_used": provider_used,
            "purpose": purpose,
            "recipient": recipient,
            "ok": bool(ok),
            "error": error,
            "message_id": message_id,
            "fallback": bool(fallback),
        })
    except Exception as exc:  # noqa: BLE001 — never fail real delivery for logging
        logger.warning("email_delivery: log insert failed: %s", exc)


async def _ensure_delivery_log_indexes() -> None:
    """TTL (90 days) + provider/ok composite for the dashboard query."""
    try:
        # 90-day retention is plenty for a delivery-health window.
        await _db.email_delivery_log.create_index(
            "ts", expireAfterSeconds=60 * 60 * 24 * 90, name="ttl_ts",
        )
        await _db.email_delivery_log.create_index(
            [("provider_used", 1), ("ok", 1), ("ts", -1)], name="provider_ok_ts",
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("email_delivery: ensure_indexes failed: %s", exc)

# ─────────────────────────── Settings loader ──────────────────────────
_DEFAULTS = {
    "emailProvider": "mock",
    "authDevMode": "true",
    "googleAuthEnabled": "true",
    "appleAuthEnabled": "false",
    "fromEmail": "noreply@asearch.experts",
    "fromName": "A|SEARCH EXPERTS",
}


async def get_auth_settings() -> dict:
    """Return a fully-populated auth_settings dict (with defaults applied)."""
    rec = await credentials_service.get("auth_settings", db=_db)
    payload = (rec or {}).get("payload") or {}
    merged = {**_DEFAULTS, **{k: v for k, v in payload.items() if v not in (None, "")}}
    return merged


def _truthy(v) -> bool:
    """Robust truthy parse — values come back as 'true'/'false' strings from JSON storage."""
    if isinstance(v, bool):
        return v
    if isinstance(v, str):
        return v.strip().lower() in ("1", "true", "yes", "on")
    return bool(v)


async def is_dev_mode() -> bool:
    settings = await get_auth_settings()
    return _truthy(settings.get("authDevMode"))


async def is_google_enabled() -> bool:
    settings = await get_auth_settings()
    return _truthy(settings.get("googleAuthEnabled"))


async def is_apple_enabled() -> bool:
    settings = await get_auth_settings()
    return _truthy(settings.get("appleAuthEnabled"))


# ────────────────────────── Adapter dispatch ──────────────────────────
async def send_email(
    *,
    to: str,
    subject: str,
    html: str,
    text: Optional[str] = None,
    purpose: str = "transactional",
) -> dict:
    """Send one email through whichever provider auth_settings picks.

    - Auto-falls back to the next provider if the configured one has hit
      `_FALLBACK_THRESHOLD` consecutive failures.
    - Logs each attempt into `email_delivery_log`.
    Returns a result dict with `ok: bool` and provider-specific details.
    """
    settings = await get_auth_settings()
    configured = (settings.get("emailProvider") or "mock").lower()
    from_email = settings.get("fromEmail") or _DEFAULTS["fromEmail"]
    from_name = settings.get("fromName") or _DEFAULTS["fromName"]

    # Auto-fallback if configured provider is unhealthy.
    effective = configured
    fallback_applied = False
    if _consecutive_failures.get(effective, 0) >= _FALLBACK_THRESHOLD:
        effective = _next_provider_after(effective)
        fallback_applied = True
        logger.info(
            "email_delivery: configured=%s degraded; using fallback=%s",
            configured, effective,
        )

    result = await _dispatch(
        effective, to=to, subject=subject, html=html, text=text,
        from_email=from_email, from_name=from_name,
    )

    # Update health state.
    if result.get("ok"):
        _reset_failures(effective)
    elif effective != "mock":  # mock never fails
        _bump_failures(effective)

    await _log_attempt(
        provider_attempted=configured,
        provider_used=result.get("provider", effective),
        purpose=purpose,
        recipient=to,
        ok=bool(result.get("ok")),
        error=result.get("error"),
        message_id=result.get("id"),
        fallback=fallback_applied,
    )
    result["fallback"] = fallback_applied
    return result


async def _dispatch(
    provider: str, *,
    to: str, subject: str, html: str, text: Optional[str],
    from_email: str, from_name: str,
) -> dict:
    if provider == "resend":
        return await _send_via_resend(
            to=to, subject=subject, html=html, text=text,
            from_email=from_email, from_name=from_name,
        )
    if provider == "sendgrid":
        return await _send_via_sendgrid(
            to=to, subject=subject, html=html, text=text,
            from_email=from_email, from_name=from_name,
        )
    return _send_via_mock(to=to, subject=subject, html=html, text=text)


# ─────────────────────────── Mock adapter ─────────────────────────────
def _send_via_mock(*, to: str, subject: str, html: str, text: Optional[str]) -> dict:
    logger.info("📧 [MOCK EMAIL] to=%s subject=%r", to, subject)
    return {"ok": True, "provider": "mock", "mocked": True, "id": "mock-msg"}


# ────────────────────────── Resend adapter ────────────────────────────
async def _send_via_resend(
    *, to: str, subject: str, html: str, text: Optional[str],
    from_email: str, from_name: str,
) -> dict:
    rec = await credentials_service.get("resend", db=_db)
    if not rec or not rec.get("enabled"):
        logger.warning("resend not configured/enabled; falling back to MOCK")
        return _send_via_mock(to=to, subject=subject, html=html, text=text)

    payload = rec.get("payload") or {}
    api_key = payload.get("api_key")
    # Allow per-resend-record from_email override.
    eff_from_email = payload.get("from_email") or from_email
    if not api_key:
        logger.warning("resend api_key missing; falling back to MOCK")
        return _send_via_mock(to=to, subject=subject, html=html, text=text)

    body = {
        "from": f"{from_name} <{eff_from_email}>" if from_name else eff_from_email,
        "to": [to] if isinstance(to, str) else list(to),
        "subject": subject,
        "html": html,
    }
    if text:
        body["text"] = text

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=body,
            )
        if resp.status_code >= 400:
            err = resp.text[:300]
            logger.error("resend send failed status=%s body=%s", resp.status_code, err)
            return {"ok": False, "provider": "resend", "status": resp.status_code, "error": err}
        data = resp.json()
        return {"ok": True, "provider": "resend", "id": data.get("id")}
    except Exception as exc:  # noqa: BLE001
        logger.exception("resend send exception: %s", exc)
        return {"ok": False, "provider": "resend", "error": str(exc)}


# ───────────────────────── SendGrid adapter (skeleton) ────────────────
async def _send_via_sendgrid(
    *, to: str, subject: str, html: str, text: Optional[str],
    from_email: str, from_name: str,
) -> dict:
    rec = await credentials_service.get("sendgrid", db=_db)
    if not rec or not rec.get("enabled"):
        return _send_via_mock(to=to, subject=subject, html=html, text=text)
    payload = rec.get("payload") or {}
    api_key = payload.get("api_key")
    if not api_key:
        return _send_via_mock(to=to, subject=subject, html=html, text=text)
    body = {
        "personalizations": [{"to": [{"email": to}]}],
        "from": {"email": payload.get("from_email") or from_email, "name": from_name},
        "subject": subject,
        "content": [{"type": "text/html", "value": html}],
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                "https://api.sendgrid.com/v3/mail/send",
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json=body,
            )
        if resp.status_code >= 400:
            return {"ok": False, "provider": "sendgrid", "status": resp.status_code, "error": resp.text[:300]}
        return {"ok": True, "provider": "sendgrid", "status": resp.status_code}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "provider": "sendgrid", "error": str(exc)}


# ───────────────────────── High-level helpers ─────────────────────────
async def send_verification_email(email: str, code: str) -> dict:
    """Send the 6-digit Auth V2 verification code."""
    subject = f"{code} — код подтверждения · A|SEARCH EXPERTS"
    html = f"""
    <div style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0F1115;background:#F4F5F7;border-radius:12px">
      <h1 style="margin:0 0 8px;font-size:22px">Подтверждение email</h1>
      <p style="color:#555;line-height:1.5">Введите этот код в приложении, чтобы завершить регистрацию:</p>
      <div style="font-size:36px;letter-spacing:8px;font-weight:900;background:#fff;border-radius:10px;padding:18px;text-align:center;margin:18px 0">{code}</div>
      <p style="color:#888;font-size:13px;line-height:1.5">Код действителен 15 минут. Если вы не запрашивали регистрацию, просто проигнорируйте это письмо.</p>
      <p style="color:#888;font-size:13px;margin-top:24px">— A|SEARCH EXPERTS</p>
    </div>
    """
    text = f"Ваш код подтверждения: {code}\nКод действителен 15 минут."
    return await send_email(to=email, subject=subject, html=html, text=text, purpose="register_verify")


async def send_password_reset_email(email: str, code: str) -> dict:
    """Send the 6-digit password-reset code (Forgot-password V2)."""
    subject = f"{code} — код сброса пароля · A|SEARCH EXPERTS"
    html = f"""
    <div style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0F1115;background:#F4F5F7;border-radius:12px">
      <h1 style="margin:0 0 8px;font-size:22px">Сброс пароля</h1>
      <p style="color:#555;line-height:1.5">Введите этот код в приложении, чтобы установить новый пароль:</p>
      <div style="font-size:36px;letter-spacing:8px;font-weight:900;background:#fff;border-radius:10px;padding:18px;text-align:center;margin:18px 0">{code}</div>
      <p style="color:#888;font-size:13px;line-height:1.5">Код действителен 15 минут. Если вы не запрашивали сброс пароля, проигнорируйте это письмо — ваш пароль не изменится.</p>
      <p style="color:#888;font-size:13px;margin-top:24px">— A|SEARCH EXPERTS</p>
    </div>
    """
    text = f"Ваш код сброса пароля: {code}\nКод действителен 15 минут."
    return await send_email(to=email, subject=subject, html=html, text=text, purpose="password_reset")


async def send_test_email(to: str) -> dict:
    """Admin-triggered: send a one-off test email to verify provider keys."""
    subject = "Тест Email-интеграции · A|SEARCH EXPERTS"
    html = """
    <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0F1115;background:#F4F5F7;border-radius:12px">
      <h1 style="margin:0 0 12px">Email доставка работает ✅</h1>
      <p>Это тестовое письмо из админ-панели. Конфигурация провайдера корректна.</p>
    </div>
    """
    return await send_email(to=to, subject=subject, html=html, text="Email доставка работает.", purpose="test")
