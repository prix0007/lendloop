#!/usr/bin/env bash
# LendLoop web (Next.js standalone) on Fly.io. Full walkthrough: docs/PRODUCTION.md section 14.
#
#   scripts/fly-web.sh setup     create the Fly app (no machines yet, so no cost)
#   scripts/fly-web.sh secrets   set CLERK_SECRET_KEY on Fly (hidden prompt, or piped: pbpaste | scripts/fly-web.sh secrets)
#   scripts/fly-web.sh deploy    build on Fly's builder and deploy (billing starts with the first machine)
#   scripts/fly-web.sh domain    attach lendloop.prix0007.dev and print the DNS records Fly needs
#   scripts/fly-web.sh status    machine status, cert status and a header check
#
# Settings (env): FLY_APP (default lendloop-web), FLY_ORG (default lendloop), FLY_REGION (default iad),
#                 APP_DOMAIN (default lendloop.prix0007.dev).
# Public build values (env, or deploy/fly/web/.env.build which is git-ignored):
#   NEXT_PUBLIC_CONVEX_URL             https://<prod-deployment>.convex.cloud
#   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY  pk_live_... (production Clerk instance)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="$ROOT/deploy/fly/web"
APP="${FLY_APP:-lendloop-web}"
ORG="${FLY_ORG:-lendloop}"
REGION="${FLY_REGION:-iad}"
DOMAIN="${APP_DOMAIN:-lendloop.prix0007.dev}"

die() { echo "error: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "$1 is not installed"; }

load_build_env() {
  if [ -f "$DIR/.env.build" ]; then
    set -a
    # shellcheck disable=SC1091
    . "$DIR/.env.build"
    set +a
  fi
  [[ "${NEXT_PUBLIC_CONVEX_URL:-}" =~ ^https://[a-z0-9-]+\.convex\.cloud$ ]] \
    || die "NEXT_PUBLIC_CONVEX_URL must be https://<deployment>.convex.cloud"
  [[ "${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-}" =~ ^pk_(live|test)_[A-Za-z0-9=]+$ ]] \
    || die "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY must be a Clerk publishable key"
  if [[ "$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY" == pk_test_* ]]; then
    echo "warning: pk_test_ is a Clerk development key; production should use pk_live_" >&2
  fi
}

cmd_setup() {
  need fly
  if fly status --app "$APP" >/dev/null 2>&1; then
    echo "Fly app '$APP' already exists."
  else
    fly apps create "$APP" --org "$ORG"
  fi
}

cmd_secrets() {
  need fly
  local key
  if [ -t 0 ]; then
    read -r -s -p "CLERK_SECRET_KEY (input hidden): " key; echo
  else
    # Piped in (e.g. `pbpaste | scripts/fly-web.sh secrets`) when no terminal is available.
    IFS= read -r key || true
    key="${key//[[:space:]]/}"
  fi
  [[ "$key" =~ ^sk_(live|test)_[A-Za-z0-9]+$ ]] || die "that does not look like a Clerk secret key"
  printf 'CLERK_SECRET_KEY=%s\n' "$key" | fly secrets import --app "$APP" --stage
  unset key
  echo "Staged CLERK_SECRET_KEY on '$APP' (applied on next deploy)."
}

cmd_deploy() {
  need fly
  load_build_env
  cd "$ROOT"
  fly deploy . \
    --app "$APP" \
    --config "$DIR/fly.toml" \
    --dockerfile "$DIR/Dockerfile" \
    --ignorefile "$DIR/.dockerignore" \
    --primary-region "$REGION" \
    --build-arg "NEXT_PUBLIC_CONVEX_URL=$NEXT_PUBLIC_CONVEX_URL" \
    --build-arg "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"
  echo "Deployed: https://$APP.fly.dev"
}

cmd_domain() {
  need fly
  fly certs add "$DOMAIN" --app "$APP" || true
  fly certs setup "$DOMAIN" --app "$APP"
}

cmd_status() {
  need fly; need curl
  fly status --app "$APP"
  fly certs list --app "$APP" || true
  for url in "https://$APP.fly.dev/" "https://$DOMAIN/"; do
    printf '%s -> ' "$url"
    curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$url" || printf 'unreachable'
    printf ' | csp: '
    local headers; headers="$(curl -sI --max-time 10 "$url" || true)"
    if grep -qi '^content-security-policy:' <<<"$headers"; then echo yes; else echo no; fi
  done
}

case "${1:-}" in
  setup) cmd_setup ;;
  secrets) cmd_secrets ;;
  deploy) cmd_deploy ;;
  domain) cmd_domain ;;
  status) cmd_status ;;
  *) sed -n '2,16p' "$0"; exit 1 ;;
esac
