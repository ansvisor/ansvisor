#!/usr/bin/env bash
# Try Ansvisor on your own computer with one command.
#
#   bash scripts/quickstart.sh            # set up, build and run (Ctrl-C stops it)
#   bash scripts/quickstart.sh --detach   # same, but return once it answers
#   bash scripts/quickstart.sh --stop     # stop the app and the local database
#
# What it does:
#   1. Starts a local Supabase in Docker and loads every migration plus the
#      demo data in supabase/seed.sql (a sample brand with prompts, answers,
#      competitors and AI traffic).
#   2. Writes web/.env.local and server/.env for that local database, unless
#      they already exist (QUICKSTART_FORCE=1 backs them up and rewrites them).
#   3. Installs, builds and starts the web app (http://localhost:3000) and the
#      API server (http://localhost:8080).
#
# No AI or tracking keys are needed to look around: the demo data is already
# there. Add keys to the two .env files later to track your own brand.
# Sign in with demo@ansvisor.local / demo123.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE="$ROOT/.quickstart"
WEB_PORT=3000
API_PORT=8080
SUPABASE="npx --yes supabase@2"

say() { printf '\033[1m==> %s\033[0m\n' "$*"; }
fail() {
  printf '\033[31mError: %s\033[0m\n' "$*" >&2
  exit 1
}

stop_app() {
  for name in web server; do
    if [ -f "$STATE/$name.pid" ]; then
      kill "$(cat "$STATE/$name.pid")" 2>/dev/null || true
      rm -f "$STATE/$name.pid"
    fi
  done
}

if [ "${1:-}" = "--stop" ]; then
  stop_app
  (cd "$ROOT" && $SUPABASE stop) || true
  say "Stopped."
  exit 0
fi
DETACH=0
[ "${1:-}" = "--detach" ] && DETACH=1

# --- 1. Check what's needed -------------------------------------------------
command -v docker >/dev/null || fail "Docker is required for the local database: https://docs.docker.com/get-docker/"
docker info >/dev/null 2>&1 || fail "Docker is installed but not running. Start Docker and try again."
command -v node >/dev/null || fail "Node.js 20 or newer is required: https://nodejs.org/"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || fail "Node.js 20 or newer is required (found $(node -v))."
if ! command -v yarn >/dev/null; then
  command -v corepack >/dev/null || fail "Yarn is required: npm install -g yarn"
  corepack enable >/dev/null 2>&1 || fail "Yarn is required: npm install -g yarn (or run 'corepack enable' as admin)"
fi
command -v openssl >/dev/null || fail "openssl is required."
for port in $WEB_PORT $API_PORT; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
    fail "Port $port is already in use. Stop what runs there and try again."
  fi
done
mkdir -p "$STATE"

# --- 2. Local database with demo data ----------------------------------------
cd "$ROOT"
say "Starting the local database (the first run downloads the Supabase images)"
$SUPABASE start -x logflare,vector,edge-runtime,imgproxy,supavisor
say "Loading migrations and demo data"
$SUPABASE db reset

STATUS="$($SUPABASE status -o env)"
read_status() { printf '%s\n' "$STATUS" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" | head -1; }
API_URL="$(read_status API_URL)"
ANON_KEY="$(read_status ANON_KEY)"
SERVICE_ROLE_KEY="$(read_status SERVICE_ROLE_KEY)"
[ -n "$API_URL" ] && [ -n "$ANON_KEY" ] && [ -n "$SERVICE_ROLE_KEY" ] ||
  fail "Could not read the local database's URL and keys from 'supabase status'."

# --- 3. Env files ------------------------------------------------------------
write_env() {
  local file="$1" body="$2"
  if [ -f "$file" ]; then
    if [ "${QUICKSTART_FORCE:-0}" = "1" ]; then
      cp "$file" "$file.bak.$(date +%Y%m%d%H%M%S)"
    else
      say "Keeping your existing ${file#"$ROOT"/} (QUICKSTART_FORCE=1 rewrites it, with a backup)"
      return
    fi
  fi
  printf '%s\n' "$body" >"$file"
  say "Wrote ${file#"$ROOT"/}"
}

write_env "$ROOT/web/.env.local" "# Written by scripts/quickstart.sh for the local database.
NEXT_PUBLIC_SUPABASE_URL=$API_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
NEXT_PUBLIC_APP_URL=http://localhost:$WEB_PORT
NEXT_PUBLIC_API_URL=http://localhost:$API_PORT
NEXT_PUBLIC_IS_CLOUD=false
ANSVISOR_ENCRYPTION_KEY=$(openssl rand -base64 32)"

write_env "$ROOT/server/.env" "# Written by scripts/quickstart.sh for the local database.
PORT=$API_PORT
SUPABASE_URL=$API_URL
SUPABASE_ANON_KEY=$ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
ALLOWED_ORIGINS=http://localhost:$WEB_PORT
IS_CLOUD=false"

# --- 4. Install, build, run --------------------------------------------------
say "Installing the API server"
(cd server && npm ci --no-audit --no-fund)
say "Installing the web app"
(cd web && yarn install --frozen-lockfile --non-interactive)
say "Building the web app (a few minutes the first time)"
# Next.js needs more than Node's default 2 GB heap to build the app.
# QUICKSTART_NODE_MEMORY (MB) changes it.
(cd web && NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS="--max-old-space-size=${QUICKSTART_NODE_MEMORY:-4096}" yarn build)

say "Starting the app"
(cd server && NODE_ENV=production exec node src/server.js) >"$STATE/server.log" 2>&1 &
echo $! >"$STATE/server.pid"
(cd web && NEXT_TELEMETRY_DISABLED=1 exec yarn start -p "$WEB_PORT") >"$STATE/web.log" 2>&1 &
echo $! >"$STATE/web.pid"

for _ in $(seq 1 90); do
  if curl -fs -o /dev/null "http://localhost:$WEB_PORT/sign-in"; then
    break
  fi
  sleep 2
done
curl -fs -o /dev/null "http://localhost:$WEB_PORT/sign-in" ||
  { stop_app; fail "The web app did not answer. See .quickstart/web.log and .quickstart/server.log."; }

cat <<EOF

  Ansvisor is running.

    Open      http://localhost:$WEB_PORT
    Sign in   demo@ansvisor.local / demo123

  Logs are in .quickstart/. Stop everything with: bash scripts/quickstart.sh --stop
  To track your own brand, add an AI provider and a Cloro or Anakin key to
  server/.env (see server/.env.example), then restart.

EOF

if [ "$DETACH" = "1" ]; then
  exit 0
fi
trap 'echo; stop_app; say "Stopped the app. The local database keeps running: bash scripts/quickstart.sh --stop"; exit 0' INT TERM
wait
