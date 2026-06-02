"""Admin-facing routes for auto_import."""
from __future__ import annotations
from typing import Optional

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Body, Query
from pydantic import BaseModel, Field

from app.core.config import JWT_SECRET, JWT_ALGO
from app.core.db import db

from . import service
from .models import STAGES

router = APIRouter(prefix="/api/admin/auto-import", tags=["admin-auto-import"])


async def _require_admin(request: Request) -> str:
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
    user = await db["users"].find_one({"_id": __import__("bson").ObjectId(uid_)}, {"role": 1}) \
        if uid_ else None
    # Fallback: try string-id (some users are seeded with string _id).
    if not user:
        user = await db["users"].find_one({"id": uid_}, {"role": 1}) or \
               await db["users"].find_one({"_id": uid_}, {"role": 1})
    if not user or user.get("role") != "admin":
        raise HTTPException(403, "Admin access required")
    return uid_


@router.get("/stats")
async def stats(_: str = Depends(_require_admin)) -> dict:
    return await service.admin_stats()


@router.get("/requests")
async def list_requests(stage: Optional[str] = Query(default=None),
                        limit: int = Query(default=100, ge=1, le=500),
                        _: str = Depends(_require_admin)) -> dict:
    items = await service.admin_list(stage=stage, limit=limit)
    return {"items": items, "count": len(items)}


@router.get("/requests/{request_id}")
async def get_request(request_id: str, _: str = Depends(_require_admin)) -> dict:
    return await service.get_one(request_id, allow_any=True)


class AssignBody(BaseModel):
    managerId: str = Field(..., min_length=1)


@router.post("/requests/{request_id}/assign")
async def assign_manager(request_id: str, body: AssignBody,
                         actor: str = Depends(_require_admin)) -> dict:
    return await service.assign_manager(request_id, manager_id=body.managerId, actor_id=actor)


class StageBody(BaseModel):
    stage: str = Field(..., min_length=1)
    message: Optional[str] = Field(default=None, max_length=500)


@router.post("/requests/{request_id}/stage")
async def change_stage(request_id: str, body: StageBody,
                       actor: str = Depends(_require_admin)) -> dict:
    return await service.change_stage(request_id, to_stage=body.stage,
                                      actor_id=actor, message=body.message)


class CandidateBody(BaseModel):
    title: str = Field(..., min_length=1, max_length=160)
    price: int = Field(..., ge=0)
    currency: str = "EUR"
    mileageKm: Optional[int] = Field(default=None, ge=0)
    year: Optional[int] = Field(default=None, ge=1990, le=2099)
    sourceCountry: Optional[str] = Field(default=None, max_length=2)
    sellerCity: Optional[str] = Field(default=None, max_length=80)
    sourceUrl: Optional[str] = Field(default=None, max_length=500)
    photos: list[str] = Field(default_factory=list, max_length=12)
    pros: list[str] = Field(default_factory=list, max_length=8)
    cons: list[str] = Field(default_factory=list, max_length=8)


@router.post("/requests/{request_id}/candidates")
async def add_candidate(request_id: str, body: CandidateBody,
                        actor: str = Depends(_require_admin)) -> dict:
    return await service.add_candidate(request_id, actor_id=actor, data=body.model_dump())


class QuoteBody(BaseModel):
    carPrice: int = Field(..., ge=0)
    customs: int = Field(default=0, ge=0)
    excise: int = Field(default=0, ge=0)
    vat: int = Field(default=0, ge=0)
    transport: int = Field(default=0, ge=0)
    serviceFee: int = Field(default=0, ge=0)
    currency: str = "EUR"
    etaDays: Optional[int] = Field(default=None, ge=0, le=365)


@router.post("/requests/{request_id}/quote")
async def issue_quote(request_id: str, body: QuoteBody,
                      actor: str = Depends(_require_admin)) -> dict:
    return await service.issue_quote(request_id, actor_id=actor, data=body.model_dump())


class NoteBody(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)


@router.post("/requests/{request_id}/notes")
async def add_note(request_id: str, body: NoteBody,
                   actor: str = Depends(_require_admin)) -> dict:
    return await service.add_note(request_id, actor_id=actor, actor_role="admin",
                                  message=body.message)
