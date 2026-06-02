# Berlin Pilot — Operator Playbook

**Цель:** провести **первый полный коммерческий цикл** на платформе и зафиксировать реальные узкие места до того, как впускать live-трафик.

**Принцип:** меряем не баги и не покрытие, а **продуктовые метрики** реального пользователя.

---

## 0. Pre-flight (один раз)

```bash
# Backend, MongoDB, web-app build — должны быть зелёными
sudo supervisorctl status                                # backend RUNNING
curl -s localhost:8001/api/health                        # status:ok, db:connected
ls /app/web-app/dist                                     # dist собран
```

Если что-то красное → `cd /app/web-app && yarn build` + `sudo supervisorctl restart backend expo`.

---

## 1. Генеральная репетиция (synthetic walkthrough)

Перед живым клиентом — прогнать всё на синтетических данных. Один скрипт создаёт замкнутый цикл:

```bash
# Happy path
python /app/backend/seed_berlin_pilot.py

# Happy path + ветка с open dispute (нужно для шага 5)
python /app/backend/seed_berlin_pilot.py --with-dispute
```

Что создаёт:

| Артефакт | id | Состояние |
|---|---|---|
| Marketplace request (Berlin / engine) | `pilot-request-1` | `booked` |
| 3 quote от берлинских провайдеров | `pilot-quote-1..3` | accepted / rejected / rejected |
| Booking | `pilot-booking-1` | `confirmed` · €90 |
| Escrow payment | `pilot-payment-1` | `paid` или `disputed` |
| Dispute (если `--with-dispute`) | `pilot-dispute-1` | `open` · quality_issue |

Идемпотентно: повторный запуск перезаписывает то же самое.

---

## 2. Walkthrough — 4 актёра, 4 экрана

Преlogин-эккаунты (`/app/memory/test_credentials.md`):

| Роль | Email | Password |
|---|---|---|
| Customer | `customer@test.com` | `Customer123!` |
| Provider | `provider@test.com` | `Provider123!` |
| Admin | `admin@autoservice.com` | `Admin123!` |
| Inspector | `inspector@autoservice.com` | `Inspector123!` |

### Customer #1 — login `customer@test.com`

1. `/api/web-app/` → лендинг
2. `/api/web-app/dashboard/requests` — должны видеть 9 seeded + 1 pilot
3. `/api/web-app/dashboard/requests/pilot-request-1/quotes` — 3 quote, верхний `accepted`, два `rejected`
4. `/api/web-app/dashboard/disputes` — если dispute заведён, виден `pilot-dispute-1`
5. `/api/web-app/account/security/2fa` — включить TOTP, скопировать recovery codes
6. `/api/web-app/auto-import` → `/account/auto-import/new` — отправить acquisition-заявку

### Provider #1 — login `provider@test.com` (Berlin Auto-Check)

1. `GET /api/provider/freezes` — должно быть `frozen:false`
2. `GET /api/provider/attribution/me?window_days=30` — funnel exposed/opened/bid/won
3. После accept-booking — увидеть `pilot-booking-1` в своём провайдер-UI

### Admin — login `admin@autoservice.com`

1. `/api/admin-panel/` — открыть админку (если собран `cd /app/admin && yarn build`)
2. Disputes queue → `pilot-dispute-1` → resolve (partial_refund 50%)
3. Freeze test: `POST /api/admin/provider-operations/berlin-auto-check/freeze` → провайдер видит `matching.frozen:true`. Unfreeze.

### Money

После admin resolve → проверить `service_payments.pilot-payment-1.status`:

- `release_to_provider` → status=`released`, payout amount=full
- `partial_refund` → status=`partially_refunded`, refundAmount + payoutAmount
- `full_refund` → status=`refunded`, full refund to customer

---

## 3. Метрики первого живого цикла

**Не баги. Не покрытие. Реальные продуктовые числа.**

| Метрика | Цель | Откуда мерить |
|---|---|---|
| Request → Quote (среднее время до первого quote) | < 5 мин | `quotes.createdAt - request.createdAt` |
| Quote acceptance rate | > 20% | `count(quotes.status=accepted) / count(quotes)` |
| Accept → Booking confirmation | > 80% | `count(bookings.status=confirmed) / count(quotes.status=accepted)` |
| Booking → Complete | > 70% | `count(inspection_jobs.status=done) / count(bookings.status=confirmed)` |
| Dispute rate | < 10% | `count(disputes) / count(service_payments.status=paid)` |
| Provider median response | < 15 мин | `quotes.createdAt - request.createdAt` (median) |

Снэпшоты в первый день — сохранять каждый раз вручную (Mongo aggregation). Дашборд позже.

---

## 4. Что почти гарантированно вылезет (UX, не архитектура)

| Категория | Типичные жалобы | Где смотреть |
|---|---|---|
| **Customer UX** | «Где нажать?», «Почему не видно цену?», «Заявка пропала» | `/dashboard/requests/*`, `/dashboard/disputes`, `/auto-import` |
| **Provider UX** | «Непонятно как взять заказ», «Почему не дали заказ?» | `/api/provider/intelligence`, `/api/provider/freezes`, `/api/provider/attribution/me` |
| **Escrow** | «Когда списываются деньги?», «Когда возвращаются?» | `service_payments.*`, `disputes.*` + admin disputes-resolve |
| **i18n** | RU-fallback на DE-страницах | `/web-app/src/i18n/locales/{en,de}.json` — 4 страницы ещё на хардкоженном RU |

**Правило:** каждый такой комментарий → P0 ticket → fix в течение 24 ч. **Не запускаем Wave Ζ до того, как первый customer не пройдёт цикл целиком.**

---

## 5. Что НЕ делаем во время пилота

- ❌ Новые architectural waves
- ❌ Новые closure docs
- ❌ Новые governance frameworks
- ❌ Новые attribution redesigns
- ❌ Премиум features (boost, subscription, premium)
- ❌ Stripe live integration (sandbox достаточно для первого цикла — никаких реальных € не списываем у первого клиента)

**Что МОЖЕМ:** точечные fix'ы найденных UX-багов + добавление недостающих admin oversight ровно там, где оператор реально жалуется.

---

## 6. Exit criteria — когда пилот считается успешным

Все 5 строк должны быть `done`:

```
✅ Customer #1 прошёл Landing → Request → Quote → Accept → Booking
✅ Provider #1 прошёл Exposure → Accept → Work → Complete
✅ Admin прошёл Review → Resolve dispute → Release/Refund escrow
✅ Money: Escrow → Resolution → Payout (или Refund) выполнен корректно
✅ 6 метрик из §3 зафиксированы (хотя бы 1 наблюдение каждая)
```

Только после этого — `git tag berlin-pilot-success` и переход к Wave Ζ с реальными данными о том, какие admin screens вообще нужны.

---

## 7. Quick reference — операторские curl

```bash
# Admin resolve dispute (partial refund 50%)
curl -X POST localhost:8001/api/admin/disputes/pilot-dispute-1/resolve \
     -H "Authorization: Bearer $ADMIN_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"resolution":"partial_refund","partialRefundPercent":50,"adminNote":"Pilot test resolution"}'

# Reseed pilot (fresh state)
python /app/backend/seed_berlin_pilot.py --with-dispute

# Verify payment status
mongosh test_database --eval 'db.service_payments.findOne({_pilot:true})'

# Provider freeze test
curl -X POST localhost:8001/api/admin/provider-operations/berlin-auto-check/freeze \
     -H "Authorization: Bearer $ADMIN_TOKEN" \
     -d '{"reason":"pilot freeze test"}'
curl -H "Authorization: Bearer $PROVIDER_TOKEN" localhost:8001/api/provider/freezes  # frozen:true
```

---

**Главный принцип пилота:** следующая ценная единица работы — не Wave Ζ, не новый closure doc, не новая abstraction. Следующая ценная единица работы — **первый реальный customer прошёл цикл от начала до конца.** Всё остальное прояснится после этого.
