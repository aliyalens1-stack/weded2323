"""Service layer for auto_import — DB IO + business rules.

Collections:
    auto_import_requests   (one doc per import order)
    auto_import_events     (append-only audit; one doc per stage change / note)

ObjectId is never used; we mint our own uid() strings so the documents are
already JSON-serialisable. `_id` is excluded from every projection.
"""
from __future__ import annotations
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import HTTPException

from app.core.db import db
from app.core.utils import now_utc, uid

from .models import STAGES

# Forward transitions allowed for managers.
_FORWARD = {
    "new": ["reviewing", "cancelled"],
    "reviewing": ["sourcing", "cancelled"],
    "sourcing": ["candidates_ready", "cancelled"],
    "candidates_ready": ["inspecting", "purchasing", "cancelled"],
    "inspecting": ["purchasing", "candidates_ready", "cancelled"],
    "purchasing": ["customs", "cancelled"],
    "customs": ["shipping", "cancelled"],
    "shipping": ["delivered", "cancelled"],
    "delivered": [],
    "cancelled": [],
}


def _strip(doc: Optional[dict]) -> Optional[dict]:
    """Remove Mongo's _id before sending to client."""
    if not doc:
        return doc
    doc.pop("_id", None)
    return doc


async def create_request(*, user_id: str, payload: dict) -> dict:
    rid = uid()
    now = now_utc()
    doc = {
        "id": rid,
        "userId": user_id,
        "stage": "new",
        "car": payload["car"],
        "route": payload["route"],
        "budget": payload["budget"],
        "timeline": payload.get("timeline", "flexible"),
        "referenceLinks": payload.get("referenceLinks") or [],
        "notes": payload.get("notes"),
        "contact": payload["contact"],
        "assignedManagerId": None,
        "candidates": [],
        "selectedCandidateId": None,
        "quote": None,
        "createdAt": now,
        "updatedAt": now,
        "cancelledAt": None,
        "cancelReason": None,
    }
    await db["auto_import_requests"].insert_one(dict(doc))
    await _emit_event(rid, type_="created", actor_user_id=user_id, actor_role="customer",
                      message="Import request created", payload={"timeline": doc["timeline"]})
    return _strip(doc) or {}


async def get_my(user_id: str) -> list[dict]:
    cur = db["auto_import_requests"].find(
        {"userId": user_id}, {"_id": 0}
    ).sort("createdAt", -1)
    return [d async for d in cur]


async def get_one(request_id: str, *, user_id: Optional[str] = None,
                  allow_any: bool = False) -> dict:
    q: dict[str, Any] = {"id": request_id}
    if not allow_any and user_id:
        q["userId"] = user_id
    doc = await db["auto_import_requests"].find_one(q, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Import request not found")
    # attach timeline (last 50)
    events = db["auto_import_events"].find(
        {"requestId": request_id}, {"_id": 0}
    ).sort("createdAt", -1).limit(50)
    doc["timeline"] = [e async for e in events]
    return doc


async def cancel_request(request_id: str, *, user_id: str, reason: Optional[str]) -> dict:
    doc = await db["auto_import_requests"].find_one(
        {"id": request_id, "userId": user_id}, {"_id": 0}
    )
    if not doc:
        raise HTTPException(404, "Import request not found")
    if doc["stage"] in ("delivered", "cancelled"):
        raise HTTPException(409, f"Cannot cancel in stage={doc['stage']}")
    now = now_utc()
    await db["auto_import_requests"].update_one(
        {"id": request_id},
        {"$set": {"stage": "cancelled", "cancelledAt": now, "cancelReason": reason,
                  "updatedAt": now}},
    )
    await _emit_event(request_id, type_="cancelled", actor_user_id=user_id, actor_role="customer",
                      from_stage=doc["stage"], to_stage="cancelled", message=reason)
    return await get_one(request_id, allow_any=True)


# ── Manager / admin operations ─────────────────────────────────────────────
async def assign_manager(request_id: str, *, manager_id: str, actor_id: str) -> dict:
    res = await db["auto_import_requests"].update_one(
        {"id": request_id},
        {"$set": {"assignedManagerId": manager_id, "updatedAt": now_utc()}},
    )
    if res.matched_count == 0:
        raise HTTPException(404, "Import request not found")
    await _emit_event(request_id, type_="assigned", actor_user_id=actor_id, actor_role="admin",
                      payload={"managerId": manager_id})
    return await get_one(request_id, allow_any=True)


async def change_stage(request_id: str, *, to_stage: str, actor_id: str,
                       actor_role: str = "admin", message: Optional[str] = None) -> dict:
    if to_stage not in STAGES:
        raise HTTPException(400, f"Unknown stage '{to_stage}'")
    doc = await db["auto_import_requests"].find_one({"id": request_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Import request not found")
    from_stage = doc["stage"]
    if to_stage not in _FORWARD.get(from_stage, []):
        raise HTTPException(409, f"Illegal stage transition {from_stage} → {to_stage}")
    now = now_utc()
    await db["auto_import_requests"].update_one(
        {"id": request_id},
        {"$set": {"stage": to_stage, "updatedAt": now}},
    )
    await _emit_event(request_id, type_="stage_change", actor_user_id=actor_id, actor_role=actor_role,
                      from_stage=from_stage, to_stage=to_stage, message=message)
    return await get_one(request_id, allow_any=True)


async def add_candidate(request_id: str, *, actor_id: str, data: dict) -> dict:
    doc = await db["auto_import_requests"].find_one({"id": request_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Import request not found")
    if doc["stage"] in ("delivered", "cancelled"):
        raise HTTPException(409, f"Cannot add candidates in stage={doc['stage']}")
    cand = {
        "id": uid(),
        "title": data["title"],
        "price": int(data["price"]),
        "currency": data.get("currency", "EUR"),
        "mileageKm": data.get("mileageKm"),
        "year": data.get("year"),
        "sourceCountry": data.get("sourceCountry"),
        "sellerCity": data.get("sellerCity"),
        "sourceUrl": data.get("sourceUrl"),
        "photos": data.get("photos") or [],
        "pros": data.get("pros") or [],
        "cons": data.get("cons") or [],
        "addedAt": now_utc(),
        "addedByUserId": actor_id,
        "selected": False,
    }
    await db["auto_import_requests"].update_one(
        {"id": request_id},
        {"$push": {"candidates": cand}, "$set": {"updatedAt": now_utc()}},
    )
    # If first candidate and we're still 'sourcing', auto-move to candidates_ready
    if doc["stage"] == "sourcing":
        await db["auto_import_requests"].update_one(
            {"id": request_id},
            {"$set": {"stage": "candidates_ready", "updatedAt": now_utc()}},
        )
        await _emit_event(request_id, type_="stage_change", actor_user_id=actor_id,
                          actor_role="admin", from_stage="sourcing", to_stage="candidates_ready")
    await _emit_event(request_id, type_="candidate_added", actor_user_id=actor_id,
                      actor_role="admin", message=cand["title"], payload={"candidateId": cand["id"]})
    return await get_one(request_id, allow_any=True)


async def select_candidate(request_id: str, *, candidate_id: str, user_id: str) -> dict:
    doc = await db["auto_import_requests"].find_one(
        {"id": request_id, "userId": user_id}, {"_id": 0}
    )
    if not doc:
        raise HTTPException(404, "Import request not found")
    if doc["stage"] != "candidates_ready":
        raise HTTPException(409, f"Cannot select candidate in stage={doc['stage']}")
    if not any(c.get("id") == candidate_id for c in doc.get("candidates", [])):
        raise HTTPException(404, "Candidate not found")
    now = now_utc()
    # unselect all, select target
    await db["auto_import_requests"].update_one(
        {"id": request_id},
        {"$set": {
            "candidates.$[].selected": False,
            "selectedCandidateId": candidate_id,
            "updatedAt": now,
        }},
    )
    await db["auto_import_requests"].update_one(
        {"id": request_id, "candidates.id": candidate_id},
        {"$set": {"candidates.$.selected": True}},
    )
    await _emit_event(request_id, type_="candidate_selected", actor_user_id=user_id,
                      actor_role="customer", payload={"candidateId": candidate_id})
    return await get_one(request_id, allow_any=True)


async def issue_quote(request_id: str, *, actor_id: str, data: dict) -> dict:
    doc = await db["auto_import_requests"].find_one({"id": request_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Import request not found")
    if not doc.get("selectedCandidateId"):
        raise HTTPException(409, "No candidate selected")
    quote = {
        "candidateId": doc["selectedCandidateId"],
        "carPrice": int(data["carPrice"]),
        "customs": int(data.get("customs") or 0),
        "excise": int(data.get("excise") or 0),
        "vat": int(data.get("vat") or 0),
        "transport": int(data.get("transport") or 0),
        "serviceFee": int(data.get("serviceFee") or 0),
        "currency": data.get("currency", "EUR"),
        "etaDays": data.get("etaDays"),
        "issuedAt": now_utc(),
        "acceptedAt": None,
    }
    await db["auto_import_requests"].update_one(
        {"id": request_id},
        {"$set": {"quote": quote, "updatedAt": now_utc()}},
    )
    total = sum([quote["carPrice"], quote["customs"], quote["excise"],
                 quote["vat"], quote["transport"], quote["serviceFee"]])
    await _emit_event(request_id, type_="quote_issued", actor_user_id=actor_id,
                      actor_role="admin",
                      message=f"Total {total} {quote['currency']}",
                      payload={"total": total})
    return await get_one(request_id, allow_any=True)


async def accept_quote(request_id: str, *, user_id: str) -> dict:
    doc = await db["auto_import_requests"].find_one(
        {"id": request_id, "userId": user_id}, {"_id": 0}
    )
    if not doc:
        raise HTTPException(404, "Import request not found")
    quote = doc.get("quote")
    if not quote:
        raise HTTPException(409, "No quote issued yet")
    if quote.get("acceptedAt"):
        raise HTTPException(409, "Quote already accepted")
    now = now_utc()
    await db["auto_import_requests"].update_one(
        {"id": request_id},
        {"$set": {"quote.acceptedAt": now, "stage": "purchasing", "updatedAt": now}},
    )
    await _emit_event(request_id, type_="quote_accepted", actor_user_id=user_id,
                      actor_role="customer", from_stage=doc["stage"], to_stage="purchasing")
    return await get_one(request_id, allow_any=True)


async def add_note(request_id: str, *, actor_id: str, actor_role: str, message: str) -> dict:
    await _emit_event(request_id, type_="note", actor_user_id=actor_id,
                      actor_role=actor_role, message=message)
    return await get_one(request_id, allow_any=True)


# ── Admin listing & stats ──────────────────────────────────────────────────
async def admin_list(*, stage: Optional[str] = None, limit: int = 100) -> list[dict]:
    q: dict[str, Any] = {}
    if stage:
        q["stage"] = stage
    cur = db["auto_import_requests"].find(q, {"_id": 0}).sort("createdAt", -1).limit(limit)
    return [d async for d in cur]


async def admin_stats() -> dict:
    pipeline = [{"$group": {"_id": "$stage", "count": {"$sum": 1}}}]
    rows = [r async for r in db["auto_import_requests"].aggregate(pipeline)]
    by_stage = {s: 0 for s in STAGES}
    total = 0
    for r in rows:
        by_stage[r["_id"]] = r["count"]
        total += r["count"]
    return {"total": total, "byStage": by_stage}


# ── Event helper ───────────────────────────────────────────────────────────
async def _emit_event(request_id: str, *, type_: str,
                      actor_user_id: Optional[str] = None,
                      actor_role: Optional[str] = None,
                      from_stage: Optional[str] = None,
                      to_stage: Optional[str] = None,
                      message: Optional[str] = None,
                      payload: Optional[dict] = None) -> None:
    ev = {
        "id": uid(),
        "requestId": request_id,
        "type": type_,
        "fromStage": from_stage,
        "toStage": to_stage,
        "actorUserId": actor_user_id,
        "actorRole": actor_role,
        "message": message,
        "payload": payload or {},
        "createdAt": now_utc(),
    }
    await db["auto_import_events"].insert_one(dict(ev))


async def ensure_indexes() -> None:
    """Called at server startup to ensure hot indexes exist."""
    try:
        await db["auto_import_requests"].create_index([("userId", 1), ("createdAt", -1)])
        await db["auto_import_requests"].create_index([("stage", 1), ("createdAt", -1)])
        await db["auto_import_events"].create_index([("requestId", 1), ("createdAt", -1)])
    except Exception:
        # Index creation is best-effort.
        pass
