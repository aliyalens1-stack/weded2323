# Quick Start — быстрое развёртывание проекта

> Минимальный набор шагов, чтобы поднять весь стек (backend + Expo + web-app + admin + Mongo) из чистого репозитория.
> Цель: от `git clone` до работающего стека за **5-10 минут**.

---

## Содержание

1. [Архитектура одной картинкой](#1-архитектура-одной-картинкой)
2. [Требования к окружению](#2-требования-к-окружению)
3. [Bootstrap в Emergent pod (текущий способ)](#3-bootstrap-в-emergent-pod-текущий-способ)
4. [Bootstrap локально / на VPS (Linux/Mac)](#4-bootstrap-локально--на-vps)
5. [Скрипт `scripts/bootstrap.sh`](#5-скрипт-scriptsbootstrapsh)
6. [Seed-данные для тестирования](#6-seed-данные-для-тестирования)
7. [Что и где запускается](#7-что-и-где-запускается)
8. [Проверки после деплоя (smoke)](#8-проверки-после-деплоя-smoke)
9. [Что НЕ работает «из коробки»](#9-что-не-работает-из-коробки-нужны-секреты)
10. [Очистка / полный сброс](#10-очистка--полный-сброс)

---

## 1. Архитектура одной картинкой

```
┌─────────────────────────────────────────────────────────────────────┐
│                         Kubernetes Pod                              │
│                                                                     │
│  ┌──────────────┐    ┌──────────────────────────────────────────┐   │
│  │  MongoDB     │    │           FastAPI Backend                │   │
│  │  :27017      │←───│  uvicorn server:app --port 8001          │   │
│  │              │    │  • 332 .py, 30+ доменов                  │   │
│  │              │    │  • Auth, 2FA, Stripe, Disputes, Trust    │   │
│  │              │    │  • Inspections v2 (60-point checklist)   │   │
│  │              │    │  • Orchestrator + ML predictor (10s loop)│   │
│  │              │    │  • OCR Gemini (нужен EMERGENT_LLM_KEY)   │   │
│  └──────────────┘    └──────────────────────────────────────────┘   │
│                                            ↑                        │
│                                            │ /api/*                 │
│                                            │                        │
│  ┌─────────────────────────────────────────┴──────────────────┐     │
│  │              Multi-Launch (nominal)                        │     │
│  │                                                            │     │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │     │
│  │  │ Expo (web)   │  │ web-app      │  │ admin        │      │     │
│  │  │ :3001 → /m   │  │ Vite :3002 → /│  │ Vite :3003 → │      │     │
│  │  │              │  │              │  │      /admin  │      │     │
│  │  │ 155 экранов  │  │ 104 страницы │  │ 93 страницы  │      │     │
│  │  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘      │     │
│  │         └──────────────┬──┴─────────────────┘              │     │
│  │                        ↓                                   │     │
│  │              node multi-proxy.js :3000                     │     │
│  └────────────────────────┬───────────────────────────────────┘     │
└───────────────────────────┼─────────────────────────────────────────┘
                            ↓
                  Public Preview URL
              (:3000 → reverse proxy → all)
```

> ⚠️ **В текущем Emergent pod** supervisor запускает только Expo dev server напрямую (`yarn expo start --tunnel --port 3000`), а **multi-launch.sh не активен**. Это значит, что web-app и admin запускаются вручную (или их нужно деплоить отдельно). См. [раздел 9](#9-что-не-работает-из-коробки-нужны-секреты).

---

## 2. Требования к окружению

| Компонент | Версия | Зачем |
|---|---|---|
| Python | 3.11 | Backend FastAPI |
| Node | 20.x | Expo + Vite |
| Yarn | 1.22.22 (classic) | Pinned в `packageManager` |
| MongoDB | 6+ | Основная БД |
| Redis | 6+ (опц.) | Orchestrator state, rate-limit |
| Git | любая | clone |
| poppler-utils | (опц.) | PDF → image (только для скриншотов аудитов) |

**Python dependencies:** `backend/requirements.txt` — 138 пакетов.
**Node dependencies:** `frontend/package.json`, `web-app/package.json`, `admin/package.json` — суммарно ~2000 пакетов через yarn.

---

## 3. Bootstrap в Emergent pod (текущий способ)

```bash
# 1. Pod уже инициализирован. /app содержит шаблон.

# 2. Клонировать репо ПОВЕРХ шаблона (сохраняя .git и .emergent)
git clone --depth=1 https://github.com/aliyalens1-stack/A-Search-2.0.git /tmp/repo
rsync -a --delete \
  --exclude='.git' --exclude='.emergent' \
  --exclude='frontend/node_modules' \
  --exclude='admin/node_modules' \
  --exclude='web-app/node_modules' \
  /tmp/repo/ /app/

# 3. Восстановить .env (они НЕ в репо для безопасности)
cat > /app/backend/.env << 'EOF'
MONGO_URL="mongodb://localhost:27017"
DB_NAME="auuuurot_database"
JWT_SECRET="<сгенерируй_свой_длинный_секрет>"
ADMIN_EMAIL="admin@autoservice.com"
ADMIN_PASSWORD="<сильный_пароль>"
CORS_ORIGINS="*"
NESTJS_ENABLED="0"
STRIPE_API_KEY="sk_test_xxx"
STRIPE_CONNECT_ENABLED="0"
# EMERGENT_LLM_KEY="..."   # опционально — для OCR VIN/одометра
# RESEND_API_KEY="..."     # опционально — для email
EOF

cat > /app/frontend/.env << 'EOF'
EXPO_PUBLIC_BACKEND_URL=https://<твой-pod>.preview.emergentagent.com
EXPO_TUNNEL_SUBDOMAIN=<твой-pod>
EXPO_PACKAGER_PROXY_URL=https://<твой-pod>.preview.emergentagent.com
EXPO_PACKAGER_HOSTNAME=<твой-pod>.preview.emergentagent.com
EXPO_USE_FAST_RESOLVER=1
METRO_CACHE_ROOT=/tmp/metro-cache
EOF

# 4. Установить Python deps
/root/.venv/bin/pip install -r /app/backend/requirements.txt

# 5. Frontend deps (Expo + web-app + admin)
cd /app/frontend && yarn install
cd /app/web-app  && yarn install
cd /app/admin    && yarn install

# 6. Поднять сервисы
sudo supervisorctl restart backend
sudo supervisorctl restart expo

# 7. (Опционально) Поднять web-app + admin вручную
cd /app/frontend && nohup bash multi-launch.sh > /tmp/multi.log 2>&1 &

# 8. Seed test-данные
cd /app/backend
DB_NAME=auuuurot_database /root/.venv/bin/python seed_inspector.py
DB_NAME=auuuurot_database /root/.venv/bin/python seed_inspector_jobs.py
# … другие seed-скрипты при необходимости

# 9. Smoke-test
curl -s http://localhost:8001/api/health
# → {"status":"ok","db":"connected","nestjs":"disabled"}
```

**Время:** 5-7 минут (зависит от скорости yarn install).

---

## 4. Bootstrap локально / на VPS

```bash
# 1. Установить системные зависимости (Ubuntu/Debian)
sudo apt-get update && sudo apt-get install -y \
    python3.11 python3.11-venv python3-pip \
    mongodb redis-server \
    nodejs npm git poppler-utils

# 2. Установить Node 20 (если нет)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# 3. Установить yarn classic
sudo npm install -g yarn@1.22.22

# 4. Запустить MongoDB и Redis
sudo systemctl start mongod redis-server

# 5. Клонировать репозиторий
git clone https://github.com/aliyalens1-stack/A-Search-2.0.git /opt/auuuurot
cd /opt/auuuurot

# 6. Python venv + deps
python3.11 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt

# 7. .env файлы (см. раздел 3 выше; для VPS — указать ваш домен)
# /opt/auuuurot/backend/.env
# /opt/auuuurot/frontend/.env

# 8. Frontend deps
(cd frontend && yarn install)
(cd web-app  && yarn install)
(cd admin    && yarn install)

# 9. Запустить через скрипт (см. раздел 5)
bash scripts/bootstrap.sh --start
```

---

## 5. Скрипт `scripts/bootstrap.sh`

Универсальный bootstrap-скрипт. Команды:

| Команда | Что делает |
|---|---|
| `bash scripts/bootstrap.sh --install` | Поставить Python + Node deps |
| `bash scripts/bootstrap.sh --env` | Создать .env из шаблонов (если нет) |
| `bash scripts/bootstrap.sh --seed` | Запустить все seed-скрипты |
| `bash scripts/bootstrap.sh --start` | Поднять все сервисы (backend + multi-launch) |
| `bash scripts/bootstrap.sh --stop` | Остановить всё |
| `bash scripts/bootstrap.sh --smoke` | Smoke-тесты (curl /api/health + login) |
| `bash scripts/bootstrap.sh --all` | install + env + seed + start + smoke |

Полный текст скрипта — в файле `scripts/bootstrap.sh` (см. репозиторий).

---

## 6. Seed-данные для тестирования

После запуска backend выполнить:

```bash
cd /app/backend
export DB_NAME=auuuurot_database
export MONGO_URL=mongodb://localhost:27017

# Ключевые сиды (порядок важен)
/root/.venv/bin/python seed_inspector.py            # создать inspector-user
/root/.venv/bin/python seed_inspector_jobs.py       # 4 тестовых job'а
/root/.venv/bin/python seed_providers.py            # тестовых провайдеров
/root/.venv/bin/python seed_services.py             # каталог услуг
/root/.venv/bin/python seed_berlin_pilot.py         # полный Berlin Pilot setup
```

**Test credentials** (после seed):

| Роль | Email | Password |
|---|---|---|
| Admin | `admin@autoservice.com` | `Admin123!` |
| Customer | `customer@test.com` | `Customer123!` |
| Provider | `provider@test.com` | `Provider123!` |
| Inspector | `inspector@autoservice.com` | `Inspector123!` |

⚠️ В production — **обязательно сменить!**

---

## 7. Что и где запускается

| Сервис | Порт | Запускается через | Зачем |
|---|:---:|---|---|
| MongoDB | 27017 | supervisor `mongodb` | Основная БД |
| Redis | 6379 | (опц.) systemd | Orchestrator state |
| FastAPI Backend | 8001 | supervisor `backend` → `uvicorn server:app` | API |
| Expo dev (mobile) | 3000 (tunnel) | supervisor `expo` → `yarn expo start --tunnel` | Mobile dev + web preview |
| Expo web (static) | 3001 → `/m` | `multi-launch.sh` → `npx serve web-build` | Bundle для proxy |
| Web-app (Vite) | 3002 → `/` | `multi-launch.sh` → `yarn dev` | Public + customer + provider web |
| Admin (Vite) | 3003 → `/admin` | `multi-launch.sh` → `yarn start` | Admin panel |
| Multi-proxy | 3000 | `multi-launch.sh` → `node multi-proxy.js` | Reverse proxy |

**Важно:** в Emergent pod supervisor запускает **только Expo напрямую** (на :3000), а multi-launch ИГНОРИРУЕТСЯ. Поэтому web-app + admin нужно запускать вручную (см. раздел 3 шаг 7).

---

## 8. Проверки после деплоя (smoke)

```bash
# Health
curl -s http://localhost:8001/api/health
# → {"status":"ok","db":"connected","nestjs":"disabled"}

# System health (orchestrator + feedback)
curl -s http://localhost:8001/api/system/health
# → {"orchestratorAlive":true,"feedbackAlive":true,...}

# Admin login
TOKEN=$(curl -s -X POST http://localhost:8001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@autoservice.com","password":"Admin123!"}' \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["accessToken"])')
echo "Admin token: ${#TOKEN} chars"

# Inspector dashboard
TOKEN=$(curl -s -X POST http://localhost:8001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"inspector@autoservice.com","password":"Inspector123!"}' \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["accessToken"])')
curl -s http://localhost:8001/api/inspector/dashboard \
  -H "Authorization: Bearer $TOKEN" | python3 -m json.tool | head

# Inspection template
curl -s http://localhost:8001/api/inspections/template \
  | python3 -c 'import sys,json; d=json.load(sys.stdin); print(f"{sum(len(s[\"items\"]) for s in d[\"sections\"])} items in {len(d[\"sections\"])} sections")'
# → 60 items in 7 sections

# Mobile preview (через preview URL pod'а)
curl -s -I https://<твой-pod>.preview.emergentagent.com
# → HTTP/1.1 200 OK
```

---

## 9. Что НЕ работает «из коробки» (нужны секреты)

| Фича | Что нужно | Где взять |
|---|---|---|
| OCR VIN / одометра | `EMERGENT_LLM_KEY` в `backend/.env` | Emergent platform (Profile → Universal Key) |
| Real email (welcome, dispute, payout) | `RESEND_API_KEY` или `SENDGRID_API_KEY` | resend.com / sendgrid.com |
| Stripe (real payments) | `STRIPE_API_KEY=sk_live_...` + webhook secret | Stripe dashboard |
| Stripe Connect (Express) | `STRIPE_CONNECT_ENABLED=1` + onboarding | Stripe Connect dashboard |
| Push notifications | `EMERGENT_PUSH_KEY` + Firebase google-services.json | Firebase Console |
| Redis (orchestrator state) | Redis instance | Любой провайдер (Redis Cloud free tier ок) |

**Все эти фичи work-around'ятся** — backend не падает, просто использует mock / NO-OP fallback.

---

## 10. Очистка / полный сброс

```bash
# Остановить всё
sudo supervisorctl stop backend expo
pkill -f multi-launch || true
pkill -f "vite --port" || true

# Очистить БД (полный сброс данных!)
mongo auuuurot_database --eval "db.dropDatabase()"

# Очистить кэши
rm -rf /tmp/metro-cache
rm -rf /app/frontend/.expo
rm -rf /app/web-app/dist
rm -rf /app/admin/dist

# Re-bootstrap
bash scripts/bootstrap.sh --all
```

---

## 11. Troubleshooting

### Backend не стартует
```bash
tail -n 50 /var/log/supervisor/backend.err.log
# Если ModuleNotFoundError → pip install -r /app/backend/requirements.txt
# Если MongoDB error → sudo supervisorctl restart mongodb
```

### Expo не открывается
```bash
tail -n 50 /var/log/supervisor/expo.err.log
# Если "ngrok timeout" → подождать 30 сек или restart
# Если "Cannot read undefined body" → известная проблема expo + ngrok, обычно self-recovery
```

### Web-app / admin не открываются
**Это ожидаемо** в текущей supervisor-конфигурации. Запустить вручную:
```bash
cd /app/frontend && nohup bash multi-launch.sh > /tmp/multi.log 2>&1 &
tail -f /tmp/frontends/web-app.log
```

### MongoDB не подключается
```bash
sudo supervisorctl status mongodb
# Если STOPPED → sudo supervisorctl start mongodb
mongo --eval "db.runCommand({ping:1})"
# → { "ok" : 1 }
```

---

## 12. Production hardening (минимум)

Перед запуском на реальных клиентах:

```bash
# 1. Сменить дефолтные секреты
JWT_SECRET=$(openssl rand -hex 32)
ADMIN_PASSWORD=$(openssl rand -base64 24)
# обновить /app/backend/.env

# 2. Включить mongodump cron
echo "0 */6 * * * mongodump --db auuuurot_database --archive=/backups/dump-\$(date +\%F-\%H).gz --gzip" \
  | sudo tee -a /etc/crontab

# 3. Защитить dev-endpoints
echo 'ALLOW_DEV_SEED=0' >> /app/backend/.env

# 4. Включить Redis
docker run -d -p 6379:6379 --name redis --restart=always redis:7-alpine

# 5. Включить Stripe live
# В admin UI: Integrations → Stripe → ввести sk_live_xxx + webhook secret
```

---

_Документ актуален на 2026-06-01. См. также `docs/audit/DEEP_ARCHITECTURE_AUDIT_2026_06_01.md` для понимания, что в коде сейчас работает, а что нет._
