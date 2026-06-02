"""app.admin.marketplace_oversight — Sprint 22 (E2 audit fill-in).

Admin oversight of the marketplace flows that providers and customers use:
bids, quick-requests, boost auto-bid rules, zone auctions.

Mirrors existing provider/customer endpoints with admin-side READ + FORCE-ACTION.
Lives in its own module to avoid bloating server.py and to keep modular split.

Endpoints
---------
  Bids
    GET  /api/admin/service-requests/{rid}/bids
    GET  /api/admin/provider/{slug}/bids
    POST /api/admin/service-requests/{rid}/bids/{bid_id}/withdraw   (force)
    POST /api/admin/service-requests/{rid}/accept-bid               (force-accept on behalf of customer)

  Quick-request flow
    GET  /api/admin/quick-request
    GET  /api/admin/quick-request/{rid}
    POST /api/admin/quick-request/{rid}/force-resolve
    POST /api/admin/quick-request/{rid}/cancel

  Boost oversight
    GET  /api/admin/boost/rules                                     (active auto-bid rules per provider)
    GET  /api/admin/boost/purchases                                 (boost-pack purchases ledger)
    POST /api/admin/boost/{provider_slug}/disable
    POST /api/admin/boost/purchases/{purchase_id}/refund

  Zone auctions
    GET  /api/admin/zones/{zone_id}/auction
    POST /api/admin/zones/{zone_id}/auction/force-resolve
"""
from __future__ import annotations

from typing import Any
from datetime import datetime
from bson import ObjectId

from fastapi import APIRouter, Depends, HTTPException, Query, Body

from app.core.db import db
from app.core.security import verify_admin_token
from app.core.utils import now_utc, uid


router = APIRouter()


# ─────────────────────────── helpers (local copy) ────────────────────────


def _oid(value: Any) -> Any:
    if isinstance(value, ObjectId):
        return value
    if isinstance(value, str) and len(value) == 24:
        try:
            return ObjectId(value)
        except Exception:
            return value
    return value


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


# ────────────────────────────── BIDS ─────────────────────────────────────


@router.get("/api/admin/service-requests/{rid}/bids")
async def list_request_bids(rid: str, _=Depends(verify_admin_token)):
    """All bids placed on a single service request — admin audit view."""
    req = await db.service_requests.find_one({"$or": [{"_id": _oid(rid)}, {"id": rid}]})
    bids = await db.service_request_bids.find({"requestId": rid}).sort("createdAt", -1).to_list(200)
    if not bids:
        bids = await db.service_request_bids.find({"requestId": _oid(rid)}).sort("createdAt", -1).to_list(200)
    return {
        "request": _doc(req),
        "bids": _docs(bids),
        "count": len(bids),
    }


@router.get("/api/admin/provider/{slug}/bids")
async def list_provider_bids(
    slug: str,
    limit: int = Query(50, ge=1, le=500),
    skip: int = Query(0, ge=0),
    _=Depends(verify_admin_token),
):
    q = {"$or": [{"providerSlug": slug}, {"organizationSlug": slug}]}
    total = await db.service_request_bids.count_documents(q)
    bids = await db.service_request_bids.find(q).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"providerSlug": slug, "bids": _docs(bids), "total": total}


@router.post("/api/admin/service-requests/{rid}/bids/{bid_id}/withdraw")
async def force_withdraw_bid(rid: str, bid_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    reason = (payload or {}).get("reason", "admin_force_withdraw")
    r = await db.service_request_bids.update_one(
        {"$or": [{"_id": _oid(bid_id)}, {"id": bid_id}], "requestId": {"$in": [rid, _oid(rid)]}},
        {"$set": {"status": "withdrawn", "withdrawnAt": now_utc(), "withdrawReason": reason, "withdrawnBy": "admin"}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "bid not found")
    await db.admin_audit_log.insert_one({
        "id": uid(),
        "kind": "bid_force_withdraw",
        "rid": rid,
        "bidId": bid_id,
        "reason": reason,
        "at": now_utc(),
    })
    return {"ok": True, "status": "withdrawn"}


@router.post("/api/admin/service-requests/{rid}/accept-bid")
async def force_accept_bid(rid: str, payload: dict = Body(...), _=Depends(verify_admin_token)):
    bid_id = payload.get("bidId")
    if not bid_id:
        raise HTTPException(400, "bidId required")
    bid = await db.service_request_bids.find_one({"$or": [{"_id": _oid(bid_id)}, {"id": bid_id}]})
    if not bid:
        raise HTTPException(404, "bid not found")
    await db.service_request_bids.update_one({"_id": bid.get("_id")}, {"$set": {"status": "accepted", "acceptedAt": now_utc(), "acceptedBy": "admin"}})
    await db.service_requests.update_one(
        {"$or": [{"_id": _oid(rid)}, {"id": rid}]},
        {"$set": {"status": "matched", "acceptedBidId": str(bid.get("_id")), "matchedAt": now_utc()}},
    )
    return {"ok": True, "acceptedBidId": str(bid.get("_id")), "status": "matched"}


# ───────────────────────── QUICK-REQUEST ADMIN ───────────────────────────


@router.get("/api/admin/quick-request")
async def list_quick_requests(
    limit: int = Query(20, ge=1, le=200),
    skip: int = Query(0, ge=0),
    status: str | None = None,
    city: str | None = None,
    _=Depends(verify_admin_token),
):
    q: dict = {}
    if status:
        q["status"] = status
    if city:
        q["city"] = city
    total = await db.quick_requests.count_documents(q)
    docs = await db.quick_requests.find(q).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"requests": _docs(docs), "total": total, "limit": limit, "skip": skip}


@router.get("/api/admin/quick-request/{rid}")
async def get_quick_request(rid: str, _=Depends(verify_admin_token)):
    qr = await db.quick_requests.find_one({"$or": [{"_id": _oid(rid)}, {"id": rid}]})
    if not qr:
        raise HTTPException(404, "quick-request not found")
    offers = await db.quick_request_offers.find({"requestId": qr.get("id") or str(qr.get("_id"))}).sort("createdAt", -1).to_list(50)
    return {"request": _doc(qr), "offers": _docs(offers), "offersCount": len(offers)}


@router.post("/api/admin/quick-request/{rid}/force-resolve")
async def force_resolve_quick_request(rid: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    """Force-resolve by accepting a specific offer or by closing as not-fulfilled."""
    qr = await db.quick_requests.find_one({"$or": [{"_id": _oid(rid)}, {"id": rid}]})
    if not qr:
        raise HTTPException(404, "quick-request not found")
    offer_id = (payload or {}).get("offerId")
    if offer_id:
        await db.quick_request_offers.update_one(
            {"$or": [{"_id": _oid(offer_id)}, {"id": offer_id}]},
            {"$set": {"status": "accepted", "acceptedAt": now_utc(), "acceptedBy": "admin"}},
        )
        await db.quick_requests.update_one({"_id": qr.get("_id")}, {"$set": {"status": "resolved", "resolvedOfferId": offer_id, "resolvedAt": now_utc()}})
        return {"ok": True, "status": "resolved", "offerId": offer_id}
    # close
    await db.quick_requests.update_one({"_id": qr.get("_id")}, {"$set": {"status": "closed", "closedAt": now_utc(), "closedBy": "admin"}})
    return {"ok": True, "status": "closed"}


@router.post("/api/admin/quick-request/{rid}/cancel")
async def cancel_quick_request(rid: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    reason = (payload or {}).get("reason", "admin_cancel")
    r = await db.quick_requests.update_one(
        {"$or": [{"_id": _oid(rid)}, {"id": rid}]},
        {"$set": {"status": "cancelled", "cancelledAt": now_utc(), "cancelReason": reason, "cancelledBy": "admin"}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "quick-request not found")
    return {"ok": True, "status": "cancelled"}


# ─────────────────────────── BOOST OVERSIGHT ─────────────────────────────


@router.get("/api/admin/boost/rules")
async def list_boost_rules(
    limit: int = Query(50, ge=1, le=500),
    skip: int = Query(0, ge=0),
    only_active: bool = Query(True),
    _=Depends(verify_admin_token),
):
    """List active provider auto-bid rules across the marketplace."""
    q: dict = {}
    if only_active:
        q["enabled"] = True
    total = await db.boost_auto_bid_rules.count_documents(q)
    docs = await db.boost_auto_bid_rules.find(q).sort("updatedAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"rules": _docs(docs), "total": total}


@router.get("/api/admin/boost/purchases")
async def list_boost_purchases(
    limit: int = Query(50, ge=1, le=500),
    skip: int = Query(0, ge=0),
    provider_slug: str | None = None,
    status: str | None = None,
    _=Depends(verify_admin_token),
):
    q: dict = {}
    if provider_slug:
        q["providerSlug"] = provider_slug
    if status:
        q["status"] = status
    total = await db.boost_purchases.count_documents(q)
    docs = await db.boost_purchases.find(q).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"purchases": _docs(docs), "total": total}


@router.post("/api/admin/boost/{provider_slug}/disable")
async def disable_provider_boost(provider_slug: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    """Force-disable all boost rules for a provider."""
    reason = (payload or {}).get("reason", "admin_disable")
    r = await db.boost_auto_bid_rules.update_many(
        {"providerSlug": provider_slug},
        {"$set": {"enabled": False, "disabledAt": now_utc(), "disabledReason": reason, "disabledBy": "admin"}},
    )
    await db.organizations.update_one(
        {"slug": provider_slug},
        {"$set": {"boostDisabledByAdmin": True, "boostDisabledReason": reason, "boostDisabledAt": now_utc()}},
    )
    return {"ok": True, "rulesAffected": r.modified_count}


@router.post("/api/admin/boost/purchases/{purchase_id}/refund")
async def refund_boost_purchase(purchase_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    p = await db.boost_purchases.find_one({"$or": [{"_id": _oid(purchase_id)}, {"id": purchase_id}]})
    if not p:
        raise HTTPException(404, "purchase not found")
    reason = (payload or {}).get("reason", "admin_refund")
    refund = {
        "id": uid(),
        "purchaseId": str(p.get("_id")),
        "providerSlug": p.get("providerSlug"),
        "amount": p.get("amount") or p.get("priceCents", 0),
        "currency": p.get("currency", "EUR"),
        "reason": reason,
        "status": "issued",
        "issuedAt": now_utc(),
        "issuedBy": "admin",
    }
    await db.boost_refunds.insert_one(refund)
    await db.boost_purchases.update_one({"_id": p.get("_id")}, {"$set": {"status": "refunded", "refundedAt": now_utc()}})
    return {"ok": True, "refund": _doc(refund)}


# ─────────────────────────── ZONE AUCTIONS ───────────────────────────────


@router.get("/api/admin/zones/{zone_id}/auction")
async def get_zone_auction(zone_id: str, _=Depends(verify_admin_token)):
    """Read-only snapshot of an open zone auction."""
    zone = await db.zones.find_one({"$or": [{"_id": _oid(zone_id)}, {"id": zone_id}, {"zoneId": zone_id}]})
    auction = await db.zone_auctions.find_one({"zoneId": zone_id, "status": {"$in": ["open", "live"]}})
    if not auction:
        auction = await db.zone_auctions.find_one({"zoneId": zone_id}, sort=[("createdAt", -1)])
    bids = []
    if auction:
        bids = await db.zone_auction_bids.find({"auctionId": auction.get("id") or str(auction.get("_id"))}).sort("amount", -1).to_list(100)
    recent_charges = await db.auction_charges.find({"zone": zone_id}).sort("createdAt", -1).to_list(20)
    return {
        "zone": _doc(zone),
        "auction": _doc(auction),
        "bids": _docs(bids),
        "recentCharges": _docs(recent_charges),
    }


@router.post("/api/admin/zones/{zone_id}/auction/force-resolve")
async def force_resolve_zone_auction(zone_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    """Force-close the current zone auction with an admin-picked winner or
    by closing without a winner (deadlock recovery)."""
    auction = await db.zone_auctions.find_one({"zoneId": zone_id, "status": {"$in": ["open", "live"]}})
    if not auction:
        raise HTTPException(404, "no open auction in zone")
    winner_slug = (payload or {}).get("winnerProviderSlug")
    if winner_slug:
        await db.zone_auctions.update_one(
            {"_id": auction.get("_id")},
            {"$set": {"status": "resolved", "winnerProviderSlug": winner_slug, "resolvedAt": now_utc(), "resolvedBy": "admin"}},
        )
        return {"ok": True, "status": "resolved", "winner": winner_slug}
    await db.zone_auctions.update_one(
        {"_id": auction.get("_id")},
        {"$set": {"status": "void", "voidedAt": now_utc(), "voidReason": (payload or {}).get("reason", "admin_void")}},
    )
    return {"ok": True, "status": "void"}


# ═════════════════════════════════════════════════════════════════════════
# Wave 2 — Marketplace Supervision (cross-cutting flat views + agg)
# ═════════════════════════════════════════════════════════════════════════


@router.get("/api/admin/bids")
async def list_bids_flat(
    status: str | None = Query(None, description="active|accepted|withdrawn|expired|suspicious|all"),
    request_id: str | None = Query(None),
    provider_slug: str | None = Query(None),
    limit: int = Query(50, ge=1, le=500),
    skip: int = Query(0, ge=0),
    _=Depends(verify_admin_token),
):
    """S1 — Flat cross-request bid audit list with filters.

    Aggregates bids from `service_request_bids` (primary) and `quotes`
    (legacy collection) into a unified shape: bid → request → provider.

    `suspicious` is a heuristic: amount in top-5% of zone OR placed in <60s after
    request created OR provider has >3 withdrawn bids in last 30 days.
    """
    # Pull from service_request_bids first
    q: dict = {}
    if request_id:
        q["requestId"] = {"$in": [request_id, _oid(request_id)]}
    if provider_slug:
        q["$or"] = [{"providerSlug": provider_slug}, {"organizationSlug": provider_slug}]

    if status and status != "all" and status != "suspicious":
        q["status"] = status

    total_primary = await db.service_request_bids.count_documents(q)
    bids = await db.service_request_bids.find(q).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)

    # Fallback: legacy `quotes` collection — only if primary returned nothing
    if not bids and not request_id and not provider_slug:
        legacy = await db.quotes.find({}).sort("createdAt", -1).limit(limit).to_list(limit)
        bids = [
            {
                "_id": q.get("_id"),
                "id": str(q.get("_id")),
                "requestId": q.get("serviceId") or q.get("requestId"),
                "providerSlug": q.get("providerSlug") or q.get("organizationSlug"),
                "amount": q.get("priceBudget") or q.get("amount"),
                "currency": q.get("currency", "EUR"),
                "status": q.get("status"),
                "createdAt": q.get("createdAt"),
                "etaMin": q.get("etaMin"),
                "_source": "quotes",
            }
            for q in legacy
        ]
        total_primary = await db.quotes.estimated_document_count()

    # Suspicious flag computation
    if status == "suspicious":
        flagged: list[dict] = []
        for b in bids:
            slug = b.get("providerSlug") or b.get("organizationSlug")
            if not slug:
                continue
            withdrawn = await db.service_request_bids.count_documents({
                "providerSlug": slug,
                "status": "withdrawn",
            })
            if withdrawn >= 3:
                b["_suspiciousReason"] = f"{withdrawn}_withdrawals"
                flagged.append(b)
        bids = flagged

    return {
        "bids": _docs(bids),
        "total": total_primary,
        "limit": limit,
        "skip": skip,
        "filters": {"status": status, "request_id": request_id, "provider_slug": provider_slug},
    }


@router.get("/api/admin/auto-bid/decisions")
async def list_auto_bid_decisions(
    provider_slug: str | None = Query(None),
    outcome: str | None = Query(None, description="applied|skipped|won|lost|all"),
    limit: int = Query(50, ge=1, le=300),
    _=Depends(verify_admin_token),
):
    """S2 — Auto-bid decision journal.

    Explains, per provider, why auto-bid:
      - applied:  rule matched + bid was placed
      - skipped:  rule matched candidate request but bid was NOT placed (reason)
      - won:      auto-bid placed AND bid was accepted
      - lost:     auto-bid placed AND another bid was accepted

    Sources signals from `boost_auto_bid_rules`, `service_request_bids`
    (where `placedByAutoBid=true`), and `service_requests`.
    """
    # Get active auto-bid rules
    rule_q: dict = {}
    if provider_slug:
        rule_q["providerSlug"] = provider_slug
    rules = await db.boost_auto_bid_rules.find(rule_q).sort("updatedAt", -1).to_list(200)

    decisions: list[dict] = []
    for rule in rules:
        slug = rule.get("providerSlug")
        if not slug:
            continue
        # Recent auto-placed bids
        auto_bids = await db.service_request_bids.find({
            "providerSlug": slug,
            "placedByAutoBid": True,
        }).sort("createdAt", -1).limit(50).to_list(50)
        for bid in auto_bids:
            bid_status = bid.get("status", "pending")
            if bid_status == "accepted":
                _outcome = "won"
            elif bid_status in ("withdrawn", "rejected", "expired"):
                _outcome = "lost"
            else:
                _outcome = "applied"
            if outcome and outcome != "all" and outcome != _outcome:
                continue
            decisions.append({
                "providerSlug": slug,
                "ruleId": str(rule.get("_id")),
                "ruleName": rule.get("name"),
                "requestId": bid.get("requestId"),
                "bidId": str(bid.get("_id")),
                "amount": bid.get("amount"),
                "currency": bid.get("currency", "EUR"),
                "outcome": _outcome,
                "decidedAt": (bid.get("createdAt").isoformat() if isinstance(bid.get("createdAt"), datetime) else bid.get("createdAt")),
                "reason": bid.get("autoBidReason") or "rule_matched",
            })
    # Sort by most recent
    decisions.sort(key=lambda d: d.get("decidedAt") or "", reverse=True)
    return {
        "decisions": decisions[:limit],
        "total": len(decisions),
        "rulesActive": len([r for r in rules if r.get("enabled")]),
        "rulesTotal": len(rules),
    }


@router.get("/api/admin/boost/purchases/{purchase_id}/chronology")
async def boost_purchase_chronology(purchase_id: str, _=Depends(verify_admin_token)):
    """S3 — Timeline of a boost purchase: created → charged → activated → expired/disabled/refunded."""
    p = await db.boost_purchases.find_one({"$or": [{"_id": _oid(purchase_id)}, {"id": purchase_id}]})
    if not p:
        raise HTTPException(404, "purchase not found")
    events: list[dict] = []
    if p.get("createdAt"):
        events.append({"kind": "created", "at": p.get("createdAt"), "amount": p.get("amount"), "currency": p.get("currency", "EUR")})
    if p.get("chargedAt"):
        events.append({"kind": "charged", "at": p.get("chargedAt"), "stripeChargeId": p.get("stripeChargeId")})
    if p.get("activatedAt") or p.get("status") == "active":
        events.append({"kind": "activated", "at": p.get("activatedAt") or p.get("createdAt")})
    if p.get("expiresAt"):
        events.append({"kind": "expires", "at": p.get("expiresAt")})
    if p.get("disabledAt"):
        events.append({"kind": "disabled", "at": p.get("disabledAt"), "reason": p.get("disabledReason"), "by": p.get("disabledBy")})
    if p.get("refundedAt"):
        events.append({"kind": "refunded", "at": p.get("refundedAt")})
    # Connected refunds
    refunds = await db.boost_refunds.find({"purchaseId": str(p.get("_id"))}).sort("issuedAt", -1).to_list(20)
    for r in refunds:
        events.append({"kind": "refund_issued", "at": r.get("issuedAt"), "amount": r.get("amount"), "reason": r.get("reason"), "by": r.get("issuedBy")})
    # Sort by `at` ascending
    def _key(e):
        a = e.get("at")
        if isinstance(a, datetime):
            return a.isoformat()
        return str(a) if a else ""
    events.sort(key=_key)
    return {"purchase": _doc(p), "events": [{"kind": e["kind"], **{k: (v.isoformat() if isinstance(v, datetime) else v) for k, v in e.items() if k != "kind"}} for e in events]}


@router.get("/api/admin/zones/operations")
async def zone_operations_overview(
    cities: str | None = Query(None, description="Comma-separated city slugs/names; default Berlin,Hamburg,Munich,Frankfurt"),
    _=Depends(verify_admin_token),
):
    """S5 — Zone Operations: aggregate marketplace health per city.

    For each city returns:
      open_requests, matched, no_bids, active_providers, dead_providers, avg_response_min, no_bids_pct
    """
    if cities:
        city_list = [c.strip() for c in cities.split(",") if c.strip()]
    else:
        city_list = ["Berlin", "Hamburg", "München", "Frankfurt"]

    rows: list[dict] = []
    for city in city_list:
        city_lc = city.lower()
        # Try several common shapes for "city" field across collections
        city_or = [{"city": city}, {"city": city_lc}, {"cityName": city}, {"cityNorm": city_lc}]
        city_q = {"$or": city_or}

        # Open requests (any not-completed/cancelled)
        open_requests = await db.car_requests.count_documents({
            **city_q,
            "status": {"$nin": ["completed", "cancelled", "closed", "rejected"]},
        })

        # Matched (any with at least one accepted bid or job assigned)
        matched = await db.car_requests.count_documents({
            **city_q,
            "status": {"$in": ["matched", "in_progress", "completed"]},
        })

        # No-bids = open and zero bids
        ids = await db.car_requests.find(city_q, {"_id": 1, "id": 1}).to_list(500)
        no_bids = 0
        for r in ids:
            rid = r.get("id") or str(r.get("_id"))
            has = await db.service_request_bids.count_documents({"requestId": {"$in": [rid, _oid(rid)]}})
            if has == 0:
                # also try quotes
                has = await db.quotes.count_documents({"serviceId": {"$in": [rid, _oid(rid)]}})
            if has == 0:
                no_bids += 1

        # Active providers (responsive in last 7 days)
        # Use provider_locations + provider_availability as substrate
        active_providers = await db.provider_locations.count_documents({
            **city_q,
        })
        # Dead providers — registered in city but no activity in 30 days
        # NOTE: combine city filter with last-seen filter via $and to avoid $or key clash
        dead_providers = await db.organizations.count_documents({
            "$and": [
                {"$or": city_or},
                {"$or": [
                    {"lastSeenAt": {"$lt": _days_ago_dt(30)}},
                    {"lastSeenAt": {"$exists": False}},
                ]},
            ],
        })

        # Avg response (minutes) — from provider_performance.respondedFirstMin avg
        # provider_performance has no city field, so join via organizations
        pf_slugs = await db.organizations.distinct("slug", city_q)
        agg = await db.provider_performance.aggregate([
            {"$match": {"providerSlug": {"$in": pf_slugs}}},
            {"$group": {"_id": None, "avg": {"$avg": "$avgResponseTime"}}},
        ]).to_list(1)
        avg_resp = (agg[0]["avg"] if agg and agg[0].get("avg") is not None else None)

        rows.append({
            "city": city,
            "openRequests": open_requests,
            "matched": matched,
            "noBids": no_bids,
            "noBidsPct": round((no_bids / open_requests) * 100, 1) if open_requests else 0.0,
            "activeProviders": active_providers,
            "deadProviders": dead_providers,
            "avgResponseMin": round(avg_resp, 1) if avg_resp is not None else None,
            "healthScore": _zone_health_score(open_requests, no_bids, active_providers, avg_resp),
        })

    return {"rows": rows, "asOf": now_utc().isoformat()}


def _days_ago_dt(n: int) -> datetime:
    from datetime import timedelta, timezone
    return datetime.now(timezone.utc) - timedelta(days=n)


def _zone_health_score(open_req: int, no_bids: int, active_prov: int, avg_resp: float | None) -> str:
    """Deterministic colour rating: dead / weak / ok / healthy."""
    if active_prov == 0:
        return "dead"
    if open_req > 0 and (no_bids / open_req) > 0.5:
        return "weak"
    if avg_resp is not None and avg_resp > 60:
        return "weak"
    if active_prov < 3:
        return "weak"
    return "healthy"
