#!/usr/bin/env bash
# LendLoop n8n on Fly.io. One always-on machine, SQLite on a 1 GB volume.
# Full walkthrough: docs/PRODUCTION.md section 13.
#
#   scripts/fly-n8n.sh setup        create the Fly app and its volume (billable from here on)
#   scripts/fly-n8n.sh secrets      generate/keep secrets in deploy/fly/n8n/.env.fly and stage them on Fly
#   scripts/fly-n8n.sh deploy       build and deploy (also applies staged secrets)
#   scripts/fly-n8n.sh import       import the committed workflows (inactive) into n8n
#   scripts/fly-n8n.sh smtp-credential  create the "LendLoop SMTP" credential (Resend settings, empty password)
#   scripts/fly-n8n.sh activate     publish (activate) the three production workflows
#   scripts/fly-n8n.sh convex-env   set the matching N8N_* secrets and webhook URL on Convex prod
#   scripts/fly-n8n.sh status       machine status and the /healthz check
#
# Settings (env): FLY_APP (default lendloop-n8n), FLY_REGION (default iad), FLY_ORG (default lendloop),
#                 CONVEX_SITE_URL (asked for on first `secrets` run if unset).
# This script never prints secret values.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="$ROOT/deploy/fly/n8n"
SECRETS_FILE="$DIR/.env.fly" # git-ignored by the .env* rule
APP="${FLY_APP:-lendloop-n8n}"
REGION="${FLY_REGION:-iad}"
ORG="${FLY_ORG:-lendloop}"
HOST="$APP.fly.dev"
WEBHOOK_PATH="webhook/lendloop-loan-event" # path of the request-notification Webhook node

die() { echo "error: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "$1 is not installed"; }
gen() { openssl rand -hex 32; }

# Read one key from the secrets file without echoing it anywhere.
get_secret() { sed -n "s/^$1=//p" "$SECRETS_FILE" | head -1; }

ensure_key() {
  local key="$1" value="$2"
  if ! grep -q "^$key=" "$SECRETS_FILE"; then
    printf '%s=%s\n' "$key" "$value" >>"$SECRETS_FILE"
    echo "  $key: generated"
  else
    echo "  $key: kept"
  fi
}

cmd_setup() {
  need fly
  if fly status --app "$APP" >/dev/null 2>&1; then
    echo "Fly app '$APP' already exists."
  else
    echo "Creating Fly app '$APP' in org '$ORG'..."
    fly apps create "$APP" --org "$ORG"
  fi
  local volumes; volumes="$(fly volumes list --app "$APP" 2>/dev/null || true)"
  if grep -q n8n_data <<<"$volumes"; then
    echo "Volume n8n_data already exists."
  else
    echo "Creating 1 GB volume n8n_data in $REGION..."
    fly volumes create n8n_data --app "$APP" --region "$REGION" --size 1 --yes
  fi
}

cmd_secrets() {
  need fly; need openssl
  umask 077
  touch "$SECRETS_FILE"
  chmod 600 "$SECRETS_FILE"
  echo "Secrets file: deploy/fly/n8n/.env.fly (mode 600, git-ignored)"
  ensure_key N8N_ENCRYPTION_KEY "$(gen)"
  ensure_key N8N_INBOUND_SECRET "$(gen)"
  ensure_key CONVEX_INBOUND_SECRET "$(gen)"
  if ! grep -q '^CONVEX_SITE_URL=' "$SECRETS_FILE"; then
    local url="${CONVEX_SITE_URL:-}"
    if [ -z "$url" ]; then read -r -p "Convex prod site URL (https://<deployment>.convex.site): " url; fi
    [[ "$url" =~ ^https://[a-z0-9-]+\.convex\.site/?$ ]] || die "expected https://<deployment>.convex.site"
    ensure_key CONVEX_SITE_URL "${url%/}"
  fi
  ensure_key SMTP_ENABLED false
  ensure_key SMTP_FROM "LendLoop <no-reply@lendloop.prix0007.dev>"
  [ "$(get_secret N8N_INBOUND_SECRET)" != "$(get_secret CONVEX_INBOUND_SECRET)" ] || die "the two HMAC secrets must differ"
  echo "Staging secrets on Fly app '$APP' (applied on next deploy)..."
  fly secrets import --app "$APP" --stage <"$SECRETS_FILE"
  echo "Done. Back up deploy/fly/n8n/.env.fly in your password manager: losing N8N_ENCRYPTION_KEY loses n8n credentials."
}

cmd_deploy() {
  need fly
  cd "$ROOT"
  fly deploy . \
    --app "$APP" \
    --config "$DIR/fly.toml" \
    --dockerfile "$DIR/Dockerfile" \
    --ignorefile "$DIR/.dockerignore" \
    --primary-region "$REGION" \
    --ha=false \
    -e "N8N_HOST=$HOST" \
    -e "WEBHOOK_URL=https://$HOST/" \
    -e "N8N_EDITOR_BASE_URL=https://$HOST/"
  echo
  echo "Deployed: https://$HOST"
  echo "NOW open https://$HOST and create the owner account before anyone else can (see PRODUCTION.md 13)."
}

cmd_import() {
  need fly
  fly ssh console --app "$APP" --user node -C "n8n import:workflow --separate --input=/workflows"
  echo "Imported (inactive). Next: '$0 smtp-credential' then '$0 activate'."
}

cmd_smtp_credential() {
  need fly; need base64
  # The workflows reference credential id "lendloop-smtp"; publishing fails until it exists.
  # No secret here: paste the Resend API key into the credential's password field in the n8n UI.
  local json='[{"id":"lendloop-smtp","name":"LendLoop SMTP","type":"smtp","data":{"user":"resend","password":"","host":"smtp.resend.com","port":465,"secure":true}}]'
  local b64; b64="$(printf '%s' "$json" | base64 | tr -d '\n')"
  fly ssh console --app "$APP" --user node \
    -C "sh -c 'echo $b64 | base64 -d > /tmp/smtp.json && n8n import:credentials --input=/tmp/smtp.json; rm -f /tmp/smtp.json'"
}

cmd_activate() {
  need fly
  # Do not use `n8n execute` over SSH to test: a second n8n process locks the SQLite database.
  local id
  for id in lendloop-error-handler lendloop-request-notification lendloop-overdue-reminders; do
    fly ssh console --app "$APP" --user node -C "n8n publish:workflow --id=$id"
  done
}

cmd_convex_env() {
  need npx
  [ -f "$SECRETS_FILE" ] || die "run 'secrets' first"
  CONVEX_ENV_TMP="$(mktemp)"
  local tmp="$CONVEX_ENV_TMP"
  # Global name so the EXIT trap still sees it after this function returns.
  trap 'rm -f "${CONVEX_ENV_TMP:-}"' EXIT
  chmod 600 "$tmp"
  {
    printf 'N8N_INBOUND_SECRET=%s\n' "$(get_secret N8N_INBOUND_SECRET)"
    printf 'CONVEX_INBOUND_SECRET=%s\n' "$(get_secret CONVEX_INBOUND_SECRET)"
    printf 'N8N_WEBHOOK_URL=https://%s/%s\n' "$HOST" "$WEBHOOK_PATH"
  } >"$tmp"
  cd "$ROOT"
  # Prefer the production deploy key in .env.convex-prod (git-ignored); otherwise the linked project's prod.
  if [ -f "$ROOT/.env.convex-prod" ]; then
    set -a
    # shellcheck disable=SC1091
    . "$ROOT/.env.convex-prod"
    set +a
    npx convex env set --from-file "$tmp" --force
  else
    npx convex env set --prod --from-file "$tmp" --force
  fi
  echo "Convex prod: N8N_INBOUND_SECRET, CONVEX_INBOUND_SECRET, N8N_WEBHOOK_URL set."
}

cmd_status() {
  need fly; need curl
  fly status --app "$APP"
  printf 'healthz: '; curl -fsS --max-time 10 "https://$HOST/healthz" || echo "unreachable"
  echo
}

case "${1:-}" in
  setup) cmd_setup ;;
  secrets) cmd_secrets ;;
  deploy) cmd_deploy ;;
  import) cmd_import ;;
  smtp-credential) cmd_smtp_credential ;;
  activate) cmd_activate ;;
  convex-env) cmd_convex_env ;;
  status) cmd_status ;;
  *) sed -n '2,17p' "$0"; exit 1 ;;
esac
