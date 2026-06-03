# PRD — A-Search 2.0 (Emergent Pod Deployment)

> Полная платформа: предпродажная инспекция авто + marketplace мастерских/сервисов.
> Stack: **FastAPI** (backend) · **Expo SDK 54** (mobile) · **MongoDB** · **Stripe Connect** (sandbox).
> Канонические PRD/спринты живут в `memory/PRD.md`, `memory/BERLIN_PILOT_PLAYBOOK.md`, `docs/ROADMAP.md`. Этот файл фиксирует **состояние развёртывания в Emergent pod**.

## Запущенные сервисы (supervisor)

| Сервис | Порт | Статус | Команда |
|---|---|---|---|
| backend | 8001 | ✅ RUNNING | `uvicorn server:app --host 0.0.0.0 --port 8001` |
| expo (mobile) | 3000 | ✅ RUNNING | `yarn expo start --tunnel --port 3000` |
| mongodb | 27017 | ✅ RUNNING | local mongod |
| web-app (Vite SPA) | static → backend | ✅ DEPLOYED | `yarn build` → `/app/web-app/dist` → FastAPI static на `/api/web-app/*` |
| admin (Vite SPA) | static → backend | ✅ DEPLOYED | `yarn build` → `/app/admin/dist` → FastAPI static на `/api/admin-panel/*` |
| redis | 6379 | ❌ отсутствует — orchestrator в NO-OP fallback |

## Ключевые endpoints (verified 200 OK)

- `GET /api/health` → `{status:"ok",db:"connected"}`
- `POST /api/auth/login` admin/inspector — выдаёт JWT
- `GET /api/inspections/template` — 7 секций / 60 пунктов
- `GET /api/cities` — список городов с workshops count
- Orchestrator цикл идёт каждые ~30с (15 зон, демоданные)

## Тестовые credentials (после seed)

См. `memory/test_credentials.md`.

## Что сидируется

| Скрипт | Что создаёт |
|---|---|
| `seed_inspector.py` | Inspector account Klaus Müller (Berlin) |
| `seed_inspector_jobs.py` | 4 inspection jobs (offered/claimed/inspecting/report_ready) |
| seed_*.py (опционально) | Bonn providers, marketplace enrichment, customer journey, regional providers, services, trust |

## Активированные интеграции

- ✅ MongoDB (motor) — `MONGO_URL`
- ✅ JWT auth (PyJWT) — `JWT_SECRET`
- ✅ Emergent LLM Key (`EMERGENT_LLM_KEY`) — для Gemini OCR VIN/одометра (готов, но не валидировался на реальном фото)
- 🟡 Stripe — `STRIPE_API_KEY=sk_test_emergent` (sandbox placeholder; Connect выключен)
- ❌ Resend / SendGrid — нет ключей, email-цепочка в MOCK
- ❌ Redis — отсутствует, orchestrator + cooldown в NO-OP

## Архитектурные решения для этого pod'а

1. **Только backend + Expo mobile** запускаются автоматически. Web-app (104 страницы) и Admin (93 страницы) — Vite-проекты в `/app/web-app/` и `/app/admin/` репозитория НЕ скопированы в pod (Emergent supervisor не поддерживает их). Для их работы нужно отдельное окружение.
2. **`app.json` baseUrl `/m` удалён** — Emergent ingress маршрутизирует `/` → port 3000, `/api/*` → port 8001. baseUrl `/m` ломал preview URL.
3. **`_layout.tsx` дополнен icon-prewarming logic** (`useIconFonts` + `SplashScreen.preventAutoHideAsync`) — критично для Expo Go Android, иначе vector icons крашат приложение.

## Roadmap / приоритетные фиксы

Полный список в `docs/audit/DEEP_ARCHITECTURE_AUDIT_2026_06_01.md`. Краткий выжим:

**P0 (блокеры go-live):**
1. Redis в pod (orchestrator persistance)
2. Реальный email-провайдер (Resend) для welcome / dispute / 2FA backup
3. Удалить или защитить `/api/admin/revenue/_dev_seed_fake`
4. Заменить fake_quotes на warming-up state

**P1 (до Berlin Pilot):**
5. `Linking.openSettings()` в permission flow inspector/capture
6. CI/CD (.github/workflows/)
7. E2E тесты для inspector cabinet (8 endpoints)
8. Sprint Guest-2 — миграция гостевого гаража при логине

**P2 (после Pilot):**
9. Test-drive GPS-track (expo-location watchPosition)
10. Blur detection (variance of Laplacian)
11. EN/DE для `_SECTION_PHRASES`
12. Live Stripe Connect Express
