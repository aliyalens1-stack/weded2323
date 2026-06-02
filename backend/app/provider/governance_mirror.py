"""
P6.4 — Provider-side Governance Mirror.

Закрывает symmetry-gap, замеченный в substrate-аудите 2026-05-30:
admin может FREEZE provider'а (платформа / payouts / matching) и
наблюдать его attribution-историю, но сам provider до этого момента
не имел read-only зеркала. Без этого зеркала любая «заморозка» с точки
зрения provider'а — это silent breakage (запросы просто перестают
приходить, и в UI нет объяснения почему).

Surfaces:

  GET /api/provider/freezes
      Aggregated freeze status, surfaced from the SAME write paths the
      admin uses:
        • platform_settings.{type:'payments'}.frozen
            → admin POST /api/admin/payments/freeze
        • users.{stripeFrozen, stripeFrozenAt, stripeFrozenReason}
            → admin POST /api/admin/payments/freeze-provider/{id}
        • organizations.{frozenByAdmin, frozenAt, frozenReason, frozenBy}
            → admin POST /api/admin/provider-operations/{slug}/freeze
      Read-only. No new state vocabulary. NEVER writes — strictly a
      read projection of existing admin state.

  GET /api/provider/attribution/me
      Personal attribution funnel — last 30 days, по тем же коллекциям,
      что и admin observability (inspector_exposures + quotes +
      inspection_jobs + service_payments). NEW: разбивка по `source`,
      чтобы provider видел, КАК до него дошли запросы (organic /
      quick-request / pre-engagement / boost / direct). Это та же
      attribution-логика, что уже доступна admin через
      `/api/admin/provider-operations/board`, но в первом лице.

Authorization:
  Любой authenticated provider/inspector — `verify_user_token` дёргает
  JWT и принимает любую role. Доступ к чужим данным невозможен:
  identity берётся ИЗ токена (`sub`), а не из query/body.

Возвращаемые dict'ы — pydantic-shaped (typed) для admin-side consumers,
которые могут переиспользовать этот endpoint в audit-trail без проксей.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request

from app.core.db import get_db
from app.core.security import verify_user_token

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/provider", tags=["provider_governance_mirror"])


# ── helpers ───────────────────────────────────────────────────────────

def _iso(v: Any) -> Optional[str]:
    """Return ISO-8601 string for a datetime; pass through strings; None otherwise."""
    if v is None:
        return None
    if isinstance(v, datetime):
        return (v if v.tzinfo else v.replace(tzinfo=timezone.utc)).isoformat()
    return str(v)


def _classify_exposure_source(exp: dict) -> str:
    """Map an inspector_exposures doc to one of the canonical attribution
    channels. Pure read-only — never writes back.

    Canonical channels (P6.4 vocabulary):
      • quick_request   — surfaced via the Quick Request CORE flow
      • pre_engagement  — provider was pre-engaged on a hot zone
      • boost           — provider had an active boost / promoted ranking
      • marketplace     — normal marketplace exposure (default)
      • direct          — customer picked the provider directly (no ranking)

    The classification is conservative: any explicit source field on the
    document is honoured first; otherwise structural signals on the doc
    decide.
    """
    src = (exp.get("source") or exp.get("exposureSource") or "").lower().strip()
    if src in {"quick_request", "quick-request", "qr"}:
        return "quick_request"
    if src in {"pre_engagement", "pre-engagement", "preengagement"}:
        return "pre_engagement"
    if src in {"boost", "promoted", "monetization"}:
        return "boost"
    if src in {"direct", "manual"}:
        return "direct"

    # Structural signals — preserve admin-side conventions.
    if exp.get("waveReason") in {"pre_engagement", "preengagement"} or exp.get("preEngaged"):
        return "pre_engagement"
    if exp.get("boosted") or exp.get("isPromoted"):
        return "boost"
    if exp.get("isQuickRequest") or exp.get("quickRequestId"):
        return "quick_request"
    return "marketplace"


# ── endpoint 1: /api/provider/freezes ────────────────────────────────

@router.get("/freezes")
async def my_freezes(payload: dict = Depends(verify_user_token)):
    """Return the calling provider's complete freeze state.

    Reads admin-written state from three sources:
      1. platform_settings (global freeze of ALL payouts)
      2. users.stripeFrozen (this provider's stripe-payouts freeze)
      3. organizations.frozenByAdmin (this provider's matching freeze)

    Response shape:
      {
        "frozen": bool,             # ANY of the three is true
        "platform": { frozen, frozenAt, frozenReason },
        "payouts":  { frozen, frozenAt, frozenReason },
        "matching": { frozen, frozenAt, frozenReason, frozenBy, orgSlug } | null,
        "fetchedAt": iso,
      }
    """
    db = get_db()
    user_id = payload.get("sub") or payload.get("userId")
    if not user_id:
        raise HTTPException(401, "Invalid token: missing subject")

    # 1) Platform-wide payouts freeze ────────────────────────────────
    settings = await db.platform_settings.find_one(
        {"type": "payments"}, {"_id": 0}
    ) or {}
    platform = {
        "frozen": bool(settings.get("frozen", False)),
        "frozenAt": _iso(settings.get("frozenAt")),
        "frozenReason": settings.get("frozenReason"),
    }

    # 2) Per-provider stripe payouts freeze ──────────────────────────
    user_doc = None
    # JWT can carry sub as either ObjectId-hex or raw string. Try both,
    # honouring the legacy id shapes seen elsewhere in the codebase.
    try:
        user_doc = await db.users.find_one({"_id": ObjectId(user_id)})
    except Exception:
        user_doc = None
    if user_doc is None:
        user_doc = await db.users.find_one({"_id": user_id})
    if user_doc is None:
        user_doc = await db.users.find_one({"id": user_id})

    payouts = {
        "frozen": bool((user_doc or {}).get("stripeFrozen", False)),
        "frozenAt": _iso((user_doc or {}).get("stripeFrozenAt")),
        "frozenReason": (user_doc or {}).get("stripeFrozenReason"),
    }

    # 3) Per-organization matching freeze ────────────────────────────
    org_slug = None
    if user_doc:
        org_slug = (
            user_doc.get("organizationSlug")
            or user_doc.get("orgSlug")
            or user_doc.get("providerSlug")
        )
    org_doc = None
    if org_slug:
        org_doc = await db.organizations.find_one({"slug": org_slug}, {"_id": 0})
    # Fallback — many seed/orgs link via ownerUserId rather than slug on user.
    # Real seed (see seed scripts) uses `ownerId` as a string ObjectId, so we
    # try both legacy field names + both string/ObjectId encodings.
    if org_doc is None:
        try:
            _oid = ObjectId(user_id) if len(user_id) == 24 else None
        except Exception:
            _oid = None
        candidates = [
            {"ownerId": user_id},
            {"ownerUserId": user_id},
            {"providerUserId": user_id},
        ]
        if _oid is not None:
            candidates += [
                {"ownerId": _oid},
                {"ownerUserId": _oid},
                {"providerUserId": _oid},
            ]
        org_doc = await db.organizations.find_one({"$or": candidates}, {"_id": 0})

    matching: Optional[dict] = None
    if org_doc is not None:
        matching = {
            "frozen": bool(org_doc.get("frozenByAdmin", False)),
            "frozenAt": _iso(org_doc.get("frozenAt")),
            "frozenReason": org_doc.get("frozenReason"),
            "frozenBy": org_doc.get("frozenBy"),
            "orgSlug": org_doc.get("slug"),
        }

    overall = (
        platform["frozen"]
        or payouts["frozen"]
        or (matching is not None and matching["frozen"])
    )

    return {
        "frozen": overall,
        "platform": platform,
        "payouts": payouts,
        "matching": matching,
        "fetchedAt": datetime.now(timezone.utc).isoformat(),
    }


# ── endpoint 2: /api/provider/attribution/me ─────────────────────────

@router.get("/attribution/me")
async def my_attribution(
    payload: dict = Depends(verify_user_token),
    window_days: int = 30,
):
    """Personal attribution funnel for the calling provider/inspector.

    Same read-only philosophy as journey_analytics — reads from the
    write paths used by matching/quoting/jobs, then projects the
    funnel + per-channel breakdown.

    Response shape:
      {
        "windowDays": 30,
        "fetchedAt": iso,
        "funnel": {
          "exposed": int,          # inspector_exposures (visible)
          "opened":  int,          # inspector_exposure_events type=opened
          "bid":     int,          # quotes submitted
          "won":     int,          # inspection_jobs status in claimed|inspecting|done
          "completed": int,        # inspection_jobs status=done
        },
        "channels": [
          { "source": "marketplace", "exposed": int, "opened": int, "won": int, "share": 0.71 },
          ...
        ],
        "topRequests": [
          { "requestId", "jobId", "exposedAt", "status", "source" }, ...  # latest 5
        ],
      }
    """
    db = get_db()
    user_id = payload.get("sub") or payload.get("userId")
    if not user_id:
        raise HTTPException(401, "Invalid token: missing subject")

    # Clamp window to [1, 365] — protect against accidental full-history scans.
    window_days = max(1, min(int(window_days or 30), 365))
    since = datetime.now(timezone.utc) - timedelta(days=window_days)
    since_iso = since.isoformat()

    # ── exposures (visible only, so we don't count expired-without-view)
    exposures: list[dict] = []
    async for doc in db.inspector_exposures.find(
        {
            "$or": [{"inspectorId": user_id}, {"userId": user_id}],
            "status": {"$in": ["visible", "opened", "claimed"]},
        },
        {"_id": 0, "requestId": 1, "jobId": 1, "source": 1, "exposureSource": 1,
         "waveReason": 1, "preEngaged": 1, "boosted": 1, "isPromoted": 1,
         "isQuickRequest": 1, "quickRequestId": 1, "exposedAt": 1, "status": 1},
    ):
        # exposedAt can be datetime OR iso string — normalize for filter
        ea = doc.get("exposedAt")
        ea_dt = ea if isinstance(ea, datetime) else None
        if ea_dt and ea_dt.tzinfo is None:
            ea_dt = ea_dt.replace(tzinfo=timezone.utc)
        if ea_dt and ea_dt < since:
            continue
        if isinstance(ea, str) and ea < since_iso:
            continue
        exposures.append(doc)

    exposed_total = len(exposures)

    # ── per-channel breakdown
    by_channel: dict[str, dict] = {}
    for exp in exposures:
        src = _classify_exposure_source(exp)
        ch = by_channel.setdefault(src, {"source": src, "exposed": 0, "opened": 0, "won": 0})
        ch["exposed"] += 1

    # ── opened events (count per channel via join on requestId/jobId)
    opened_total = await db.inspector_exposure_events.count_documents(
        {"inspectorId": user_id, "type": "opened", "at": {"$gte": since_iso}}
    )

    # For per-channel "opened", project events to exposure docs by requestId.
    if opened_total > 0 and exposures:
        exp_by_req = {e.get("requestId"): _classify_exposure_source(e)
                      for e in exposures if e.get("requestId")}
        async for ev in db.inspector_exposure_events.find(
            {"inspectorId": user_id, "type": "opened", "at": {"$gte": since_iso}},
            {"_id": 0, "requestId": 1},
        ):
            rid = ev.get("requestId")
            src = exp_by_req.get(rid)
            if src and src in by_channel:
                by_channel[src]["opened"] += 1

    # ── bids (submitted quotes)
    bid_total = await db.quotes.count_documents(
        {"providerUserId": user_id,
         "status": {"$in": ["submitted", "sent", "accepted"]},
         "createdAt": {"$gte": since_iso}}
    )

    # ── jobs won + completed
    won_total = await db.inspection_jobs.count_documents(
        {"inspectorId": user_id,
         "status": {"$in": ["claimed", "inspecting", "done"]}}
    )
    completed_total = await db.inspection_jobs.count_documents(
        {"inspectorId": user_id, "status": "done"}
    )

    # Per-channel "won" — link jobs back to source via exposure mapping
    if exposures:
        exp_by_job = {e.get("jobId"): _classify_exposure_source(e)
                      for e in exposures if e.get("jobId")}
        async for job in db.inspection_jobs.find(
            {"inspectorId": user_id,
             "status": {"$in": ["claimed", "inspecting", "done"]}},
            {"_id": 0, "id": 1, "jobId": 1, "status": 1},
        ):
            jid = job.get("id") or job.get("jobId")
            src = exp_by_job.get(jid)
            if src and src in by_channel:
                by_channel[src]["won"] += 1

    # ── normalize channel shares
    channels = sorted(by_channel.values(), key=lambda x: -x["exposed"])
    for ch in channels:
        ch["share"] = round(ch["exposed"] / exposed_total, 4) if exposed_total else 0.0

    # ── recent exposures (top 5, newest first)
    def _sort_key(d: dict):
        ea = d.get("exposedAt")
        if isinstance(ea, datetime):
            return ea
        if isinstance(ea, str):
            try:
                return datetime.fromisoformat(ea.replace("Z", "+00:00"))
            except Exception:
                return datetime.min.replace(tzinfo=timezone.utc)
        return datetime.min.replace(tzinfo=timezone.utc)

    recent = sorted(exposures, key=_sort_key, reverse=True)[:5]
    top_requests = [
        {
            "requestId": r.get("requestId"),
            "jobId": r.get("jobId"),
            "exposedAt": _iso(r.get("exposedAt")),
            "status": r.get("status"),
            "source": _classify_exposure_source(r),
        }
        for r in recent
    ]

    return {
        "windowDays": window_days,
        "fetchedAt": datetime.now(timezone.utc).isoformat(),
        "funnel": {
            "exposed": exposed_total,
            "opened": opened_total,
            "bid": bid_total,
            "won": won_total,
            "completed": completed_total,
        },
        "channels": channels,
        "topRequests": top_requests,
    }
