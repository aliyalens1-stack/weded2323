"""app.admin.entities — Sprint 22 (E2 audit fill-in).

Admin entity list/detail/mutate endpoints that the admin SPA expects but that
were previously stubs (originally proxied to NestJS, which is now disabled).

Endpoints live here (NOT in server.py) to keep the FastAPI codebase modular
per the C12 split. Every endpoint requires `verify_admin_token`.

Implemented domains
-------------------
  Users        : list, detail, block, unblock, role change
  Customers    : alias /admin/customers → users with kind=customer
  Organizations: list, detail, services, enable, disable, boost, location, verify
  Providers    : alias /admin/providers → orgs with providerType set
  Services     : list (catalogue)
  Bookings     : list, detail, status, refund
  Quotes       : list (all), detail, distribute, cancel
  Payouts      : list, detail, approve, hold, release  (derived view over payments)
  Reviews      : alias /admin/reviews → unified read of reviews collection
  Metrics      : response (mean/p50/p90 response time across orgs)

All response shapes match what /app/admin/src/services/api.ts and the existing
admin pages expect, so the SPA wires up without UI changes.
"""
from __future__ import annotations

from typing import Any
from datetime import datetime

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Body

from app.core.db import db
from app.core.security import verify_admin_token
from app.core.utils import now_utc, uid


router = APIRouter()


# ─────────────────────────── helpers ─────────────────────────────────────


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


def _find_user_query(user_id: str) -> dict:
    oid = _oid(user_id)
    return {"$or": [{"_id": oid}, {"id": user_id}]}


def _find_org_query(org_id: str) -> dict:
    oid = _oid(org_id)
    return {"$or": [{"_id": oid}, {"id": org_id}, {"slug": org_id}]}


# ──────────────────────────── USERS ──────────────────────────────────────


@router.get("/api/admin/users")
async def list_users(
    limit: int = Query(20, ge=1, le=200),
    skip: int = Query(0, ge=0),
    role: str | None = None,
    status: str | None = None,
    search: str | None = None,
    _=Depends(verify_admin_token),
):
    q: dict = {}
    if role:
        q["$or"] = [{"role": role}, {"kind": role}]
    if status:
        q["status"] = status
    if search:
        rx = {"$regex": search, "$options": "i"}
        q.setdefault("$and", []).append({"$or": [
            {"email": rx}, {"displayName": rx}, {"fullName": rx}, {"firstName": rx}, {"lastName": rx},
        ]})
    total = await db.users.count_documents(q)
    docs = await db.users.find(q, {"passwordHash": 0}).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    users = _docs(docs)
    for u in users:
        acc = await db.accounts.find_one({"userId": str(u.get("_id") or u.get("id"))}, {"kind": 1, "status": 1})
        u["accountKind"] = (acc or {}).get("kind")
        u["accountStatus"] = (acc or {}).get("status")
    return {"users": users, "total": total, "limit": limit, "skip": skip}


@router.get("/api/admin/users/{user_id}")
async def get_user(user_id: str, _=Depends(verify_admin_token)):
    u = await db.users.find_one(_find_user_query(user_id), {"passwordHash": 0})
    if not u:
        raise HTTPException(404, "user not found")
    uid_str = str(u.get("_id"))
    accounts = await db.accounts.find({"userId": uid_str}).to_list(20)
    bookings_count = await db.bookings.count_documents({"userId": _oid(uid_str)})
    requests_count = await db.car_requests.count_documents({"userId": uid_str})
    return {
        "user": _doc(u),
        "accounts": _docs(accounts),
        "stats": {"bookings": bookings_count, "carRequests": requests_count},
    }


@router.post("/api/admin/users/{user_id}/block")
async def block_user(user_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    reason = (payload or {}).get("reason", "blocked_by_admin")
    res = await db.users.update_one(_find_user_query(user_id), {
        "$set": {"status": "blocked", "blockedReason": reason, "blockedAt": now_utc(), "isActive": False}
    })
    if res.matched_count == 0:
        raise HTTPException(404, "user not found")
    await db.accounts.update_many({"userId": user_id}, {"$set": {"status": "blocked"}})
    return {"ok": True, "status": "blocked"}


@router.post("/api/admin/users/{user_id}/unblock")
async def unblock_user(user_id: str, _=Depends(verify_admin_token)):
    res = await db.users.update_one(_find_user_query(user_id), {
        "$set": {"status": "active", "isActive": True}, "$unset": {"blockedReason": "", "blockedAt": ""}
    })
    if res.matched_count == 0:
        raise HTTPException(404, "user not found")
    await db.accounts.update_many({"userId": user_id}, {"$set": {"status": "active"}})
    return {"ok": True, "status": "active"}


@router.post("/api/admin/users/{user_id}/role")
async def change_role(user_id: str, payload: dict = Body(...), _=Depends(verify_admin_token)):
    new_role = payload.get("role")
    if new_role not in {"customer", "provider", "inspector", "admin", "operator"}:
        raise HTTPException(400, "invalid role")
    res = await db.users.update_one(_find_user_query(user_id), {"$set": {"role": new_role}})
    if res.matched_count == 0:
        raise HTTPException(404, "user not found")
    return {"ok": True, "role": new_role}


@router.get("/api/admin/customers")
async def list_customers(
    limit: int = Query(20, ge=1, le=200),
    skip: int = Query(0, ge=0),
    search: str | None = None,
    _=Depends(verify_admin_token),
):
    return await list_users(limit=limit, skip=skip, role="customer", status=None, search=search, _=None)


# ───────────────────────── ORGANIZATIONS ────────────────────────────────


@router.get("/api/admin/organizations")
async def list_organizations(
    limit: int = Query(20, ge=1, le=200),
    skip: int = Query(0, ge=0),
    type: str | None = None,
    status: str | None = None,
    search: str | None = None,
    _=Depends(verify_admin_token),
):
    q: dict = {}
    if type:
        q["$or"] = [{"type": type}, {"providerType": type}]
    if status:
        q["status"] = status
    if search:
        rx = {"$regex": search, "$options": "i"}
        q.setdefault("$and", []).append({"$or": [{"name": rx}, {"slug": rx}, {"address": rx}]})
    total = await db.organizations.count_documents(q)
    docs = await db.organizations.find(q).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"organizations": _docs(docs), "total": total, "limit": limit, "skip": skip}


@router.get("/api/admin/providers")
async def list_providers(
    limit: int = Query(20, ge=1, le=200),
    skip: int = Query(0, ge=0),
    search: str | None = None,
    _=Depends(verify_admin_token),
):
    q: dict = {"providerType": {"$exists": True, "$ne": None}}
    if search:
        rx = {"$regex": search, "$options": "i"}
        q["$or"] = [{"name": rx}, {"slug": rx}, {"address": rx}]
    total = await db.organizations.count_documents(q)
    docs = await db.organizations.find(q).sort("ratingAvg", -1).skip(skip).limit(limit).to_list(limit)
    return {"providers": _docs(docs), "total": total, "limit": limit, "skip": skip}


@router.get("/api/admin/organizations/{org_id}")
async def get_org(org_id: str, _=Depends(verify_admin_token)):
    org = await db.organizations.find_one(_find_org_query(org_id))
    if not org:
        raise HTTPException(404, "organization not found")
    services = await db.services.find({"$or": [
        {"organizationId": _oid(str(org.get("_id")))},
        {"organizationId": str(org.get("_id"))},
        {"orgSlug": org.get("slug")},
    ]}).to_list(50)
    bookings_count = await db.bookings.count_documents({"organizationId": org.get("_id")})
    return {
        "organization": _doc(org),
        "services": _docs(services),
        "stats": {"bookings": bookings_count, "reviews": org.get("reviewsCount", 0)},
    }


@router.get("/api/admin/organizations/{org_id}/services")
async def get_org_services(org_id: str, _=Depends(verify_admin_token)):
    org = await db.organizations.find_one(_find_org_query(org_id))
    if not org:
        raise HTTPException(404, "organization not found")
    services = await db.services.find({"$or": [
        {"organizationId": _oid(str(org.get("_id")))},
        {"organizationId": str(org.get("_id"))},
        {"orgSlug": org.get("slug")},
    ]}).to_list(100)
    return {"services": _docs(services), "total": len(services)}


@router.post("/api/admin/organizations/{org_id}/enable")
async def enable_org(org_id: str, _=Depends(verify_admin_token)):
    r = await db.organizations.update_one(_find_org_query(org_id), {"$set": {"status": "active", "isOnline": True}})
    if r.matched_count == 0:
        raise HTTPException(404, "org not found")
    return {"ok": True, "status": "active"}


@router.post("/api/admin/organizations/{org_id}/disable")
async def disable_org(org_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    reason = (payload or {}).get("reason", "disabled_by_admin")
    r = await db.organizations.update_one(_find_org_query(org_id), {
        "$set": {"status": "disabled", "isOnline": False, "disabledReason": reason, "disabledAt": now_utc()}
    })
    if r.matched_count == 0:
        raise HTTPException(404, "org not found")
    return {"ok": True, "status": "disabled"}


@router.post("/api/admin/organizations/{org_id}/boost")
async def set_org_boost(org_id: str, payload: dict = Body(...), _=Depends(verify_admin_token)):
    state = payload.get("state", "boosted")
    score = int(payload.get("score", 90))
    r = await db.organizations.update_one(_find_org_query(org_id), {
        "$set": {"visibilityState": state, "visibilityScore": score, "visibilityUpdatedAt": now_utc()}
    })
    if r.matched_count == 0:
        raise HTTPException(404, "org not found")
    return {"ok": True, "visibilityState": state, "visibilityScore": score}


@router.post("/api/admin/organizations/{org_id}/location")
async def set_org_location(org_id: str, payload: dict = Body(...), _=Depends(verify_admin_token)):
    lat = float(payload.get("lat"))
    lng = float(payload.get("lng"))
    address = payload.get("address")
    update = {"location": {"type": "Point", "coordinates": [lng, lat]}}
    if address:
        update["address"] = address
    r = await db.organizations.update_one(_find_org_query(org_id), {"$set": update})
    if r.matched_count == 0:
        raise HTTPException(404, "org not found")
    return {"ok": True, "location": update["location"]}


@router.post("/api/admin/organizations/{org_id}/verify-location")
async def verify_org_location(org_id: str, _=Depends(verify_admin_token)):
    r = await db.organizations.update_one(_find_org_query(org_id), {
        "$set": {"isVerified": True, "verifiedAt": now_utc()}
    })
    if r.matched_count == 0:
        raise HTTPException(404, "org not found")
    return {"ok": True, "isVerified": True}


# ───────────────────────────── SERVICES ────────────────────────────────


@router.get("/api/admin/services")
async def list_services(
    limit: int = Query(50, ge=1, le=500),
    skip: int = Query(0, ge=0),
    _=Depends(verify_admin_token),
):
    total = await db.services.count_documents({})
    docs = await db.services.find({}).skip(skip).limit(limit).to_list(limit)
    return {"services": _docs(docs), "total": total}


# ─────────────────────────── BOOKINGS ──────────────────────────────────


@router.get("/api/admin/bookings")
async def list_bookings(
    limit: int = Query(20, ge=1, le=200),
    skip: int = Query(0, ge=0),
    status: str | None = None,
    organization_id: str | None = None,
    user_id: str | None = None,
    _=Depends(verify_admin_token),
):
    q: dict = {}
    if status:
        q["status"] = status
    if organization_id:
        q["organizationId"] = _oid(organization_id)
    if user_id:
        q["userId"] = _oid(user_id)
    total = await db.bookings.count_documents(q)
    docs = await db.bookings.find(q).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"bookings": _docs(docs), "total": total, "limit": limit, "skip": skip}


@router.get("/api/admin/bookings/{booking_id}")
async def get_booking(booking_id: str, _=Depends(verify_admin_token)):
    b = await db.bookings.find_one({"$or": [{"_id": _oid(booking_id)}, {"id": booking_id}, {"bookingNumber": booking_id}]})
    if not b:
        raise HTTPException(404, "booking not found")
    payment = await db.payments.find_one({"bookingId": b.get("_id")})
    dispute = await db.disputes.find_one({"bookingId": b.get("_id")})
    return {"booking": _doc(b), "payment": _doc(payment), "dispute": _doc(dispute)}


@router.post("/api/admin/bookings/{booking_id}/status")
async def update_booking_status(booking_id: str, payload: dict = Body(...), _=Depends(verify_admin_token)):
    new_status = payload.get("status")
    if not new_status:
        raise HTTPException(400, "status required")
    r = await db.bookings.update_one(
        {"$or": [{"_id": _oid(booking_id)}, {"id": booking_id}]},
        {"$set": {"status": new_status, "updatedAt": now_utc(), "adminStatusReason": payload.get("reason")}}
    )
    if r.matched_count == 0:
        raise HTTPException(404, "booking not found")
    return {"ok": True, "status": new_status}


@router.post("/api/admin/bookings/{booking_id}/refund")
async def refund_booking(booking_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    b = await db.bookings.find_one({"$or": [{"_id": _oid(booking_id)}, {"id": booking_id}]})
    if not b:
        raise HTTPException(404, "booking not found")
    amount = payload.get("amount")
    reason = payload.get("reason", "admin_refund")
    p = await db.payments.find_one({"bookingId": b.get("_id")})
    refund_doc = {
        "id": uid(),
        "bookingId": str(b.get("_id")),
        "paymentId": str(p.get("_id")) if p else None,
        "amount": amount if amount is not None else (p.get("amount") if p else b.get("finalPrice", 0)),
        "currency": (p or {}).get("currency", b.get("currency", "EUR")),
        "reason": reason,
        "status": "issued",
        "issuedAt": now_utc(),
        "issuedBy": "admin",
    }
    await db.refunds.insert_one(refund_doc)
    await db.bookings.update_one({"_id": b.get("_id")}, {"$set": {"status": "refunded", "refundedAt": now_utc()}})
    if p:
        await db.payments.update_one({"_id": p.get("_id")}, {"$set": {"status": "refunded", "refundedAt": now_utc()}})
    return {"ok": True, "refund": _doc(refund_doc)}


# ───────────────────────────── QUOTES ──────────────────────────────────


@router.get("/api/admin/quotes/all")
async def list_quotes_all(
    limit: int = Query(20, ge=1, le=200),
    page: int = Query(1, ge=1),
    status: str | None = None,
    _=Depends(verify_admin_token),
):
    skip = (page - 1) * limit
    q: dict = {}
    if status:
        q["status"] = status
    total = await db.quotes.count_documents(q)
    docs = await db.quotes.find(q).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"quotes": _docs(docs), "total": total, "page": page, "limit": limit}


@router.get("/api/admin/quotes/{quote_id}/details")
async def get_quote_details(quote_id: str, _=Depends(verify_admin_token)):
    q = await db.quotes.find_one({"$or": [{"_id": _oid(quote_id)}, {"id": quote_id}]})
    if not q:
        raise HTTPException(404, "quote not found")
    responses = await db.quote_responses.find({"quoteId": str(q.get("_id"))}).to_list(50)
    return {"quote": _doc(q), "responses": _docs(responses)}


@router.post("/api/admin/quotes/{quote_id}/distribute")
async def distribute_quote(quote_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    q = await db.quotes.find_one({"$or": [{"_id": _oid(quote_id)}, {"id": quote_id}]})
    if not q:
        raise HTTPException(404, "quote not found")
    provider_ids = (payload or {}).get("providerIds", [])
    await db.quotes.update_one({"_id": q.get("_id")}, {"$set": {
        "status": "distributed",
        "distributedTo": provider_ids,
        "distributedAt": now_utc(),
    }})
    return {"ok": True, "status": "distributed", "providersCount": len(provider_ids)}


@router.post("/api/admin/quotes/{quote_id}/cancel")
async def cancel_quote(quote_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    r = await db.quotes.update_one(
        {"$or": [{"_id": _oid(quote_id)}, {"id": quote_id}]},
        {"$set": {"status": "cancelled", "cancelledAt": now_utc(), "cancelReason": (payload or {}).get("reason")}}
    )
    if r.matched_count == 0:
        raise HTTPException(404, "quote not found")
    return {"ok": True, "status": "cancelled"}


# ─────────────────────────── PAYOUTS ──────────────────────────────────


def _payout_match() -> dict:
    return {"$or": [
        {"kind": "payout"},
        {"flowType": "payout"},
        {"method": {"$in": ["stripe_connect_payout", "payout"]}},
        {"provider": {"$in": ["stripe-connect", "stripe-connect-payout"]}},
    ]}


@router.get("/api/admin/payouts")
async def list_payouts(
    limit: int = Query(20, ge=1, le=200),
    skip: int = Query(0, ge=0),
    status: str | None = None,
    provider_slug: str | None = None,
    _=Depends(verify_admin_token),
):
    q: dict = _payout_match()
    if status:
        q["status"] = status
    if provider_slug:
        q["providerSlug"] = provider_slug
    total = await db.payments.count_documents(q)
    docs = await db.payments.find(q).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"payouts": _docs(docs), "total": total, "limit": limit, "skip": skip}


@router.get("/api/admin/payouts/{payout_id}")
async def get_payout(payout_id: str, _=Depends(verify_admin_token)):
    p = await db.payments.find_one({"_id": _oid(payout_id)})
    if not p:
        raise HTTPException(404, "payout not found")
    return {"payout": _doc(p)}


async def _set_payout_status(payout_id: str, new_status: str, extra: dict | None = None):
    update = {"status": new_status, "updatedAt": now_utc()}
    if extra:
        update.update(extra)
    r = await db.payments.update_one({"_id": _oid(payout_id)}, {"$set": update})
    if r.matched_count == 0:
        raise HTTPException(404, "payout not found")


@router.post("/api/admin/payouts/{payout_id}/approve")
async def approve_payout(payout_id: str, _=Depends(verify_admin_token)):
    await _set_payout_status(payout_id, "approved", {"approvedAt": now_utc()})
    return {"ok": True, "status": "approved"}


@router.post("/api/admin/payouts/{payout_id}/hold")
async def hold_payout(payout_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    await _set_payout_status(payout_id, "on_hold", {"holdReason": (payload or {}).get("reason")})
    return {"ok": True, "status": "on_hold"}


@router.post("/api/admin/payouts/{payout_id}/release")
async def release_payout(payout_id: str, _=Depends(verify_admin_token)):
    await _set_payout_status(payout_id, "released", {"releasedAt": now_utc()})
    return {"ok": True, "status": "released"}


# ─────────────────────────── REVIEWS ──────────────────────────────────


@router.get("/api/admin/reviews")
async def list_reviews(
    limit: int = Query(20, ge=1, le=200),
    skip: int = Query(0, ge=0),
    org_id: str | None = None,
    min_rating: int | None = None,
    max_rating: int | None = None,
    _=Depends(verify_admin_token),
):
    q: dict = {}
    if org_id:
        q["organizationId"] = org_id
    if min_rating is not None or max_rating is not None:
        rng: dict = {}
        if min_rating is not None:
            rng["$gte"] = min_rating
        if max_rating is not None:
            rng["$lte"] = max_rating
        q["rating"] = rng
    total = await db.reviews.count_documents(q)
    docs = await db.reviews.find(q).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)
    return {"reviews": _docs(docs), "total": total, "limit": limit, "skip": skip}


@router.delete("/api/admin/reviews/{review_id}")
async def delete_review(review_id: str, _=Depends(verify_admin_token)):
    r = await db.reviews.delete_one({"$or": [{"_id": _oid(review_id)}, {"id": review_id}]})
    if r.deleted_count == 0:
        raise HTTPException(404, "review not found")
    return {"ok": True}


@router.post("/api/admin/reviews/{review_id}/hide")
async def hide_review(review_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    reason = (payload or {}).get("reason", "moderation")
    r = await db.reviews.update_one(
        {"$or": [{"_id": _oid(review_id)}, {"id": review_id}]},
        {"$set": {"hidden": True, "hiddenReason": reason, "hiddenAt": now_utc(), "hiddenBy": "admin"}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "review not found")
    return {"ok": True, "hidden": True}


@router.post("/api/admin/reviews/{review_id}/restore")
async def restore_review(review_id: str, _=Depends(verify_admin_token)):
    r = await db.reviews.update_one(
        {"$or": [{"_id": _oid(review_id)}, {"id": review_id}]},
        {"$set": {"hidden": False, "restoredAt": now_utc()}, "$unset": {"hiddenReason": "", "hiddenBy": ""}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "review not found")
    return {"ok": True, "hidden": False}


@router.post("/api/admin/reviews/{review_id}/flag")
async def flag_review(review_id: str, payload: dict = Body(default={}), _=Depends(verify_admin_token)):
    reason = (payload or {}).get("reason", "flagged")
    r = await db.reviews.update_one(
        {"$or": [{"_id": _oid(review_id)}, {"id": review_id}]},
        {"$set": {"flagged": True, "flagReason": reason, "flaggedAt": now_utc()}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "review not found")
    return {"ok": True, "flagged": True}


@router.post("/api/admin/reviews/{review_id}/exclude-rating")
async def exclude_review_from_rating(review_id: str, _=Depends(verify_admin_token)):
    r = await db.reviews.update_one(
        {"$or": [{"_id": _oid(review_id)}, {"id": review_id}]},
        {"$set": {"excludedFromRating": True, "excludedAt": now_utc()}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "review not found")
    return {"ok": True, "excludedFromRating": True}


# ─────────────────────────── METRICS ──────────────────────────────────


@router.get("/api/admin/metrics/response")
async def response_metrics(_=Depends(verify_admin_token)):
    cursor = db.organizations.find({"avgResponseTimeMinutes": {"$exists": True}}, {"avgResponseTimeMinutes": 1, "isOnline": 1})
    docs = await cursor.to_list(2000)
    times = sorted([d.get("avgResponseTimeMinutes", 0) for d in docs if d.get("avgResponseTimeMinutes") is not None])
    n = len(times)
    online = sum(1 for d in docs if d.get("isOnline"))
    if n == 0:
        return {"sampleSize": 0, "meanMinutes": 0, "p50Minutes": 0, "p90Minutes": 0, "onlineShare": 0.0}
    mean = sum(times) / n
    p50 = times[n // 2]
    p90 = times[min(n - 1, int(n * 0.9))]
    return {
        "sampleSize": n,
        "meanMinutes": round(mean, 1),
        "p50Minutes": p50,
        "p90Minutes": p90,
        "onlineShare": round(online / n, 3) if n else 0.0,
    }
