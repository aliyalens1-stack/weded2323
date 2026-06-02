# 🏗️ Architecture — Search Experts (A|SEARCH)

> Карта системы: 4 поверхности, backend domains, БД, integration map.

---

## 1. Поверхности (Surfaces)

```
┌──────────────────────────────────────────────────────────────────┐
│  CUSTOMER + PROVIDER + INSPECTOR                                 │
├──────────────────────────────────────────────────────────────────┤
│  📱 Expo Mobile     │  🌐 Web app      │  ⚙️ Admin SPA          │
│  React Native       │  Vite + React    │  CRACO + Vite          │
│  expo-router 6      │  react-router 6  │  react-router 6        │
│  SDK 54 / RN 0.81.5 │  TailwindCSS     │  TailwindCSS           │
│  Mount: tunnel:3000 │  /api/web-app/   │  /api/admin-panel/     │
└──────────────────────────────────────────────────────────────────┘
                              ↓
              ┌──────────────────────────────────┐
              │  🔌 FastAPI Backend              │
              │  119 routers · 772 endpoints     │
              │  Mount: 0.0.0.0:8001             │
              └──────────────────────────────────┘
                              ↓
              ┌──────────────────────────────────┐
              │  🗄 MongoDB · 85 collections     │
              │  Mount: localhost:27017           │
              │  DB: test_database               │
              └──────────────────────────────────┘
```

**Shared layer** (`/app/shared/`) — pure TypeScript: контракты, formatters, state machines. Без JSX. Импортируется и в web-app, и в Expo (`tsconfig.json` paths).

---

## 2. Backend Domain Map

| Слой | Модуль | Endpoints | Что делает |
|---|---|---|---|
| **Core** | `system/auth`, `system/health`, `system/realtime`, `two_factor` | 38 | JWT, 2FA (pyotp+QR), healthchecks, realtime websocket |
| **Marketplace** | `marketplace/{providers,matching,zones,quick_request,cities,partner_register,auction,clusters}` | 67 | Public feed, quick-request, zone resolve, density-aware matching |
| **Auto Requests** | `auto_requests/*` | 42 | Customer car_requests → N inspection_jobs (по городам), media uploads |
| **Auto Import** | `auto_import/{customer,admin,service}` | 16 | Concierge EU → Post-Soviet import |
| **Inspector** | `inspector/{cabinet,timeline,contact,offline_replay,journey_analytics,reputation}` | 54 | Dashboard, timeline, contact unlock, offline R2 audit, funnel |
| **Inspections v2** | `inspections/{v2,timeline,report}` | 31 | Section-based reports, per-item media, PDF (ReportLab) |
| **Car Selection** | `car_selection/{customer,admin,provider}` + `car_selection_thread` + `offer_packages` | 28 | Advisory подбор, thread, immutable offer packages |
| **Pricing** | `pricing/*` | 14 | Dynamic pricing, distance tier, density-aware v2 |
| **Payments** | `payments/{router,checkout_simple,snapshot_checkout,router_paypal}` | 18 | Stripe Checkout, snapshot-bound, PayPal credits |
| **Stripe Connect** | `integrations/{router_connect,router_stripe,router_admin_integrations,stripe_connect_service,credentials_service}` | 26 | Express onboarding, escrow PI → Transfer, refunds, webhooks |
| **Escrow / Service Marketplace** | `escrow/*`, `service_marketplace/*`, `service_chat/*` | 49 | service_payments, subscriptions, 9-category exchange, chat |
| **Trust + Disputes** | `provider_trust/*`, `disputes/*` | 33 | Blind-reveal reviews, reputation, dispute timeline + arbitration |
| **Notifications** | `notifications/{projector,customer_pipeline,webhooks/postmark}`, `push` | 22 | Polling, Postmark bounce, Expo push devices |
| **Orchestrator** | `orchestrator/{cycle,pre_engagement,feedback,actions,cooldown,router,runner}` | 19 | Auto-reaction engine v2, strategy optimizer, feedback loop, ML hydration |
| **Governance** | `governance/*` | 37 | Demand push, provider behaviour, flow control, A/B experiments |
| **Vehicles Memory** | `vehicles/{router,public_memory,ingest,refresh,watchlist,market_searches}` | 25 | VIN decode, listing ingest, temporal snapshots, saved searches |
| **Intelligence/ML** | `ml/predictor`, `intelligence/router` | 14 | Demand prediction (sklearn), draft intelligence engine |
| **Growth** | `growth/{reactivation,nudges,auto_money}`, `retention`, `referrals` | 17 | Reactivation, smart nudges, auto-money, referrals |
| **Revenue/A/B** | `revenue/*`, `marketplace/auction`, `billing/*` | 23 | Zone auctions, revenue dashboard, billing catalog, boost packages |
| **Geo** | `geo/{router,topology,coverage_projection}` | 11 | Countries, cities, inspector topology, coverage density |
| **Static** | `static/router.py` | — | Mount admin/dist + web-app/dist |

---

## 3. БД (MongoDB) — Critical Collections

| Группа | Collections |
|---|---|
| **Identity** | `users`, `organizations`, `inspectors`, `provider_locations` |
| **Marketplace** | `car_requests`, `inspection_jobs`, `service_requests`, `service_bids`, `service_jobs`, `quotes` |
| **Money** | `payments`, `escrow_holds`, `payouts`, `transfers`, `credits`, `subscriptions` |
| **Trust** | `reviews`, `reputation_scores`, `disputes`, `dispute_events` |
| **Vehicles** | `vehicle_memory`, `vehicle_snapshots`, `watchlist`, `market_searches`, `vin_decodes` |
| **Concierge** | `auto_import_requests`, `auto_import_quotes`, `auto_import_jobs` |
| **Communication** | `chat_threads`, `chat_messages`, `service_chats`, `push_devices`, `notifications` |
| **Audit** | `audit_logs`, `webhook_events`, `idempotency_keys`, `bid_audit`, `boost_audit`, `withdrawal_audit` |
| **Intelligence** | `orchestrator_actions`, `feedback_events`, `demand_predictions`, `experiments` |
| **Config** | `cities`, `zones`, `feature_flags`, `integration_credentials` |

**ВСЕГО:** 85 коллекций.

---

## 4. Integration Map

| Integration | Status | Где |
|---|---|---|
| **Stripe** (Payments + Connect) | ✅ Sentinel `sk_test_emergent`, live keys через `/api/admin-panel/` Integrations | `backend/app/integrations/` |
| **Postmark** (Email + bounce webhook) | ✅ Опционально, fallback на NO-OP | `backend/app/notifications/webhooks/postmark.py` |
| **Expo Push** | ✅ Device tokens registered, требует `EMERGENT_PUSH_KEY` в live | `backend/app/push.py` |
| **PayPal** | ✅ Credits/mock в preview | `backend/app/payments/router_paypal.py` |
| **Emergent LLM Key** | ✅ `EMERGENT_LLM_KEY` в .env — Claude/Gemini/OpenAI access | через `emergentintegrations` |
| **Redis** | ⚠️ Не установлен, orchestrator в NO-OP fallback | nice-to-have для Wave Ι |
| **Sentry / Logging** | ⚠️ Нет (Wave Ι) | — |

---

## 5. URL Routes Summary

| Surface | Public path | Purpose |
|---|---|---|
| Mobile Expo | `/` (port 3000 + tunnel) | Customer + Provider + Inspector apps |
| Web-app | `/api/web-app/*` | Public marketing + customer dashboard |
| Admin SPA | `/api/admin-panel/*` | Operator/admin |
| Backend API | `/api/*` (port 8001) | All FastAPI endpoints |
| Static (Expo bundle) | `/api/static/*` | Some seeded assets |

---

## 6. Environment Boundaries

**Protected** (DO NOT MODIFY):
- `/app/frontend/.env`: `EXPO_PACKAGER_PROXY_URL`, `EXPO_PACKAGER_HOSTNAME`
- `/app/backend/.env`: `MONGO_URL`, `DB_NAME`

**Configurable**:
- `JWT_SECRET`, `ADMIN_EMAIL/PASSWORD`, `ADMIN_2FA_REQUIRED`
- `EMERGENT_LLM_KEY`, `STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET`
- `INTEGRATIONS_FERNET_KEY` (auto-generated on first run if missing)
- `TOTP_FERNET_KEY`, `PAYMENTS_FORCE_MOCK`, `PAYMENTS_DEV_FAKE_PAID`
- `ADMIN_BUILD_DIR`, `WEBAPP_BUILD_DIR`

---

## 7. Background Loops (lifespan, 14 шт)

1. ranking_optimizer
2. orchestrator_engine_v2_runner
3. feedback_processor
4. strategy_optimizer
5. demand_prediction_runner
6. reactivation_loop
7. smart_nudges_loop
8. auto_money_loop
9. autobid_worker
10. provider_responsiveness_runner
11. service_chat_projector
12. customer_pipeline
13. trust_recalculation
14. zone_auction_settler

Все стартуют в `server.py` lifespan, fail-safe против Redis-недоступности.

---

## См. также

- [`ROADMAP.md`](./ROADMAP.md) — что и в каком порядке делаем
- [`audit-status.md`](./audit-status.md) — где сейчас обрывы
- [`q1/01_architecture.md`](./q1/01_architecture.md) — исторический детальный архитектурный обзор
