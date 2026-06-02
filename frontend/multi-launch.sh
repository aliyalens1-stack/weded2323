#!/bin/bash
# Multi-frontend launcher. Runs:
#   - Vite web-app  on :3002 (default route)
#   - Expo web      on :3001 (mounted at /m)
#   - Vite admin    on :3003 (mounted at /admin)
#   - Reverse proxy on :3000 (exposed via preview URL)
#
# Started by supervisor's `frontend` program (yarn start in /app/frontend).
# Kills children on SIGTERM/SIGINT (supervisor stop).

set -e
LOG_DIR=/tmp/frontends
mkdir -p "$LOG_DIR"

# Kill any leftover children from previous starts (ports 3001-3003) so we
# don't end up with N instances fighting for the same ports.
pkill -f "vite --port 3002" 2>/dev/null || true
pkill -f "vite --port 3003" 2>/dev/null || true
pkill -f "expo start --web --port 3001" 2>/dev/null || true
pkill -f "multi-proxy.js" 2>/dev/null || true
sleep 1

cleanup() {
  echo "[multi-launch] received stop signal, killing children..."
  jobs -p | xargs -r kill 2>/dev/null || true
  wait 2>/dev/null || true
  exit 0
}
trap cleanup SIGTERM SIGINT

echo "[multi-launch] starting web-app (Vite) on :3002"
( cd /app/web-app && yarn dev --port 3002 --host 0.0.0.0 ) \
  > "$LOG_DIR/web-app.log" 2>&1 &

echo "[multi-launch] starting admin (Vite) on :3003"
( cd /app/admin && yarn start --port 3003 --host 0.0.0.0 ) \
  > "$LOG_DIR/admin.log" 2>&1 &

echo "[multi-launch] starting Expo web (static export) on :3001 mounted at /m"
( cd /app/frontend && npx serve web-build --listen 3001 --no-clipboard --cors ) \
  > "$LOG_DIR/expo.log" 2>&1 &

# Wait a couple of seconds so child servers can bind before proxy starts.
sleep 3

echo "[multi-launch] starting reverse proxy on :3000"
node /app/frontend/multi-proxy.js &

# Reap children: wait for any to exit, then stop the rest.
wait -n
echo "[multi-launch] a child exited; tearing down siblings"
cleanup
