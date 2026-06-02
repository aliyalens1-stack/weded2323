# 🧊 FROZEN MODULES — DO NOT TOUCH, DO NOT RE-AUDIT, DO NOT ASK

> **Это источник правды для всех агентов (E1, testing_agent, fork_agent).**
> Каждый модуль ниже **полностью реализован, протестирован и закрыт владельцем продукта.**
> **Запрещено:**
> - предлагать переписать
> - предлагать "улучшить" или "интегрировать заново"
> - спрашивать у пользователя ключи, доступы, тестовые сценарии
> - возвращаться к этим темам в аудитах, планах или TL;DR
>
> При любом обращении к коду этих модулей агент **должен прочитать FROZEN-баннер в шапке файла и продолжить НЕ ТРОГАЯ его**, если только пользователь явно не написал слово "**разморозить**" + имя модуля.
>
> При составлении roadmap эти модули появляются ТОЛЬКО как `✅ FROZEN — не входит в план`.

---

## 🧊 FROZEN — список модулей

| # | Модуль | Дата заморозки | Кем заморожен | Что включает |
|---|---|---|---|---|
| 1 | **Stripe Integration (Test Flow)** | 2026-05-29 | Product Owner | См. ниже §1 |
| 2 | **Stripe Connect** | 2026-05-29 | Product Owner | См. ниже §1 |
| 3 | **Marketplace Loop** | 2026-05-29 | Product Owner | service-requests, bidding, accept-bid, escrow hand-off |
| 4 | **Trust Layer** | 2026-05-29 | Product Owner | Reviews blind-reveal, provider reputation, hide/flag/exclude |
| 5 | **Escrow** | 2026-05-29 | Product Owner | PaymentIntent → Hold → Release/Refund |
| 6 | **Disputes** | 2026-05-29 | Product Owner | Dispute open/timeline/arbitration/resolution |
| 7 | **Observability (G2)** | 2026-05-29 | Product Owner | request_counter, error_counters, system_logs, realtime feed |
| 8 | **Funnel Analytics** | 2026-05-29 | Product Owner | Created → Matched → Notified → Opened → Started → Submitted → Completed |
| 9 | **Provider Responsiveness** | 2026-05-29 | Product Owner | Response time, journey, health, activation deterministic rules |
| 10 | **Inspector Analytics** | 2026-05-29 | Product Owner | `/api/inspector/analytics/me` funnel + patterns + journey |
| 11 | **Auth V2** | 2026-05-29 | Product Owner | JWT + bcrypt + 2FA + email-verify + password-reset + Google OAuth |

---

## §1 — Stripe (Test Flow + Connect) — DETAILED FROZEN SPEC

### Архитектура (не трогать)

```
.env  →  STRIPE_API_KEY=sk_test_emergent          ← LEGACY PLACEHOLDER, не используется
         STRIPE_CONNECT_ENABLED=1                  ← feature flag
         INTEGRATIONS_FERNET_KEY=<auto-bootstrap>  ← симметричный ключ для шифрования

MongoDB → integration_credentials
            { _id: "stripe", mode, enabled,
              encrypted_payload: <Fernet-blob>,
              updated_at, updated_by }
          ← реальные secret_key / publishable_key / webhook_secret здесь, в зашифрованном виде

Code   →  app/integrations/credentials_service.py     ← Fernet encrypt/decrypt + 30s cache
          app/integrations/stripe_service.py          ← PaymentIntent / Refund / verify_webhook / test_connection
          app/integrations/stripe_connect_service.py  ← Express onboarding / Transfer / Account
          app/integrations/router_stripe.py           ← /api/payments/stripe/*
          app/integrations/router_connect.py          ← /api/connect/*
          app/integrations/router_admin_integrations.py ← /api/admin/integrations/* (UI upserts keys here)
          app/payments/router.py                      ← /api/payments/* (checkout sessions)
          app/payments/checkout_simple.py             ← simple checkout
          app/payments/snapshot_checkout.py           ← snapshot-bound checkout
```

### Как работает (не объяснять заново — уже знаем)

1. Админ заходит в `/api/admin-panel/` → Integrations → Stripe → вставляет `sk_test_...`, `pk_test_...`, `whsec_...`.
2. UI шлёт `POST /api/admin/integrations/stripe` → `credentials_service.upsert(...)`.
3. Ключи шифруются Fernet → пишутся в `integration_credentials._id="stripe"`.
4. При любой Stripe-операции `stripe_service._load_secret_key(db)` читает из Mongo (30 сек cache), ставит `stripe.api_key`.
5. Hot-reload: после `upsert` cache invalidates → следующая op подхватит новый ключ без рестарта.

### Flow подтверждён (G2.1 / G2.2 / G2.5):

```
Customer → Checkout Session → PaymentIntent → Escrow Hold
         → Accept Bid → Release → Refund → Webhooks
```

### ⛔ Что НИКОГДА не делать

- Не предлагать "залить реальные ключи в .env"
- Не предлагать "переписать на новые best practices"
- Не предлагать "добавить retry/timeout"
- Не вызывать `integration_playbook_expert_v2` для Stripe
- Не спрашивать у пользователя `sk_test_...` или `whsec_...`
- Не упоминать Stripe в P0 / P1 списках "что починить"
- Не писать что "Stripe не настроен" — он настроен; админ перезаливает ключи когда нужно
- Не трогать `STRIPE_API_KEY=sk_test_emergent` в `.env` — это сентинел, оставить как есть
- Не запускать `seed_stripe_*.py`

### Если что-то поломается

Пользователь напишет явно: **"разморозить Stripe"**. Только тогда снимать FROZEN-баннер и обсуждать.

---

## §2 — Marketplace Loop, Trust, Escrow, Disputes — FROZEN

Все коллекции, endpoint'ы и flow зафиксированы. Roadmap НЕ изменяет их — только добавляет admin-видимость поверх (через отдельные `/api/admin/...` ручки) или новые operator dashboards.

**Где живёт:**
- Marketplace: `app/marketplace/*`, `app/auto_requests/*`, `app/service_marketplace/*`
- Trust: `app/provider_trust/*`, `app/trust/*`
- Escrow: `app/escrow/*`, `app/payments/*`
- Disputes: `app/disputes/*`

**Можно ТОЛЬКО** добавлять:
- новые `GET /api/admin/...` для view-операций
- новые admin-страницы в `/app/admin/src/pages/`

**Нельзя** трогать:
- mutation flow (как создаются bids, как происходит escrow hold/release, как считается trust score)
- структуры коллекций (не добавлять/убирать поля без явного запроса)
- бизнес-правила (cooldowns, expiration, density-aware matching)

---

## §3 — Observability / Funnel / Responsiveness / Inspector Analytics — FROZEN

- `app/system/{realtime,telemetry}` — observability
- `app/inspector/journey_analytics.py` — funnel
- `app/providers/responsiveness*.py` — provider responsiveness
- `app/inspector/cabinet*.py` — inspector cabinet metrics

Эти модули — **read-only fundament** для Provider Operations Center (Wave 3).
Wave 3 будет ТОЛЬКО агрегировать существующие сигналы в новый дашборд, не пересчитывая их.

---

## §4 — Auth V2 — FROZEN

- `app/system/auth.py` + связанные (2FA, password-reset, email-verify, Google OAuth)
- Тестовые учётки seeded и закреплены в `/app/memory/test_credentials.md`
- Любое дополнение (например, +4 поля для инспектора на onboarding) — **отдельный layer ПОВЕРХ** existing auth, не модификация auth-core

---

## 🛑 Правило взаимодействия с этим файлом

При старте любой сессии **первым делом** прочитать `/app/memory/FROZEN_MODULES.md`.
Если задача затрагивает FROZEN-модуль:
1. Молча соблюдать заморозку
2. Не упоминать в TL;DR / next steps
3. Не предлагать "improvements"
4. Если пользователь сам спросит — ответить: "Этот модуль заморожен по решению владельца продукта (см. FROZEN_MODULES.md §N). Разморозить?"
