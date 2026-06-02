# 🌊 Wave Η (Eta) — Trust + Retention

**Goal:** Дать operator'у инструменты управления доверием и удержанием: модерация reviews, реферальная аналитика, push-broadcast, customer cognition observability.

**Зависимости:** Wave Ε и Ζ (нужно чтобы admin/web flows были живые).
**Параллелится:** частично — Η.1 и Η.2 независимы, Η.3 и Η.4 тоже.
**Оценка:** 8-12 часов.

---

## Tasks

| # | Task | Файлы | Endpoints | Status |
|---|---|---|---|---|
| Η.1 | **Reviews Moderation** — actions на странице Trust Reviews: force-hide, mark-fake, refund-from-review, escalate | `~ admin/src/pages/TrustReviewsPage.tsx`<br/>`+ admin/src/components/ReviewModerationDrawer.tsx` | `POST /api/admin/reviews/{id}/hide`<br/>`POST /api/admin/reviews/{id}/mark-fake`<br/>`POST /api/admin/reviews/{id}/refund-trigger` | ⬜ |
| Η.2 | **Referrals Dashboard** — admin page: коды + count активаций + выплаты + top-ambassadors | `+ admin/src/pages/ReferralsDashboardPage.tsx`<br/>`+ admin/src/components/ReferralsTable.tsx` | `GET /api/admin/referrals/codes`<br/>`GET /api/admin/referrals/payouts`<br/>`GET /api/admin/referrals/leaderboard` | ⬜ |
| Η.3 | **Push Broadcast UI** — admin отправляет push на segment (city/role/active-7d), просмотр delivery rate | `+ admin/src/pages/PushBroadcastPage.tsx`<br/>`+ admin/src/components/SegmentSelector.tsx`<br/>`+ admin/src/components/DeliveryStatsCard.tsx` | `GET /api/admin/push/segments`<br/>`POST /api/admin/push/broadcast`<br/>`GET /api/admin/push/broadcasts/{id}/stats` | ⬜ |
| Η.4 | **Customer Cognition Observatory** — admin страница для наблюдения за continuity (drop-off points, drafts saved, abandoned cart) | `+ admin/src/pages/CognitionObservatoryPage.tsx`<br/>`+ admin/src/components/FunnelChart.tsx` | `GET /api/admin/cognition/funnel`<br/>`GET /api/admin/cognition/drafts`<br/>`GET /api/admin/cognition/continuity` | ⬜ |
| Η.5 | **A/B Experiments View** — dedicated page: список экспериментов с variant breakdown + ramp control | `+ admin/src/pages/ExperimentsPage.tsx`<br/>`+ admin/src/components/VariantBreakdown.tsx` | `GET /api/admin/experiments`<br/>`POST /api/admin/experiments/{id}/ramp` | ⬜ |
| Η.6 | **Inspector Journey Funnel** — admin overview: aggregate funnel по всем инспекторам (offered → accepted → completed) | `+ admin/src/pages/InspectorJourneyPage.tsx` | `GET /api/admin/inspector-analytics/aggregate` | ⬜ |
| Η.7 | **Trust score recalc trigger** — admin кнопка для force recalc trust score на provider (если manual override) | `~ admin/src/pages/ProvidersPage.tsx` (action menu) | `POST /api/admin/providers/{id}/trust/recalc` | ⬜ |

---

## Definition of Done (DoD)

- [ ] Operator может за 30 секунд hide / mark-fake review с указанием reason → review исчезает из публичной /api/reviews + пишется в audit_logs.
- [ ] Referrals dashboard показывает top-10 amabassadors с конверсией активации.
- [ ] Push broadcast: отправлен на segment 5+ devices → delivery stats обновились в течение минуты.
- [ ] Cognition Observatory отрисовала ≥3 funnel-этапа с реальными числами из collection `customer_continuity`.
- [ ] Experiments view: видны как минимум 1 активный + 1 завершённый эксперимент с conversion-метрикой.
- [ ] Inspector Journey: aggregate показывает декомпозицию по cities/skills.
- [ ] `testing_agent` прошёл admin flow без P0.

## QA Checklist

```bash
TOKEN=$(curl -s -X POST http://localhost:8001/api/auth/login -H "Content-Type: application/json" \
  -d '{"email":"admin@autoservice.com","password":"Admin123!"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['accessToken'])")
H="Authorization: Bearer $TOKEN"

for ep in /api/admin/referrals/codes /api/admin/push/segments /api/admin/cognition/funnel /api/admin/experiments /api/admin/inspector-analytics/aggregate; do
  echo "=== $ep ==="
  curl -s -H "$H" "http://localhost:8001$ep" | head -c 200
  echo ""
done
```

Все должны вернуть 200 (или явный 501 «not implemented» — тогда добавить в Ζ.5-аналог: реализовать reader).

## Скриншоты-проверки

1. Trust Reviews page → Moderation Drawer открыт
2. Referrals Dashboard → leaderboard top-10
3. Push Broadcast page → segment selector + delivery card
4. Cognition Observatory → funnel chart
5. Experiments page → variant breakdown table

## Возможные подводные камни

- **Endpoints `/api/admin/cognition/*` могут не существовать** — добавить read-only handler перед UI.
- **Push broadcast в preview**: Expo push key — placeholder. Broadcast создастся в DB, но реальной доставки не будет. Это **mocked** для preview, в production-build разблокируется автоматически после deployment.
- **A/B experiments**: если `experiments` коллекция пустая — добавить `seed_experiments.py` с 2-3 примерами.
- **Funnel data**: `customer_continuity` collection возможно тоже пустая в preview. Добавить минимальный seed.

---

← [Master Roadmap](../ROADMAP.md) · [Audit Status](../audit-status.md) · [Architecture](../architecture.md)
