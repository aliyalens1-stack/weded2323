# 🌊 Wave Ζ (Zeta) — Admin Oversight

**Goal:** Закрыть P0-обрывы в admin, чтобы operator видел **все money + concierge flows** через UI, без mongo CLI.

**Зависимости:** Wave Δ (✅ Done).
**Параллелится с:** Wave Ε.
**Оценка:** 10-14 часов.

---

## Tasks

| # | Task | Файлы | Endpoints | Status |
|---|---|---|---|---|
| Ζ.1 | **Auto-Import Operations Page** — concierge queue в admin: pending / quoted / accepted / in_progress / closed, фильтры, action | `+ admin/src/pages/AutoImportOperationsPage.tsx`<br/>`+ admin/src/components/AutoImportQueueTable.tsx`<br/>`+ admin/src/components/AutoImportDetailDrawer.tsx`<br/>`~ admin/src/App.tsx` (route + sidebar) | `GET /api/auto-import/admin/queue`<br/>`GET /api/auto-import/admin/{id}`<br/>`POST /api/auto-import/admin/{id}/quote`<br/>`POST /api/auto-import/admin/{id}/assign` | ⬜ |
| Ζ.2 | **Stripe Connect Status Matrix** — таблица все providers × Stripe state (live/test/connected/onboarding/blocked) + actions (force reconnect / onboarding link / block) | `+ admin/src/pages/StripeConnectMatrixPage.tsx`<br/>`+ admin/src/components/StripeStatusBadge.tsx`<br/>`~ admin/src/App.tsx` | `GET /api/admin/stripe-connect/providers`<br/>`POST /api/admin/stripe-connect/{providerId}/onboarding-link`<br/>`POST /api/admin/stripe-connect/{providerId}/block` | ⬜ |
| Ζ.3 | **Vehicles + Watchlist + Saved Searches** — admin overview всех watchlist подписок + market_searches за период | `+ admin/src/pages/VehiclesOverviewPage.tsx`<br/>`+ admin/src/components/WatchlistGrid.tsx`<br/>`+ admin/src/components/SavedSearchesTable.tsx` | `GET /api/admin/vehicles/watchlist/aggregate`<br/>`GET /api/admin/vehicles/searches/aggregate`<br/>`GET /api/admin/vehicles/memory/recent` | ⬜ |
| Ζ.4 | **Service-Marketplace Bid Trail** — детальный per-request audit: bid создан/отозван/выиграл/отклонён + chat thread link | `+ admin/src/pages/ServiceMarketplaceBidTrailPage.tsx`<br/>`+ admin/src/components/BidTimeline.tsx` | `GET /api/admin/service-marketplace/requests/{id}/bids/trail`<br/>`GET /api/admin/service-marketplace/requests/{id}/events` | ⬜ |
| Ζ.5 | **Admin readers** — если каких-то endpoints из Ζ.1-Ζ.4 нет — добавить read-only handlers (без бизнес-логики) | `+ backend/app/auto_import/router_admin.py` (если нет)<br/>`+ backend/app/integrations/router_admin_stripe_matrix.py`<br/>`+ backend/app/vehicles/router_admin_aggregate.py`<br/>`+ backend/app/service_marketplace/router_admin_trail.py` | new GET endpoints | ⬜ |
| Ζ.6 | **i18n + sidebar** — добавить новые admin-страницы в sidebar + i18n (admin тоже мультиязычный) | `~ admin/src/components/Sidebar.tsx`<br/>`~ admin/src/i18n/*` (если есть) | — | ⬜ |

---

## Definition of Done (DoD)

- [ ] Operator открывает Auto-Import Operations → видит ≥3 concierge requests разных стадий → может назначить инспектора → request переходит в `assigned`.
- [ ] Stripe Connect Matrix показывает всех providers с реальным статусом (хотя бы для test-key sentinel значение должно отрисоваться, не пусто).
- [ ] Vehicles Overview показывает watchlist subscriptions с count'ами и top-10 saved searches за 7 дней.
- [ ] Service-Marketplace Bid Trail для каждого service_request показывает timeline всех bid events с тайм-метками.
- [ ] `testing_agent` прошёл admin flow без P0 fail.
- [ ] 0 console errors при загрузке любой новой страницы.

## QA Checklist

```bash
# 1. login as admin
TOKEN=$(curl -s -X POST http://localhost:8001/api/auth/login -H "Content-Type: application/json" \
  -d '{"email":"admin@autoservice.com","password":"Admin123!"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['accessToken'])")

# 2. auto-import queue
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/auto-import/admin/queue | head -c 300

# 3. Stripe connect matrix
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/admin/stripe-connect/providers | head -c 300

# 4. vehicles aggregate
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8001/api/admin/vehicles/watchlist/aggregate | head -c 300

# 5. bid trail
SR_ID=$(curl -s http://localhost:8001/api/marketplace/feed?limit=1 | python3 -c "import sys,json; print(json.load(sys.stdin)['items'][0]['id'])")
curl -s -H "Authorization: Bearer $TOKEN" "http://localhost:8001/api/admin/service-marketplace/requests/$SR_ID/bids/trail" | head -c 300
```

## Скриншоты-проверки

1. `/api/admin-panel/auto-import` — queue с фильтром «pending»
2. `/api/admin-panel/stripe-matrix` — таблица providers × state
3. `/api/admin-panel/vehicles` — watchlist heatmap
4. `/api/admin-panel/service-marketplace/{id}/bid-trail` — timeline events

## Возможные подводные камни

- **Endpoints могут не существовать** для всех admin-readers. **Перед UI делаем curl** — если 404, дополняем `backend/app/*/router_admin*.py`. Это P0.
- **MongoDB aggregate** для Vehicles/Watchlist: `_id` всегда исключать.
- **Stripe Connect status**: если sentinel ключ — fallback на `connection_state="sentinel"` (не падать).
- **Bid trail timeline** должен подтягивать `service_bids` + `audit_logs` соответствующего request'а.
- **Seed данные** для auto-import: добавить `backend/seed_auto_import.py` параллельно с UI.

---

← [Master Roadmap](../ROADMAP.md) · [Audit Status](../audit-status.md) · [Architecture](../architecture.md)
