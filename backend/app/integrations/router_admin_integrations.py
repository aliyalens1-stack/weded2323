# ╔══════════════════════════════════════════════════════════════════════╗
# ║  🧊 FROZEN MODULE — ADMIN INTEGRATIONS ROUTER — DO NOT MODIFY        ║
# ║  Status: ✅ DONE (frozen 2026-05-29 by product owner)                ║
# ║  /api/admin/integrations/* (UI заливает ключи сюда).                  ║
# ║  Email delivery dashboard endpoints frozen тоже.                      ║
# ║  ⛔ Не трогать без явного "разморозить admin integrations"           ║
# ║  📖 /app/memory/FROZEN_MODULES.md §1                                  ║
# ╚══════════════════════════════════════════════════════════════════════╝

"""app.integrations.router_admin_integrations — /api/admin/integrations CRUD.

Admin-only surface for managing third-party provider credentials.
ALL endpoints require admin auth via `verify_admin_token`.
"""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.core.security import verify_admin_token
from app.core.db import db

from . import credentials_service, stripe_service

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/admin/integrations",
    tags=["admin-integrations"],
    dependencies=[Depends(verify_admin_token)],
)


# Known providers (admin UI uses this for "add new" picker).
KNOWN_PROVIDERS = [
    "stripe",
    "paypal",
    "firebase_push",
    "expo_push",
    "postmark",
    "sendgrid",
    "resend",
    "twilio_sms",
    "auth_settings",
]


class TestEmailBody(BaseModel):
    to: str | None = None


class UpsertPayload(BaseModel):
    payload: dict = Field(default_factory=dict)
    mode: str = Field(default="test")  # "test" | "live"
    enabled: bool = Field(default=True)


class ToggleRequest(BaseModel):
    enabled: bool


@router.get("/")
async def list_all(_: Request):
    """List ALL configured providers with masked payloads."""
    summaries = await credentials_service.list_summaries(db=db)
    return {"providers": summaries, "known_providers": KNOWN_PROVIDERS}


@router.get("/{provider}")
async def get_one(provider: str, _: Request):
    """Get one provider config (masked secrets)."""
    rec = await credentials_service.get(provider, db=db)
    if not rec:
        raise HTTPException(status_code=404, detail=f"provider '{provider}' not configured")
    return {
        "provider": rec["provider"],
        "mode": rec["mode"],
        "enabled": rec["enabled"],
        "payload": credentials_service.mask_payload(rec["payload"]),
        "updated_at": rec["updated_at"],
        "updated_by": rec["updated_by"],
    }


@router.put("/{provider}")
async def upsert(provider: str, body: UpsertPayload, request: Request):
    """Upsert provider credentials. Secrets in payload replace stored values."""
    actor = "admin"
    try:
        principal = getattr(request.state, "principal", None)
        if principal:
            actor = principal.get("email") or principal.get("user_id") or "admin"
    except Exception:  # noqa: BLE001
        pass
    result = await credentials_service.upsert(
        provider, body.payload, mode=body.mode, enabled=body.enabled, actor=actor, db=db
    )
    return result


@router.post("/{provider}/toggle")
async def toggle(provider: str, body: ToggleRequest, request: Request):
    actor = "admin"
    try:
        principal = getattr(request.state, "principal", None)
        if principal:
            actor = principal.get("email") or principal.get("user_id") or "admin"
    except Exception:  # noqa: BLE001
        pass
    try:
        await credentials_service.set_enabled(provider, body.enabled, actor=actor, db=db)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))
    return {"provider": provider, "enabled": body.enabled}


@router.post("/{provider}/test")
async def test(provider: str, _: Request):
    """Provider-specific connection test. Returns {ok, stage, ...details}."""
    if provider == "stripe":
        result = await stripe_service.test_connection(db)
        return result
    if provider in ("resend", "sendgrid", "auth_settings"):
        # Real test: send a one-off email to the saved from_email.
        from app.system import email_delivery
        rec = await credentials_service.get(provider, db=db) if provider != "auth_settings" else None
        if provider != "auth_settings" and (not rec or not rec.get("enabled")):
            return {"ok": False, "stage": "credentials", "error": f"{provider} not configured/enabled"}
        # Recipient = saved from_email of the provider, or auth_settings.fromEmail.
        recipient = None
        if rec:
            recipient = (rec.get("payload") or {}).get("from_email")
        if not recipient:
            settings = await email_delivery.get_auth_settings()
            recipient = settings.get("fromEmail")
        if not recipient:
            return {"ok": False, "stage": "config", "error": "no from_email/fromEmail set"}
        result = await email_delivery.send_test_email(recipient)
        return {
            "ok": bool(result.get("ok")),
            "stage": "delivery",
            "provider": result.get("provider"),
            "id": result.get("id"),
            "error": result.get("error"),
            "recipient": recipient,
        }
    # Generic fallback for providers without a dedicated test yet.
    rec = await credentials_service.get(provider, db=db)
    if not rec:
        return {"ok": False, "stage": "credentials", "error": "not configured"}
    if not rec.get("enabled"):
        return {"ok": False, "stage": "credentials", "error": "disabled"}
    return {
        "ok": True,
        "stage": "credentials_present",
        "note": f"no live test wired for '{provider}' yet — keys are stored and decryptable",
    }


@router.post("/email/send-test")
async def send_test_email_to(body: TestEmailBody, _: Request):
    """Admin-only: send a test email to an arbitrary recipient.

    Body: {"to": "someone@example.com"}  (optional — defaults to auth_settings.fromEmail)
    """
    from app.system import email_delivery
    to = (body.to or "").strip()
    if not to:
        settings = await email_delivery.get_auth_settings()
        to = settings.get("fromEmail") or ""
    if not to:
        return {"ok": False, "error": "no recipient (specify 'to' or set auth_settings.fromEmail)"}
    result = await email_delivery.send_test_email(to)
    return {**result, "recipient": to}


@router.get("/email/delivery-stats")
async def email_delivery_stats(_: Request, window_hours: int = 168):
    """Aggregated delivery success rate by provider for the dashboard.

    Returns:
      {
        "window_hours": 168,
        "by_provider": [
          {"provider": "resend", "sent": 1240, "ok": 1228, "failed": 12, "rate": 0.99},
          {"provider": "mock",   "sent": 30,   "ok": 30,   "failed": 0,  "rate": 1.0},
        ],
        "by_purpose": [
          {"purpose": "register_verify", "ok": 1180, "failed": 5},
          {"purpose": "password_reset",  "ok": 60,   "failed": 7},
        ],
        "fallback_events": 4,
        "health": {"threshold": 3, "consecutive_failures": {"resend": 1}, "fallback_order": [...]},
        "recent_errors": [{ts, provider_used, error, purpose}]
      }
    """
    from datetime import timedelta as _td
    from app.core.utils import now_utc as _nu
    from app.system import email_delivery
    since = _nu() - _td(hours=max(1, int(window_hours)))

    # Aggregate by provider_used
    by_provider = await db.email_delivery_log.aggregate([
        {"$match": {"ts": {"$gte": since}}},
        {"$group": {
            "_id": "$provider_used",
            "sent": {"$sum": 1},
            "ok": {"$sum": {"$cond": ["$ok", 1, 0]}},
            "failed": {"$sum": {"$cond": ["$ok", 0, 1]}},
        }},
        {"$project": {
            "_id": 0,
            "provider": "$_id",
            "sent": 1,
            "ok": 1,
            "failed": 1,
            "rate": {"$cond": [{"$gt": ["$sent", 0]}, {"$divide": ["$ok", "$sent"]}, 1.0]},
        }},
        {"$sort": {"sent": -1}},
    ]).to_list(20)

    by_purpose = await db.email_delivery_log.aggregate([
        {"$match": {"ts": {"$gte": since}}},
        {"$group": {
            "_id": "$purpose",
            "ok": {"$sum": {"$cond": ["$ok", 1, 0]}},
            "failed": {"$sum": {"$cond": ["$ok", 0, 1]}},
        }},
        {"$project": {"_id": 0, "purpose": "$_id", "ok": 1, "failed": 1}},
        {"$sort": {"ok": -1}},
    ]).to_list(20)

    fallback_events = await db.email_delivery_log.count_documents({"ts": {"$gte": since}, "fallback": True})

    recent_errors_cursor = db.email_delivery_log.find(
        {"ts": {"$gte": since}, "ok": False},
        {"_id": 0, "ts": 1, "provider_used": 1, "error": 1, "purpose": 1, "fallback": 1},
    ).sort("ts", -1).limit(10)
    recent_errors = []
    async for d in recent_errors_cursor:
        if d.get("ts"):
            d["ts"] = d["ts"].isoformat() if hasattr(d["ts"], "isoformat") else str(d["ts"])
        recent_errors.append(d)

    # ── Auth-funnel × delivery-provider correlation ───────────────────
    # Joins the two layers the operator actually cares about: which email
    # provider was used to deliver the code, and whether the user ultimately
    # completed the funnel (verifiedAt is non-null for register; consumedAt
    # is non-null for password reset). Cheap aggregation, no new collections.
    async def _funnel_corr(coll, completion_field: str, label: str):
        pipeline = [
            {"$match": {"createdAt": {"$gte": since}, "lastDeliveryProvider": {"$exists": True}}},
            {"$group": {
                "_id": "$lastDeliveryProvider",
                "sent": {"$sum": 1},
                "completed": {"$sum": {"$cond": [{"$ifNull": [f"${completion_field}", False]}, 1, 0]}},
            }},
            {"$project": {
                "_id": 0,
                "funnel": {"$literal": label},
                "provider": "$_id",
                "sent": 1,
                "completed": 1,
                "rate": {"$cond": [{"$gt": ["$sent", 0]}, {"$divide": ["$completed", "$sent"]}, 0.0]},
            }},
            {"$sort": {"sent": -1}},
        ]
        try:
            return await coll.aggregate(pipeline).to_list(20)
        except Exception:
            return []

    funnel_correlation = []
    funnel_correlation += await _funnel_corr(db.email_verifications, "verifiedAt", "register")
    funnel_correlation += await _funnel_corr(db.password_resets,     "consumedAt", "password_reset")

    return {
        "window_hours": int(window_hours),
        "by_provider": by_provider,
        "by_purpose": by_purpose,
        "fallback_events": fallback_events,
        "health": email_delivery.get_failure_state(),
        "recent_errors": recent_errors,
        "funnel_correlation": funnel_correlation,
    }


@router.delete("/{provider}")
async def delete(provider: str, _: Request):
    """Remove a provider's credentials entirely."""
    res = await db["integration_credentials"].delete_one({"_id": provider})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail=f"provider '{provider}' not configured")
    credentials_service.invalidate_cache(provider)
    return {"provider": provider, "deleted": True}
