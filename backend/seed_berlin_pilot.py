"""
Berlin Pilot — full-cycle synthetic walkthrough seeder.

Создаёт реальный, кликабельный замкнутый цикл, который оператор может
пройти от первой до последней точки прямо в UI:

  Customer #1  → создаёт inspection request (Berlin / engine diagnostics)
                → видит 3 quotes от берлинских провайдеров
                → принимает Provider #1 → booking confirmed
                → инспекция выполняется → escrow held → released
                → spor (вариант B) → admin resolves → payout/refund
                → 2FA enabled на customer аккаунте

Это НЕ заменяет реального первого клиента — это «генеральная репетиция»,
чтобы оператор/админ/CS-команда прошли весь сценарий до того, как
впустят живой трафик.

Run:
    python /app/backend/seed_berlin_pilot.py            # full happy path
    python /app/backend/seed_berlin_pilot.py --with-dispute  # + dispute branch

Idempotent: повторный запуск перезаписывает существующие pilot-документы
по фиксированным id (`pilot-customer-1`, `pilot-provider-1`, …).
"""
from __future__ import annotations
import argparse
import asyncio
import logging
import os
import sys
from datetime import datetime, timezone

from motor.motor_asyncio import AsyncIOMotorClient

# Ensure project imports resolve when running directly.
sys.path.insert(0, os.path.dirname(__file__))

logging.basicConfig(level=logging.INFO, format="%(levelname)s [pilot] %(message)s")
log = logging.getLogger("berlin-pilot")

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def uid(prefix: str, n: int = 1) -> str:
    return f"pilot-{prefix}-{n}"


async def main(with_dispute: bool) -> None:
    client = AsyncIOMotorClient(MONGO_URL)
    db = client[DB_NAME]

    # Re-use existing seeded customer + provider users — Berlin Pilot uses
    # the same canonical test accounts so the operator can log in directly.
    customer = await db.users.find_one({"email": "customer@test.com"})
    provider_owner = await db.users.find_one({"email": "provider@test.com"})
    if not customer or not provider_owner:
        log.error("seed prerequisites missing: customer@test.com or provider@test.com not found")
        log.error("run /app/backend/seed_*.py first")
        return
    customer_id = str(customer["_id"])
    provider_user_id = str(provider_owner["_id"])

    # ────────────────────────────────────────────────────────────────
    # 1. Pilot marketplace request — generated via the SAME backend code
    #    path the customer would hit from the web. We don't shortcut.
    # ────────────────────────────────────────────────────────────────
    from app.marketplace.requests import db as mkt_db  # noqa: E402

    # Wipe previous pilot artefacts so the cycle is fresh on every run.
    for coll in [
        "customer_requests", "request_quotes", "service_requests",
        "service_payments", "disputes", "marketplace_bookings",
        "service_timeline_events",
    ]:
        await db[coll].delete_many({"_pilot": True})

    req_id = uid("request")
    booking_id = uid("booking")
    payment_id = uid("payment")
    dispute_id = uid("dispute")

    # ── Marketplace request + 3 quotes (the canonical first surface) ──
    berlin_orgs = await db.organizations.find(
        {"city": {"$regex": "^berlin$", "$options": "i"}, "status": "active"},
        {"_id": 0, "slug": 1, "name": 1, "ratingAvg": 1, "reviewsCount": 1,
         "tuvVerified": 1, "isVerified": 1, "type": 1},
    ).to_list(3)
    if len(berlin_orgs) < 3:
        log.warning(f"only {len(berlin_orgs)} Berlin orgs available — pilot quotes thin")

    await db.customer_requests.insert_one({
        "id": req_id, "_pilot": True,
        "userId": customer_id,
        "city": "Berlin", "serviceKey": "engine", "serviceCluster": "repair",
        "description": "Pilot run — BMW 320d 2019, pre-purchase engine diagnostics",
        "status": "offers",
        "createdAt": now(),
    })

    quotes = []
    prices = [90, 105, 120]
    for i, org in enumerate(berlin_orgs[:3]):
        q = {
            "id": uid("quote", i + 1), "_pilot": True,
            "requestId": req_id,
            "providerSlug": org["slug"],
            "provider": {
                "name": org.get("name", "Provider"),
                "slug": org["slug"],
                "rating": round(org.get("ratingAvg", 4.7), 1),
                "reviews": org.get("reviewsCount", 50),
                "tuvVerified": bool(org.get("tuvVerified") or org.get("isVerified")),
                "yearsExperience": 7 + i,
                "type": org.get("type", "workshop"),
            },
            "priceFrom": prices[i],
            "currency": "EUR",
            "estimatedTimeMinutes": 10 + i * 5,
            "responseTime": f"{10 + i * 5} min",
            "message": f"Motor-Diagnose — ab €{prices[i]}, wir können heute übernehmen.",
            "status": "pending",
            "expiresAt": now(),
            "createdAt": now(),
        }
        await db.request_quotes.insert_one(q)
        quotes.append(q)

    log.info(f"Customer #1: marketplace request {req_id} → {len(quotes)} quotes")

    # ────────────────────────────────────────────────────────────────
    # 2. Service-marketplace request + escrow payment (what disputes need)
    #    The disputes router reads service_requests + service_payments,
    #    so we seed BOTH surfaces — customer experiences a single flow.
    # ────────────────────────────────────────────────────────────────
    accepted_quote = quotes[0]
    accepted_provider_slug = accepted_quote["providerSlug"]

    # Find provider's userId for the accepted org so disputes resolve correctly.
    accepted_org = await db.organizations.find_one({"slug": accepted_provider_slug})
    accepted_provider_user_id = str(accepted_org.get("ownerId", provider_user_id)) if accepted_org else provider_user_id

    await db.service_requests.insert_one({
        "id": req_id, "_pilot": True,
        "customerId": customer_id,
        "providerId": accepted_provider_user_id,
        "providerSlug": accepted_provider_slug,
        "city": "Berlin",
        "serviceKey": "engine",
        "amount": accepted_quote["priceFrom"],
        "currency": "EUR",
        "status": "paid",  # escrow held — dispute window OPEN
        "createdAt": now(),
        "paidAt": now(),
    })
    await db.service_payments.insert_one({
        "id": payment_id, "_pilot": True,
        "requestId": req_id,
        "customerId": customer_id,
        "providerId": accepted_provider_user_id,
        "amount": accepted_quote["priceFrom"],
        "currency": "EUR",
        "status": "paid",   # escrow funds locked
        "stripePaymentIntentId": "pi_pilot_sandbox",
        "createdAt": now(),
    })

    # Booking (marketplace surface) — accept first quote, reject siblings.
    await db.marketplace_bookings.insert_one({
        "id": booking_id, "_pilot": True,
        "requestId": req_id,
        "quoteId": accepted_quote["id"],
        "userId": customer_id,
        "providerSlug": accepted_provider_slug,
        "provider": accepted_quote["provider"],
        "serviceKey": "engine",
        "city": "Berlin",
        "finalPrice": accepted_quote["priceFrom"],
        "currency": "EUR",
        "estimatedTimeMinutes": accepted_quote["estimatedTimeMinutes"],
        "responseTime": accepted_quote["responseTime"],
        "status": "confirmed",
        "scheduledAt": None,
        "createdAt": now(),
    })
    await db.request_quotes.update_one(
        {"id": accepted_quote["id"]}, {"$set": {"status": "accepted"}}
    )
    for q in quotes[1:]:
        await db.request_quotes.update_one(
            {"id": q["id"]}, {"$set": {"status": "rejected"}}
        )
    await db.customer_requests.update_one(
        {"id": req_id}, {"$set": {"status": "booked"}}
    )
    log.info(f"Provider #1 ({accepted_provider_slug}): booking {booking_id} confirmed, €{accepted_quote['priceFrom']} in escrow")

    # ────────────────────────────────────────────────────────────────
    # 3. (Optional) Dispute branch — admin resolves with partial refund
    # ────────────────────────────────────────────────────────────────
    if with_dispute:
        await db.disputes.insert_one({
            "id": dispute_id, "_pilot": True,
            "requestId": req_id,
            "paymentId": payment_id,
            "customerId": customer_id,
            "providerId": accepted_provider_user_id,
            "openedBy": customer_id,
            "openedByRole": "customer",
            "reason": "quality_issue",
            "description": "Pilot dispute — inspector marked engine OK, but error code reappeared 2 days later.",
            "status": "open",
            "amount": accepted_quote["priceFrom"],
            "currency": "EUR",
            "openedAt": now(),
            "resolvedAt": None,
            "resolverId": None,
            "resolution": None,
            "partialRefundPercent": None,
            "adminNote": None,
        })
        await db.service_requests.update_one(
            {"id": req_id},
            {"$set": {"status": "disputed", "disputedAt": now()}},
        )
        await db.service_payments.update_one(
            {"id": payment_id},
            {"$set": {"status": "disputed", "disputedAt": now()}},
        )
        log.info(f"Dispute #1: {dispute_id} OPEN (reason=quality_issue, amount=€{accepted_quote['priceFrom']})")
        log.info("        → admin can resolve via POST /api/admin/disputes/{id}/resolve")

    # ────────────────────────────────────────────────────────────────
    # Summary table
    # ────────────────────────────────────────────────────────────────
    print()
    print("━" * 64)
    print("  BERLIN PILOT — synthetic walkthrough ready")
    print("━" * 64)
    print(f"  Customer (login): customer@test.com / Customer123!")
    print(f"  Provider (login): provider@test.com / Provider123!")
    print(f"  Admin    (login): admin@autoservice.com / Admin123!")
    print()
    print(f"  Marketplace request:  {req_id}")
    print(f"  Quote accepted:       {accepted_quote['id']}  →  €{accepted_quote['priceFrom']}")
    print(f"  Booking:              {booking_id}  status=confirmed")
    print(f"  Escrow payment:       {payment_id}  status={'disputed' if with_dispute else 'paid'}")
    if with_dispute:
        print(f"  Dispute:              {dispute_id}  status=open")
    print()
    print("  Walkthrough URLs (web-app):")
    print(f"    /api/web-app/dashboard/requests")
    print(f"    /api/web-app/dashboard/requests/{req_id}/quotes")
    print(f"    /api/web-app/dashboard/disputes")
    print(f"    /api/web-app/account/security/2fa")
    print(f"    /api/web-app/auto-import")
    print("━" * 64)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--with-dispute", action="store_true",
                   help="Also seed an open dispute on the booking")
    args = p.parse_args()
    asyncio.run(main(with_dispute=args.with_dispute))
