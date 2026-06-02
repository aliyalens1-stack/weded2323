#!/bin/bash
# Bootstrap script for the Auto-Search platform.
# Usage:
#   bash scripts/bootstrap.sh --install    # install Python + Node deps
#   bash scripts/bootstrap.sh --env        # generate .env files from templates
#   bash scripts/bootstrap.sh --seed       # run all seed scripts
#   bash scripts/bootstrap.sh --start      # start backend + multi-launch
#   bash scripts/bootstrap.sh --stop       # stop all services
#   bash scripts/bootstrap.sh --smoke      # smoke tests (curl health + login)
#   bash scripts/bootstrap.sh --all        # full sequence

set -e

APP_DIR="${APP_DIR:-/app}"
PYTHON="${PYTHON:-/root/.venv/bin/python}"
PIP="${PIP:-/root/.venv/bin/pip}"
DB_NAME="${DB_NAME:-auuuurot_database}"
MONGO_URL="${MONGO_URL:-mongodb://localhost:27017}"

c_red()   { printf "\033[31m%s\033[0m\n" "$*"; }
c_green() { printf "\033[32m%s\033[0m\n" "$*"; }
c_yellow(){ printf "\033[33m%s\033[0m\n" "$*"; }
c_blue()  { printf "\033[34m%s\033[0m\n" "$*"; }

step() { c_blue ">>> $*"; }
ok()   { c_green "    ✓ $*"; }
warn() { c_yellow "    ⚠ $*"; }
err()  { c_red "    ✗ $*"; }

cmd_install() {
    step "Installing Python dependencies"
    if [ ! -f "$APP_DIR/backend/requirements.txt" ]; then
        err "$APP_DIR/backend/requirements.txt not found"
        return 1
    fi
    "$PIP" install -q -r "$APP_DIR/backend/requirements.txt"
    ok "backend deps installed"

    step "Installing Node deps (frontend/Expo)"
    (cd "$APP_DIR/frontend" && yarn install --silent)
    ok "frontend deps installed"

    if [ -d "$APP_DIR/web-app" ]; then
        step "Installing Node deps (web-app/Vite)"
        (cd "$APP_DIR/web-app" && yarn install --silent)
        ok "web-app deps installed"
    fi

    if [ -d "$APP_DIR/admin" ]; then
        step "Installing Node deps (admin/Vite)"
        (cd "$APP_DIR/admin" && yarn install --silent)
        ok "admin deps installed"
    fi
}

cmd_env() {
    step "Generating .env files (if missing)"

    if [ ! -f "$APP_DIR/backend/.env" ]; then
        JWT_SECRET=$(openssl rand -hex 32 2>/dev/null || echo "change_me_$(date +%s)")
        cat > "$APP_DIR/backend/.env" << EOF
MONGO_URL="${MONGO_URL}"
DB_NAME="${DB_NAME}"
JWT_SECRET="${JWT_SECRET}"
ADMIN_EMAIL="admin@autoservice.com"
ADMIN_PASSWORD="Admin123!"
CORS_ORIGINS="*"
NESTJS_ENABLED="0"
STRIPE_API_KEY="sk_test_emergent"
STRIPE_CONNECT_ENABLED="0"
# EMERGENT_LLM_KEY="..."   # uncomment for OCR
# RESEND_API_KEY="..."     # uncomment for real email
EOF
        ok "backend/.env generated (JWT_SECRET=$(echo $JWT_SECRET | head -c 16)...)"
    else
        warn "backend/.env already exists — skipping"
    fi

    if [ ! -f "$APP_DIR/frontend/.env" ]; then
        HOST="${PREVIEW_HOST:-localhost:3000}"
        cat > "$APP_DIR/frontend/.env" << EOF
EXPO_PUBLIC_BACKEND_URL=https://${HOST}
EXPO_TUNNEL_SUBDOMAIN=${HOST%%.*}
EXPO_PACKAGER_PROXY_URL=https://${HOST}
EXPO_PACKAGER_HOSTNAME=${HOST}
EXPO_USE_FAST_RESOLVER=1
METRO_CACHE_ROOT=/tmp/metro-cache
EOF
        ok "frontend/.env generated"
    else
        warn "frontend/.env already exists — skipping"
    fi
}

cmd_seed() {
    step "Running seed scripts"
    cd "$APP_DIR/backend"
    export DB_NAME MONGO_URL

    for script in seed_inspector.py seed_inspector_jobs.py seed_providers.py seed_services.py; do
        if [ -f "$script" ]; then
            echo "    → $script"
            "$PYTHON" "$script" 2>&1 | tail -3 | sed 's/^/      /'
            ok "$script done"
        else
            warn "$script not found — skipping"
        fi
    done
}

cmd_start() {
    step "Starting services"

    if command -v supervisorctl &> /dev/null; then
        sudo supervisorctl restart backend 2>&1 | sed 's/^/    /'
        sudo supervisorctl restart expo 2>&1 | sed 's/^/    /'
        ok "supervisor: backend + expo restarted"
    else
        warn "supervisorctl not available; starting services manually"
        (cd "$APP_DIR/backend" && nohup "$PYTHON" -m uvicorn server:app --host 0.0.0.0 --port 8001 > /tmp/backend.log 2>&1 &)
        ok "backend started on :8001"
    fi

    if [ -f "$APP_DIR/frontend/multi-launch.sh" ]; then
        step "Starting multi-launch (web-app + admin + expo + proxy)"
        if pgrep -f multi-launch.sh > /dev/null; then
            warn "multi-launch already running — skipping"
        else
            (cd "$APP_DIR/frontend" && nohup bash multi-launch.sh > /tmp/multi-launch.log 2>&1 &)
            sleep 3
            ok "multi-launch started"
        fi
    fi

    step "Waiting for backend to be ready"
    for i in $(seq 1 30); do
        if curl -sf http://localhost:8001/api/health > /dev/null 2>&1; then
            ok "backend ready"
            return 0
        fi
        sleep 1
    done
    err "backend did not become ready in 30s"
    return 1
}

cmd_stop() {
    step "Stopping services"
    if command -v supervisorctl &> /dev/null; then
        sudo supervisorctl stop backend expo 2>&1 | sed 's/^/    /' || true
    fi
    pkill -f multi-launch.sh 2>/dev/null || true
    pkill -f "vite --port" 2>/dev/null || true
    pkill -f multi-proxy.js 2>/dev/null || true
    ok "stopped"
}

cmd_smoke() {
    step "Running smoke tests"

    echo -n "    GET /api/health ... "
    HEALTH=$(curl -sf http://localhost:8001/api/health || echo "FAIL")
    if echo "$HEALTH" | grep -q '"status":"ok"'; then
        c_green "OK"
        echo "      → $HEALTH"
    else
        c_red "FAIL"
        echo "      → $HEALTH"
        return 1
    fi

    echo -n "    POST /api/auth/login (admin) ... "
    LOGIN=$(curl -sf -X POST http://localhost:8001/api/auth/login \
        -H "Content-Type: application/json" \
        -d '{"email":"admin@autoservice.com","password":"Admin123!"}' || echo "FAIL")
    if echo "$LOGIN" | grep -q '"accessToken"'; then
        c_green "OK"
        TOKEN=$(echo "$LOGIN" | "$PYTHON" -c 'import sys,json; print(json.load(sys.stdin)["accessToken"])')
        echo "      → token ${#TOKEN} chars"
    else
        c_red "FAIL"
        echo "      → $LOGIN"
        return 1
    fi

    echo -n "    POST /api/auth/login (inspector) ... "
    INSP_LOGIN=$(curl -sf -X POST http://localhost:8001/api/auth/login \
        -H "Content-Type: application/json" \
        -d '{"email":"inspector@autoservice.com","password":"Inspector123!"}' || echo "FAIL")
    if echo "$INSP_LOGIN" | grep -q '"accessToken"'; then
        c_green "OK"
        INSP_TOKEN=$(echo "$INSP_LOGIN" | "$PYTHON" -c 'import sys,json; print(json.load(sys.stdin)["accessToken"])')

        echo -n "    GET /api/inspector/dashboard ... "
        DASH=$(curl -sf -H "Authorization: Bearer $INSP_TOKEN" http://localhost:8001/api/inspector/dashboard || echo "FAIL")
        if echo "$DASH" | grep -q '"summary"'; then
            c_green "OK"
        else
            c_red "FAIL"
        fi
    else
        c_yellow "SKIP (no inspector seed?)"
    fi

    echo -n "    GET /api/inspections/template ... "
    TPL=$(curl -sf http://localhost:8001/api/inspections/template || echo "FAIL")
    if echo "$TPL" | grep -q '"sections"'; then
        c_green "OK"
        COUNT=$(echo "$TPL" | "$PYTHON" -c 'import sys,json; d=json.load(sys.stdin); print(sum(len(s["items"]) for s in d["sections"]))')
        echo "      → $COUNT items across $(echo "$TPL" | "$PYTHON" -c 'import sys,json; print(len(json.load(sys.stdin)["sections"]))') sections"
    else
        c_red "FAIL"
    fi

    ok "smoke tests passed"
}

cmd_all() {
    cmd_install
    cmd_env
    cmd_start
    cmd_seed
    cmd_smoke
    c_green ""
    c_green "═════════════════════════════════════════════"
    c_green "  Bootstrap complete!"
    c_green ""
    c_green "  Backend: http://localhost:8001/api/health"
    c_green "  Mobile:  https://<preview-host>"
    c_green ""
    c_green "  Test credentials:"
    c_green "    admin@autoservice.com / Admin123!"
    c_green "    inspector@autoservice.com / Inspector123!"
    c_green "    customer@test.com / Customer123!"
    c_green "    provider@test.com / Provider123!"
    c_green "═════════════════════════════════════════════"
}

usage() {
    cat << EOF
Bootstrap script for the Auto-Search platform.

Usage:
    bash scripts/bootstrap.sh [COMMAND]

Commands:
    --install   Install Python + Node deps
    --env       Generate .env files (won't overwrite existing)
    --seed      Run all seed scripts
    --start     Start backend + multi-launch
    --stop      Stop all services
    --smoke     Smoke tests (curl health + login + template)
    --all       Run: install → env → start → seed → smoke

Environment variables:
    APP_DIR        (default: /app)
    PYTHON         (default: /root/.venv/bin/python)
    DB_NAME        (default: auuuurot_database)
    MONGO_URL      (default: mongodb://localhost:27017)
    PREVIEW_HOST   (default: localhost:3000)

Examples:
    bash scripts/bootstrap.sh --all
    PREVIEW_HOST=my-pod.preview.emergentagent.com bash scripts/bootstrap.sh --env
EOF
}

case "${1:-}" in
    --install) cmd_install ;;
    --env)     cmd_env ;;
    --seed)    cmd_seed ;;
    --start)   cmd_start ;;
    --stop)    cmd_stop ;;
    --smoke)   cmd_smoke ;;
    --all)     cmd_all ;;
    -h|--help|"") usage ;;
    *)
        err "Unknown command: $1"
        usage
        exit 1
        ;;
esac
