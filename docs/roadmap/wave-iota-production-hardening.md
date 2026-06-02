# 🌊 Wave Ι (Iota) — Production Hardening

**Goal:** Финальный gating перед live deploy. Закрыть все «не блокеры в preview, но блокеры в production».

**Зависимости:** Ε + Ζ + Η + Θ ВСЕ закрыты (нет открытых P0).
**Параллелится:** некоторые tasks (Ι.1, Ι.2 независимы), но deploy gate — sequential.
**Оценка:** 4-6 часов + время deploy/validation.

---

## Tasks

| # | Task | Где | Action | Status |
|---|---|---|---|---|
| Ι.1 | **Redis установка** | infra | `apt install redis-server && systemctl enable --now redis-server` или Docker. Проверить orchestrator NO-OP fallback убрался. | ⬜ |
| Ι.2 | **Stripe live keys** | admin UI | Зайти в `/api/admin-panel/integrations` → Stripe → загрузить `sk_live_*` + webhook secret. Fernet-encrypted в Mongo. Снять `PAYMENTS_FORCE_MOCK=1` из `.env`. | ⬜ |
| Ι.3 | **JWT_SECRET ротация** | `.env` | Заменить дефолтный `auto_service_jwt_secret_key_2025_very_secure` на random 64-char. Force re-login через `audit_logs.access_revoke_after` | ⬜ |
| Ι.4 | **ADMIN_PASSWORD ротация** | `.env` + mongo | `Admin123!` → strong 16-char. Re-seed через `seed_data()`. | ⬜ |
| Ι.5 | **MongoDB backup cron** | infra | `mongodump` ежечасный + хранение 7 дней, off-site copy. | ⬜ |
| Ι.6 | **Sentry / structured logs** | backend | Добавить `sentry-sdk[fastapi]` + DSN из .env. Логировать ERROR-level всё что выше WARNING. | ⬜ |
| Ι.7 | **Webhook монитор** | Stripe + Postmark | Проверить `webhook_events` collection — записываются все, retry на 5xx, dead-letter после 5 fails. | ⬜ |
| Ι.8 | **Smoke test (production-like)** | manual | Все 5 учёток login → 1 service request → 1 bid → checkout → escrow release → review → dispute (cancel). Скриншоты в `audit-status.md`. | ⬜ |
| Ι.9 | **Push key (EMERGENT_PUSH_KEY)** | deploy | Платформа сама подставляет real value при деплое. Не редактировать в .env. После build'а — проверить delivery на real device. | ⬜ |
| Ι.10 | **i18n production audit** | `scripts/i18n_audit.py` | 0 missing, 0 orphan, 0 fallback'ов в JSX. | ⬜ |
| Ι.11 | **Mongo index audit** | backend startup | Все hot endpoints используют indexes (`service_requests.{city, status, createdAt}`, `users.email`, `inspections.{inspectorId, status}`). | ⬜ |
| Ι.12 | **Rate limiting** | FastAPI middleware | `/api/auth/login` ≤5/min/IP, `/api/service-requests` ≤30/min/user. | ⬜ |
| Ι.13 | **CORS lockdown** | `server.py` | В production CORS только на known origins (admin/web-app/expo build URLs). | ⬜ |
| Ι.14 | **Domain reputation monitoring** | Postmark | `bounce-rate < 2%`, `complaint-rate < 0.1%`. Alert через webhook. | ⬜ |
| Ι.15 | **Deploy через Emergent UI** | platform | «Save to GitHub» → «Publish» → проверить build artefacts → `EAS build` для iOS/Android через UI. | ⬜ |

---

## Definition of Done (DoD)

**Не выпускать в production пока ВСЁ ниже не выполнено:**

- [ ] Redis работает (`redis-cli ping` → PONG), orchestrator в **non-fallback** режиме.
- [ ] Stripe webhooks real-key подключены, `payment_intent.succeeded` event дошёл до `webhook_events` collection.
- [ ] JWT и ADMIN credentials ротированы.
- [ ] `mongodump` запустился хотя бы один раз и положил dump в off-site (S3/GCS/локальный диск с rotation).
- [ ] Sentry зафиксировал хотя бы один синтетический error.
- [ ] Smoke test 5 учёток пройден без ошибок.
- [ ] i18n audit: 0 missing keys в 3 локалях.
- [ ] Rate limit работает (5+ login failures в минуту → 429).
- [ ] CORS только на allowed origins (curl с других — 403).
- [ ] Push notifications проверены на real device (после ipа/apk build).

## QA Checklist (final)

```bash
# 1. Redis
redis-cli ping
# Expected: PONG

# 2. Stripe webhook signature verify
curl -s -X POST http://localhost:8001/api/payments/webhook \
  -H "Stripe-Signature: t=$(date +%s),v1=invalid" \
  -d '{"type":"test"}' | head -c 200
# Expected: 400 invalid signature (не 500)

# 3. Rate limit
for i in {1..10}; do
  curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:8001/api/auth/login \
    -H "Content-Type: application/json" -d '{"email":"wrong","password":"wrong"}'
done
# Expected: первые 5 = 401, остальные = 429

# 4. Mongo backup
ls -la /var/backups/mongo/ | tail -3
# Expected: свежий dump-${date}.gz

# 5. Sentry test
curl -s http://localhost:8001/api/dev/sentry-test 2>&1
# Expected: synthetic error logged в Sentry dashboard

# 6. CORS lockdown
curl -s -X OPTIONS http://localhost:8001/api/health -H "Origin: http://evil.com" -I | grep -i access-control-allow-origin
# Expected: header отсутствует или ≠ evil.com
```

## Скриншоты-проверки

1. Sentry dashboard — synthetic error виден
2. Stripe dashboard — test charge с production key (мини-сумма)
3. Mongo backup directory — список dumps
4. Push notification на real device — screenshot

## Возможные подводные камни

- **Redis в Kubernetes container**: возможно не разрешён прямой install. Тогда — sidecar контейнер или managed Redis (если платформа поддерживает).
- **Stripe live**: customer должен быть верифицирован в Stripe (business documents).
- **Push real device**: тестируется ТОЛЬКО на production build (iOS .ipa / Android .apk), Expo Go не показывает.
- **Mongo backup**: если только preview диск — настроить S3 sync.
- **CORS lockdown**: не сломать преview URL (oggetto `*.preview.emergentagent.com`).

---

## После live

1. Включить **monitoring dashboard** в admin (Wave Η.4 Cognition Observatory с production data).
2. Установить alerts: P95 latency > 800ms, error rate > 1%, dispute rate > 3%.
3. **Retro каждую неделю** первые 4 недели live: incidents, near-misses, customer complaints.

---

← [Master Roadmap](../ROADMAP.md) · [Audit Status](../audit-status.md) · [Architecture](../architecture.md)
