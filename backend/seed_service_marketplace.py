"""
Demo seeder for service marketplace (биржа услуг).

Creates a handful of OPEN service_requests across categories so the
public feed (/api/marketplace/feed) returns non-empty data for the
web-app `/service-marketplace` page and the Expo `/service-marketplace`
screen alike.

Idempotent: rows are tagged `seedTag = demo-service-marketplace` and
fully replaced on every run.
"""
from __future__ import annotations

import asyncio
import os
import uuid
from datetime import datetime, timezone, timedelta

from motor.motor_asyncio import AsyncIOMotorClient

SEED_TAG = "demo-service-marketplace"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


DEMO_ROWS = [
    {
        "category": "repair", "city": "Berlin",
        "title": "Замена тормозных колодок BMW 320d",
        "description": "Передние и задние колодки. Прошу с приездом в сервис, не выездная работа.",
        "urgency": "normal", "budget": {"min": 180, "max": 280, "currency": "EUR"},
    },
    {
        "category": "tow", "city": "Berlin",
        "title": "Эвакуатор: A100 → Charlottenburg",
        "description": "Сломалась коробка на A100. Машина BMW 5-Series. Нужен платформа.",
        "urgency": "emergency", "budget": {"min": 90, "max": 140, "currency": "EUR"},
    },
    {
        "category": "wash", "city": "Munich",
        "title": "Детейлинг + химчистка салона",
        "description": "Audi A6, кожа + ткань. Пятна от кофе. Полная мойка снаружи.",
        "urgency": "normal", "budget": {"min": 80, "max": 130, "currency": "EUR"},
    },
    {
        "category": "battery", "city": "Hamburg",
        "title": "Не заводится — нужен новый аккумулятор",
        "description": "Mercedes C-Class W205, AGM 80Ah. Замена + утилизация старого.",
        "urgency": "urgent", "budget": {"min": 180, "max": 280, "currency": "EUR"},
    },
    {
        "category": "detailing", "city": "Frankfurt",
        "title": "Полировка кузова + керамика",
        "description": "Porsche Cayenne 2020. Полная полировка + 9H керамика.",
        "urgency": "normal", "budget": {"min": 600, "max": 900, "currency": "EUR"},
    },
    {
        "category": "delivery", "city": "Berlin",
        "title": "Пригон авто из Гамбурга в Берлин",
        "description": "VW Passat, ~290 км. На своих колёсах с тестовым номером.",
        "urgency": "normal", "budget": {"min": 220, "max": 350, "currency": "EUR"},
    },
    {
        "category": "parts", "city": "Berlin",
        "title": "Оригинальные тормозные диски Audi A4 B9",
        "description": "Передние, оригинал Audi, 320mm. Доставка в Mitte.",
        "urgency": "normal", "budget": {"min": 220, "max": 320, "currency": "EUR"},
    },
    {
        "category": "inspection", "city": "Munich",
        "title": "Осмотр перед покупкой: BMW X5 2019",
        "description": "Продавец в Мюнхене, 80,000 км. 60-pt + тест-драйв + фото.",
        "urgency": "urgent", "budget": {"min": 150, "max": 220, "currency": "EUR"},
    },
    {
        "category": "car_selection", "city": "Frankfurt",
        "title": "Подбор семейного SUV до €25k",
        "description": "Бюджет 25k, нужен 7-местный, дизель/гибрид. Хочу 3 варианта с обоснованием.",
        "urgency": "normal", "budget": {"min": 200, "max": 350, "currency": "EUR"},
    },
    {
        "category": "repair", "city": "Hamburg",
        "title": "Стартер не крутит — диагностика + замена",
        "description": "Skoda Octavia 2018, утром не завелась. Нужна диагностика и замена при подтверждении.",
        "urgency": "urgent", "budget": {"min": 250, "max": 420, "currency": "EUR"},
    },
]


async def main() -> None:
    mongo_url = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
    db_name = os.environ.get("DB_NAME", "test_database")
    client = AsyncIOMotorClient(mongo_url)
    db = client[db_name]

    # purge previous demo rows
    deleted = await db.service_requests.delete_many({"seedTag": SEED_TAG})
    print(f"[seed_service_marketplace] purged {deleted.deleted_count} previous demo rows")

    now = _utcnow()
    for offset, row in enumerate(DEMO_ROWS):
        rid = str(uuid.uuid4())
        created = now - timedelta(minutes=8 * (offset + 1))
        doc = {
            "id": rid,
            "category": row["category"],
            "title": row["title"],
            "description": row["description"],
            "city": row["city"],
            "urgency": row["urgency"],
            "budget": row["budget"],
            "photos": [],
            "status": "open",
            "createdAt": created,
            "updatedAt": created,
            "customerId": "demo-customer",
            "customerName": "Demo Customer",
            "bidsCount": 0,
            "seedTag": SEED_TAG,
        }
        await db.service_requests.insert_one(doc)

    total = await db.service_requests.count_documents({"seedTag": SEED_TAG})
    print(f"[seed_service_marketplace] inserted {total} open service_requests across "
          f"{len({r['category'] for r in DEMO_ROWS})} categories / "
          f"{len({r['city'] for r in DEMO_ROWS})} cities")


if __name__ == "__main__":
    asyncio.run(main())
