# 🌊 Wave Θ (Theta) — i18n + UX Polish

**Goal:** Косметика и закрытие P1-2 пробелов: inspector funnel UI, vehicles watchlist UI, chat deep-link, полное i18n покрытие, customer car-selection web parity.

**Зависимости:** Wave Ε и Ζ (нужны базовые flows).
**Параллелится:** да, все tasks независимы.
**Оценка:** 6-8 часов.

---

## Tasks

| # | Task | Файлы | Endpoints | Status |
|---|---|---|---|---|
| Θ.1 | **Inspector Journey Funnel (web)** — страница `/inspector/performance` показывает funnel offered→accepted→completed + drop-off reasons + drafts autosave preview | `+ web-app/src/pages/inspector/JourneyFunnelPage.tsx`<br/>`+ web-app/src/components/FunnelStageCard.tsx`<br/>`~ web-app/src/App.tsx`<br/>`~ web-app/src/shells/InspectorShell.tsx` (sidebar) | `GET /api/inspector/analytics/me`<br/>`GET /api/inspector/drafts/my` | ⬜ |
| Θ.2 | **Vehicles Watchlist UI (web)** — управление подписками на машины (add/remove/edit alert thresholds) | `+ web-app/src/pages/customer/VehiclesWatchlistPage.tsx`<br/>`+ web-app/src/components/WatchlistCard.tsx`<br/>`+ web-app/src/components/AddToWatchlistButton.tsx`<br/>`~ VehicleMemoryPage.tsx` (integrate button) | `GET /api/vehicles/watchlist/my`<br/>`POST /api/vehicles/watchlist`<br/>`DELETE /api/vehicles/watchlist/{id}`<br/>`PUT /api/vehicles/watchlist/{id}` | ⬜ |
| Θ.3 | **Saved Searches UI (web)** — сохранённые поиски + edit + email/push alerts | `+ web-app/src/pages/customer/SavedSearchesPage.tsx`<br/>`+ web-app/src/components/SaveSearchButton.tsx`<br/>`~ FeedPage.tsx` (integrate save button) | `GET /api/vehicles/market-searches/my`<br/>`POST /api/vehicles/market-searches`<br/>`DELETE /api/vehicles/market-searches/{id}` | ⬜ |
| Θ.4 | **Chat deep-link из биржи** — после bid → 1-клик в чат с клиентом | `+ web-app/src/pages/chat/BidThreadPage.tsx`<br/>`~ web-app/src/pages/public/ServiceMarketplacePage.tsx` (after bid success → CTA «Открыть чат»)<br/>`~ web-app/src/components/BidModal.tsx` (post-success action) | `POST /api/service-chat/threads` (create or get for bid)<br/>`GET /api/service-chat/threads/{id}/messages`<br/>`POST /api/service-chat/threads/{id}/messages` | ⬜ |
| Θ.5 | **Customer Car-Selection (web parity)** — страница со скриншота: VW Golf 8 outline, budget, inspector matching progress (received/accepted/expired/total) | `+ web-app/src/pages/customer/CarSelectionDetailPage.tsx`<br/>`+ web-app/src/components/InspectorMatchingProgress.tsx`<br/>`~ App.tsx` (route `/account/car-selection/:id`) | `GET /api/customer/requests/{id}`<br/>`GET /api/customer/requests/{id}/matching` (real-time progress) | ⬜ |
| Θ.6 | **i18n полный аудит** — все ключи покрыты в EN/DE, нет fallback'ов в JSX, нет orphan keys в JSON | `~ web-app/src/i18n/locales/{ru,en,de}.json`<br/>`+ scripts/i18n_audit.py` (CI tool) | — | ⬜ |
| Θ.7 | **2-factor сетка локалей admin** — admin тоже на 3 локали (если ещё не сделано) | `~ admin/src/i18n/*` | — | ⬜ |

---

## Definition of Done (DoD)

- [ ] Inspector видит journey funnel со своими цифрами и причинами decline.
- [ ] Customer добавляет VW Golf 8 в watchlist через web → видит в watchlist page → удаляет.
- [ ] Saved search «BMW X5 Berlin <€30k» сохраняется → email/push при появлении нового лота (mock в preview).
- [ ] Provider после успешного bid'а получает кнопку «Открыть чат» → попадает в thread → отправляет первое сообщение.
- [ ] Customer car-selection page показывает inspector matching progress (matches скриншот пользователя 20:17:00).
- [ ] `scripts/i18n_audit.py` запущен — 0 orphan keys, 0 missing locales.
- [ ] Admin переключается между RU/EN/DE без вылета.

## QA Checklist

```bash
# 1. inspector analytics
TOKEN=$(curl -s -X POST http://localhost:8001/api/auth/login -H "Content-Type: application/json" \
  -d '{"email":"inspector@autoservice.com","password":"Inspector123!"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['accessToken'])")
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/inspector/analytics/me | head -c 300

# 2. customer watchlist
TOKEN=$(curl -s -X POST http://localhost:8001/api/auth/login -H "Content-Type: application/json" \
  -d '{"email":"customer@test.com","password":"Customer123!"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['accessToken'])")
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/vehicles/watchlist/my | head -c 200

# 3. saved searches
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/vehicles/market-searches/my | head -c 200

# 4. service chat
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/service-chat/threads/my | head -c 200

# 5. matching progress
REQ_ID=demo-open-cr-open-vw-golf
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/customer/requests/$REQ_ID/matching | head -c 200
```

## Скриншоты

1. `/account/inspector/performance` — funnel chart
2. `/account/watchlist` — список подписок
3. `/account/searches` — saved searches с алертами
4. `/account/chats` — список chats с bid-deep-link badge
5. `/account/car-selection/{id}` — VW Golf 8 с matching progress

## Возможные подводные камни

- **Funnel data** должна тянуться real-time, не cache'ом — refresh каждые 30s через polling.
- **Watchlist alerts**: триггеры (новое объявление / падение цены) уже есть в `vehicles/refresh.py` — UI просто читает.
- **Chat threads**: посмотреть `service_chat/router.py` — возможно thread.id формат бывает `bid:{bidId}` или `req:{reqId}` — задать единый.
- **Car-selection matching state**: формат уже стандартизирован в `/api/customer/requests/{id}/matching` (counts: received, accepted, expired, total) — сверить с компонентом InspectorMatchingProgress, чтобы рендер 1-в-1 со скриншотом.

---

← [Master Roadmap](../ROADMAP.md) · [Audit Status](../audit-status.md) · [Architecture](../architecture.md)
