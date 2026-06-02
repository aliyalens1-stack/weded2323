"""app.admin.domain_views — Sprint 22 (E2 audit fill-in).

Read-mostly admin observability over secondary domains:
vehicles, watchlist, market searches, referrals, push notifications.

These pages already exist or are easy to add in the admin SPA — they only
need a backend endpoint to read existing collections. No new collection is
created; admin reads the same data the Expo app writes.

Endpoints
---------
  GET /api/admin/vehicles                      — list vehicles in memory system
  GET /api/admin/vehicles/{id}                 — vehicle detail with activity
  GET /api/admin/watchlist                     — vehicle watches across customers
  GET /api/admin/market-searches               — saved market searches
  GET /api/admin/referrals                     — referrals ledger
  GET /api/admin/push                          — push notification status / failures
"""
from __future__ import annotations

from typing import Any
from datetime import datetime
from bson import ObjectId

from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.db import db
from app.core.security import verify_admin_token


router = APIRouter()


def _oid(v: Any) -> Any:
    if isinstance(v, ObjectId):
        return v
    if isinstance(v, str) and len(v) == 24:
        try:
            return ObjectId(v)
        except Exception:
            return v
    return v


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


@router.get("/api/admin/vehicles")
async def list_vehicles(
    limit: int = Query(50, ge=1, le=500),
    skip: int = Query(0, ge=0),
    status: str | None = None,
    customer_id: str | None = None,
    _=Depends(verify_admin_token),
):
    q: dict = {}
    if status:
        q["status"] = status
    if customer_id:
        q["customerId"] = customer_id
    total = await db.vehicles.count_documents(q)
    docs = await db.vehicles.find(q).sort("importedOn", -1).skip(skip).limit(limit).to_list(limit)
    return {"vehicles": _docs(docs), "total": total}


@router.get("/api/admin/vehicles/{vid}")
async def get_vehicle(vid: str, _=Depends(verify_admin_token)):
    v = await db.vehicles.find_one({"$or": [{"_id": _oid(vid)}, {"id": vid}]})
    if not v:
        raise HTTPException(404, "vehicle not found")
    return {"vehicle": _doc(v)}


@router.get("/api/admin/watchlist")
async def list_watchlist(
    limit: int = Query(50, ge=1, le=500),
    skip: int = Query(0, ge=0),
    customer_id: str | None = None,
    _=Depends(verify_admin_token),
):
    q: dict = {}
    if customer_id:
        q["customerId"] = customer_id
    total = await db.vehicle_watches.count_documents(q)
    docs = await db.vehicle_watches.find(q).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"watches": _docs(docs), "total": total}


@router.get("/api/admin/market-searches")
async def list_market_searches(
    limit: int = Query(50, ge=1, le=500),
    skip: int = Query(0, ge=0),
    _=Depends(verify_admin_token),
):
    total = await db.market_searches.count_documents({})
    docs = await db.market_searches.find({}).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"searches": _docs(docs), "total": total}


@router.get("/api/admin/referrals")
async def list_referrals(
    limit: int = Query(50, ge=1, le=500),
    skip: int = Query(0, ge=0),
    _=Depends(verify_admin_token),
):
    # referrals collection may not exist — return empty gracefully
    names = await db.list_collection_names()
    if "referrals" not in names:
        return {"referrals": [], "total": 0, "note": "no referrals collection yet"}
    total = await db.referrals.count_documents({})
    docs = await db.referrals.find({}).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"referrals": _docs(docs), "total": total}


@router.get("/api/admin/push")
async def push_status(_=Depends(verify_admin_token)):
    names = await db.list_collection_names()
    counts: dict = {}
    for col in ("push_subscriptions", "push_deliveries", "push_failures"):
        counts[col] = await db[col].count_documents({}) if col in names else 0
    failures = []
    if "push_failures" in names:
        failures = await db.push_failures.find({}).sort("at", -1).limit(20).to_list(20)
    return {"counts": counts, "recentFailures": _docs(failures)}
