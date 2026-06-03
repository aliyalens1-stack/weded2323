# 🚀 DEPLOY.md — A-Search 2.0 Single Source of Truth

> **Если ты другой агент / новый разработчик — читаешь только этот файл.**
> Здесь канонический путь развёртывания. Всё остальное — детали.

---

## TL;DR — Развернуть с нуля одной командой

```bash
cd /app && ./deploy.sh
```

Это сделает: `--env → --install → --build → --start → --seed → --smoke` и напечатает summary с URL'ами и тестовыми creds.

## TL;DR — Подтянуть последние изменения

```bash
cd /app && ./deploy.sh update
```

Это: `git pull (с сохранением .env) → install → build → restart → smoke`.

## TL;DR — Проверить что работает

```bash
./deploy.sh status
```

---

## 1. Архитектура развёртывания (Emergent pod)

Один FastAPI backend обслуживает **три** фронт-поверхности на одном preview-домене:

| Поверхность | URL preview | Артефакт | Кто строит |
|---|---|---|---|
| 📱 Mobile (Expo SDK 54) | `https://<host>/` | dev-сервер на :3000 | supervisor `expo` |
| 🌐 Web-app (Vite + React 18) | `https://<host>/api/web-app/` | `/app/web-app/dist/` (статика) | `yarn build` → FastAPI отдаёт |
| ⚙️ Admin SPA (Vite + React 18) | `https://<host>/api/admin-panel/` | `/app/admin/dist/` (статика) | `yarn build` → FastAPI отдаёт |
| 🔌 Backend API (FastAPI) | `https://<host>/api/*` | uvicorn на :8001 | supervisor `backend` |

**MongoDB** — local, port `27017`, db `auuuurot_database`.

**Static-роутер**: `backend/app/static/router.py` отдаёт `WEBAPP_BUILD_DIR` и `ADMIN_BUILD_DIR` через `FileResponse`. Перезапуск backend для смены статики **не нужен** — он читает диск каждый запрос.

Подробная карта системы (85 коллекций, 140+ routers, 770+ endpoints) — см. `docs/architecture.md`.

---

## 2. Единая точка входа: `deploy.sh`

```
./deploy.sh [action] [extra args]
```

Все actions делегируют в `scripts/bootstrap.sh` (там логика). Команды одинаковые, синонимы для удобства:

| `./deploy.sh ...` | bootstrap.sh флаг | Что делает |
|---|---|---|
| `(пусто)` / `all` / `deploy` / `full` | `--all` | env + install + build + start + seed + smoke |
| `update` / `pull` / `refresh` | `--update` | sync + install + build + start + smoke |
| `sync` | `--sync` | `git clone --depth 1` + rsync surfaces (preserve .env) |
| `install` / `deps` | `--install` | pip + 3× yarn (frontend / web-app / admin) |
| `build` | `--build` | Vite build web-app + admin → `dist/` |
| `env` | `--env` | Создать `.env` если отсутствует (не перезаписывает) |
| `seed` | `--seed` | Все `seed_*.py` в backend (admin, inspector, marketplace…) |
| `start` / `up` / `restart` | `--start` | supervisorctl restart backend + expo + wait health |
| `stop` / `down` | `--stop` | supervisorctl stop |
| `status` / `ps` / `info` | `--status` | supervisor + endpoint summary |
| `logs` / `tail` | `--logs` | backend + expo логи (без Redis-спама) |
| `smoke` / `test` / `check` | `--smoke` | curl health + login + template + SPA endpoints |
| `reset` / `clean` / `nuke` | `--reset` | rm -rf node_modules + dist (сохраняет .env, .git) |
| `help` | `--help` | список команд |

---

## 3. Типовые сценарии

### Сценарий A — Новый агент впервые получает доступ к pod'у

```bash
cd /app
./deploy.sh             # ждать ~3-5 минут (install Python + 3× yarn + 2× build)
./deploy.sh status      # подтвердить что всё горит зелёным
```

Готово — отдай агенту вывод `status` (там URL'ы и creds).

### Сценарий B — Что-то поменялось в репо, надо подтянуть

```bash
./deploy.sh update
```

`update` сам разберётся: pull, переустановит зависимости (если изменился `package.json` или `requirements.txt`), пересоберёт Vite, перезапустит supervisor и сделает smoke-тесты.

### Сценарий C — Изменил frontend/, нужно перезапустить только Expo

Не надо ничего пересобирать — Expo dev-сервер с hot-reload:
```bash
sudo supervisorctl restart expo
```

### Сценарий D — Изменил web-app или admin, нужно пересобрать

```bash
./deploy.sh build
# backend перезапускать не нужно — FileResponse читает диск
```

### Сценарий E — Изменил backend/, нужно перезапустить

```bash
sudo supervisorctl restart backend
```

### Сценарий F — Всё сломалось, нужен чистый ребилд

```bash
./deploy.sh reset      # удаляет node_modules + dist (НЕ трогает .env, .git, MongoDB)
./deploy.sh            # полный re-deploy
```

### Сценарий G — Передача другому агенту

Дай ему **одну ссылку** — этот файл.
И **одну команду** — `cd /app && ./deploy.sh status`.
Всё остальное он узнает оттуда.

---

## 4. Тестовые credentials

См. `memory/test_credentials.md`. Кратко:

| Роль | Email | Password |
|---|---|---|
| Admin | `admin@autoservice.com` | `Admin123!` |
| Inspector | `inspector@autoservice.com` | `Inspector123!` |
| Customer / Provider | создаются доп. seed'ами | — |

---

## 5. Environment variables — что можно/нельзя править

### ❌ НЕ ТРОГАТЬ (protected by Emergent pod)
- `frontend/.env` → `EXPO_PACKAGER_PROXY_URL`, `EXPO_PACKAGER_HOSTNAME`
- `backend/.env` → `MONGO_URL`, `DB_NAME`

### ✅ Можно менять (backend/.env)
- `JWT_SECRET` (на проде сгенерировать: `openssl rand -hex 32`)
- `ADMIN_EMAIL` / `ADMIN_PASSWORD`
- `EMERGENT_LLM_KEY` (для Gemini OCR — пустой по умолчанию, Emergent ставит автоматически)
- `STRIPE_API_KEY` (sandbox по умолчанию: `sk_test_emergent`)
- `STRIPE_CONNECT_ENABLED` (по умолчанию `0`)
- `RESEND_API_KEY` — если нужен реальный email (по умолчанию пусто = mock)
- `ADMIN_BUILD_DIR` / `WEBAPP_BUILD_DIR` — пути к dist (по умолчанию `/app/admin/dist`, `/app/web-app/dist`)

---

## 6. Что отсутствует в pod'е (намеренно или временно)

| Компонент | Статус | Влияние |
|---|---|---|
| **Redis** | ❌ нет | Orchestrator в NO-OP fallback (cooldown / state — in-memory). Бизнес-логика работает, но не персистентна между перезапусками. |
| **Resend / Postmark** | ❌ нет ключа | Email-цепочки (welcome, dispute, 2FA backup) — в MOCK. |
| **Real Stripe Connect** | 🟡 sandbox | Используется `sk_test_emergent` sentinel. Live keys — через admin panel `Integrations`. |
| **CI/CD (.github/workflows)** | ❌ нет | Нет автотестов на PR. |

Все P0/P1/P2 фиксы — в `docs/audit/DEEP_ARCHITECTURE_AUDIT_2026_06_01.md`.

---

## 7. Структура `/app`

```
/app
├── deploy.sh              ← 🎯 ЕДИНАЯ ТОЧКА ВХОДА (этот файл вызывает bootstrap)
├── DEPLOY.md              ← 🎯 ЭТА ИНСТРУКЦИЯ
├── scripts/
│   └── bootstrap.sh       ← реальная логика, 13 команд
├── backend/               ← FastAPI, 30+ доменов, 332 .py файла
│   ├── server.py
│   ├── app/               ← все модули (auth, marketplace, inspector, ...)
│   ├── requirements.txt
│   ├── .env               ← protected, см. секцию 5
│   └── seed_*.py          ← 12 seed-скриптов
├── frontend/              ← Expo SDK 54 mobile (163 экрана)
│   ├── app/               ← expo-router file-based routes
│   ├── src/
│   ├── package.json
│   └── .env               ← protected, см. секцию 5
├── web-app/               ← Vite + React 18 (104 страницы public/customer/provider/inspector)
│   ├── src/pages/
│   ├── dist/              ← собирается yarn build, отдаётся через /api/web-app/
│   ├── vite.config.ts     ← base: '/api/web-app/'
│   └── package.json
├── admin/                 ← Vite + React 18 admin panel (93 страницы)
│   ├── src/
│   ├── dist/              ← собирается yarn build, отдаётся через /api/admin-panel/
│   ├── vite.config.ts     ← base: '/api/admin-panel/'
│   └── package.json
├── shared/                ← pure TS — контракты, formatters, state machines
│                            (импортируется и из Expo, и из Vite-апп)
├── memory/                ← PRD.md, test_credentials.md, фазы разработки
├── docs/                  ← architecture.md, ROADMAP.md, audit/
└── tests/                 ← backend pytest
```

---

## 8. Troubleshooting (частые вопросы)

**Q: `./deploy.sh` падает на yarn install с "tarball corrupt".**
A: Yarn cache collision между параллельными установками. Решение: `yarn cache clean && ./deploy.sh install` (install в скрипте уже sequential).

**Q: Web-app или Admin отдают 404.**
A: `dist/` не собран. `./deploy.sh build`.

**Q: Expo показывает белый экран в браузере.**
A: Проверь `frontend/app.json` — `experiments.baseUrl` не должно быть установлено в `/m` или другой путь. Должно быть пусто (отдавать с `/`).

**Q: Backend крашится при старте.**
A: `./deploy.sh logs` — там увидишь причину. Чаще всего — отсутствует `JWT_SECRET` или `MONGO_URL` в `.env`.

**Q: Хочу запустить только один seed.**
A: `cd /app/backend && /root/.venv/bin/python seed_<name>.py`. Все скрипты идемпотентны.

**Q: Где смотреть глубокий аудит "что работает / что не работает"?**
A: `docs/audit/DEEP_ARCHITECTURE_AUDIT_2026_06_01.md` (708 строк, 15 секций).

**Q: Где смотреть roadmap?**
A: `docs/ROADMAP.md` + `memory/PRD.md`.

---

## 9. Эвристики для следующих агентов

1. **Сначала читай этот файл, потом trouble-shoot.**
2. **Не пересобирай ничего вручную** — есть `./deploy.sh`.
3. **Не модифицируй `frontend/.env`** в части `EXPO_PACKAGER_*` — сломаешь preview URL.
4. **Web-app/admin изменения** — пересборка обязательна (`./deploy.sh build`).
5. **Backend изменения** — `supervisorctl restart backend` (auto-reload не включён).
6. **Frontend (Expo) изменения** — обычно hot-reload, иначе `supervisorctl restart expo`.
7. **Перед коммитом** — `./deploy.sh smoke` (должны все ✅).
8. **На фейл `./deploy.sh status`** — сначала `./deploy.sh logs`, потом думать.

---

_Сгенерировано: 2026-06-03. Поддерживается синхронно с `scripts/bootstrap.sh`._
