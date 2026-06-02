# 🗺️ Search Experts — Master Roadmap

> Дорожная карта от первого до production-ready релиза. Все волны идут **по приоритету top-down**. Внутри волны task'и тоже отсортированы.

**Последнее обновление:** 2026-02-19 · E1

---

## 📊 Состояние волн

| # | Волна | Тема | Статус | DoD-критерий |
|---|---|---|---|---|
| Α | Foundation | FastAPI + Expo + Mongo + Auth | ✅ **Done** | Health 200, 4 учётки логинятся |
| Β | Marketplace Core | 9 категорий, dispatch, escrow | ✅ **Done** | Feed возвращает ≥10 заявок, 1 bid принят |
| Γ | Stripe Connect + Disputes | Escrow PaymentIntent → Transfer | ✅ **Done** | Dispute timeline работает в Expo + admin |
| Δ | Web ↔ Mobile bridge | `/service-marketplace`, `/mobile-app`, BidModal | ✅ **Done** | Customer создаёт заявку и provider кладёт bid через web без перехода в Expo |
| **Ε** | **Customer flows (P0 web)** | my-requests, disputes, auto-import, 2FA | 🟡 **Next** | Customer проходит цикл «создать заявку → принять bid → escrow → закрыть» только на web |
| Ζ | Admin oversight (P0 admin) | auto-import ops, Stripe matrix, vehicles, bid-trail | ⬜ Planned | Operator видит ВСЕ money/concierge flows в admin без mongo CLI |
| Η | Trust + retention | reviews moderation, referrals, push broadcast | ⬜ Planned | Provider trust score обновляется через UI; referrals dashboard живой |
| Θ | i18n + UX polish | inspector funnel, vehicles watchlist UI, chat deep-link | ⬜ Planned | Все 3 локали (RU/EN/DE) 100% покрыты; нет «магических ключей» |
| Ι | Production hardening | Redis, Stripe live, JWT rotation, backup cron | ⬜ Planned | Live deploy ready: 0 P0 не закрыто, monitoring + alerts активны |

---

## ⏱️ Оценка усилий

| Волна | Файлов | Endpoints (новые) | Часы (1 агент) | Параллелится? |
|---|---|---|---|---|
| Ε | ~12 | 0 (только UI поверх существующих) | 12-16 | ✅ Frontend tasks независимы |
| Ζ | ~10 | 0-2 (admin readers) | 10-14 | ✅ Каждая admin-страница независима |
| Η | ~8 | 1-2 (push broadcast) | 8-12 | ✅ |
| Θ | ~6 | 0 | 6-8 | Частично |
| Ι | ~5 | 0 (ops only) | 4-6 | Sequential (deploy gating) |

**Итого до live**: ~40-56 часов на одного агента, ~15-25 часов при 3-х параллельных агентах.

---

## 🔗 Зависимости

```
Α → Β → Γ → Δ (✅ done)
                ↓
                Ε (Web customer P0) ─┐
                                     ├─→ Η (Trust + Retention) ─→ Θ (Polish) ─→ Ι (Live)
                Ζ (Admin oversight) ─┘
```

- **Ε и Ζ** можно делать параллельно (разные surfaces).
- **Η** требует Ε и Ζ (reviews moderation смотрит на customer flows и admin trust).
- **Θ** косметика — после функциональной готовности.
- **Ι** — последняя миля, **никогда** не начинать раньше чем закрыты P0 во всех предыдущих.

---

## 📌 Принципы roadmap

1. **No fake done** — task ✅ только когда есть проверка (test / curl / screenshot, и пройдено).
2. **Закрывать P0 раньше P1** — даже если P1 кажется проще.
3. **Backend-first sanity** — каждая UI task проверяет, что endpoint живой (curl), и только потом начинает фронт.
4. **i18n параллельно с UI** — нельзя коммитить английский текст в JSX. Только через `t('...')` ключи.
5. **Тестовые учётки** обновлять в [`/app/memory/test_credentials.md`](../memory/test_credentials.md) сразу после изменения.
6. **Деплоить через UI** — кнопка «Save to GitHub» + «Publish». Никаких `git push` / `eas build` руками.

---

## 🎯 Целевая бизнес-метрика (North Star)

**Time-to-first-bid** = время от регистрации customer до получения первой ставки от provider'а на его заявку.

Цель к концу Wave Θ: **< 5 минут на web**, **< 3 минут в Expo** (с push).

Каждая волна должна снижать эту метрику или её unblocker'ы (auth friction, dispatch delay, payment friction).

---

## Связанные документы

- [`audit-status.md`](./audit-status.md) — что работает / деградирует сейчас (актуальная картина gap'ов)
- [`architecture.md`](./architecture.md) — карта системы
- [`roadmap/wave-epsilon-customer-flows.md`](./roadmap/wave-epsilon-customer-flows.md)
- [`roadmap/wave-zeta-admin-oversight.md`](./roadmap/wave-zeta-admin-oversight.md)
- [`roadmap/wave-eta-trust-retention.md`](./roadmap/wave-eta-trust-retention.md)
- [`roadmap/wave-theta-i18n-ux.md`](./roadmap/wave-theta-i18n-ux.md)
- [`roadmap/wave-iota-production-hardening.md`](./roadmap/wave-iota-production-hardening.md)
