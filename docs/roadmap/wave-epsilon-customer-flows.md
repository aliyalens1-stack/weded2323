# 🌊 Wave Ε (Epsilon) — Customer Flows на Web

**Goal:** Закрыть P0-обрывы customer journey, чтобы клиент мог пройти полный цикл «создать заявку → принять bid → escrow → закрыть» **только на web**, без перехода в Expo.

**Зависимости:** Wave Δ (✅ Done) · BidModal и NewServiceRequestPage уже работают.
**Параллелится с:** Wave Ζ (admin oversight).
**Оценка:** 12-16 часов на одного агента.

---

## Tasks

| # | Task | Файлы | Endpoints | Status |
|---|---|---|---|---|
| Ε.1 | **My exchange requests** — список заявок customer + статусы + bids | `+ web-app/src/pages/customer/MyServiceRequestsPage.tsx`<br/>`~ web-app/src/App.tsx` (route `/account/exchange-requests`)<br/>`~ web-app/src/shells/CustomerShell.tsx` (sidebar) | `GET /api/service-requests/my`<br/>`GET /api/service-requests/{id}` | ⬜ |
| Ε.2 | **Bid acceptance + escrow checkout** — UI для accept bid → Stripe Checkout | `+ web-app/src/components/AcceptBidModal.tsx`<br/>`~ MyServiceRequestsPage.tsx` (accept buttons)<br/>`+ web-app/src/pages/customer/ServiceCheckoutSuccessPage.tsx` | `POST /api/service-requests/{id}/accept-bid`<br/>`POST /api/payments/checkout` (snapshot)<br/>Webhook return URL | ⬜ |
| Ε.3 | **Disputes Web UI** — список + детали + open dispute из service-job | `+ web-app/src/pages/customer/DisputesListPage.tsx`<br/>`+ web-app/src/pages/customer/DisputeDetailPage.tsx`<br/>`+ web-app/src/components/OpenDisputeButton.tsx`<br/>`~ App.tsx` (routes) | `GET /api/disputes`<br/>`GET /api/disputes/{id}`<br/>`POST /api/disputes`<br/>`POST /api/disputes/{id}/events` | ⬜ |
| Ε.4 | **Auto-Import (concierge)** — public landing + customer flow | `+ web-app/src/pages/public/AutoImportLandingPage.tsx`<br/>`+ web-app/src/pages/customer/AutoImportRequestPage.tsx`<br/>`+ web-app/src/pages/customer/AutoImportStatusPage.tsx`<br/>`~ PublicShell.tsx` (nav) | `GET /api/auto-import/categories`<br/>`POST /api/auto-import/requests`<br/>`GET /api/auto-import/requests/my` | ⬜ |
| Ε.5 | **2FA setup UI** — TOTP QR + verify + recovery codes | `+ web-app/src/pages/account/TwoFactorSetupPage.tsx`<br/>`+ web-app/src/components/QrTotpCard.tsx`<br/>`~ ProfilePage.tsx` (button "Enable 2FA") | `POST /api/2fa/setup`<br/>`POST /api/2fa/verify`<br/>`POST /api/2fa/disable` | ⬜ |
| Ε.6 | **i18n** — добавить ключи `myReq.*`, `acceptBid.*`, `dispute.*`, `autoImport.*`, `twoFactor.*` (≥120 ключей × 3 локали) | `~ web-app/src/i18n/locales/{ru,en,de}.json` | — | ⬜ |

---

## Definition of Done (DoD)

- [ ] Customer регистрируется → создаёт service request → видит входящие bids → выбирает один → проходит Stripe Checkout → возвращается с `paid=success` — **end-to-end на web**.
- [ ] Disputes: customer может открыть spor по выполненной работе, увидеть timeline (events), эскалировать.
- [ ] Auto-Import: public landing + customer создаёт concierge request, получает статус `pending/quoted/accepted/in_progress`.
- [ ] 2FA: customer/provider/admin может включить TOTP через web без захода в Expo.
- [ ] `testing_agent` прошёл по всем 5 flows без P0 fail.
- [ ] Все строки на JSX через `t('...')`, JSON-каталоги ru/en/de синхронизированы (нет orphan keys, нет fallback'ов в продакшене).
- [ ] `/app/memory/test_credentials.md` обновлён (если добавлены seeds).

## QA Checklist

```bash
# 1. Backend health
curl -s http://localhost:8001/api/health | grep '"status":"ok"'

# 2. customer login → my requests
TOKEN=$(curl -s -X POST http://localhost:8001/api/auth/login -H "Content-Type: application/json" \
  -d '{"email":"customer@test.com","password":"Customer123!"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['accessToken'])")
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/service-requests/my | head -c 300

# 3. open disputes endpoint
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/disputes | head -c 200

# 4. auto-import categories
curl -s http://localhost:8001/api/auto-import/categories | head -c 200

# 5. 2FA setup
curl -s -X POST -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/2fa/setup | head -c 300
```

Каждый должен вернуть 200 / валидный JSON.

## Скриншоты-проверки (screenshot tool)

1. `/account/exchange-requests` — список заявок с bids ставок
2. `/account/disputes` — список + детали timeline
3. `/auto-import` — public landing
4. `/account/security/2fa` — QR + код-инпут

## Возможные подводные камни

- **Endpoint `/api/service-requests/my`** уже существует? — если нет, добавить чтение `service_requests` коллекции с фильтром `customerId`. **Сначала curl, потом UI.**
- **Stripe webhook return**: snapshot_checkout возвращает `success_url` — обязательно проверить, что web-app handle `?paid=1` корректно (без дублирования платежа).
- **Auto-Import нет демо данных** — нужен `backend/seed_auto_import.py` (5-6 demo requests разных стадий).
- **2FA рендер QR**: backend возвращает base64 PNG или otpauth URL? — посмотреть `app/two_factor/router.py`.
- **i18n**: переиспользовать `/tmp/i18n_inject.py` (написан в Wave Δ).

---

← [Master Roadmap](../ROADMAP.md) · [Audit Status](../audit-status.md) · [Architecture](../architecture.md)
