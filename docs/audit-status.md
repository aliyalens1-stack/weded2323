# 🩺 Audit Status — текущая картина обрывов

**Дата:** 2026-02-19 · **Агент:** E1
**Метод:** Fresh deploy + HTTP probes + screenshot e2e + сравнение domain-to-domain между Expo / web / admin.

---

## Что работает

| Поверхность | Состояние |
|---|---|
| Backend FastAPI | ✅ 119 routers, 772 endpoints, 14 background loops, `/api/health` 200 |
| MongoDB | ✅ 85 коллекций, idempotent seed (4 учётки + 11 service_requests demo) |
| Mobile Expo (SDK 54) | ✅ Bundle 1304 modules, preview грузится, 163 route файла |
| Admin SPA | ✅ Login → Control Tower 0 errors, все sidebar surfaces живые |
| Web-app SPA | ✅ Public + customer + provider + inspector pages работают |
| Service Marketplace (биржа) | ✅ Expo + web parity (BidModal + NewRequest), 9 категорий, 4 города |
| Mobile App promo | ✅ /mobile-app в web с QR + feature grid + nav-link + home strip |
| i18n RU / EN / DE | ✅ 98 новых ключей × 3 локали |

---

## Web-app деградирует относительно Expo

### P0 — рвут customer journey

| # | Дыра | Где есть в Expo | Backend готов? |
|---|---|---|---|
| 1 | **«Мои заявки в бирже»** — после создания request клиент не может увидеть пришедшие bids | tabs/my-requests + детали | ✅ `/api/customer/requests/my`, `/api/service-requests/{id}/bids` |
| 2 | **Accept-bid flow** — выбрать ставку и оплатить через escrow | quote/accept + checkout | ✅ `/api/payments/checkout`, `/api/escrow/*` |
| 3 | **Disputes web UI** — открытие спора + timeline + аппеляция | disputes/* | ✅ `/api/disputes/*` |
| 4 | **Subscriptions** — service-marketplace подписка | subscription/ | ✅ `/api/service-marketplace/subscriptions` |

### P1 — теряем продажу / доверие

| # | Дыра | Backend готов? |
|---|---|---|
| 5 | **Auto-Import (concierge EU → Post-Soviet)** — 0 страниц на web | ✅ `app/auto_import/{customer,admin,service}` — 16 endpoints |
| 6 | **Trust pages** — рейтинг + blind reviews + badge для провайдера | ✅ `app/provider_trust/*` |
| 7 | **Vehicles Watchlist + Saved Searches** — управление подписками на машины | ✅ `app/vehicles/*` — 25 endpoints |
| 8 | **Inspector cognition** — drafts autosave + journey funnel | ✅ `/api/inspector/analytics/me`, drafts API |
| 9 | **Chat deep-link из биржи** — после bid → чат за 1 клик | ✅ `app/service_chat/*` |
| 10 | **2FA setup UI** — включение TOTP + QR | ✅ `app/two_factor/router.py` |

### P2 — мобильно-специфично

- Push devices registration (web использует socket-realtime — корректно).
- Камера для on-the-spot inspection capture (Expo-only feature).
- Offline replay / R2 audit / location tracking / native sensors.

---

## Admin деградирует относительно mobile + web

### P0 — операционные дыры (money flows oversight)

| # | Дыра | Что в backend |
|---|---|---|
| 11 | **Auto-Import oversight** — admin не видит concierge queue | ✅ `app/auto_import/admin` — 5 endpoints |
| 12 | **Vehicles + Watchlist + Saved Searches** | ✅ 25 endpoints в `app/vehicles/*` |
| 13 | **Stripe Connect status matrix** — providers × Stripe state (live/test/connected) | ✅ `app/integrations/router_connect` |
| 14 | **Service-marketplace bid-trail live** — детальный аудит per-request | ✅ `service_bids` коллекция |

### P1 — пробелы governance / customer success

| # | Дыра | Что в backend |
|---|---|---|
| 15 | **Referrals page (admin)** | ✅ `app/referrals.py` |
| 16 | **Push notifications dashboard** | ✅ `app/push.py` (broadcast + delivery rate) |
| 17 | **Reviews moderation actions** (force-hide / mark-fake / refund) | ✅ `app/provider_trust/admin` |
| 18 | **A/B experiments dedicated view** | ✅ `app/governance/experiments` |
| 19 | **Customer Cognition / Continuity observability** | ✅ `app/customer_cognition`, `app/customer_continuity` |
| 20 | **Inspector journey funnel aggregated** | ✅ /api/inspector/analytics/admin/aggregate |

### P2 — улучшения второй очереди

- Boost analytics deep-dive (CTR / conversion от boost'a).
- Repair / Delivery dedicated oversight (свернуты в общий Service Marketplace).
- Unified Chat moderation (service_chat между customer↔provider).
- Geo coverage editor (открытие новых городов через UI).

---

## Mobile app — собственные пробелы

| # | Дыра |
|---|---|
| 21 | Operator/Observatory surfaces (есть в admin/web, не вижу в Expo) |
| 22 | PDF inline preview перед confirm у инспектора (web `ReportWorkspace` имеет, Expo генерит через backend без preview) |

---

## Соответствие скриншотам пользователя (2026-02-19)

| Скриншот | Что показывает | Соответствие |
|---|---|---|
| Снимок 20:17:00 | Customer car-selection: VW Golf 8, budget €160, inspector matching (2/0/5/7) | ✅ Существует в Expo `customer/car-selection`, backend `/api/customer/requests/{id}/matching` работает. **Web не имеет** этой страницы — это пункт **#1** P0. |
| Снимок 20:17:16 | Customer dashboard: 0 KPI, inspection task Berlin «Ждём инспектора», Reports empty | ✅ Существует в Expo customer dashboard. **Web `CustomerHomePage`** показывает похожие данные, но без real-time matching state. |

---

## Куда движемся

Следующая волна — **Ε (Wave Epsilon)** — закрывает P0 web-app пункты 1-4 + 10 (2FA).

Параллельно можно стартовать **Wave Zeta** — admin P0 пункты 11-14.

См. [`ROADMAP.md`](./ROADMAP.md) для последовательности и [`roadmap/wave-*.md`](./roadmap/) для деталей.
