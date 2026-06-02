"""app.admin.provider_operations — Wave 3 (Provider Operations Center).

Aggregates already-existing provider signals from multiple collections into
one operator-facing dashboard. No new algorithms, no ML, no scoring beyond
deterministic rules.

Endpoints
---------
  GET /api/admin/provider-operations/cards
      Unified per-provider card list with funnel + status + availability +
      patterns + actions. Filters: status, city, search, limit.

  GET /api/admin/provider-operations/topology
      Per-city aggregate: total / Healthy / Slow / Dead / Overloaded +
      open_requests + no_bid_requests.

  POST /api/admin/provider-operations/{slug}/freeze
      Operator freeze: sets `frozenByAdmin=true` on the organization.
      Existing readers of `status` should ignore frozen providers.

  POST /api/admin/provider-operations/{slug}/unfreeze
      Reverse the freeze.
"""
from __future__ import annotations

from typing import Any
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, Body

from app.core.db import db
from app.core.security import verify_admin_token
from app.core.utils import now_utc


router = APIRouter()


# ─────────────────────────── helpers ─────────────────────────────────────


def _doc(d: dict | None) -> dict | None:
    if d is None:
        return None
    out: dict = {}
    for k, v in d.items():
        if isinstance(v, ObjectId):
            out[k] = str(v)
        elif isinstance(v, datetime):
            out[k] = v.isoformat()
        elif isinstance(v, list):
            out[k] = [_doc(x) if isinstance(x, dict) else (str(x) if isinstance(x, ObjectId) else (x.isoformat() if isinstance(x, datetime) else x)) for x in v]
        elif isinstance(v, dict):
            out[k] = _doc(v)
        else:
            out[k] = v
    return out


def _classify_status(received: int, opened: int, avg_response_min: float | None, active_jobs: int) -> str:
    """Deterministic rules — no ML, no AI, no scoring.

    DEAD       — received > 20 AND opened/received < 0.20
    OVERLOADED — active_jobs > 10
    SLOW       — avg_response_min > 30 minutes
    HEALTHY    — otherwise
    """
    if received > 20 and (opened / received if received else 0) < 0.20:
        return "dead"
    if active_jobs > 10:
        return "overloaded"
    if avg_response_min is not None and avg_response_min > 30:
        return "slow"
    return "healthy"


def _detect_patterns(received: int, opened: int, started: int, submitted: int, completed: int) -> list[str]:
    """Return list of behavioural pattern flags."""
    p: list[str] = []
    if received and (opened / received) < 0.20:
        p.append("low_open_rate")
    if started and (submitted / started) < 0.50:
        p.append("abandons_bids")
    if submitted and (completed / submitted) < 0.40:
        p.append("low_completion")
    return p


async def _funnel_for(slug: str) -> dict:
    """Build the per-provider funnel from existing substrate."""
    received = await db.inspector_exposures.count_documents({"providerSlug": slug})
    opened = await db.inspector_exposures.count_documents({"providerSlug": slug, "viewedAt": {"$exists": True, "$ne": None}})
    started = await db.service_request_bids.count_documents({"providerSlug": slug, "status": "draft"})
    submitted = await db.service_request_bids.count_documents({"providerSlug": slug, "status": {"$in": ["active", "accepted", "withdrawn", "expired"]}})
    completed = await db.bookings.count_documents({"providerSlug": slug, "status": "completed"})
    return {
        "received": received,
        "opened": opened,
        "started": started,
        "submitted": submitted,
        "completed": completed,
        "openRate": round((opened / received) * 100, 1) if received else 0.0,
        "submitRate": round((submitted / started) * 100, 1) if started else 0.0,
        "completionRate": round((completed / submitted) * 100, 1) if submitted else 0.0,
    }


# ─────────────────────────── ENDPOINTS ───────────────────────────────────


@router.get("/api/admin/provider-operations/cards")
async def provider_cards(
    status: str | None = Query(None, description="healthy|slow|dead|overloaded|all"),
    city: str | None = Query(None),
    search: str | None = Query(None, description="case-insensitive name/slug substring"),
    limit: int = Query(50, ge=1, le=200),
    _=Depends(verify_admin_token),
):
    """Provider Operations Center — unified per-provider card list."""
    q: dict = {}
    if city:
        q["city"] = city.lower()
    if search:
        q["$or"] = [
            {"name": {"$regex": search, "$options": "i"}},
            {"slug": {"$regex": search, "$options": "i"}},
        ]

    orgs = await db.organizations.find(q).limit(limit * 2).to_list(limit * 2)  # over-fetch to allow status filter
    cards: list[dict] = []
    for org in orgs:
        slug = org.get("slug")
        if not slug:
            continue
        perf = await db.provider_performance.find_one({"providerSlug": slug}) or {}
        avail = await db.provider_availability.find_one({"providerSlug": slug}) or {}
        funnel = await _funnel_for(slug)
        active_jobs = await db.bookings.count_documents({"providerSlug": slug, "status": {"$in": ["assigned", "in_progress"]}})
        avg_resp = perf.get("avgResponseTime") or org.get("avgResponseTimeMinutes")
        classified = _classify_status(funnel["received"], funnel["opened"], avg_resp, active_jobs)
        if status and status != "all" and classified != status:
            continue
        patterns = _detect_patterns(funnel["received"], funnel["opened"], funnel["started"], funnel["submitted"], funnel["completed"])
        card = {
            "slug": slug,
            "name": org.get("name"),
            "city": org.get("city"),
            "status": classified,
            "frozenByAdmin": bool(org.get("frozenByAdmin")),
            "online": bool(avail.get("isOnline")),
            "verified": bool(org.get("isVerified")),
            "ratingAvg": org.get("ratingAvg"),
            "reviewsCount": org.get("reviewsCount", 0),
            "activeJobs": active_jobs,
            "avgResponseMin": avg_resp,
            "acceptanceRate": perf.get("acceptanceRate"),
            "qualityScore": perf.get("qualityScore"),
            "patterns": patterns,
            **funnel,
        }
        cards.append(card)
        if len(cards) >= limit:
            break
    return {
        "cards": cards,
        "count": len(cards),
        "filters": {"status": status, "city": city, "search": search},
    }


@router.get("/api/admin/provider-operations/topology")
async def provider_topology(
    cities: str | None = Query(None, description="Comma-separated; default Berlin,Hamburg,Munich,Frankfurt"),
    _=Depends(verify_admin_token),
):
    """Per-city Provider Topology — Active / Healthy / Slow / Dead / Overloaded
    + open_requests + no_bid_requests, computed at request time."""
    if cities:
        city_list = [c.strip() for c in cities.split(",") if c.strip()]
    else:
        city_list = ["Berlin", "Hamburg", "Munich", "Frankfurt"]

    rows: list[dict] = []
    for city in city_list:
        city_lc = city.lower()
        orgs = await db.organizations.find({"city": city_lc}).to_list(500)
        counts = {"healthy": 0, "slow": 0, "dead": 0, "overloaded": 0, "frozen": 0}
        for org in orgs:
            slug = org.get("slug")
            if not slug:
                continue
            if org.get("frozenByAdmin"):
                counts["frozen"] += 1
                continue
            perf = await db.provider_performance.find_one({"providerSlug": slug}) or {}
            funnel = await _funnel_for(slug)
            active_jobs = await db.bookings.count_documents({"providerSlug": slug, "status": {"$in": ["assigned", "in_progress"]}})
            avg_resp = perf.get("avgResponseTime") or org.get("avgResponseTimeMinutes")
            classified = _classify_status(funnel["received"], funnel["opened"], avg_resp, active_jobs)
            counts[classified] = counts.get(classified, 0) + 1

        open_requests = await db.car_requests.count_documents({
            "$or": [{"city": city}, {"cityName": city}, {"cityNorm": city_lc}],
            "status": {"$nin": ["completed", "cancelled", "closed", "rejected"]},
        })

        # No-bid requests
        ids = await db.car_requests.find({"$or": [{"city": city}, {"cityName": city}, {"cityNorm": city_lc}]}, {"_id": 1, "id": 1}).to_list(500)
        no_bid = 0
        for r in ids:
            rid = r.get("id") or str(r.get("_id"))
            has = await db.service_request_bids.count_documents({"requestId": rid})
            if has == 0:
                no_bid += 1

        rows.append({
            "city": city,
            "total": len(orgs),
            "healthy": counts["healthy"],
            "slow": counts["slow"],
            "dead": counts["dead"],
            "overloaded": counts["overloaded"],
            "frozen": counts["frozen"],
            "openRequests": open_requests,
            "noBidRequests": no_bid,
        })
    return {"rows": rows, "asOf": now_utc().isoformat()}


@router.post("/api/admin/provider-operations/{slug}/freeze")
async def freeze_provider(slug: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    """Operator freeze — provider stops getting matched until unfrozen."""
    reason = (payload or {}).get("reason", "admin_freeze")
    r = await db.organizations.update_one(
        {"slug": slug},
        {"$set": {"frozenByAdmin": True, "frozenReason": reason, "frozenAt": now_utc(), "frozenBy": "admin"}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "provider not found")
    return {"ok": True, "slug": slug, "frozen": True}


@router.post("/api/admin/provider-operations/{slug}/unfreeze")
async def unfreeze_provider(slug: str, _=Depends(verify_admin_token)):
    r = await db.organizations.update_one(
        {"slug": slug},
        {"$set": {"frozenByAdmin": False, "unfrozenAt": now_utc(), "unfrozenBy": "admin"}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "provider not found")
    return {"ok": True, "slug": slug, "frozen": False}
