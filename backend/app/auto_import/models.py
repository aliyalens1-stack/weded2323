"""Pydantic models + constants for the auto_import concierge service."""
from __future__ import annotations
from datetime import datetime
from typing import List, Optional, Literal
from pydantic import BaseModel, Field, HttpUrl


# ── Catalogue constants (UI labels are provided client-side via i18n) ──────
BODY_TYPES = ["sedan", "wagon", "suv", "coupe", "hatchback", "minivan", "pickup", "convertible", "other"]
FUEL_TYPES = ["petrol", "diesel", "hybrid", "phev", "electric", "lpg", "any"]
TRANSMISSIONS = ["manual", "auto", "any"]
TIMELINES = ["asap", "1_month", "2_3_months", "flexible"]

# Source countries — EU + UK (where we can buy from)
SOURCE_COUNTRIES = [
    "DE", "NL", "BE", "FR", "IT", "ES", "AT", "CZ", "PL",
    "SE", "DK", "FI", "IE", "PT", "CH", "LU", "GB",
]
# Destination countries — post-Soviet space + Balkans + EU east
DEST_COUNTRIES = [
    "UA", "BY", "MD", "GE", "AM", "AZ", "KZ", "KG", "UZ", "TJ",
    "BG", "RO", "RS", "AL", "MK", "ME", "BA", "XK",
    "LT", "LV", "EE", "PL", "RU",
]

STAGES = [
    "new",                # 1 — just submitted
    "reviewing",          # 2 — manager picked up
    "sourcing",           # 3 — searching cars
    "candidates_ready",   # 4 — variants offered, awaiting customer pick
    "inspecting",         # 5 — TÜV check of chosen car
    "purchasing",         # 6 — buying from seller
    "customs",            # 7 — paperwork, taxes
    "shipping",           # 8 — logistics in transit
    "delivered",          # 9 — handed over
    "cancelled",          # terminal — closed by customer or platform
]


# ── Request creation payload ───────────────────────────────────────────────
class CarSpecBody(BaseModel):
    make: Optional[str] = Field(default=None, max_length=64)
    model: Optional[str] = Field(default=None, max_length=64)
    yearFrom: Optional[int] = Field(default=None, ge=1990, le=2099)
    yearTo: Optional[int] = Field(default=None, ge=1990, le=2099)
    bodyType: Optional[str] = None
    fuel: Optional[str] = None
    transmission: Optional[str] = None
    maxMileageKm: Optional[int] = Field(default=None, ge=0, le=1_000_000)


class RouteBody(BaseModel):
    fromCountries: List[str] = Field(default_factory=list, max_length=10)
    toCountry: str = Field(..., min_length=2, max_length=2)
    toCity: str = Field(..., min_length=1, max_length=80)
    toAddress: Optional[str] = Field(default=None, max_length=240)


class BudgetBody(BaseModel):
    currency: Literal["EUR", "USD"] = "EUR"
    min: Optional[int] = Field(default=None, ge=0)
    max: int = Field(..., ge=500, le=500_000)
    includeFees: bool = True  # include customs/transport in the budget


class ContactBody(BaseModel):
    phone: str = Field(..., min_length=4, max_length=32)
    telegram: Optional[str] = Field(default=None, max_length=64)
    preferredChannel: Literal["chat", "phone", "telegram", "email"] = "chat"


class CreateImportRequestBody(BaseModel):
    car: CarSpecBody
    route: RouteBody
    budget: BudgetBody
    timeline: str = "flexible"
    referenceLinks: List[str] = Field(default_factory=list, max_length=8)
    notes: Optional[str] = Field(default=None, max_length=2000)
    contact: ContactBody


# ── Stored documents ───────────────────────────────────────────────────────
class AutoImportCandidate(BaseModel):
    """A car variant proposed by the platform manager."""
    id: str
    title: str  # e.g., "BMW 320d Touring 2019"
    price: int
    currency: str = "EUR"
    mileageKm: Optional[int] = None
    year: Optional[int] = None
    sourceCountry: Optional[str] = None
    sellerCity: Optional[str] = None
    sourceUrl: Optional[str] = None
    photos: List[str] = []
    pros: List[str] = []
    cons: List[str] = []
    addedAt: datetime
    addedByUserId: str
    selected: bool = False


class AutoImportQuote(BaseModel):
    """Final all-in pricing for the selected candidate."""
    candidateId: str
    carPrice: int
    customs: int = 0
    excise: int = 0
    vat: int = 0
    transport: int = 0
    serviceFee: int = 0
    currency: str = "EUR"
    etaDays: Optional[int] = None
    issuedAt: datetime
    acceptedAt: Optional[datetime] = None


class AutoImportEvent(BaseModel):
    """Append-only event for audit timeline."""
    id: str
    requestId: str
    type: str  # stage_change | candidate_added | candidate_selected | quote_issued | quote_accepted | note | cancelled
    fromStage: Optional[str] = None
    toStage: Optional[str] = None
    actorUserId: Optional[str] = None
    actorRole: Optional[str] = None
    message: Optional[str] = None
    payload: dict = {}
    createdAt: datetime


class AutoImportRequest(BaseModel):
    id: str
    userId: str
    stage: str = "new"
    car: CarSpecBody
    route: RouteBody
    budget: BudgetBody
    timeline: str
    referenceLinks: List[str] = []
    notes: Optional[str] = None
    contact: ContactBody
    assignedManagerId: Optional[str] = None
    candidates: List[AutoImportCandidate] = []
    selectedCandidateId: Optional[str] = None
    quote: Optional[AutoImportQuote] = None
    createdAt: datetime
    updatedAt: datetime
    cancelledAt: Optional[datetime] = None
    cancelReason: Optional[str] = None
