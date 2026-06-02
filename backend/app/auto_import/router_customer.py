"""Customer-facing routes for auto_import."""
from __future__ import annotations
from typing import Optional

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Body
from pydantic import BaseModel, Field

from app.core.config import JWT_SECRET, JWT_ALGO

from . import service
from .models import (
    CreateImportRequestBody, STAGES, BODY_TYPES, FUEL_TYPES,
    TRANSMISSIONS, TIMELINES, SOURCE_COUNTRIES, DEST_COUNTRIES,
)

router = APIRouter(prefix="/api/auto-import", tags=["auto-import"])


def _require_user(request: Request) -> str:
    auth = request.headers.get("authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(401, "Authentication required")
    try:
        payload = jwt.decode(auth[7:], JWT_SECRET, algorithms=[JWT_ALGO])
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid token") from None
    uid_ = payload.get("sub")
    if not uid_:
        raise HTTPException(401, "Malformed token")
    return uid_


# ── Catalogue (public for the form to read) ───────────────────────────────
@router.get("/catalogue")
async def catalogue() -> dict:
    return {
        "stages": STAGES,
        "bodyTypes": BODY_TYPES,
        "fuelTypes": FUEL_TYPES,
        "transmissions": TRANSMISSIONS,
        "timelines": TIMELINES,
        "sourceCountries": SOURCE_COUNTRIES,
        "destinationCountries": DEST_COUNTRIES,
    }


# ── Customer flow ─────────────────────────────────────────────────────────
@router.post("/requests")
async def create_request(body: CreateImportRequestBody, user_id: str = Depends(_require_user)) -> dict:
    return await service.create_request(user_id=user_id, payload=body.model_dump())


@router.get("/requests/my")
async def my_requests(user_id: str = Depends(_require_user)) -> dict:
    items = await service.get_my(user_id)
    return {"items": items, "count": len(items)}


@router.get("/requests/{request_id}")
async def get_request(request_id: str, user_id: str = Depends(_require_user)) -> dict:
    return await service.get_one(request_id, user_id=user_id)


class CancelBody(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=240)


@router.post("/requests/{request_id}/cancel")
async def cancel_request(request_id: str, body: CancelBody = Body(default_factory=CancelBody),
                         user_id: str = Depends(_require_user)) -> dict:
    return await service.cancel_request(request_id, user_id=user_id, reason=body.reason)


@router.post("/requests/{request_id}/candidates/{candidate_id}/select")
async def select_candidate(request_id: str, candidate_id: str,
                           user_id: str = Depends(_require_user)) -> dict:
    return await service.select_candidate(request_id, candidate_id=candidate_id, user_id=user_id)


@router.post("/requests/{request_id}/quote/accept")
async def accept_quote(request_id: str, user_id: str = Depends(_require_user)) -> dict:
    return await service.accept_quote(request_id, user_id=user_id)


class NoteBody(BaseModel):
    message: str = Field(..., min_length=1, max_length=1000)


@router.post("/requests/{request_id}/notes")
async def add_note(request_id: str, body: NoteBody, user_id: str = Depends(_require_user)) -> dict:
    # ensure the user owns the request
    await service.get_one(request_id, user_id=user_id)
    return await service.add_note(request_id, actor_id=user_id, actor_role="customer",
                                  message=body.message)
