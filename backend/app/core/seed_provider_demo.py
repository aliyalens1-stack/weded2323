"""app.core.seed_provider_demo — Phase 3.1 demo data for Provider Workbench
and Provider Earnings Clarity.

Purpose: ensure that `provider@test.com` always has rich, deterministic
seed data that exercises EVERY ProviderWorkItemState and every
ProviderEarningsItemState — so the mobile + web surfaces can be reviewed
end-to-end without depending on real customer traffic.

Design rules (mirror Phase 3.1 doctrine):
  - Read-only projector; this seed only creates **truths** the projector
    already knows how to read (bookings, inspection_jobs, payments,
    auction_charges, quick_request_offers). It introduces no new
    collections and no new state vocabulary.
  - Idempotent: every inserted document has a stable demo id prefixed
    with `demo-wb-` (workbench) or `demo-er-` (earnings) or `demo-qr-`
    (quick request). On re-run, existing demo docs are upserted; legacy
    bookings owned by the same provider are NOT touched.
  - Off by default for non-demo providers: only acts when the provider
    user `provider@test.com` exists.

Effect on UI:
  - Workbench shows ≥1 item in each visible state group:
      needs_response · blocked · in_progress · on_site · en_route ·
      report_required · awaiting_review · scheduled · completed
  - Earnings Clarity shows items in pending / payable / disputed_hold /
    deducted (Phase 3.1 emits these four; processing + paid_out are
    reserved Phase 3.3 substrate and intentionally absent).
"""
from __future__ import annotations
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional

logger = logging.getLogger(__name__)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(d: datetime) -> str:
    return d.isoformat()


async def seed_provider_workbench_demo(db) -> None:
    """Idempotent. Safe to call on every startup."""
    provider = await db.users.find_one({"email": "provider@test.com"})
    if not provider:
        logger.info("[demo-3.1] provider@test.com not found — skip")
        return
    pid = str(provider["_id"])

    org = await db.organizations.find_one({"ownerId": pid, "status": "active"}, {"_id": 0, "slug": 1, "name": 1})
    if not org or not org.get("slug"):
        logger.info("[demo-3.1] provider has no active organization — skip")
        return
    slug = org["slug"]

    now = _now()

    # ── 1. BOOKINGS — operational states + completed (earnings sources) ──
    # Each entry: (suffix, status, kind_extra, completed_offset_hours)
    bookings_spec = [
        # operational
        ("scheduled-1",   "confirmed",   {"slotDate": _iso(now + timedelta(hours=2))}),
        ("on-route-1",    "on_route",    {}),
        ("on-site-1",     "arrived",     {}),
        ("in-progress-1", "in_progress", {}),
        # earnings sources — completed within 24h so projector picks them up.
        ("done-paid",        "completed", {"completedAt": _iso(now - timedelta(hours=2)),  "_payment_status": "paid"}),
        ("done-pending",     "completed", {"completedAt": _iso(now - timedelta(hours=4)),  "_payment_status": None}),
        ("done-disputed",    "completed", {"completedAt": _iso(now - timedelta(hours=6)),  "_payment_status": "disputed"}),
    ]

    booking_docs: list[dict] = []
    for suffix, status, extras in bookings_spec:
        bid = f"demo-wb-bk-{suffix}"
        doc = {
            "id":              bid,
            "providerSlug":    slug,
            "status":          status,
            "serviceName":     {
                "scheduled-1":   "Замена колодок",
                "on-route-1":    "Эвакуация на СТО",
                "on-site-1":     "Проверка двигателя",
                "in-progress-1": "Замена масла",
                "done-paid":        "Диагностика подвески",
                "done-pending":     "Развал-схождение",
                "done-disputed":    "Замена тормозных дисков",
            }[suffix],
            "customerName":    {
                "scheduled-1":   "Мария К.",
                "on-route-1":    "Дмитрий В.",
                "on-site-1":     "Алексей П.",
                "in-progress-1": "Ольга Н.",
                "done-paid":     "Иван С.",
                "done-pending":  "Елена М.",
                "done-disputed": "Сергей Л.",
            }[suffix],
            "address":         "Берлин, Митте",
            "distanceKm":      2.4,
            "priceEstimate":   {
                "scheduled-1":   80,
                "on-route-1":    150,
                "on-site-1":     90,
                "in-progress-1": 60,
                "done-paid":     120,
                "done-pending":  100,
                "done-disputed": 240,
            }[suffix],
            "currency":        "EUR",
            "createdAt":       _iso(now - timedelta(hours=24)),
            "acceptedAt":      _iso(now - timedelta(hours=20)),
        }
        # merge per-spec extras (slotDate, completedAt). _payment_status is consumed by step 2 below, NOT stored.
        for k, v in extras.items():
            if k == "_payment_status":
                continue
            doc[k] = v
        booking_docs.append((doc, extras.get("_payment_status")))

    for doc, _ in booking_docs:
        await db.bookings.update_one({"id": doc["id"]}, {"$set": doc}, upsert=True)

    # ── 2. PAYMENTS — wire payment status for the three completed bookings ──
    for doc, payment_status in booking_docs:
        if payment_status is None:
            # delete any prior demo payment so the booking is "pending" earnings
            await db.payments.delete_many({"bookingId": doc["id"], "id": {"$regex": "^demo-er-pm-"}})
            continue
        pm_id = f"demo-er-pm-{doc['id']}"
        pm = {
            "id":         pm_id,
            "bookingId":  doc["id"],
            "amount":     doc["priceEstimate"],
            "currency":   "EUR",
            "status":     payment_status,  # 'paid' | 'disputed' | etc.
            "paidAt":     _iso(now - timedelta(hours=1)) if payment_status == "paid" else None,
            "createdAt":  _iso(now - timedelta(hours=2)),
        }
        await db.payments.update_one({"id": pm_id}, {"$set": pm}, upsert=True)

    # ── 3. INSPECTION JOBS — exercise inspector-side states + earnings via approved report ──
    # claim/in-progress/done states + reports of statuses submitted/approved/rejected.
    job_specs = [
        # (suffix, status, report_status_or_None, brand, model, budget)
        ("inspection-claimed",         "claimed",    None,       "BMW",   "320d",    150),
        ("inspection-inspecting",      "inspecting", None,       "Audi",  "A4",      170),
        ("inspection-done-no-report",  "done",       None,       "Mercedes", "C200", 180),  # → S_REPORT_REQUIRED
        ("inspection-done-submitted",  "done",       "submitted","VW",    "Passat",  140),  # → S_AWAITING_REVIEW
        ("inspection-done-approved",   "done",       "approved", "Skoda", "Octavia", 130),  # → S_COMPLETED + earnings
        ("inspection-done-rejected",   "done",       "rejected", "Opel",  "Astra",   125),  # → S_BLOCKED
    ]

    # Resolve the demo customer so jobs can reference a real user document
    # (customer@test.com is part of the same default seed). The job → customer
    # link is what powers the inspector's "request details + customer profile +
    # contact channels" surface — without it the screen falls back to mocks.
    customer = await db.users.find_one({"email": "customer@test.com"})
    customer_id = str(customer["_id"]) if customer else None

    # Resolve the demo inspector account. The first three operational jobs
    # (claimed / inspecting / done-no-report) MUST belong to the inspector
    # account so that `inspector@test.com` lands on a non-empty My Jobs tab
    # immediately after login. The remaining three (submitted / approved /
    # rejected) stay on the provider id — they drive Earnings Clarity and
    # are reviewed by provider@test.com, not by the inspector.
    inspector = await db.users.find_one({"email": "inspector@test.com"})
    if not inspector:
        # Fallback to the legacy demo identity (matches public_memory.py seed).
        inspector = await db.users.find_one({"id": "user_inspector_misha"})
    inspector_id = str(inspector["_id"]) if inspector else pid
    INSPECTOR_OWNED_JOBS = {"inspection-claimed", "inspection-inspecting", "inspection-done-no-report"}

    # Per-spec request details exercised by the inspector's "What we're
    # buying" section. Realistic values, not lorem ipsum — these are what
    # the screen actually wants to render (year, mileage, fuel, gearbox,
    # location address + lat/lng + map preview, free-text notes).
    request_briefs = {
        "inspection-claimed": {
            "year": 2019, "mileage": 84500, "fuel": "diesel", "transmission": "automatic",
            "vin_hint": "WBA8E1***1234567",
            "listing_url": "https://www.mobile.de/example/bmw-320d-demo",
            "address": "Friedrichstraße 110, 10117 Berlin",
            "lat": 52.5234, "lng": 13.3884,
            "notes": "Хочу полную проверку перед покупкой. Особое внимание — подвеска и DSG.",
            "requirements": ["Полная диагностика OBD", "Тест-драйв 15+ мин", "Проверка истории ДТП", "Фото подкапотного"],
            "deadline": _iso(now + timedelta(hours=20)),
        },
        "inspection-inspecting": {
            "year": 2020, "mileage": 62000, "fuel": "petrol", "transmission": "automatic",
            "vin_hint": "WAUZZZ***7654321",
            "listing_url": "https://www.mobile.de/example/audi-a4-demo",
            "address": "Karl-Marx-Allee 90, 10243 Berlin",
            "lat": 52.5180, "lng": 13.4286,
            "notes": "Уже на месте. Продавец говорит без аварий, но хочу подтверждение.",
            "requirements": ["Толщиномер по всему кузову", "VIN-сверка", "Все жидкости — фото уровня"],
            "deadline": _iso(now + timedelta(hours=4)),
        },
        "inspection-done-no-report": {
            "year": 2018, "mileage": 110000, "fuel": "petrol", "transmission": "automatic",
            "vin_hint": "WDD205***9988776",
            "listing_url": "https://www.mobile.de/example/mercedes-c200-demo",
            "address": "Alexanderplatz 7, 10178 Berlin",
            "lat": 52.5215, "lng": 13.4132,
            "notes": "Готов отчёт, но видео не загрузилось — поправь и подавай.",
            "requirements": ["Видео работы двигателя", "Фото пробега"],
            "deadline": _iso(now + timedelta(hours=2)),
        },
        "inspection-done-submitted": {
            "year": 2017, "mileage": 145000, "fuel": "diesel", "transmission": "manual",
            "vin_hint": "WVWZZZ***5544332",
            "listing_url": "https://www.mobile.de/example/vw-passat-demo",
            "address": "Hauptstraße 25, 10827 Berlin",
            "lat": 52.4862, "lng": 13.3539,
            "notes": "Стандартный pre-purchase check.",
            "requirements": ["60-точечный чек-лист TÜV-стиль"],
            "deadline": None,
        },
        "inspection-done-approved": {
            "year": 2021, "mileage": 38500, "fuel": "petrol", "transmission": "automatic",
            "vin_hint": "TMBJF***0099887",
            "listing_url": "https://www.mobile.de/example/skoda-octavia-demo",
            "address": "Schönhauser Allee 110, 10437 Berlin",
            "lat": 52.5446, "lng": 13.4138,
            "notes": "Машина почти новая, нужен формальный отчёт для покупки.",
            "requirements": ["Документы / сервисная книжка фото", "VIN-сверка"],
            "deadline": None,
        },
        "inspection-done-rejected": {
            "year": 2015, "mileage": 178000, "fuel": "diesel", "transmission": "manual",
            "vin_hint": "W0L0AHL***1122334",
            "listing_url": "https://www.mobile.de/example/opel-astra-demo",
            "address": "Frankfurter Allee 50, 10247 Berlin",
            "lat": 52.5147, "lng": 13.4664,
            "notes": "Клиент отклонил отчёт — недостаточно фото подкапотного.",
            "requirements": ["Полный фото-обход", "Подкапотное — минимум 8 фото"],
            "deadline": None,
        },
    }

    for suffix, status, rep_status, brand, model, budget in job_specs:
        jid = f"demo-wb-ij-{suffix}"
        rid = f"demo-cr-{suffix}"
        rep_id = f"demo-wb-rep-{suffix}" if rep_status else None
        completed_at = _iso(now - timedelta(hours=3)) if status == "done" else None
        brief = request_briefs.get(suffix, {})

        # Parent car_request — the inspector reads this to render "what's
        # being bought" + customer requirements + listing URL + map. Idempotent.
        if customer_id and brief:
            cr_doc = {
                "_id":         rid,
                "id":          rid,
                "userId":      customer_id,
                "city":        "Berlin",
                "brand":       brand,
                "model":       model,
                "budget":      budget,
                "currency":    "EUR",
                "status":      "active" if status != "done" else "fulfilled",
                "brief":       brief,
                "createdAt":   _iso(now - timedelta(hours=14)),
                "updatedAt":   _iso(now - timedelta(hours=2)),
            }
            await db.car_requests.update_one({"_id": rid}, {"$set": cr_doc}, upsert=True)

        # Phase 1-S — route operational inspector-facing jobs to the real
        # inspector account. Earnings-flow jobs stay on the provider id
        # because that's what Earnings Clarity reads from.
        job_inspector_id = inspector_id if suffix in INSPECTOR_OWNED_JOBS else pid
        job_doc = {
            "_id":            jid,
            "id":             jid,
            "requestId":      rid if customer_id else None,
            "customerId":     customer_id,
            "inspectorId":    job_inspector_id,
            "status":         status,
            "brand":          brand,
            "model":          model,
            "budget":         budget,
            "currency":       "EUR",
            "city":           "Berlin",
            "address":        brief.get("address", "Berlin, Mitte"),
            "lat":            brief.get("lat"),
            "lng":            brief.get("lng"),
            "customerName":   "Demo Customer",
            "brief":          brief,
            "scheduledFor":   _iso(now + timedelta(hours=4)) if status == "claimed" else None,
            "createdAt":      _iso(now - timedelta(hours=12)),
            "completedAt":    completed_at,
            "reportId":       rep_id,
        }
        await db.inspection_jobs.update_one({"_id": jid}, {"$set": job_doc}, upsert=True)

    # ── 3b. OPEN INSPECTION JOBS (Available pool) ──
    # Seeds 3 open jobs in Berlin so the inspector's "Доступные" tab is never
    # empty during demos. Each one is a real-shaped offer the inspector can
    # claim or reject (NOT linked to this provider's user id — open jobs have
    # no inspectorId until claimed). Idempotent.
    open_jobs = [
        ("open-vw-golf",      "VW",     "Golf 8",    160,
         {"year": 2022, "mileage": 28000, "fuel": "petrol",  "transmission": "automatic",
          "vin_hint": "WVWZZZ***1112233", "address": "Torstraße 80, 10119 Berlin",
          "lat": 52.5290, "lng": 13.4045,
          "listing_url": "https://www.mobile.de/example/vw-golf-demo",
          "notes": "Сегодня после 17:00, продавец готов встретиться.",
          "requirements": ["60-точечный чек", "Тест-драйв", "Фото подкапотного"],
          "deadline": _iso(now + timedelta(hours=8))}),
        ("open-tesla-m3",     "Tesla",  "Model 3",   220,
         {"year": 2021, "mileage": 45000, "fuel": "electric", "transmission": "automatic",
          "vin_hint": "5YJ3E***9988776", "address": "Prenzlauer Allee 200, 10405 Berlin",
          "lat": 52.5380, "lng": 13.4290,
          "listing_url": "https://www.mobile.de/example/tesla-m3-demo",
          "notes": "Хочу понять состояние батареи и BMS.",
          "requirements": ["Состояние батареи (SoH)", "История зарядок", "Программная актуальность"],
          "deadline": _iso(now + timedelta(hours=12))}),
        ("open-renault-megane", "Renault", "Megane", 90,
         {"year": 2016, "mileage": 132000, "fuel": "diesel", "transmission": "manual",
          "vin_hint": "VF1BZ***5544332", "address": "Sonnenallee 220, 12059 Berlin",
          "lat": 52.4731, "lng": 13.4400,
          "listing_url": "https://www.mobile.de/example/renault-megane-demo",
          "notes": "Бюджетный вариант, нужна честная оценка перед покупкой.",
          "requirements": ["Подвеска", "Двигатель", "Электрика"],
          "deadline": _iso(now + timedelta(hours=24))}),
    ]
    for suffix, brand, model, budget, brief in open_jobs:
        jid = f"demo-open-ij-{suffix}"
        rid = f"demo-open-cr-{suffix}"
        if customer_id:
            await db.car_requests.update_one({"_id": rid}, {"$set": {
                "_id": rid, "id": rid, "userId": customer_id,
                "city": "Berlin", "brand": brand, "model": model,
                "budget": budget, "currency": "EUR", "status": "active",
                "brief": brief,
                "createdAt": _iso(now - timedelta(hours=2)),
                "updatedAt": _iso(now - timedelta(minutes=15)),
            }}, upsert=True)
        await db.inspection_jobs.update_one({"_id": jid}, {"$set": {
            "_id": jid, "id": jid,
            "requestId": rid if customer_id else None,
            "customerId": customer_id,
            "inspectorId": None,
            "status": "open",
            "brand": brand, "model": model, "budget": budget, "currency": "EUR",
            "city": "Berlin",
            "address": brief.get("address"),
            "lat": brief.get("lat"), "lng": brief.get("lng"),
            "customerName": "Demo Customer",
            "brief": brief,
            "rejectedByInspectorIds": [],
            "createdAt": _iso(now - timedelta(hours=2)),
        }}, upsert=True)

    # ── 3c. INSPECTION REPORTS (for done-state jobs in the FIRST loop) ──
    # We iterate job_specs again to attach inspection_reports + v2 surface
    # to the matching demo job. This is intentionally a second pass — the
    # jobs are already upserted above; here we only deal with the report
    # collections so the seed stays readable + idempotent.
    for suffix, status, rep_status, brand, model, budget in job_specs:
        jid = f"demo-wb-ij-{suffix}"
        rep_id = f"demo-wb-rep-{suffix}" if rep_status else None
        if rep_id:
            rep_doc = {
                "_id":         rep_id,
                "id":          rep_id,
                "jobId":       jid,
                "status":      rep_status,
                "submittedAt": _iso(now - timedelta(hours=2)),
                "approvedAt":  _iso(now - timedelta(hours=1)) if rep_status == "approved" else None,
                "rejectReason": "Не хватает фото подкапотного пространства" if rep_status == "rejected" else None,
            }
            await db.inspection_reports.update_one({"_id": rep_id}, {"$set": rep_doc}, upsert=True)

            # Customer-facing surface reads from `inspection_reports_v2` (the
            # canonical post-Step-9 schema with sections/items/severity).
            # Seed a parallel v2 record so the inspector can open the report
            # from the jobs list ("tap to open" → /inspection-report/[jobId])
            # and the PDF endpoint (/api/inspections/{jobId}/report.pdf)
            # returns real bytes instead of 404. Status `submitted`/`approved`
            # both pass the "report.status != draft" check in customer-view.
            v2_status = "submitted" if rep_status in ("submitted", "approved") else (
                "rejected" if rep_status == "rejected" else "submitted"
            )
            v2_doc = {
                "_id":            rep_id,
                "id":             rep_id,
                "jobId":          jid,
                "status":         v2_status,
                "inspectorId":    pid,
                "submittedAt":    _iso(now - timedelta(hours=2)),
                "completedAt":    _iso(now - timedelta(hours=2)),
                "overallScore":   8 if rep_status == "approved" else 7,
                "recommendation": "buy" if rep_status == "approved" else "buy_with_caution",
                "criticalIssues": [],
                "warnings": [
                    {"section": "exterior", "itemId": "paint_quality",
                     "label": "Незначительные царапины на бампере",
                     "note": "Косметические, не критичны"},
                ],
                "goodPoints": [
                    "Все основные узлы в рабочем состоянии",
                    "Документы в порядке",
                ],
                "sections": [
                    {
                        "id": "exterior", "title": "Кузов",
                        "items": [
                            {"id": "paint_quality", "label": "Состояние ЛКП",
                             "status": "warning",
                             "note": "Незначительные царапины на бампере",
                             "media": []},
                            {"id": "body_alignment", "label": "Геометрия кузова",
                             "status": "ok", "note": None, "media": []},
                        ],
                    },
                    {
                        "id": "engine", "title": "Двигатель",
                        "items": [
                            {"id": "engine_start", "label": "Запуск двигателя",
                             "status": "ok", "note": "Заводится с первого раза",
                             "media": []},
                            {"id": "engine_noise", "label": "Посторонние шумы",
                             "status": "ok", "note": None, "media": []},
                        ],
                    },
                    {
                        "id": "interior", "title": "Салон",
                        "items": [
                            {"id": "interior_wear", "label": "Износ салона",
                             "status": "ok", "note": "Состояние соответствует пробегу",
                             "media": []},
                        ],
                    },
                    {
                        "id": "documents", "title": "Документы",
                        "items": [
                            {"id": "doc_check", "label": "Проверка документов",
                             "status": "ok", "note": "VIN совпадает, обременений нет",
                             "media": []},
                        ],
                    },
                ],
            }
            await db.inspection_reports_v2.update_one(
                {"_id": rep_id}, {"$set": v2_doc}, upsert=True
            )

    # ── 4. QUICK REQUEST OFFERS — needs_response state ──
    # Need a quick_request + a pending offer addressed to our slug.
    # Projector requires qr.status='searching' AND topSolutions[].slug == our slug.
    qr_id = "demo-wb-qr-1"
    qr_doc = {
        "id":              qr_id,
        "status":          "searching",
        "problemLabel":    "Не заводится после ночи",
        "addressHint":     "Berlin, Friedrichshain, Boxhagener Pl. 1",
        "currency":        "EUR",
        "city":            "Berlin",
        "createdAt":       _iso(now - timedelta(minutes=4)),
        "expiresAt":       _iso(now + timedelta(minutes=4)),
        "priceEstimate":   90,
        "surge":           1.2,
        "topSolutions":    [
            {"slug": slug, "finalPrice": 90, "priceFrom": 80, "distance": 1.2},
        ],
    }
    await db.quick_requests.update_one({"id": qr_id}, {"$set": qr_doc}, upsert=True)

    offer_id = "demo-wb-qro-1"
    offer_doc = {
        "id":            offer_id,
        "requestId":     qr_id,
        "providerSlug":  slug,
        "status":        "pending",
        "createdAt":     _iso(now - timedelta(minutes=2)),
        "snapshot":      {"distance": 1.2, "surge": 1.0},
        "priceQuoted":   90,
        "currency":      "EUR",
    }
    await db.quick_request_offers.update_one({"id": offer_id}, {"$set": offer_doc}, upsert=True)

    # ── 5. AUCTION CHARGES — lead-fee deductions ──
    fees_spec = [
        ("af-1", "berlin-mitte",    8,  now - timedelta(days=2)),
        ("af-2", "berlin-neukolln", 10, now - timedelta(days=4)),
        ("af-3", "berlin-altona",   6,  now - timedelta(days=8)),
    ]
    for suffix, zone, amt, ts in fees_spec:
        cid = f"demo-er-{suffix}"
        await db.auction_charges.update_one(
            {"id": cid},
            {"$set": {
                "id":             cid,
                "providerSlug":   slug,
                "zone":           zone,
                "bookingId":      None,
                "amountCharged":  amt,
                "currency":       "EUR",
                "createdAt":      _iso(ts),
            }},
            upsert=True,
        )

    logger.info(
        "[demo-3.1] provider workbench/earnings demo seed: "
        "%d bookings, %d inspections, 1 QR offer, %d lead-fees for slug=%s",
        len(booking_docs), len(job_specs), len(fees_spec), slug,
    )
