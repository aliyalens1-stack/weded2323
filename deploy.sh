#!/bin/bash
# ╔════════════════════════════════════════════════════════════════════════╗
# ║  A-Search 2.0 — Single Entry Point Deployment Wrapper                  ║
# ║                                                                        ║
# ║  This is the ONE script another agent / dev runs.                      ║
# ║  Everything else is delegated to scripts/bootstrap.sh.                 ║
# ║                                                                        ║
# ║  Quick start:                                                          ║
# ║    ./deploy.sh                  # full first-time deploy (= --all)     ║
# ║    ./deploy.sh update           # pull latest + rebuild + reload       ║
# ║    ./deploy.sh status           # what's running where                 ║
# ║    ./deploy.sh help             # full command list                    ║
# ║                                                                        ║
# ║  See /app/DEPLOY.md for full doc.                                      ║
# ╚════════════════════════════════════════════════════════════════════════╝

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BOOTSTRAP="$APP_DIR/scripts/bootstrap.sh"

if [ ! -f "$BOOTSTRAP" ]; then
    echo "FATAL: $BOOTSTRAP not found"
    exit 1
fi

# Map short verbs → bootstrap flags
ACTION="${1:-all}"
shift || true

case "$ACTION" in
    ""|all|deploy|full) FLAG="--all" ;;
    update|pull|refresh) FLAG="--update" ;;
    sync)               FLAG="--sync" ;;
    install|deps)       FLAG="--install" ;;
    build)              FLAG="--build" ;;
    env|envs)           FLAG="--env" ;;
    seed|seeds)         FLAG="--seed" ;;
    start|up|restart)   FLAG="--start" ;;
    stop|down)          FLAG="--stop" ;;
    status|ps|info)     FLAG="--status" ;;
    logs|tail)          FLAG="--logs" ;;
    smoke|test|check)   FLAG="--smoke" ;;
    reset|clean|nuke)   FLAG="--reset" ;;
    help|--help|-h)     FLAG="--help" ;;
    *)
        echo "Unknown action: $ACTION"
        echo "Try: $0 help"
        exit 1
        ;;
esac

bash "$BOOTSTRAP" "$FLAG" "$@"
