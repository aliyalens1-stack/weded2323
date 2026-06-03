#!/bin/bash
# ╔═══════════════════════════════════════════════════════════════════╗
# ║  A-Search 2.0 — Bootstrap script (Emergent pod edition)          ║
# ║  Single entrypoint for full / partial deployment.                 ║
# ║                                                                   ║
# ║  Usage:                                                            ║
# ║    bash scripts/bootstrap.sh --all       # full sequence          ║
# ║    bash scripts/bootstrap.sh --update    # pull + rebuild + reload║
# ║    bash scripts/bootstrap.sh --help      # show commands          ║
# ║                                                                   ║
# ║  See also: /app/DEPLOY.md (single source of truth).               ║
# ╚═══════════════════════════════════════════════════════════════════╝

set -e

APP_DIR="${APP_DIR:-/app}"
REPO_URL="${REPO_URL:-https://github.com/aliyalens1-stack/A-Search-2.0.git}"
PYTHON="${PYTHON:-/root/.venv/bin/python}"
PIP="${PIP:-/root/.venv/bin/pip}"
DB_NAME="${DB_NAME:-auuuurot_database}"
MONGO_URL="${MONGO_URL:-mongodb://localhost:27017}"
PREVIEW_HOST="${PREVIEW_HOST:-search-mobile.preview.emergentagent.com}"

c_red()   { printf "\033[31m%s\033[0m\n" "$*"; }
c_green() { printf "\033[32m%s\033[0m\n" "$*"; }
c_yellow(){ printf "\033[33m%s\033[0m\n" "$*"; }
c_blue()  { printf "\033[34m%s\033[0m\n" "$*"; }

step()    { c_blue ">>> $*"; }
ok()      { c_green "    ✓ $*"; }
warn()    { c_yellow "    ⚠ $*"; }
err()     { c_red "    ✗ $*"; }

# ───────────────────────────────────────────────────────────────────
# cmd_sync : clone repo (first time) or pull latest. Preserves .env.
# ───────────────────────────────────────────────────────────────────
cmd_sync() {
    step "Syncing source from $REPO_URL"

    # Cache .env files so they survive sync
    mkdir -p /tmp/env-cache
    [ -f "$APP_DIR/backend/.env" ] && cp "$APP_DIR/backend/.env" /tmp/env-cache/backend.env
    [ -f "$APP_DIR/frontend/.env" ] && cp "$APP_DIR/frontend/.env" /tmp/env-cache/frontend.env

    # Workspace for clone
    TMP_SRC="/tmp/asearch-sync-$$"
    git clone --depth 1 "$REPO_URL" "$TMP_SRC" 2>&1 | tail -3

    # Rsync each surface (preserves node_modules / dist)
    for surface in backend frontend web-app admin shared docs memory scripts; do
        if [ -d "$TMP_SRC/$surface" ]; then
            mkdir -p "$APP_DIR/$surface"
            rsync -a --delete \
                --exclude='node_modules' \
                --exclude='dist' \
                --exclude='.expo' \
                --exclude='__pycache__' \
                --exclude='.env' \
                --exclude='.metro-cache' \
                --exclude='*.pyc' \
                "$TMP_SRC/$surface/" "$APP_DIR/$surface/"
            ok "$surface synced"
        fi
    done

    # Restore .env
    [ -f /tmp/env-cache/backend.env ]  && cp /tmp/env-cache/backend.env  "$APP_DIR/backend/.env"
    [ -f /tmp/env-cache/frontend.env ] && cp /tmp/env-cache/frontend.env "$APP_DIR/frontend/.env"

    rm -rf "$TMP_SRC"
    ok "source sync complete"
}

# ───────────────────────────────────────────────────────────────────
# cmd_install : python + 3× node deps (frontend, web-app, admin)
# ───────────────────────────────────────────────────────────────────
cmd_install() {
    step "Installing Python dependencies"
    if [ ! -f "$APP_DIR/backend/requirements.txt" ]; then
        err "$APP_DIR/backend/requirements.txt not found — run --sync first"
        return 1
    fi
    "$PIP" install -q -r "$APP_DIR/backend/requirements.txt"
    ok "backend deps installed ($(grep -c '^[^#]' $APP_DIR/backend/requirements.txt) pkgs)"

    step "Installing Node deps (frontend/Expo)"
    (cd "$APP_DIR/frontend" && yarn install --silent --network-timeout 600000)
    ok "frontend deps installed"

    if [ -d "$APP_DIR/web-app" ]; then
        step "Installing Node deps (web-app/Vite) — sequential to avoid yarn-cache collisions"
        (cd "$APP_DIR/web-app" && rm -f package-lock.json && yarn install --silent --network-timeout 600000)
        ok "web-app deps installed"
    fi

    if [ -d "$APP_DIR/admin" ]; then
        step "Installing Node deps (admin/Vite)"
        (cd "$APP_DIR/admin" && rm -f package-lock.json && yarn install --silent --network-timeout 600000)
        ok "admin deps installed"
    fi
}

# ───────────────────────────────────────────────────────────────────
# cmd_build : vite build for web-app + admin (creates dist/)
# ───────────────────────────────────────────────────────────────────
cmd_build() {
    if [ -d "$APP_DIR/web-app" ]; then
        step "Building web-app (Vite → $APP_DIR/web-app/dist)"
        (cd "$APP_DIR/web-app" && yarn build 2>&1 | tail -5)
        ok "web-app dist built ($(du -sh $APP_DIR/web-app/dist 2>/dev/null | awk '{print $1}'))"
    fi

    if [ -d "$APP_DIR/admin" ]; then
        step "Building admin (Vite → $APP_DIR/admin/dist)"
        (cd "$APP_DIR/admin" && yarn build 2>&1 | tail -5)
        ok "admin dist built ($(du -sh $APP_DIR/admin/dist 2>/dev/null | awk '{print $1}'))"
    fi
}

# ───────────────────────────────────────────────────────────────────
# cmd_env : generate .env from defaults (idempotent — never overwrite)
# ───────────────────────────────────────────────────────────────────
cmd_env() {
    step "Generating .env files (won't overwrite existing)"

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
EMERGENT_LLM_KEY=""
# RESEND_API_KEY="..."     # uncomment for real email
EOF
        ok "backend/.env generated (JWT_SECRET=$(echo $JWT_SECRET | head -c 16)...)"
    else
        warn "backend/.env already exists — preserved"
    fi

    if [ ! -f "$APP_DIR/frontend/.env" ]; then
        cat > "$APP_DIR/frontend/.env" << EOF
EXPO_PUBLIC_BACKEND_URL=https://${PREVIEW_HOST}
EXPO_TUNNEL_SUBDOMAIN=${PREVIEW_HOST%%.*}
EXPO_PACKAGER_PROXY_URL=https://${PREVIEW_HOST}
EXPO_PACKAGER_HOSTNAME=${PREVIEW_HOST}
EXPO_USE_FAST_RESOLVER=1
METRO_CACHE_ROOT=/tmp/metro-cache
EOF
        ok "frontend/.env generated"
    else
        warn "frontend/.env already exists — preserved"
    fi
}

# ───────────────────────────────────────────────────────────────────
# cmd_seed : run every seed_*.py in backend/
# ───────────────────────────────────────────────────────────────────
cmd_seed() {
    step "Running seed scripts"
    cd "$APP_DIR/backend"
    export DB_NAME MONGO_URL

    # Critical first (admin/inspector accounts), then enrichment
    SEEDS=(
        seed_inspector.py
        seed_inspector_jobs.py
        seed_providers.py
        seed_services.py
        seed_marketplace_enrichment.py
        seed_bonn_providers.py
        seed_provider_trust.py
        seed_service_marketplace.py
        seed_customer_engagement.py
        seed_regional_providers.py
        seed_berlin_pilot.py
        seed_stage2_cities.py
    )

    for script in "${SEEDS[@]}"; do
        if [ -f "$script" ]; then
            echo "    → $script"
            "$PYTHON" "$script" 2>&1 | tail -2 | sed 's/^/      /'
        fi
    done
    ok "seeding done"
}

# ───────────────────────────────────────────────────────────────────
# cmd_start : supervisor backend + expo (no multi-launch in pod)
# ───────────────────────────────────────────────────────────────────
cmd_start() {
    step "Starting services via supervisor"

    if ! command -v supervisorctl &> /dev/null; then
        err "supervisorctl not found — not in Emergent pod?"
        return 1
    fi

    sudo supervisorctl restart backend 2>&1 | sed 's/^/    /'
    sudo supervisorctl restart expo 2>&1 | sed 's/^/    /'
    ok "supervisor: backend + expo restarted"

    step "Waiting for backend health"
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

# ───────────────────────────────────────────────────────────────────
# cmd_stop : stop services
# ───────────────────────────────────────────────────────────────────
cmd_stop() {
    step "Stopping services"
    if command -v supervisorctl &> /dev/null; then
        sudo supervisorctl stop backend expo 2>&1 | sed 's/^/    /' || true
    fi
    ok "stopped"
}

# ───────────────────────────────────────────────────────────────────
# cmd_status : supervisor status + endpoint summary
# ───────────────────────────────────────────────────────────────────
cmd_status() {
    step "Service status"
    supervisorctl status 2>&1 | sed 's/^/    /'

    echo ""
    step "Health endpoints"
    for path in /api/health /api/inspections/template /api/cities /api/web-app/ /api/admin-panel/; do
        CODE=$(curl -s -o /dev/null -w "%{http_code}" "http://localhost:8001$path")
        if [ "$CODE" = "200" ]; then
            ok "$path → $CODE"
        else
            warn "$path → $CODE"
        fi
    done
}

# ───────────────────────────────────────────────────────────────────
# cmd_logs : tail backend + expo
# ───────────────────────────────────────────────────────────────────
cmd_logs() {
    step "Recent backend logs (last 30 lines, excluding Redis spam)"
    tail -100 /var/log/supervisor/backend.err.log 2>/dev/null | grep -v "Redis unavailable" | tail -30
    echo ""
    step "Recent expo logs (last 20 lines)"
    tail -20 /var/log/supervisor/expo.out.log 2>/dev/null
}

# ───────────────────────────────────────────────────────────────────
# cmd_smoke : curl-based smoke tests
# ───────────────────────────────────────────────────────────────────
cmd_smoke() {
    step "Running smoke tests"

    echo -n "    GET /api/health ... "
    HEALTH=$(curl -sf http://localhost:8001/api/health || echo "FAIL")
    if echo "$HEALTH" | grep -q '"status":"ok"'; then c_green "OK"; else c_red "FAIL"; echo "$HEALTH"; return 1; fi

    echo -n "    POST /api/auth/login (admin) ... "
    LOGIN=$(curl -sf -X POST http://localhost:8001/api/auth/login \
        -H "Content-Type: application/json" \
        -d '{"email":"admin@autoservice.com","password":"Admin123!"}' || echo "FAIL")
    echo "$LOGIN" | grep -q '"accessToken"' && c_green "OK" || { c_red "FAIL"; echo "$LOGIN"; return 1; }

    echo -n "    POST /api/auth/login (inspector) ... "
    INSP=$(curl -sf -X POST http://localhost:8001/api/auth/login \
        -H "Content-Type: application/json" \
        -d '{"email":"inspector@autoservice.com","password":"Inspector123!"}' || echo "FAIL")
    echo "$INSP" | grep -q '"accessToken"' && c_green "OK" || c_yellow "SKIP"

    echo -n "    GET /api/inspections/template ... "
    TPL=$(curl -sf http://localhost:8001/api/inspections/template || echo "FAIL")
    if echo "$TPL" | grep -q '"sections"'; then
        c_green "OK"
        COUNT=$(echo "$TPL" | "$PYTHON" -c 'import sys,json; d=json.load(sys.stdin); print(sum(len(s["items"]) for s in d["sections"]),"items in",len(d["sections"]),"sections")')
        echo "      → $COUNT"
    else c_red "FAIL"; fi

    echo -n "    GET /api/web-app/ (Vite SPA) ... "
    WP=$(curl -sf -o /dev/null -w "%{http_code}" http://localhost:8001/api/web-app/)
    [ "$WP" = "200" ] && c_green "OK ($WP)" || c_yellow "MISSING ($WP — run --build)"

    echo -n "    GET /api/admin-panel/ (Admin SPA) ... "
    AD=$(curl -sf -o /dev/null -w "%{http_code}" http://localhost:8001/api/admin-panel/)
    [ "$AD" = "200" ] && c_green "OK ($AD)" || c_yellow "MISSING ($AD — run --build)"

    echo -n "    GET / (Expo web) ... "
    EX=$(curl -sf -o /dev/null -w "%{http_code}" http://localhost:3000/)
    [ "$EX" = "200" ] && c_green "OK ($EX)" || c_yellow "EXPO not ready ($EX)"

    ok "smoke tests done"
}

# ───────────────────────────────────────────────────────────────────
# cmd_reset : nuke node_modules + dist (does NOT touch .env/.git)
# ───────────────────────────────────────────────────────────────────
cmd_reset() {
    step "Resetting build artifacts (preserves .env and source)"
    for surface in frontend web-app admin; do
        if [ -d "$APP_DIR/$surface/node_modules" ]; then
            rm -rf "$APP_DIR/$surface/node_modules"
            ok "$surface/node_modules removed"
        fi
        if [ -d "$APP_DIR/$surface/dist" ]; then
            rm -rf "$APP_DIR/$surface/dist"
            ok "$surface/dist removed"
        fi
    done
    rm -rf "$APP_DIR/frontend/.expo" "$APP_DIR/frontend/.metro-cache" 2>/dev/null || true
    ok "reset complete — run --install + --build to rebuild"
}

# ───────────────────────────────────────────────────────────────────
# cmd_all : full sequence (idempotent)
# ───────────────────────────────────────────────────────────────────
cmd_all() {
    cmd_env
    cmd_install
    cmd_build
    cmd_start
    cmd_seed
    cmd_smoke
    print_summary
}

# ───────────────────────────────────────────────────────────────────
# cmd_update : "pull + rebuild + reload" — used for ongoing changes
# ───────────────────────────────────────────────────────────────────
cmd_update() {
    cmd_sync
    cmd_install
    cmd_build
    cmd_start
    cmd_smoke
    print_summary
}

print_summary() {
    echo ""
    c_green "═════════════════════════════════════════════"
    c_green "  ✅  Deployment complete"
    c_green ""
    c_green "  📱 Mobile (Expo):   https://${PREVIEW_HOST}/"
    c_green "  🌐 Web-app SPA:     https://${PREVIEW_HOST}/api/web-app/"
    c_green "  ⚙️  Admin SPA:       https://${PREVIEW_HOST}/api/admin-panel/"
    c_green "  🔌 Backend API:     https://${PREVIEW_HOST}/api/health"
    c_green ""
    c_green "  Test credentials:"
    c_green "    admin@autoservice.com     / Admin123!"
    c_green "    inspector@autoservice.com / Inspector123!"
    c_green ""
    c_green "  Next steps:           bash scripts/bootstrap.sh --help"
    c_green "═════════════════════════════════════════════"
}

usage() {
    cat << EOF
╔═══════════════════════════════════════════════════════════════╗
║  A-Search 2.0 — Bootstrap (Emergent pod)                      ║
╚═══════════════════════════════════════════════════════════════╝

Usage:
    bash scripts/bootstrap.sh [COMMAND]

Lifecycle commands (typical order):
    --sync       Pull latest source from GitHub (preserves .env)
    --env        Generate .env files (never overwrites)
    --install    Install Python + 3× Node deps (frontend / web-app / admin)
    --build      Vite build for web-app + admin → dist/
    --start      Supervisor restart: backend + expo + wait for health
    --seed       Run all seed_*.py scripts (admin, inspector, marketplace…)
    --smoke      Curl smoke tests (health, login, template, SPAs)

One-shots:
    --all        env → install → build → start → seed → smoke
    --update     sync → install → build → start → smoke   (для апдейтов)
    --stop       Stop backend + expo
    --status     supervisor status + endpoint summary
    --logs       Tail backend + expo logs (filtered)
    --reset      rm -rf node_modules + dist (preserves .env, .git)

Environment variables:
    APP_DIR        (default: /app)
    REPO_URL       (default: github.com/aliyalens1-stack/A-Search-2.0)
    PREVIEW_HOST   (default: search-mobile.preview.emergentagent.com)
    PYTHON / PIP   (default: /root/.venv/bin/python, .../pip)
    DB_NAME        (default: auuuurot_database)
    MONGO_URL      (default: mongodb://localhost:27017)

Examples:
    bash scripts/bootstrap.sh --all       # first deployment
    bash scripts/bootstrap.sh --update    # pull latest + rebuild
    bash scripts/bootstrap.sh --build     # only rebuild Vite SPAs
    bash scripts/bootstrap.sh --status    # check what's running

Convenience wrapper: /app/deploy.sh  (delegates to this script).
Single source of truth doc: /app/DEPLOY.md
EOF
}

case "${1:-}" in
    --sync)    cmd_sync ;;
    --install) cmd_install ;;
    --build)   cmd_build ;;
    --env)     cmd_env ;;
    --seed)    cmd_seed ;;
    --start)   cmd_start ;;
    --stop)    cmd_stop ;;
    --status)  cmd_status ;;
    --logs)    cmd_logs ;;
    --smoke)   cmd_smoke ;;
    --reset)   cmd_reset ;;
    --all)     cmd_all ;;
    --update)  cmd_update ;;
    -h|--help|"") usage ;;
    *)
        err "Unknown command: $1"
        usage
        exit 1
        ;;
esac
