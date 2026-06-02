# Глубокий аудит архитектуры — 2026-06-01

> Полный технический разбор кодовой базы на момент свежего деплоя из репозитория `aliyalens1-stack/auuuurot`.
> Фокус: **обрывы, недочёты, деградированные кабинеты, незаконченные модули, разрывы между слоями**.
> Файл специально сохранён как `docs/audit/DEEP_ARCHITECTURE_AUDIT_2026_06_01.md` (не README), чтобы не затирался при апдейтах главной документации.

---

## 0. TL;DR

| Слой | Статус | Кратко |
|---|:---:|---|
| **Backend** (FastAPI, 332 .py, ~140 routers) | 🟢 Работает | Все 8 ключевых endpoints отвечают 200; orchestrator + feedback loop живы; есть 7 модулей с in-memory state без персистентности |
| **MongoDB** | 🟢 Работает | `db: connected`, индексы есть |
| **Redis** | 🟠 Деградирован | Отсутствует в pod → orchestrator и rate-limit в NO-OP fallback |
| **Expo Mobile** (155 экранов, SDK 54) | 🟡 Частично | Landing + login + customer dashboard + inspector cabinet **работают**; OCR не работает из-за отсутствия `EMERGENT_LLM_KEY` |
| **Web-app** (Vite, 104 страниц) | 🔴 **НЕ ЗАПУЩЕНА** | Supervisor запускает только Expo, multi-launch.sh не активен; 50% страниц никогда не тестировались в этом окружении |
| **Admin** (Vite, 93 страницы) | 🔴 **НЕ ЗАПУЩЕНА** | То же — порт 3003 пустой |
| **Inspector cabinet** (web + mobile) | 🟡 Backend OK, frontend частично | Все 8 API endpoints отвечают 200; web-версия кабинета (12 страниц) физически не доступна; mobile-версия работает только в Expo Go |
| **Auth + 2FA** | 🟢 Работает | JWT, refresh, TOTP enrollment, password reset (`auth_password_reset.py`) — все рабочие |
| **Stripe Connect** | 🟡 Sandbox | Sandbox-key, реальная активация не сделана (это окей по словам owner'а) |
| **Email delivery** | 🟠 Mock fallback | `resend → sendgrid → mock` chain; в pod нет ключей → всё в MOCK |
| **Push notifications** | 🟠 Stub | Postmark webhook есть, но `EMERGENT_PUSH_KEY` не подключен |
| **Multi-launch supervisor config** | 🔴 Broken | `package.json:start = bash multi-launch.sh`, но supervisor дёргает `yarn expo start --tunnel`. **Архитектурное несоответствие.** |

**Главный вывод:** ядро (backend + mobile) живо и стабильно. Но **web-app и admin физически не запускаются в текущей конфигурации**, что делает 197 страниц (104+93) недоступными для пользователей и QA. Это блокер для Berlin Pilot — у клиента нет веб-входа в кабинет.

---

## Содержание

1. [Backend архитектура](#1-backend-архитектура)
2. [Кабинет инспектора](#2-кабинет-инспектора---детальный-разбор)
3. [Кабинет клиента](#3-кабинет-клиента)
4. [Кабинет провайдера](#4-кабинет-провайдера)
5. [Admin панель](#5-admin-панель)
6. [Public web-app](#6-public-web-app)
7. [Expo Mobile](#7-expo-mobile)
8. [In-memory state и проблемы персистентности](#8-in-memory-state-и-проблемы-персистентности)
9. [Mocked endpoints и stubs](#9-mocked-endpoints-и-stubs)
10. [TODO / FIXME / HACK в коде](#10-todo--fixme--hack-в-коде)
11. [Архитектурные несоответствия](#11-архитектурные-несоответствия)
12. [Тесты — что покрыто, что нет](#12-тесты--что-покрыто-что-нет)
13. [Roadmap — что осталось](#13-roadmap--что-осталось)
14. [Приоритизированный список фиксов](#14-приоритизированный-список-фиксов)

---

## 1. Backend архитектура

### 1.1. Общая структура

```
backend/
├── server.py              1500+ строк, главный entry, lifecycle hooks, middleware
├── requirements.txt       138 пакетов
├── app/                   332 .py файла, 30+ доменов
│   ├── core/              config, db, security, redis, geo, lifespan, metrics
│   ├── system/            auth, auth_v2, health, telemetry, support_tickets, password_reset
│   ├── two_factor/        TOTP 2FA
│   ├── marketplace/       quick_request, providers, matching, zones, auction
│   ├── matching_v2/       density-aware dispatch (Sprint 1)
│   ├── auto_requests/     car_requests + inspection_jobs (1:N)
│   ├── auto_import/       EU→Post-Soviet concierge
│   ├── car_selection/     advisory car-pick
│   ├── offer_packages/    immutable commercial deliverables
│   ├── inspection/        report v2 (pre-buy AI analysis от объявления)
│   ├── inspections/       v2 physical inspection (60 точек)
│   ├── inspector/         cabinet, timeline, contact, journey_analytics, offline_replay
│   ├── service_marketplace/  unified 9-category exchange
│   ├── service_chat/      polling-based chat + moderation
│   ├── escrow/            service_payments + revenue dashboard
│   ├── payments/          Stripe checkout simple + snapshot + PayPal
│   ├── disputes/          open/resolve + admin queue
│   ├── provider_trust/    reviews + reputation
│   ├── integrations/      Stripe Connect Express
│   ├── pricing/           v1 (tiers) + v2 (density-aware)
│   ├── orchestrator/      demand→action chains, ML predictor
│   ├── ml/                DemandPredictor (sklearn + EWMA fallback)
│   ├── governance/        37 endpoints (demand-push, flow, monetization)
│   ├── admin/             dashboard, alerts, control_tower, partner_verifications
│   ├── provider/, customer/, chat/, notifications/, vehicles/
│   ├── packages/, referrals/, retention/, push/, market_playbooks/
│   ├── geo/, parsers/, observatory/, runtime_ledger/
│   └── customer_continuity/, customer_cognition/
└── seed_*.py              10+ seed-скриптов
```

### 1.2. Что работает (verified 200 OK)

| Endpoint | Авторизация | Что возвращает |
|---|---|---|
| `GET /api/health` | public | `{status:"ok", db:"connected", nestjs:"disabled"}` |
| `GET /api/system/health` | public | + orchestrator/feedback liveness |
| `POST /api/auth/login` | public | JWT + accounts + mustEnroll2FA |
| `GET /api/inspections/template` | public | Шаблон 60 пунктов |
| `GET /api/inspector/dashboard` | inspector JWT | summary + warnings + recentEvents |
| `GET /api/inspector/inspections` | inspector JWT | 2 jobs (Audi A4 accepted, VW Golf inspecting) |
| `GET /api/inspector/availability` | inspector JWT | weekly schedule + city coverage |
| `GET /api/inspector/payouts` | inspector JWT | pending + paid history |
| `GET /api/inspector/performance` | inspector JWT | 5-метричный funnel |
| `GET /api/inspector/verification` | inspector JWT | 4 missing docs (businessReg, insurance, taxId, toolsProof) |
| `GET /api/inspector/security` | inspector JWT | 2FA state + recent logins |
| `GET /api/inspector/settings` | inspector JWT | preferences |
| `POST /api/inspections/{id}/start` | inspector JWT | создаёт draft с 60 пунктами |
| `POST /api/inspections/{id}/submit?override=true` | inspector JWT | scoring + recommendation |
| `GET /api/inspections/{id}/report.pdf?lang=ru` | inspector JWT | 6-page PDF, 11 KB |

### 1.3. Что НЕ работает

- ❌ **Redis отсутствует** — `WARNING:server:Redis unavailable (Error 111 connecting to 127.0.0.1:6379)` → orchestrator state, rate-limit, idempotency cache в NO-OP режиме. **Не блокер, но без него orchestrator может терять предсказания при рестарте.**
- ❌ **OCR (Gemini) отключен** — `EMERGENT_LLM_KEY` не установлен в `.env`. → `run_ocr()` сразу возвращает `None`. Инспектор вынужден вводить VIN и одометр руками.
- ❌ **Email delivery в mock** — нет ключей Resend/SendGrid. Все письма (welcome, dispute opened, payout ready, 2FA backup) только в логах: `📧 [MOCK EMAIL] to=... subject=...`.
- ❌ **NestJS legacy disabled** — `NESTJS_ENABLED=0` (правильное решение, fallback на FastAPI native корректный).

---

## 2. Кабинет инспектора - детальный разбор

### 2.1. Backend (`backend/app/inspector/cabinet.py`, 1100+ строк)

**Все 8 endpoints отвечают 200 для seeded inspector** (`inspector@autoservice.com` / `Inspector123!` после `seed_inspector.py` + `seed_inspector_jobs.py`):

| Endpoint | Status | Что возвращает | Замечания |
|---|:---:|---|---|
| `GET /api/inspector/dashboard` | ✅ | summary (1 activeJob, 1 completedMonth, 0 earnings), 1 warning (verification incomplete), 13 recentEvents | Работает |
| `GET /api/inspector/inspections` | ✅ | 2 jobs (Audi A4 + VW Golf) | Работает |
| `PATCH /api/inspector/profile` | ✅ | обновление профиля | Работает |
| `GET/PATCH /api/inspector/availability` | ✅ | weekly schedule, city coverage | Работает |
| `GET /api/inspector/payouts` | ✅ | pending: 0, paid: 0, history: [] | **Пусто потому что нет реальных escrow transfers** |
| `GET /api/inspector/performance` | ✅ | 5-метричный funnel + RU patterns | Работает |
| `GET /api/inspector/verification` | ✅ | 4 missing docs | Работает |
| `POST /api/inspector/verification/upload` | ✅ | base64 doc upload | Работает |
| `GET /api/inspector/verification/{id}/file` | ✅ | docId → base64 | Работает |
| `GET /api/inspector/security` | ✅ | 2FA state, recent sessions | Работает |
| `POST /api/inspector/change-password` | ✅ | password rotation | Работает |
| `GET/PATCH /api/inspector/settings` | ✅ | preferences | Работает |

### 2.2. Web-версия кабинета (`web-app/src/pages/inspector/`)

**13 страниц написано:**
- `InspectorHomePage.tsx`
- `InspectorJobsPage.tsx`
- `InspectorInspectionsPage.tsx`
- `InspectorWorkspace.tsx` (главный work-screen с чек-листом)
- `JobDetailView.tsx`
- `ReportWorkspace.tsx`
- `InspectorAvailabilityPage.tsx`
- `InspectorPayoutsPage.tsx`
- `InspectorPerformancePage.tsx`
- `InspectorProfilePage.tsx`
- `InspectorSecurityPage.tsx`
- `InspectorSettingsPage.tsx`
- `InspectorVerificationPage.tsx`
- + layout `InspectorCabinetShell.tsx` + components `InspectorUserMenu.tsx`

🔴 **Все эти 13 страниц СЕЙЧАС НЕ ДОСТУПНЫ.** Причина — supervisor не запускает Vite-сервер web-app на порту 3002. Подробнее см. раздел [11.1](#111-supervisor-vs-multi-launchsh).

### 2.3. Mobile-версия (`frontend/app/inspector/`)

**Работающие экраны (verified в Expo web preview):**
- `/inspector/jobs` — список заявок (Mine / Available)
- `/inspector/inspection/[jobId]` — главный экран инспекции (60 пунктов, прогресс, evidence-gaps)
- `/inspector/capture/[context]` — гайдед-камера (нужно физическое устройство для полноценного теста)
- `/inspector/analytics` — funnel + patterns
- `/inspector/verification`, `/inspector/reputation`, `/inspector/notifications`, `/inspector/topology`, `/inspector/public-profile`, `/inspector/exposures`, `/inspector/assignments-live`

**Бэйджи и счётчики (3 hard required, 24 evidence pending) — работают** на главном экране инспекции.

### 2.4. Деградации / разрывы

1. ⚠️ **OCR не работает** — `EMERGENT_LLM_KEY` отсутствует. Гайдед-камера принимает фото, но VIN/одометр не распознаются автоматически.
2. ⚠️ **Permission flow без `Linking.openSettings()`** — если пользователь дважды денайнул камеру, кнопка «Разрешить» нерабочая, нет fallback.
3. ⚠️ **Test-drive — только субъективная оценка** — 8 пунктов без requiredMedia, без GPS-трека. Инспектор может проставить «OK» не выходя из дома.
4. ⚠️ **Quality heuristics — proxy метрики** — brightness через «средний байт хвоста JPEG», нет blur detection (variance of Laplacian).
5. ⚠️ **`_SECTION_PHRASES` только на RU** — EN/DE customer-view получают русские строки в headline.
6. ⚠️ **Web-кабинет недоступен** — критично для inspector'а, который хочет работать с десктопа.

### 2.5. Журнал событий — что записывается

`inspector_journey_events`, `inspection_timeline`, `inspector_exposure_events`:
- `inspection.started`, `inspection.submitted`
- `item.flagged_warning`, `item.flagged_critical`
- `media.uploaded.<context>` (vin, odometer, damage, interior, engine, tire, document, obd, general, exterior)
- `evidence.gaps_overridden` (для аудита override)
- `inspector.exposure.received`, `.opened`, `.bid_started`, `.bid_submitted`, `.assigned`

Эти события доступны через `/api/inspector/analytics/me` и `/api/admin/inspector/journey/{jobId}`.

---

## 3. Кабинет клиента

### 3.1. Backend (`backend/app/customer/`, `auto_requests/`, etc.)

| Endpoint | Status | Замечания |
|---|:---:|---|
| `GET /api/customer/reports` | ✅ | возвращает массив, пусто для нового customer |
| `GET /api/customer/credits` | ✅ | работает |
| `GET /api/customer/requests/my` | ✅ | работает |
| `POST /api/quick-requests` | ✅ | создаёт заявку + генерирует 3 fake quotes (см. [9.1](#91-fake-quotes-в-marketplace)) |
| `GET /api/cities` | ✅ | список с пометкой workshops count |
| `GET /api/auth/me` | ✅ | работает |
| `GET /api/inspections/{id}/customer-view` | ✅ | работает (но 403 если customer не owner) |
| `GET /api/inspections/{id}/report.pdf` | ✅ | PDF 11 KB |

### 3.2. Web-версия (`web-app/src/pages/customer/`, 22 страницы)

```
HomePage, MyRequestsPage, CustomerBookings, CustomerFavorites, CustomerGarage,
CustomerProfile, CustomerQuotesPage, CustomerVehicleDetail, DisputeDetailPage,
DisputesListPage, InspectionContinuityPage, InspectionReportPage,
InspectionTimelinePage, PackagesPage, PayPalMockPage, PaymentSuccessPage,
ReportCognitionPage, RequestEstablishmentPage, RequestIntakePage,
TwoFactorSetupPage, AutoImportRequestPage, AutoImportStatusPage
```

🔴 **Все 22 страницы НЕ ДОСТУПНЫ** в текущей конфигурации.

### 3.3. Mobile-версия (`frontend/app/(tabs)/*` + `frontend/app/customer/*`)

✅ **Работает.** Все 6 вкладок (Home / Requests / Quotes / Reports / Garage / Profile + Services + Create) рендерятся, навигация работает, API-вызовы успешны (verified в скриншотах user-guide).

---

## 4. Кабинет провайдера

### 4.1. Backend (`backend/app/provider/`)

**Endpoint counts:** `provider/router.py`, `provider/governance_mirror.py`, `provider/onboarding.py`, `provider/incentives.py`.

### 4.2. Web-версия (`web-app/src/pages/provider/`, 10 страниц)

```
ProviderDashboard, ProviderWorkbench, ProviderCurrentJob, ProviderInbox,
ProviderDemand, ProviderEarnings, ProviderEarningsClarity, ProviderProfile,
ProviderOnboarding, BillingPage
```

🔴 **Не доступны** в текущей конфигурации.

### 4.3. Mobile-версия (`frontend/app/provider/`, 17 экранов)

```
workbench, dashboard, current-job, inbox, urgent-match, clusters,
performance, stats, earnings, earnings-clarity, availability,
chat/[id], chats, car-selection/[id], car-selection/index,
workspace/[requestId], explain, stripe-connect
```

✅ Mobile-версия provider'а доступна и рендерится в Expo.

### 4.4. Деградации

- ⚠️ **Provider earnings возвращает mock-fallback** при отсутствии данных:
  ```python
  # backend/app/provider/router.py:117
  # Fallback: return mock earnings data
  ```
- ⚠️ **Provider boost — mock-grade purchase**:
  ```python
  # backend/app/provider/incentives.py:350
  # Mock-grade purchase: активирует entitlement на 7 дней.
  ```
  В production нужна реальная интеграция со Stripe Connect / PayPal.

---

## 5. Admin панель

### 5.1. 93 страницы (`admin/src/pages/`)

**Группы:**
- **Core (5):** Dashboard, Login, Users, Customers, Settings
- **Operations (12):** AdminInboxPage, AdminAssignmentsPage, AdminOpsMapPage, AdminReputationPage, ExecutionMonitorPage, ExecutionReplayPage, LiveMonitorPage, OperatorPerformancePage, SystemHealthPage, SystemErrorsPage, EmailDeliveryHealth, WorkersPage
- **Automation (12):** ActionChainsPage, AutoActionsPage, AutomationControlPage, AutomationDashboardPage, AutoRulePerformancePage, DemandActionsPage, DemandControlPage, DistributionControlPage, FeedbackLoopPage, ForecastDashboardPage, PlaybooksPage, RuleVisualizerPage
- **Marketplace supervision (5):** AutoBidAuditPage, BidAuditPage, BoostAuditPage, WithdrawalAuditPage, ZoneOperationsPage
- **Provider operations (2):** OperationsCenterPage, TopologyPage
- **Finance (10):** PaymentsPage, PaymentsAndCreditsPage, RevenueDashboardPage, RevenueExperimentsPage, MonetizationPage, EconomyControlPage, ROITrackingPage, StripePaymentsPage, StripeSettingsPage, BillingPage
- **Customer flows (8):** AutoRequestsPage, BookingsPage, CarSelectionPage, CustomerNotifyLifecyclePage, CustomerNotifyPreviewPage, DisputesPage, InspectionForensicsPage, QuotesPage
- **Marketplace (5):** ServicesPage, ServiceMarketplaceExchange, ServiceMarketplaceMap, RequestFlowPage, MarketControlPage
- **Provider (5):** ProvidersPage, ProviderDetailPage, ProviderBehaviorPage, ProviderLifecyclePage, ProviderInboxPage
- **Support + Misc (8):** SupportChatPage, NotificationsPage, NotificationsPageLegacy, ReviewsPage, ReputationPage, IntegrationsPage, FeatureFlagsPage, IdempotencyPage
- **Advanced (15):** AuditLogPage, DryRunPage, FailsafePage, GeoOpsPage, GovernanceScorePage, IncidentControlPage, MapPage, ReportsPage, ShadowModePage, SimulationPage, SupplyQualityPage, SuggestionsPage, UnifiedStatePage, VerificationQueuePage, ZoneControlPage, OrganizationsPage

### 5.2. Статус

🔴 **Все 93 страницы НЕ ДОСТУПНЫ.** Vite-сервер admin (порт 3003) не запущен. См. раздел [11.1](#111-supervisor-vs-multi-launchsh).

✅ **Backend admin endpoints работают** — см. `backend/app/admin/dashboard.py`, `partner_verifications.py`, `ops_alerts.py`, `verification_queue.py`, `control_tower.py`.

### 5.3. Сводка `NotificationsPageLegacy.tsx`

⚠️ Дубликат `NotificationsPage.tsx`. Один из двух нужно удалить (legacy migration не доделан).

---

## 6. Public web-app

### 6.1. 18 публичных страниц (`web-app/src/pages/public/`)

```
MarketplaceHome, ServiceMarketplacePage, NewServiceRequestPage, AutoImportLandingPage,
InspectPage, ComparisonPage, FeedPage, LiveForecastMapPage, MobileAppPage,
OperatorProfilePage, PricingPreviewPage, ProviderPage, RegionSelectPage,
ReportsShowcasePage, SearchPage, SelectionRequestPage, SpecialistsPage,
VehicleMemoryPage, BookingDetailPage, CaseDetailPage
```

🔴 **Не доступны** — Vite не запущен.

### 6.2. Это критично

Public web-app — это **витрина продукта** для незарегистрированных посетителей. Без неё:
- Нет SEO-страниц
- Нет marketing landing
- Нельзя показать кейсы / отчёты
- Нет публичной карты providers

**Это блокер для go-to-market.**

---

## 7. Expo Mobile

### 7.1. 155 экранов

Маршруты сгруппированы:

| Группа | Файлов | Статус |
|---|:-:|:-:|
| `(tabs)/` (bottom nav) | 9 | ✅ |
| `auto-request/` (главный flow) | 4 + 9 internal | ✅ |
| `auto-import/` | 2 | ✅ |
| `booking/` | 10 | ✅ |
| `car-selection/` | 3 | ✅ |
| `chat/` | 2 | ✅ |
| `customer/inspection/[jobId]/*` | 3 | ✅ |
| `customer/request/*` | 2 | ✅ |
| `dashboard/reports/` | 2 | ✅ |
| `dashboard/requests/*/candidates.tsx` | 1 | ✅ |
| `disputes/` | 3 | ✅ |
| `inspector/` | 14 | ✅ (verified) |
| `provider/` | 17 | ✅ |
| `admin/` (внутри expo!) | 3 | 🟡 admin in mobile? |
| `service-marketplace/` | 6 | ✅ |
| `vehicles/` | 3 | ✅ |
| `packages/` | 2 | ✅ |
| `payment/`, `payments/` | 3 | ✅ |
| `quote/` | 2 | ✅ |
| `review/` | 3 | ✅ |
| `auth flow` (login/register/2fa/forgot-password/verify-email) | 5 | ✅ |
| `marketplace`, `delivery`, `repair`, `subscription`, `support`, `terms`, `privacy`, `referral`, `notifications`, `messages`, `settings`, `favorites`, `partner-register`, `provider-boost*`, `provider-intelligence`, `pricing-preview`, `about`, `additional`, `direct`, `help`, `role-select`, `security-2fa`, `selection/request`, `zones`, `zones/[id]`, `organization/[id]`, `operator/observatory`, `operator/history/[id]`, `trust/provider/[id]`, `watchlist`, `wallet`, `map`, `inspection-preview`, `inspection-report/[jobId]`, `invite/[code]`, `create-quote`, `booking-confirmation`, `payment-cancelled`, `payment-success` | ~40 | большинство ✅ |

### 7.2. Деградации

1. ⚠️ **`frontend/app/(tabs)/garage.tsx:26`** — TODO Sprint Guest-2: миграция гостевых машин на сервер при логине **не реализована**. Сейчас если guest добавил машину в гараж, потом залогинился — машины теряются.
2. ⚠️ **`frontend/app/create-quote.tsx`** — содержит TODO; нужно ревью.
3. ⚠️ **`frontend/src/hooks/use-icon-fonts.ts`** — содержит TODO; возможно эта логика временная.
4. ⚠️ **`frontend/app/admin/*`** (3 экрана: car-selection, coverage, partner-verifications) — admin внутри mobile app? Нестандартная архитектура — лучше держать админку отдельно (в admin/Vite).

---

## 8. In-memory state и проблемы персистентности

Файлы с in-memory state (теряются при рестарте):

| Файл | Что хранит | Риск |
|---|---|---|
| `backend/app/system/realtime.py` | WebSocket connections registry | 🟡 ок, восстановится при reconnect |
| `backend/app/inspector/timeline.py` | Кэш недавних событий | 🟡 ок, fallback на DB |
| `backend/app/parsers/router.py` | Кэш распарсенных mobile.de карточек | 🟡 ок, перепарсится |
| `backend/app/admin/domain_views.py` | Computed domain views (читалка для admin UI) | 🟡 ок |
| `backend/app/orchestrator/pre_engagement.py` | Pressure predictions per zone | 🔴 **Без Redis теряется при рестарте → orchestrator каждый раз начинает с 0** |
| `backend/app/orchestrator/cooldown.py` | Cooldown'ы для повторных push'ей | 🔴 **Без Redis может дублировать push при рестарте** |
| `backend/app/core/worker_supervisor.py` | Healthchecks workers | 🟡 ок |
| `backend/app/core/redis_state.py` | Wrapper for Redis state ops with NO-OP fallback | 🔴 **С NO-OP fallback'ом state не персистируется** |
| `backend/app/core/realtime.py` | Real-time channel registry | 🟡 ок |
| `backend/app/observatory/snapshots.py` | Снапшоты системы (history) | 🔴 **При рестарте теряется история last N snapshots** |

**Рекомендация:** подключить Redis в pod (даже минимальный Redis Cloud free tier `redis://default:xxx@redis.host:port/0`).

---

## 9. Mocked endpoints и stubs

### 9.1. Fake quotes в marketplace

```python
# backend/app/marketplace/requests.py
"""
Quote — ответ СТО с ценой (fake instant: 3 штуки генерятся сразу при POST)
...
3. Generate 3 fake quotes with realistic pricing + provider snapshot
"""
```

⚠️ При создании quick-request система сразу подсовывает клиенту 3 fake quote'а от реальных провайдеров. **Это для UX**, чтобы не было пустого экрана пока реальные офферы не пришли. Но это **обманывает клиента**: первые 30 секунд он думает, что мастерские уже откликнулись, хотя на самом деле — нет.

**Решение:** заменить fake quotes на «warming up» state (например, скелетон-карточки с пометкой «Ищем мастерские... ETA 30 сек»).

### 9.2. Provider earnings — mock fallback

```python
# backend/app/provider/router.py:117
# Fallback: return mock earnings data
```

При отсутствии транзакций возвращает захардкоженные числа. В production это может ввести в заблуждение.

### 9.3. Provider boost — mock purchase

```python
# backend/app/provider/incentives.py:350
"""Mock-grade purchase: активирует entitlement на 7 дней."""
```

Boost-пакеты сейчас можно «купить» без реальной оплаты. Нужна интеграция с Stripe Connect.

### 9.4. Email delivery — chain с mock

```python
# backend/app/system/email_delivery.py
_FALLBACK_ORDER = ["resend", "sendgrid", "mock"]
```

Цепочка `resend → sendgrid → mock`. Если ключи не настроены, всё уходит в `mock` — пишется только в лог.
**В production нужно как минимум один реальный провайдер** (рекомендую Resend).

### 9.5. Reports schemas — placeholder photos

```python
# backend/app/reports/schemas.py:35
photos: List[str] = Field(default_factory=list)  # URLs / placeholders in v1
```

Поле `photos` в схеме reports v1 — список placeholder'ов. Не блокер, поскольку v2 inspection отчёты используют другую структуру.

### 9.6. Auth password reset — fake resetId для security

```python
# backend/app/system/auth_password_reset.py:96
# Don't reveal anything — return a fake resetId.
```

✅ Это **правильно**. При попытке reset для несуществующего email возвращается fake resetId, чтобы не дать атакующему понять, какие email-адреса зарегистрированы. Хорошая security-практика.

### 9.7. Revenue dev_seed_fake

```python
# backend/app/revenue/__init__.py:817
@router.post("/api/admin/revenue/_dev_seed_fake")
async def dev_seed_fake_payments(count: int = 3):
    """🧪 Dev seed: создаёт N fake paid transactions (для проверки DoD)."""
```

⚠️ **Внутренний dev endpoint открыт в production!** Любой с admin JWT может насоздавать fake транзакций. **Нужно либо защитить ENV-flag'ом**, либо удалить перед prod.

---

## 10. TODO / FIXME / HACK в коде

**Найдено 7 явных TODO в backend + frontend:**

| Файл | Строка | TODO |
|---|---|---|
| `backend/app/system/auth.py:246` | TODO: remove_after_shared_identity_0B | Технический долг после Shared Identity refactor |
| `backend/app/system/support_tickets.py:6` | TODO email CC `support@autoservice.com` | Не реализовано — клиент не получает CC при создании тикета |
| `backend/app/admin/compat_aliases.py:38, 361` | admin TODO suggestions feed | Compat alias `/admin/suggestions` |
| `backend/app/auto_requests/router_media.py:162` | TODO v2: cookies auth | Media endpoint всё ещё на bearer token |
| `backend/app/auto_requests/checklist.py:140` | TODO: remove_after_shared_inspection_0B | Технический долг |
| `frontend/app/(tabs)/garage.tsx:26` | TODO Sprint Guest-2: миграция гостевых машин | См. [7.2.1](#72-деградации) |

---

## 11. Архитектурные несоответствия

### 11.1. Supervisor vs multi-launch.sh

🔴 **Главное архитектурное несоответствие.**

**Что в `package.json`:**
```json
"scripts": { "start": "bash multi-launch.sh" }
```

`multi-launch.sh` запускает 4 процесса:
1. `vite --port 3002` — web-app
2. `vite --port 3003` — admin
3. `npx serve web-build --listen 3001` — Expo web (статика, mounted at `/m`)
4. `node multi-proxy.js` — reverse proxy на :3000

**Что делает supervisor:**
```
[program:expo]
command=yarn expo start --tunnel --port 3000
```

То есть supervisor **игнорирует** `start` script и запускает Expo напрямую. Как следствие:
- ❌ web-app (Vite) не стартует
- ❌ admin (Vite) не стартует
- ❌ multi-proxy не стартует
- ✅ Только Expo dev server работает на :3000

**Это означает, что 197 страниц (104 web + 93 admin) физически недоступны в текущей конфигурации.**

**Возможные решения:**

**(A) Изменить supervisor config** (но он `READONLY` per platform rules):
```
[program:frontend]
command=bash /app/frontend/multi-launch.sh
```

**(B) Запустить multi-launch вручную как фоновый процесс:**
```bash
cd /app/frontend && nohup bash multi-launch.sh > /tmp/multi.log 2>&1 &
```

**(C) Явно решить, что web-app и admin не входят в этот pod**, и деплоить их в отдельных окружениях (Vercel / отдельный Emergent app).

### 11.2. Admin внутри Expo

`frontend/app/admin/` (3 экрана) — администрирование сделано **прямо внутри mobile app**. Это не паттерн — admin UI обычно отдельный (`/app/admin/` Vite).

**Решение:** перенести admin-экраны из mobile в Vite admin или явно оставить как mobile-admin-mini для on-the-go операций.

### 11.3. Backend монолит ~250к строк

`server.py` (1500+ строк) + `backend/app/` (332 .py) — большой монолит. Активная политика "C-extractions" (Sprint 21 C5-C16) выносит код из server.py в домен-модули, но процесс не закончен.

**Решение:** продолжать C-extractions; цель — server.py < 500 строк (только include_router + middleware + lifespan).

### 11.4. `inspection/` (pre-buy AI) vs `inspections/` (физическая v2)

Два очень похожих пути путают:
- `backend/app/inspection/` — pre-buy анализ объявления (baselines, report, scoring по году/цене)
- `backend/app/inspections/` — физическая инспекция v2 (60 пунктов с фото)

**Решение:** переименовать в `prebuy_analysis/` и `physical_inspection/` для ясности. Это рефакторинг, не блокер.

### 11.5. NotificationsPageLegacy + NotificationsPage

В admin два почти одинаковых экрана уведомлений. Legacy migration не доделана. Удалить один.

### 11.6. Server.py всё ещё содержит legacy auth fallback

```python
# server.py около строки 256
# Legacy auth path для compatibility
payload = jwt.decode(auth[7:], JWT_SECRET, algorithms=["HS256"])
```

Дублирует логику из `system/auth_v2.py`. Не блокер, но создаёт дрейф.

---

## 12. Тесты — что покрыто, что нет

### 12.1. Существующие тесты

```
backend/test_trust_e2e.py            ✅ trust + reviews + blind-reveal
backend/test_disputes_e2e.py         ✅ open/resolve + admin queue
backend/test_stripe_connect_e2e.py   ✅ Stripe Connect Express (sandbox)
backend/test_sprint8_ops_e2e.py      ✅ ops_alerts + push + Firebase
backend/test_pdf_photo_grid.py       ✅ PDF generation (6 assertions)

tests/chaos_e2e.py                   ⚠️ chaos testing (legacy)
tests/chaos_mega.py                  ⚠️ chaos mega audit
tests/chaos_seed.py                  ⚠️ seed for chaos
tests/chaos_targeted.py              ⚠️ targeted chaos
tests/e2e_full_cycle.sh              ⚠️ shell-based full cycle
```

### 12.2. Что НЕ покрыто тестами

- ❌ **Inspector cabinet** — нет e2e для всех 8 endpoints + frontend flow
- ❌ **OCR pipeline** — нет smoke с реальным фото VIN (хотя бы синтетическим)
- ❌ **Customer auto-request → quote → accept → escrow flow** end-to-end
- ❌ **Provider boost / autobid** — нет тестов
- ❌ **Auto-import concierge flow** — нет тестов
- ❌ **Service marketplace exchange** — нет тестов
- ❌ **2FA TOTP enrollment + verify** — нет тестов
- ❌ **Web-app + admin UI tests** — нет вообще (Vite не тестируется)

### 12.3. CI/CD

⚠️ В репозитории нет `.github/workflows/` — **никакого CI не настроено**. Каждый push идёт в main без проверок.

---

## 13. Roadmap — что осталось

Из `memory/PRD.md`, `memory/BERLIN_PILOT_PLAYBOOK.md`, и 25+ `AUDIT_*.md`:

| Wave | Статус | Что осталось |
|---|:---:|---|
| Sprint 5 Trust | ✅ Done | — |
| Sprint 6 Disputes | ✅ Done | — |
| Sprint 7 Stripe Connect | 🟡 Sandbox | live activation |
| Sprint 8 Firebase + Ops | ✅ Done | — |
| Sprint 9 Stabilization | ✅ Done | — |
| Wave 1 Admin/Web Build | ✅ Done | — |
| Wave 2 Marketplace Supervision | ✅ Done | — |
| Wave 3 Provider Ops Center | ✅ Done | — |
| Wave Δ Web↔Mobile bridge | ✅ Done | — |
| Wave Ε Customer flows P0 | 🟡 5/6 | Один экран остался |
| Wave Ζ Admin Oversight P0 | ⬜ | Не начато |
| Wave Η Trust + Retention | ⬜ | Не начато |
| Wave Θ i18n/UX polish | ⬜ | 4 RU-only страницы в web-app |
| Wave Ι Production Hardening | ⬜ | live Stripe + backup cron + monitoring |
| Berlin Pilot Readiness | 🟡 90% | substrate frozen, нужен реальный customer |

---

## 14. Приоритизированный список фиксов

### 🔴 P0 — БЛОКЕРЫ (нужно до go-live)

1. **Запустить web-app + admin Vite-сервера** — либо через multi-launch (выбрать вариант A/B/C из [11.1](#111-supervisor-vs-multi-launchsh)). **Без этого нет веб-кабинетов.**
2. **Подключить Redis** — orchestrator + cooldowns + rate-limit без него degradenы (см. [8](#8-in-memory-state-и-проблемы-персистентности)).
3. **Подключить `EMERGENT_LLM_KEY`** — OCR VIN/одометра не работает.
4. **Удалить `/api/admin/revenue/_dev_seed_fake`** или защитить ENV-flag'ом (`if os.environ.get('ALLOW_DEV_SEED')`).
5. **Заменить fake_quotes на warming-up state** — обманывает клиента.

### 🟡 P1 — ВАЖНОЕ (до Berlin Pilot)

6. **Permission flow `Linking.openSettings()`** в `inspector/capture/[context].tsx` — fallback для canAskAgain=false.
7. **Email delivery** — настроить Resend (минимально нужен один реальный провайдер).
8. **CI/CD** — добавить `.github/workflows/ci.yml` с lint + test на каждый push.
9. **Тесты для inspector cabinet** — e2e для 8 endpoints.
10. **Удалить `NotificationsPageLegacy.tsx`** в admin.
11. **Реализовать TODO Sprint Guest-2** — миграция гостевых машин при логине.
12. **Provider earnings fallback** — заменить на «no data yet» вместо mock-чисел.

### 🟢 P2 — ХОРОШО БЫ (после Pilot)

13. **Test-drive GPS-track** — `expo-location` watchPosition + длительность.
14. **Blur detection** — variance of Laplacian для quality heuristic.
15. **Tailored templates** — EV / мото / commercial.
16. **i18n EN/DE для `_SECTION_PHRASES`** — сейчас headlines на RU только.
17. **Provider boost real Stripe** — не mock-grade.
18. **Видео walkaround** — 30-60 сек видео на инспекцию.
19. **Antifrod time-window + geo-fence** — все фото в пределах 90-минутного окна и radius'а booking.
20. **Переименовать `inspection/` → `prebuy_analysis/`, `inspections/` → `physical_inspection/`** — для ясности.
21. **Server.py C-extractions** — продолжить выносить код в домен-модули.
22. **Admin Live Stripe** — реальная активация Stripe Connect Express.
23. **mongodump cron** — каждые 6 часов в S3.

---

## 15. Итоговая матрица «работает / не работает»

| Что | Backend API | Mobile (Expo) | Web (Vite) | Admin (Vite) |
|---|:---:|:---:|:---:|:---:|
| Auth (login / register / 2FA / password reset) | ✅ | ✅ | 🔴 | 🔴 |
| Auto-request creation | ✅ | ✅ | 🔴 | — |
| Quick-request marketplace | ✅ (с fake_quotes) | ✅ | 🔴 | 🔴 |
| Inspection v2 (60 пунктов) | ✅ | ✅ | 🔴 | 🔴 |
| OCR (VIN, одометр) | ❌ (no key) | ❌ | — | — |
| Camera + guided overlay | — | ✅ | — | — |
| PDF report generation | ✅ | ✅ | 🔴 | 🔴 |
| Customer view inspection | ✅ | ✅ | 🔴 | — |
| Disputes | ✅ | ✅ | 🔴 | 🔴 |
| Stripe Connect (sandbox) | ✅ | ✅ | 🔴 | 🔴 |
| Stripe Live | ❌ | ❌ | 🔴 | 🔴 |
| Push notifications | 🟠 | 🟠 | — | — |
| Email delivery | 🟠 mock | — | — | — |
| Inspector cabinet | ✅ | ✅ | 🔴 (13 страниц) | — |
| Customer cabinet | ✅ | ✅ | 🔴 (22 страницы) | — |
| Provider cabinet | ✅ | ✅ | 🔴 (10 страниц) | — |
| Admin panel | ✅ | 🟡 (3 экрана) | — | 🔴 (93 страницы) |
| Public marketing pages | ✅ | — | 🔴 (18 страниц) | — |
| Service marketplace exchange | ✅ | ✅ | 🔴 | 🔴 |
| Orchestrator + ML | ✅ (degraded без Redis) | — | — | — |
| Backup cron | ❌ | — | — | — |
| CI/CD | ❌ | — | — | — |

**Легенда:** ✅ работает · 🟡 частично · 🟠 deg/mock · 🔴 не доступно · ❌ не работает · — не применимо.

---

## 16. Что нужно для production-ready (краткий чек-лист)

```
☐ Redis в pod
☐ EMERGENT_LLM_KEY для OCR
☐ Resend / SendGrid для email
☐ Stripe Connect Express live activation + webhook
☐ Multi-launch (web-app + admin Vite) в supervisor
☐ Mongodump cron в S3
☐ JWT_SECRET, ADMIN_PASSWORD — поменять на cryptographically strong
☐ CI/CD (lint + test + build)
☐ Удалить или защитить dev_seed_fake endpoints
☐ Заменить fake_quotes на warming-up
☐ Linking.openSettings() в permission flow
☐ EN/DE для _SECTION_PHRASES
☐ E2E тесты для inspector cabinet
☐ Удалить NotificationsPageLegacy
☐ Архивировать AUDIT_*.md из root в /audit/archive/
☐ Sprint Guest-2 (миграция гостевого гаража)
```

---

_Аудит составлен на 2026-06-01 после свежего деплоя из GitHub. Все статусы verified через прямые вызовы API + анализ кода. Для воспроизведения — см. `docs/bootstrap/QUICK_START.md` и `scripts/bootstrap.sh`._
