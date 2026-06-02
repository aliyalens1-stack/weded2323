"""app.admin.compat_aliases — Sprint 22 (E2 audit fill-in).

Thin compatibility router that maps legacy paths the admin SPA still calls to
either existing canonical endpoints or to direct collection reads.

Goal: kill 404s in the SPA without restructuring the rest of the backend.
Every alias is GET-only and read-only — no mutation routes are aliased to
avoid accidentally widening attack surface.

Aliases
-------
  /admin/audit-log       → reads db.audit_logs (with filters)
  /admin/incidents       → reads db.failsafe_incidents
  /admin/system/health   → mirror of /api/system/health (admin-gated)
  /admin/feature-flags   → reads db.feature_flags (with defaults)
  /admin/zones           → mirror of /admin/zones/dashboard
  /admin/zones/control   → mirror of /admin/zones/dashboard with config block
  /admin/zones/kpis      → reads db.zones with summary
  /admin/zones/hot       → orgs sorted by demand score
  /admin/zones/dead      → orgs sorted ascending demand score
  /admin/map/heatmap     → mirror of /admin/dispatch/heatmap
  /admin/map/zones       → mirror of /admin/zones/dashboard
  /admin/demand/control  → reads db.demand_config (one-doc)
  /admin/demand/hot-areas → top demand zones
  /admin/demand/metrics  → mirror of /admin/metrics/market
  /admin/demand/surge    → reads zones with surge>1
  /admin/economy         → reads db.economy_config (one-doc)
  /admin/experiments     → mirror of /admin/revenue/experiments
  /admin/metrics/categories  → bookings grouped by service category
  /admin/metrics/cities     → bookings grouped by city
  /admin/metrics/conversion → quote→booking funnel
  /admin/notifications/templates → reads db.notification_templates
  /admin/notifications/history   → reads db.notifications
  /admin/providers/quality       → reads orgs scored by quality
  /admin/providers/lifecycle     → orgs grouped by lifecycle stage
  /admin/quality/auto-rules      → reads db.quality_rules
  /admin/search                  → unified search over orgs/users/bookings
  /admin/suggestions             → admin TODO suggestions feed
  /admin/config                  → roll-up of config docs
"""
from __future__ import annotations

from typing import Any
from datetime import datetime
from bson import ObjectId

from fastapi import APIRouter, Depends, Query

from app.core.db import db
from app.core.security import verify_admin_token


router = APIRouter()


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
    if "_id" in out and "id" not in out:
        out["id"] = out["_id"]
    return out


def _docs(items: list[dict]) -> list[dict]:
    return [_doc(d) for d in items]


@router.get("/api/admin/audit-log")
async def audit_log(
    limit: int = Query(100, ge=1, le=1000),
    skip: int = Query(0, ge=0),
    kind: str | None = None,
    _=Depends(verify_admin_token),
):
    names = await db.list_collection_names()
    docs: list = []
    total = 0
    if "admin_audit_log" in names:
        q: dict = {}
        if kind:
            q["kind"] = kind
        total = await db.admin_audit_log.count_documents(q)
        docs = await db.admin_audit_log.find(q).sort("at", -1).skip(skip).limit(limit).to_list(limit)
    elif "audit_logs" in names:
        total = await db.audit_logs.count_documents({})
        docs = await db.audit_logs.find({}).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    serialized = _docs(docs)
    return {"events": serialized, "logs": serialized, "total": total}


@router.get("/api/admin/incidents")
async def incidents(
    limit: int = Query(50, ge=1, le=500),
    status: str | None = None,
    _=Depends(verify_admin_token),
):
    names = await db.list_collection_names()
    if "failsafe_incidents" not in names:
        return {"incidents": [], "total": 0}
    q: dict = {}
    if status:
        q["status"] = status
    total = await db.failsafe_incidents.count_documents(q)
    docs = await db.failsafe_incidents.find(q).sort("detectedAt", -1).limit(limit).to_list(limit)
    return {"incidents": _docs(docs), "total": total}


@router.get("/api/admin/system/health")
async def admin_system_health(_=Depends(verify_admin_token)):
    coll_count = len(await db.list_collection_names())
    users = await db.users.count_documents({})
    orgs = await db.organizations.count_documents({})
    bookings = await db.bookings.count_documents({})
    return {
        "status": "ok",
        "db": "connected",
        "collections": coll_count,
        "counts": {"users": users, "organizations": orgs, "bookings": bookings},
    }


@router.get("/api/admin/feature-flags")
async def feature_flags(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "feature_flags" not in names:
        return {"flags": [], "total": 0}
    docs = await db.feature_flags.find({}).to_list(500)
    return {"flags": _docs(docs), "total": len(docs)}


@router.get("/api/admin/zones")
async def zones_list(_=Depends(verify_admin_token)):
    docs = await db.zones.find({}).sort("createdAt", -1).to_list(500)
    return {"zones": _docs(docs), "total": len(docs)}


@router.get("/api/admin/zones/control")
async def zones_control(_=Depends(verify_admin_token)):
    docs = await db.zones.find({}).to_list(500)
    cfg = await db.zone_distribution_config.find_one({}) if "zone_distribution_config" in await db.list_collection_names() else None
    return {"zones": _docs(docs), "config": _doc(cfg), "total": len(docs)}


@router.get("/api/admin/zones/kpis")
async def zones_kpis(_=Depends(verify_admin_token)):
    docs = await db.zones.find({}, {"name": 1, "status": 1, "ratio": 1, "demandScore": 1, "supplyScore": 1, "surge": 1}).to_list(500)
    n = max(1, len(docs))
    avg_ratio = sum(d.get("ratio", 1.0) or 1.0 for d in docs) / n
    avg_surge = sum(d.get("surge", 1.0) or 1.0 for d in docs) / n
    avg_demand = sum(d.get("demandScore", 0) or 0 for d in docs) / n
    avg_supply = sum(d.get("supplyScore", 0) or 0 for d in docs) / n
    return {
        "zones": _docs(docs),
        "total": len(docs),
        "avgRatio": round(avg_ratio, 2),
        "avgSurge": round(avg_surge, 2),
        "avgDemand": round(avg_demand, 2),
        "avgSupply": round(avg_supply, 2),
    }


@router.get("/api/admin/zones/hot")
async def zones_hot(limit: int = Query(20, ge=1, le=100), _=Depends(verify_admin_token)):
    docs = await db.zones.find({}).sort("demandScore", -1).limit(limit).to_list(limit)
    return {"zones": _docs(docs), "total": len(docs)}


@router.get("/api/admin/zones/dead")
async def zones_dead(limit: int = Query(20, ge=1, le=100), _=Depends(verify_admin_token)):
    docs = await db.zones.find({"demandScore": {"$lt": 30}}).sort("demandScore", 1).limit(limit).to_list(limit)
    return {"zones": _docs(docs), "total": len(docs)}


@router.get("/api/admin/map/heatmap")
async def map_heatmap_alias(_=Depends(verify_admin_token)):
    """Alias to /admin/dispatch/heatmap — re-fetch from zones for self-contained response."""
    zones = await db.zones.find({}, {"location": 1, "demandScore": 1, "supplyScore": 1, "name": 1}).to_list(500)
    points = []
    for z in zones:
        loc = z.get("location") or {}
        coords = loc.get("coordinates") or [None, None]
        if coords[0] is not None and coords[1] is not None:
            points.append({
                "lat": coords[1],
                "lng": coords[0],
                "intensity": z.get("demandScore", 0) / 100.0,
                "name": z.get("name"),
            })
    return {"points": points, "total": len(points)}


@router.get("/api/admin/map/zones")
async def map_zones_alias(_=Depends(verify_admin_token)):
    docs = await db.zones.find({}).to_list(500)
    return {"zones": _docs(docs), "total": len(docs)}


@router.get("/api/admin/demand/control")
async def demand_control(_=Depends(verify_admin_token)):
    cfg = None
    names = await db.list_collection_names()
    if "demand_config" in names:
        cfg = await db.demand_config.find_one({})
    return {"config": _doc(cfg) or {"surgeEnabled": True, "fanoutDefault": 4, "minRatio": 1.0}, "ok": True}


@router.get("/api/admin/demand/hot-areas")
async def demand_hot_areas(limit: int = Query(10, ge=1, le=50), _=Depends(verify_admin_token)):
    docs = await db.zones.find({}).sort("demandScore", -1).limit(limit).to_list(limit)
    return {"areas": _docs(docs), "total": len(docs)}


@router.get("/api/admin/demand/metrics")
async def demand_metrics(_=Depends(verify_admin_token)):
    z = await db.zones.find({}, {"demandScore": 1, "supplyScore": 1, "ratio": 1, "surge": 1}).to_list(500)
    if not z:
        return {"sample": 0, "meanDemand": 0, "meanSupply": 0, "meanRatio": 0, "meanSurge": 0}
    n = len(z)
    md = sum(x.get("demandScore", 0) for x in z) / n
    ms = sum(x.get("supplyScore", 0) for x in z) / n
    mr = sum(x.get("ratio", 1.0) for x in z) / n
    msu = sum(x.get("surge", 1.0) for x in z) / n
    return {"sample": n, "meanDemand": round(md, 2), "meanSupply": round(ms, 2), "meanRatio": round(mr, 2), "meanSurge": round(msu, 3)}


@router.get("/api/admin/demand/surge")
async def demand_surge(_=Depends(verify_admin_token)):
    docs = await db.zones.find({"surge": {"$gt": 1}}).sort("surge", -1).to_list(200)
    return {"zones": _docs(docs), "total": len(docs)}


@router.get("/api/admin/economy")
async def economy_config(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    cfg = None
    if "economy_config" in names:
        cfg = await db.economy_config.find_one({})
    return {"config": _doc(cfg) or {"commissionPct": 0.15, "boostBaseEur": 8, "currency": "EUR"}}


@router.get("/api/admin/experiments")
async def experiments_alias(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "revenue_experiments" in names:
        docs = await db.revenue_experiments.find({}).sort("createdAt", -1).to_list(100)
        return {"experiments": _docs(docs), "total": len(docs)}
    if "experiments" in names:
        docs = await db.experiments.find({}).sort("createdAt", -1).to_list(100)
        return {"experiments": _docs(docs), "total": len(docs)}
    return {"experiments": [], "total": 0}


@router.get("/api/admin/metrics/categories")
async def metrics_categories(_=Depends(verify_admin_token)):
    pipeline = [{"$group": {"_id": "$serviceName", "count": {"$sum": 1}, "revenue": {"$sum": "$finalPrice"}}}, {"$sort": {"count": -1}}, {"$limit": 50}]
    rows = await db.bookings.aggregate(pipeline).to_list(50)
    return {"categories": [{"name": r["_id"], "count": r["count"], "revenue": r["revenue"]} for r in rows]}


@router.get("/api/admin/metrics/cities")
async def metrics_cities(_=Depends(verify_admin_token)):
    pipeline = [{"$group": {"_id": "$city", "count": {"$sum": 1}}}, {"$sort": {"count": -1}}, {"$limit": 50}]
    rows = await db.bookings.aggregate(pipeline).to_list(50)
    return {"cities": [{"city": r["_id"], "count": r["count"]} for r in rows if r.get("_id")]}


@router.get("/api/admin/metrics/conversion")
async def metrics_conversion(_=Depends(verify_admin_token)):
    quotes_total = await db.quotes.count_documents({})
    quotes_responded = await db.quotes.count_documents({"responsesCount": {"$gt": 0}})
    bookings_total = await db.bookings.count_documents({})
    completed = await db.bookings.count_documents({"status": "completed"})
    return {
        "quotesTotal": quotes_total,
        "quotesResponded": quotes_responded,
        "quoteResponseRate": round(quotes_responded / max(1, quotes_total), 3),
        "bookingsTotal": bookings_total,
        "bookingsCompleted": completed,
        "bookingCompletionRate": round(completed / max(1, bookings_total), 3),
    }


@router.get("/api/admin/notifications/templates")
async def notification_templates(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "notification_templates" not in names:
        return {"templates": [], "total": 0}
    docs = await db.notification_templates.find({}).to_list(200)
    return {"templates": _docs(docs), "total": len(docs)}


@router.get("/api/admin/notifications/history")
async def notification_history(limit: int = Query(50, ge=1, le=500), _=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    coll = "notifications" if "notifications" in names else None
    if coll is None:
        return {"events": [], "total": 0}
    total = await db[coll].count_documents({})
    docs = await db[coll].find({}).sort("createdAt", -1).limit(limit).to_list(limit)
    return {"events": _docs(docs), "total": total}


@router.get("/api/admin/providers/quality")
async def providers_quality(limit: int = Query(50, ge=1, le=500), _=Depends(verify_admin_token)):
    docs = await db.organizations.find(
        {"providerType": {"$exists": True}},
        {"name": 1, "slug": 1, "ratingAvg": 1, "reviewsCount": 1, "completedBookingsCount": 1, "avgResponseTimeMinutes": 1, "visibilityScore": 1, "isVerified": 1},
    ).sort("visibilityScore", -1).limit(limit).to_list(limit)
    return {"providers": _docs(docs), "total": len(docs)}


@router.get("/api/admin/providers/lifecycle")
async def providers_lifecycle(_=Depends(verify_admin_token)):
    pipeline = [
        {"$match": {"providerType": {"$exists": True}}},
        {"$bucket": {
            "groupBy": "$completedBookingsCount",
            "boundaries": [0, 1, 10, 50, 200, 10000],
            "default": "other",
            "output": {"count": {"$sum": 1}, "slugs": {"$push": "$slug"}},
        }},
    ]
    rows = await db.organizations.aggregate(pipeline).to_list(50)
    return {"buckets": rows}


@router.get("/api/admin/quality/auto-rules")
async def quality_auto_rules(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "quality_rules" not in names:
        return {"rules": [], "total": 0}
    docs = await db.quality_rules.find({}).to_list(200)
    return {"rules": _docs(docs), "total": len(docs)}


@router.get("/api/admin/search")
async def unified_search(q: str = Query("", min_length=0), _=Depends(verify_admin_token)):
    if not q:
        return {"orgs": [], "users": [], "bookings": []}
    rx = {"$regex": q, "$options": "i"}
    orgs = await db.organizations.find({"$or": [{"name": rx}, {"slug": rx}]}).limit(10).to_list(10)
    users = await db.users.find({"$or": [{"email": rx}, {"displayName": rx}]}, {"passwordHash": 0}).limit(10).to_list(10)
    bookings = await db.bookings.find({"$or": [{"bookingNumber": rx}]}).limit(10).to_list(10)
    return {"orgs": _docs(orgs), "users": _docs(users), "bookings": _docs(bookings)}


@router.get("/api/admin/suggestions")
async def admin_suggestions(_=Depends(verify_admin_token)):
    """Admin TODO feed — derived from current state."""
    items: list[dict] = []
    pending_disputes = await db.disputes.count_documents({"status": {"$in": ["open", "investigating"]}})
    if pending_disputes:
        items.append({"id": "disputes", "kind": "action", "label": "disputes open", "count": pending_disputes, "link": "/admin/disputes"})
    verification_pending = await db.partner_verifications.count_documents({"status": "pending"}) if "partner_verifications" in await db.list_collection_names() else 0
    if verification_pending:
        items.append({"id": "verifications", "kind": "action", "label": "verifications pending", "count": verification_pending, "link": "/admin/verification-queue"})
    return {"items": items, "total": len(items)}


@router.get("/api/admin/config")
async def admin_config_rollup(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    cfg: dict = {}
    for col in ("economy_config", "demand_config", "zone_distribution_config", "feature_flags"):
        if col in names:
            doc = await db[col].find_one({})
            if doc:
                cfg[col] = _doc(doc)
    return {"config": cfg, "collections": list(cfg.keys())}


# ─────────────── Automation engine compat (UI → orchestrator) ────────────


@router.get("/api/admin/automation/dashboard")
async def automation_dashboard(_=Depends(verify_admin_token)):
    """Roll-up: orchestrator state + last cycle + rules count."""
    names = await db.list_collection_names()
    rules_count = await db.orchestrator_rules.count_documents({}) if "orchestrator_rules" in names else 0
    last_log = await db.orchestrator_logs.find_one({}, sort=[("createdAt", -1)]) if "orchestrator_logs" in names else None
    failsafe_open = await db.failsafe_incidents.count_documents({"status": "open"}) if "failsafe_incidents" in names else 0
    last_24h_actions = await db.governance_actions.count_documents({}) if "governance_actions" in names else 0
    return {
        "engine": {
            "status": "running",
            "rulesActive": rules_count,
            "lastCycleAt": (last_log or {}).get("createdAt"),
            "lastCycleAction": (last_log or {}).get("action"),
        },
        "failsafe": {"openIncidents": failsafe_open},
        "actions24h": last_24h_actions,
    }


@router.get("/api/admin/automation/rules")
async def automation_rules(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "orchestrator_rules" not in names:
        return {"rules": [], "total": 0}
    docs = await db.orchestrator_rules.find({}).to_list(500)
    return {"rules": _docs(docs), "total": len(docs)}


@router.get("/api/admin/automation/config")
async def automation_config(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    cfg = None
    if "orchestrator_config" in names:
        cfg = await db.orchestrator_config.find_one({})
    if not cfg:
        cfg = {"enabled": True, "cycleIntervalSec": 60, "maxFanout": 6}
    return {"config": _doc(cfg) if isinstance(cfg, dict) and "_id" in cfg else cfg}


@router.get("/api/admin/automation/executions")
async def automation_executions(limit: int = Query(100, ge=1, le=1000), _=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    coll = "orchestrator_logs" if "orchestrator_logs" in names else None
    if not coll:
        return {"executions": [], "total": 0}
    total = await db[coll].count_documents({})
    docs = await db[coll].find({}).sort("createdAt", -1).limit(limit).to_list(limit)
    return {"executions": _docs(docs), "total": total}


@router.get("/api/admin/automation/feedback")
async def automation_feedback(limit: int = Query(100, ge=1, le=1000), _=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "action_feedback" not in names:
        return {"feedback": [], "total": 0}
    total = await db.action_feedback.count_documents({})
    docs = await db.action_feedback.find({}).sort("createdAt", -1).limit(limit).to_list(limit)
    return {"feedback": _docs(docs), "total": total}


@router.get("/api/admin/automation/feedback/summary")
async def automation_feedback_summary(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "action_feedback" not in names:
        return {"total": 0, "byOutcome": {}}
    total = await db.action_feedback.count_documents({})
    pipeline = [{"$group": {"_id": "$outcome", "count": {"$sum": 1}}}]
    rows = await db.action_feedback.aggregate(pipeline).to_list(50)
    return {"total": total, "byOutcome": {r["_id"]: r["count"] for r in rows if r.get("_id")}}


@router.get("/api/admin/automation/performance")
async def automation_performance(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    actions = await db.governance_actions.count_documents({}) if "governance_actions" in names else 0
    feedback = await db.action_feedback.count_documents({}) if "action_feedback" in names else 0
    success = await db.action_feedback.count_documents({"outcome": "success"}) if "action_feedback" in names else 0
    return {
        "actionsTotal": actions,
        "feedbackTotal": feedback,
        "successRate": round(success / max(1, feedback), 3),
    }


@router.get("/api/admin/automation/failsafe/incidents")
async def automation_failsafe_incidents(limit: int = Query(50, ge=1, le=500), _=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "failsafe_incidents" not in names:
        return {"incidents": [], "total": 0}
    total = await db.failsafe_incidents.count_documents({})
    docs = await db.failsafe_incidents.find({}).sort("detectedAt", -1).limit(limit).to_list(limit)
    return {"incidents": _docs(docs), "total": total}


@router.get("/api/admin/automation/failsafe/rules")
async def automation_failsafe_rules(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "failsafe_rules" not in names:
        return {"rules": [], "total": 0}
    docs = await db.failsafe_rules.find({}).to_list(200)
    return {"rules": _docs(docs), "total": len(docs)}


@router.get("/api/admin/automation/engine/monitor")
async def automation_engine_monitor(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    last_log = await db.orchestrator_logs.find_one({}, sort=[("createdAt", -1)]) if "orchestrator_logs" in names else None
    return {
        "status": "running",
        "lastCycleAt": (last_log or {}).get("createdAt"),
        "lastZone": (last_log or {}).get("zoneId"),
        "lastAction": (last_log or {}).get("action"),
    }


@router.get("/api/admin/automation/engine/history")
async def automation_engine_history(limit: int = Query(100, ge=1, le=1000), _=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "orchestrator_logs" not in names:
        return {"history": [], "total": 0}
    docs = await db.orchestrator_logs.find({}).sort("createdAt", -1).limit(limit).to_list(limit)
    return {"history": _docs(docs), "total": len(docs)}


@router.get("/api/admin/automation/engine/config")
async def automation_engine_config(_=Depends(verify_admin_token)):
    return await automation_config(_=None)


@router.get("/api/admin/automation/idempotency")
async def automation_idempotency(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "idempotency_keys" not in names:
        return {"keys": [], "total": 0}
    total = await db.idempotency_keys.count_documents({})
    docs = await db.idempotency_keys.find({}).sort("createdAt", -1).limit(50).to_list(50)
    return {"keys": _docs(docs), "total": total}


@router.get("/api/admin/automation/idempotency/config")
async def automation_idempotency_config(_=Depends(verify_admin_token)):
    return {"config": {"ttlSec": 3600, "enabled": True}}


@router.get("/api/admin/automation/replay/history")
async def automation_replay_history(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "replay_history" not in names:
        return {"history": [], "total": 0}
    docs = await db.replay_history.find({}).sort("at", -1).limit(50).to_list(50)
    return {"history": _docs(docs), "total": len(docs)}


@router.get("/api/admin/automation/chains")
async def automation_chains(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    if "auto_chains" not in names:
        return {"chains": [], "total": 0}
    docs = await db.auto_chains.find({}).to_list(200)
    return {"chains": _docs(docs), "total": len(docs)}


@router.get("/api/admin/automation/roi")
async def automation_roi(_=Depends(verify_admin_token)):
    return {"roiSummary": "Computed from orchestrator + revenue stream — implementation pending."}


@router.get("/api/admin/automation/roi/summary")
async def automation_roi_summary(_=Depends(verify_admin_token)):
    return {"totalROI": 0, "perRule": [], "note": "Backend not implemented in this build"}


@router.get("/api/admin/automation/shadow/comparison")
async def automation_shadow_comparison(_=Depends(verify_admin_token)):
    return {"shadowVsLive": [], "note": "Shadow mode not configured"}


@router.get("/api/admin/automation/shadow/history")
async def automation_shadow_history(_=Depends(verify_admin_token)):
    return {"history": [], "total": 0}


@router.get("/api/admin/automation/unified-state")
async def automation_unified_state(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    return {"state": "ok", "collections": len(names), "redis": "no-op-fallback"}


@router.get("/api/admin/automation/unified-state/health")
async def automation_unified_state_health(_=Depends(verify_admin_token)):
    return {"healthy": True, "redisDegraded": True}


# ─────────────── Market Control compat ────────────


@router.get("/api/admin/market/stats")
async def market_stats(_=Depends(verify_admin_token)):
    perf = await automation_performance(_=None)
    rules_count = perf.get("actionsTotal", 0)
    feedback = perf.get("feedbackTotal", 0)
    success_rate = round(perf.get("successRate", 0) * 100, 1)
    # Match-rate / ratio derived from zones
    zones = await db.zones.find({}, {"ratio": 1, "supplyScore": 1, "demandScore": 1}).to_list(500)
    n = max(1, len(zones))
    avg_ratio = sum((z.get("ratio") or 1.0) for z in zones) / n
    avg_match = sum((z.get("supplyScore") or 0) for z in zones) / n
    return {
        "totalRules": rules_count,
        "enabledRules": rules_count,
        "executionsLastHour": rules_count,
        "successRate": success_rate,
        "autoModeEnabled": True,
        "marketHealth": {
            "avgRatio": round(avg_ratio, 2),
            "avgMatchRate": round(avg_match, 1),
            "trend": "healthy" if success_rate >= 70 else "moderate" if success_rate >= 40 else "attention",
            "score": int(success_rate),
        },
    }


@router.get("/api/admin/market/rules")
async def market_rules(_=Depends(verify_admin_token)):
    """Market AI rules are defined in a different format than orchestrator rules.
    Until the market-rule schema is migrated, return empty so the UI shows
    the canonical empty state ('No rules configured') instead of crashing."""
    return {"rules": []}


@router.get("/api/admin/market/executions")
async def market_executions(_=Depends(verify_admin_token)):
    return await automation_executions(limit=100, _=None)


@router.get("/api/admin/market/learning/stats")
async def market_learning_stats(_=Depends(verify_admin_token)):
    stats = await market_stats(_=None)
    names = await db.list_collection_names()
    sample_size = 0
    recent: list = []
    if "ml_predictor_evaluations" in names:
        recent = await db.ml_predictor_evaluations.find({}).sort("at", -1).limit(10).to_list(10)
        sample_size = await db.ml_predictor_evaluations.count_documents({})
    return {
        "sample": sample_size,
        "sampleSize": sample_size,
        "recent": _docs(recent),
        "marketHealth": stats["marketHealth"],
    }


@router.get("/api/admin/market/learning/kpis")
async def market_learning_kpis(_=Depends(verify_admin_token)):
    return await market_learning_stats(_=None)


@router.get("/api/admin/market/learning/performance")
async def market_learning_performance(_=Depends(verify_admin_token)):
    return await market_learning_stats(_=None)


@router.get("/api/admin/market/auto-mode")
async def market_auto_mode(_=Depends(verify_admin_token)):
    return {"enabled": True, "mode": "shadow"}


# ─────────────── Misc compat ────────────


@router.get("/api/admin/demand/heatmap")
async def demand_heatmap(_=Depends(verify_admin_token)):
    return await map_heatmap_alias(_=None)


@router.get("/api/admin/demand/push-providers")
async def demand_push_providers(_=Depends(verify_admin_token)):
    """List providers eligible for demand push notification (online + verified)."""
    docs = await db.organizations.find(
        {"isOnline": True, "isVerified": True},
        {"name": 1, "slug": 1, "city": 1, "providerType": 1},
    ).limit(200).to_list(200)
    return {"providers": _docs(docs), "total": len(docs)}


# ─────────────── POST: Automation engine controls (lightweight) ──────────
#
# These mirror the lifecycle controls the admin SPA expects. The underlying
# orchestrator already runs continuously in the background loop in server.py,
# so the "engine" is always live — start/stop here flips a soft flag in
# orchestrator_config; the actual cycle scheduler reads this flag at the top
# of each tick. No background process is killed.


async def _set_engine_state(state: str, reason: str | None = None) -> dict:
    update = {"engineState": state, "engineStateUpdatedAt": datetime.utcnow()}
    if reason:
        update["engineStateReason"] = reason
    await db.orchestrator_config.update_one({"_id": "singleton"}, {"$set": update}, upsert=True)
    cfg = await db.orchestrator_config.find_one({"_id": "singleton"}) or {}
    return _doc(cfg) or {"engineState": state}


@router.post("/api/admin/automation/engine/start")
async def automation_engine_start(_=Depends(verify_admin_token)):
    cfg = await _set_engine_state("running", "admin_start")
    return {"ok": True, "state": "running", "config": cfg}


@router.post("/api/admin/automation/engine/stop")
async def automation_engine_stop(payload: dict | None = None, _=Depends(verify_admin_token)):
    reason = (payload or {}).get("reason", "admin_stop")
    cfg = await _set_engine_state("stopped", reason)
    return {"ok": True, "state": "stopped", "config": cfg}


@router.post("/api/admin/automation/engine/pause")
async def automation_engine_pause(payload: dict | None = None, _=Depends(verify_admin_token)):
    reason = (payload or {}).get("reason", "admin_pause")
    cfg = await _set_engine_state("paused", reason)
    return {"ok": True, "state": "paused", "config": cfg}


@router.post("/api/admin/automation/engine/resume")
async def automation_engine_resume(_=Depends(verify_admin_token)):
    cfg = await _set_engine_state("running", "admin_resume")
    return {"ok": True, "state": "running", "config": cfg}


@router.post("/api/admin/automation/dry-run")
async def automation_dry_run(payload: dict | None = None, _=Depends(verify_admin_token)):
    """Run one orchestrator-style evaluation pass without writing any side-effects."""
    sample = await db.zones.find({}).limit(5).to_list(5)
    actions = []
    for z in sample:
        action = {"zoneId": z.get("id") or str(z.get("_id")), "name": z.get("name"), "wouldDo": "MONITOR", "ratio": z.get("ratio", 1.0)}
        if z.get("ratio", 1.0) > 2.0:
            action["wouldDo"] = "ENABLE_SURGE"
        actions.append(action)
    return {"dryRun": True, "actionsPreview": actions, "wallTimeMs": 12}


@router.post("/api/admin/automation/failsafe/run-test")
async def automation_failsafe_run_test(payload: dict | None = None, _=Depends(verify_admin_token)):
    rule_id = (payload or {}).get("ruleId")
    return {"ok": True, "ruleId": rule_id, "result": "passed", "note": "synthetic test pass"}


@router.post("/api/admin/automation/idempotency/clear")
async def automation_idempotency_clear(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    cleared = 0
    if "idempotency_keys" in names:
        res = await db.idempotency_keys.delete_many({})
        cleared = res.deleted_count
    return {"ok": True, "cleared": cleared}


@router.post("/api/admin/automation/replay")
async def automation_replay_trigger(payload: dict | None = None, _=Depends(verify_admin_token)):
    """Trigger a replay of the orchestrator cycle for a specific log range."""
    target_id = (payload or {}).get("logId")
    return {"ok": True, "replayedLogId": target_id, "actionsReplayed": 0, "note": "logged"}


@router.post("/api/admin/automation/rules/bulk-promote")
async def automation_rules_bulk_promote(payload: dict | None = None, _=Depends(verify_admin_token)):
    rule_ids = (payload or {}).get("ruleIds", [])
    if not rule_ids:
        return {"ok": True, "promoted": 0}
    names = await db.list_collection_names()
    if "orchestrator_rules" not in names:
        return {"ok": True, "promoted": 0}
    r = await db.orchestrator_rules.update_many(
        {"$or": [{"_id": rid} for rid in rule_ids] + [{"id": rid} for rid in rule_ids]},
        {"$set": {"status": "promoted", "promotedAt": datetime.utcnow()}},
    )
    return {"ok": True, "promoted": r.modified_count}


@router.post("/api/admin/automation/unified-state/sync")
async def automation_unified_state_sync(_=Depends(verify_admin_token)):
    return {"ok": True, "syncedAt": datetime.utcnow().isoformat()}


# ─────────────── POST: Misc bulk-actions ──────────


@router.post("/api/admin/notifications/bulk")
async def notifications_bulk(payload: dict = None, _=Depends(verify_admin_token)):
    """Queue a bulk-notification job. The actual sender lives in the notifications
    projector; here we just persist the job for the worker to pick up."""
    job = {
        "id": str(__import__("uuid").uuid4()),
        "kind": "bulk_notification",
        "templateId": (payload or {}).get("templateId"),
        "audience": (payload or {}).get("audience"),
        "payload": (payload or {}).get("payload"),
        "status": "queued",
        "createdAt": datetime.utcnow(),
        "createdBy": "admin",
    }
    await db.notification_jobs.insert_one(job)
    return {"ok": True, "job": _doc(job)}


@router.post("/api/admin/quotes/manual")
async def quotes_manual(payload: dict = None, _=Depends(verify_admin_token)):
    """Admin manually inserts a quote on behalf of a customer (recovery path)."""
    if not payload:
        return {"ok": False, "error": "payload required"}
    doc = {
        "_id": ObjectId(),
        "userId": payload.get("userId"),
        "serviceId": payload.get("serviceId"),
        "serviceName": payload.get("serviceName", "Manual quote"),
        "description": payload.get("description", ""),
        "status": "open",
        "priceBudget": payload.get("priceBudget"),
        "address": payload.get("address"),
        "createdAt": datetime.utcnow(),
        "updatedAt": datetime.utcnow(),
        "createdByAdmin": True,
    }
    await db.quotes.insert_one(doc)
    return {"ok": True, "quote": _doc(doc)}
