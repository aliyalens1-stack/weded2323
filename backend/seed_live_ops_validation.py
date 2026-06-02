"""seed_live_ops_validation.py — Wave 3.5 substrate for Live Operations Validation.

Создаёт 33 организации, распределённые по 4 городам, с детерминированными
паттернами поведения, чтобы проверить, что новые операционные экраны
(Provider Operations Center + Topology + Marketplace Supervision) реально
отличают здоровые от мёртвых, slow от healthy, и диагностируют supply vs
matching проблемы.

Распределение паттернов:

    Berlin    — 12 orgs: 5 healthy / 3 slow / 2 overloaded / 2 dead
    Hamburg   —  3 orgs: 1 healthy / 0 slow / 0 overloaded / 2 dead   (supply problem)
    Munich    — 10 orgs: 4 healthy / 4 slow / 0 overloaded / 2 dead
    Frankfurt —  8 orgs: 6 healthy / 2 slow / 0 overloaded / 0 dead   (best city)

Также seed:
  - 30 car_requests (~6-9 per city); 60% with bids, 40% without (no_bid metric)
  - 100+ service_request_bids (active / accepted / withdrawn / expired mix)
  - 15 boost_purchases (5 active, 5 expired, 5 refunded)
  - 5 quick_requests (mix статусов)

ИДЕМПОТЕНТНО: каждая запись помечена `_seed:"live_ops_validation_v1"`.
Повторный запуск удаляет старые seed-записи и создаёт заново.
"""
from __future__ import annotations

import asyncio
import os
import random
from datetime import datetime, timedelta, timezone

from motor.motor_asyncio import AsyncIOMotorClient

random.seed(42)  # deterministic

SEED_KEY = "live_ops_validation_v1"
NOW = datetime.now(timezone.utc)

# ─────────────────────────── Patterns ────────────────────────────────────


def _now_iso() -> datetime:
    return datetime.now(timezone.utc)


def _ago(days: int = 0, hours: int = 0, minutes: int = 0) -> datetime:
    return _now_iso() - timedelta(days=days, hours=hours, minutes=minutes)


# (city, pattern) → number of organizations
DISTRIBUTION: dict[str, dict[str, int]] = {
    "berlin":    {"healthy": 5, "slow": 3, "overloaded": 2, "dead": 2},
    "hamburg":   {"healthy": 1, "slow": 0, "overloaded": 0, "dead": 2},
    "munich":    {"healthy": 4, "slow": 4, "overloaded": 0, "dead": 2},
    "frankfurt": {"healthy": 6, "slow": 2, "overloaded": 0, "dead": 0},
}

CITY_NAMES = {
    "berlin": "Berlin",
    "hamburg": "Hamburg",
    "munich": "Munich",
    "frankfurt": "Frankfurt",
}


# ─────────────────────────── Seeder ──────────────────────────────────────


async def seed(db) -> dict:
    # 1. Wipe prior seed
    cleared: dict[str, int] = {}
    for coll in ("organizations", "provider_performance", "provider_availability",
                 "inspector_exposures", "bookings", "service_request_bids",
                 "car_requests", "boost_purchases", "quick_requests"):
        r = await db[coll].delete_many({"_seed": SEED_KEY})
        cleared[coll] = r.deleted_count

    # 2. Build organizations + companions
    orgs: list[dict] = []
    perfs: list[dict] = []
    avails: list[dict] = []
    exposures: list[dict] = []
    bookings: list[dict] = []
    bids: list[dict] = []

    counter = 0
    for city_slug, dist in DISTRIBUTION.items():
        for pattern, count in dist.items():
            for i in range(count):
                counter += 1
                slug = f"{city_slug}-{pattern}-{i + 1:02d}"
                name = f"{CITY_NAMES[city_slug]} {pattern.capitalize()} #{i + 1}"
                org = {
                    "_id": f"liveops-org-{counter:03d}",
                    "name": name,
                    "slug": slug,
                    "type": "sto",
                    "city": city_slug,
                    "status": "active",
                    "isVerified": pattern != "dead",
                    "ratingAvg": {"healthy": 4.6, "slow": 4.0, "overloaded": 4.4, "dead": 3.1}[pattern],
                    "reviewsCount": {"healthy": 60, "slow": 25, "overloaded": 80, "dead": 5}[pattern],
                    "bookingsCount": {"healthy": 50, "slow": 20, "overloaded": 95, "dead": 6}[pattern],
                    "completedBookingsCount": {"healthy": 45, "slow": 16, "overloaded": 60, "dead": 4}[pattern],
                    "avgResponseTimeMinutes": {"healthy": 8, "slow": 45, "overloaded": 15, "dead": 90}[pattern],
                    "createdAt": _ago(days=180 - counter),
                    "_seed": SEED_KEY,
                }
                orgs.append(org)

                # provider_performance
                perfs.append({
                    "_id": f"liveops-perf-{counter:03d}",
                    "providerSlug": slug,
                    "acceptanceRate": {"healthy": 82, "slow": 45, "overloaded": 78, "dead": 12}[pattern],
                    "avgResponseTime": {"healthy": 8, "slow": 45, "overloaded": 15, "dead": 90}[pattern],
                    "completionRate": {"healthy": 90, "slow": 60, "overloaded": 75, "dead": 30}[pattern],
                    "cancelRate": {"healthy": 2, "slow": 8, "overloaded": 4, "dead": 25}[pattern],
                    "latenessScore": {"healthy": 0.3, "slow": 2.5, "overloaded": 0.8, "dead": 5.0}[pattern],
                    "qualityScore": {"healthy": 85, "slow": 50, "overloaded": 78, "dead": 25}[pattern],
                    "totalJobs": {"healthy": 50, "slow": 20, "overloaded": 95, "dead": 6}[pattern],
                    "updatedAt": _now_iso(),
                    "_seed": SEED_KEY,
                })

                # provider_availability
                avails.append({
                    "_id": f"liveops-avail-{counter:03d}",
                    "providerSlug": slug,
                    "isOnline": pattern in ("healthy", "overloaded", "slow"),  # dead = offline
                    "city": city_slug,
                    "_seed": SEED_KEY,
                })

                # inspector_exposures — drives received/opened funnel
                ex_counts = {
                    "healthy": (25, 22),   # received=25, opened=22 → 88% open rate, NOT dead
                    "slow": (30, 27),      # received=30, opened=27 → 90% open rate; SLOW comes from avg_response_min, not from funnel
                    "overloaded": (40, 38),  # received=40, opened=38 → 95% open rate; OVERLOADED comes from active_jobs
                    "dead": (28, 4),       # received=28 (>20), opened=4 → 14% open rate → DEAD
                }
                received, opened = ex_counts[pattern]
                for j in range(received):
                    exposures.append({
                        "_id": f"liveops-expo-{counter:03d}-{j:02d}",
                        "providerSlug": slug,
                        "jobId": f"liveops-job-{counter:03d}-{j:02d}",
                        "inspectorId": f"liveops-insp-{counter:03d}-{j:02d}",
                        "viewedAt": _ago(days=random.randint(0, 14)) if j < opened else None,
                        "createdAt": _ago(days=random.randint(0, 14)),
                        "_seed": SEED_KEY,
                    })

                # bookings — drives active_jobs (for OVERLOADED) and completed
                active_jobs = {"healthy": 2, "slow": 1, "overloaded": 13, "dead": 0}[pattern]
                completed = {"healthy": 14, "slow": 5, "overloaded": 25, "dead": 1}[pattern]
                for j in range(active_jobs):
                    bookings.append({
                        "_id": f"liveops-bk-act-{counter:03d}-{j:02d}",
                        "providerSlug": slug,
                        "status": random.choice(["assigned", "in_progress"]),
                        "createdAt": _ago(days=random.randint(0, 5)),
                        "city": city_slug,
                        "_seed": SEED_KEY,
                    })
                for j in range(completed):
                    bookings.append({
                        "_id": f"liveops-bk-done-{counter:03d}-{j:02d}",
                        "providerSlug": slug,
                        "status": "completed",
                        "createdAt": _ago(days=random.randint(7, 60)),
                        "city": city_slug,
                        "_seed": SEED_KEY,
                    })

    # 3. Build car_requests + bids
    car_requests: list[dict] = []
    req_counter = 0
    for city_slug, dist in DISTRIBUTION.items():
        # ~7 requests per city; for hamburg/dead-heavy, more "no-bid"
        n_requests = 8 if city_slug == "berlin" else 7 if city_slug == "munich" else 6 if city_slug == "frankfurt" else 5
        for i in range(n_requests):
            req_counter += 1
            rid = f"liveops-req-{req_counter:03d}"
            has_bids = (i % 3 != 0)  # 2 of 3 have bids; 1 of 3 is no-bid
            car_requests.append({
                "_id": rid,
                "id": rid,
                "city": CITY_NAMES[city_slug],
                "cityNorm": city_slug,
                "status": "open" if not has_bids else random.choice(["open", "matched"]),
                "createdAt": _ago(days=random.randint(0, 7)),
                "_seed": SEED_KEY,
            })
            if has_bids:
                # 3-6 bids per request, from random providers in same city
                city_orgs = [o for o in orgs if o["city"] == city_slug and o["slug"].startswith(city_slug)]
                if city_orgs:
                    n_bids = random.randint(3, 6)
                    selected = random.sample(city_orgs, min(n_bids, len(city_orgs)))
                    for k, provider in enumerate(selected):
                        status = random.choices(
                            ["active", "accepted", "withdrawn", "expired"],
                            weights=[60, 10, 15, 15],
                        )[0]
                        bids.append({
                            "_id": f"liveops-bid-{req_counter:03d}-{k:02d}",
                            "requestId": rid,
                            "providerSlug": provider["slug"],
                            "amount": random.randint(80, 220),
                            "currency": "EUR",
                            "etaMin": random.randint(20, 90),
                            "status": status,
                            "createdAt": _ago(hours=random.randint(1, 48)),
                            "_seed": SEED_KEY,
                        })

    # 4. boost_purchases
    boosts: list[dict] = []
    boost_statuses = ["active"] * 5 + ["expired"] * 5 + ["refunded"] * 5
    healthy_orgs = [o for o in orgs if "healthy" in o["slug"] or "slow" in o["slug"]]
    for i, status in enumerate(boost_statuses):
        if i >= len(healthy_orgs):
            break
        org = healthy_orgs[i]
        created = _ago(days=random.randint(1, 60))
        boost = {
            "_id": f"liveops-boost-{i:02d}",
            "id": f"liveops-boost-{i:02d}",
            "providerSlug": org["slug"],
            "amount": random.choice([29, 49, 99]),
            "currency": "EUR",
            "zone": org["city"],
            "status": status,
            "createdAt": created,
            "chargedAt": created + timedelta(minutes=5),
            "activatedAt": created + timedelta(minutes=10),
            "expiresAt": created + timedelta(days=30),
            "_seed": SEED_KEY,
        }
        if status == "refunded":
            boost["refundedAt"] = created + timedelta(days=2)
        boosts.append(boost)

    # 5. quick_requests
    quick_reqs = []
    for i in range(5):
        city_slug = random.choice(list(DISTRIBUTION.keys()))
        quick_reqs.append({
            "_id": f"liveops-qr-{i:02d}",
            "id": f"liveops-qr-{i:02d}",
            "city": CITY_NAMES[city_slug],
            "status": random.choice(["searching", "matched", "resolved", "cancelled", "expired"]),
            "problemLabel": random.choice(["Не заводится", "Стук в подвеске", "Не работает кондиционер", "Замена тормозных колодок"]),
            "priceEstimate": random.randint(80, 250),
            "surge": round(random.uniform(1.0, 1.5), 2),
            "currency": "EUR",
            "createdAt": _ago(hours=random.randint(1, 24)),
            "_seed": SEED_KEY,
        })

    # 6. Insert all
    if orgs: await db.organizations.insert_many(orgs)
    if perfs: await db.provider_performance.insert_many(perfs)
    if avails: await db.provider_availability.insert_many(avails)
    if exposures: await db.inspector_exposures.insert_many(exposures)
    if bookings: await db.bookings.insert_many(bookings)
    if bids: await db.service_request_bids.insert_many(bids)
    if car_requests: await db.car_requests.insert_many(car_requests)
    if boosts: await db.boost_purchases.insert_many(boosts)
    if quick_reqs: await db.quick_requests.insert_many(quick_reqs)

    return {
        "cleared": cleared,
        "inserted": {
            "organizations": len(orgs),
            "provider_performance": len(perfs),
            "provider_availability": len(avails),
            "inspector_exposures": len(exposures),
            "bookings": len(bookings),
            "service_request_bids": len(bids),
            "car_requests": len(car_requests),
            "boost_purchases": len(boosts),
            "quick_requests": len(quick_reqs),
        },
        "distribution": DISTRIBUTION,
    }


# ─────────────────────────── Entry point ─────────────────────────────────


async def main():
    mongo_url = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
    db_name = os.environ.get("DB_NAME", "test_database")
    client = AsyncIOMotorClient(mongo_url)
    db = client[db_name]
    result = await seed(db)
    print("=" * 60)
    print("LIVE OPS VALIDATION SEED — DONE")
    print("=" * 60)
    print(f"Cleared (prior seed):  {result['cleared']}")
    print(f"Inserted:              {result['inserted']}")
    print(f"Distribution per city: {result['distribution']}")
    client.close()


if __name__ == "__main__":
    asyncio.run(main())
