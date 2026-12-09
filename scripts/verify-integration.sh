#!/usr/bin/env bash
# LendLoop integration verification (task 14.4).
#
# Calls every Convex HTTP route signed, unsigned, tampered and stale, using the same HMAC scheme as
# n8n (design D7): X-LendLoop-Signature = "sha256=" + hex(HMAC_SHA256(secret, "<ts>.<METHOD>.<path>.<body>")).
#
# Required env:
#   CONVEX_SITE_URL         e.g. https://happy-animal-123.convex.site (the .site origin, not .cloud)
#   CONVEX_INBOUND_SECRET   same value as the Convex deployment env var of that name
# Optional env:
#   VERIFY_LOAN_ID          id of a seeded loan (npx convex run seed:run); enables the created/duplicate
#                           idempotency checks ("double reminder run") on /n8n/automation-event
#
# Notes: the secret is never printed. openssl receives it on its command line, so run this on a
# trusted dev/CI machine only (it is visible in `ps` for the duration of each signature).
# Exit code: 0 when every check passes, 1 otherwise.
set -euo pipefail

: "${CONVEX_SITE_URL:?set CONVEX_SITE_URL (the https://<deployment>.convex.site origin)}"
: "${CONVEX_INBOUND_SECRET:?set CONVEX_INBOUND_SECRET}"
command -v openssl >/dev/null || { echo "openssl is required" >&2; exit 2; }
command -v curl >/dev/null || { echo "curl is required" >&2; exit 2; }

BASE="${CONVEX_SITE_URL%/}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
PASS=0
FAIL=0
RUN_ID="verify-$(date +%s)-$$"

# Paths mirror convex/lib/contracts.ts (HTTP_PATHS); headers mirror HEADERS.
P_OVERDUE="/n8n/overdue-loans"
P_EVENT="/n8n/automation-event"
P_ERROR="/n8n/workflow-error"
P_CLERK="/clerk-webhook"

sign() { # ts method path body -> "sha256=<hex>"
  local mac
  mac="$(printf '%s' "$1.$2.$3.$4" | openssl dgst -sha256 -hmac "$CONVEX_INBOUND_SECRET" -r | cut -d' ' -f1)"
  printf 'sha256=%s' "$mac"
}

# request METHOD PATH BODY TS SIG -> prints the HTTP status; the response body is saved to $TMP/body
request() {
  local method="$1" path="$2" body="$3" ts="$4" sig="$5"
  local -a args=(-sS -o "$TMP/body" -w '%{http_code}' -X "$method" "$BASE$path" --max-time 20)
  if [ -n "$ts" ]; then args+=(-H "X-LendLoop-Timestamp: $ts"); fi
  if [ -n "$sig" ]; then args+=(-H "X-LendLoop-Signature: $sig"); fi
  if [ "$method" = "POST" ]; then args+=(-H 'Content-Type: application/json' --data-binary "$body"); fi
  # Write-backs must repeat the body's idempotency key in X-Idempotency-Key (contracts HEADERS), as n8n does.
  if [[ "$body" =~ \"idempotencyKey\":\"([^\"]*)\" ]]; then args+=(-H "X-Idempotency-Key: ${BASH_REMATCH[1]}"); fi
  curl "${args[@]}" || true
}

check() { # description expectedRegex actualStatus
  if [[ "$3" =~ ^($2)$ ]]; then
    PASS=$((PASS + 1)); printf '  ok    %-62s %s\n' "$1" "$3"
  else
    FAIL=$((FAIL + 1)); printf '  FAIL  %-62s got %s, want %s\n' "$1" "${3:-none}" "$2"
  fi
}

check_body() { # description fixedSubstring
  if grep -q -F -- "$2" "$TMP/body"; then
    PASS=$((PASS + 1)); printf '  ok    %s\n' "$1"
  else
    FAIL=$((FAIL + 1)); printf '  FAIL  %s (response lacked %s)\n' "$1" "$2"
  fi
}

post_signed() { # path body -> status
  local ts
  ts="$(date +%s)"
  request POST "$1" "$2" "$ts" "$(sign "$ts" POST "$1" "$2")"
}

DENY='401|403'
NOW="$(date +%s)"
TAMPERED="sha256=$(printf '%064d' 0)"

echo "== $P_OVERDUE (GET) =="
check "unsigned request is rejected" "$DENY" "$(request GET "$P_OVERDUE" "" "" "")"
check "timestamp without signature is rejected" "$DENY" "$(request GET "$P_OVERDUE" "" "$NOW" "")"
check "garbage signature is rejected" "$DENY" "$(request GET "$P_OVERDUE" "" "$NOW" "sha256=deadbeef")"
SIG="$(sign "$NOW" GET "$P_OVERDUE" "")"
check "tampered signature is rejected" "$DENY" "$(request GET "$P_OVERDUE" "" "$NOW" "$TAMPERED")"
check "signature for another path is rejected" "$DENY" "$(request GET "$P_OVERDUE" "" "$NOW" "$(sign "$NOW" GET "$P_EVENT" "")")"
check "signature for another method is rejected" "$DENY" "$(request GET "$P_OVERDUE" "" "$NOW" "$(sign "$NOW" POST "$P_OVERDUE" "")")"
OLD=$((NOW - 3600))
check "stale timestamp (1h old, valid MAC) is rejected" "$DENY" "$(request GET "$P_OVERDUE" "" "$OLD" "$(sign "$OLD" GET "$P_OVERDUE" "")")"
check "non-integer timestamp is rejected" "$DENY" "$(request GET "$P_OVERDUE" "" "abc" "$SIG")"
check "valid signed request succeeds" "200" "$(request GET "$P_OVERDUE" "" "$NOW" "$SIG")"
check_body "response carries the contract fields" '"loans"'
FIRST="$(tr -d ' \n' < "$TMP/body")"
NOW2="$(date +%s)"
check "second reminder-read run succeeds" "200" "$(request GET "$P_OVERDUE" "" "$NOW2" "$(sign "$NOW2" GET "$P_OVERDUE" "")")"
SECOND="$(tr -d ' \n' < "$TMP/body")"
# Reading the overdue list is side-effect free: both runs list the same loans (generatedAt differs).
LOANS_1="$(printf '%s' "$FIRST" | sed 's/.*"loans":\(\[.*\]\).*/\1/')"
LOANS_2="$(printf '%s' "$SECOND" | sed 's/.*"loans":\(\[.*\]\).*/\1/')"
if [ "$LOANS_1" = "$LOANS_2" ]; then
  PASS=$((PASS + 1)); echo "  ok    both overdue reads returned the same loans"
else
  FAIL=$((FAIL + 1)); echo "  FAIL  overdue reads differ between runs"
fi

echo "== $P_EVENT (POST) =="
LOAN_ID="${VERIFY_LOAN_ID:-missing}"
EVENT_BODY="{\"idempotencyKey\":\"reminder:$LOAN_ID:$(date -u +%F)\",\"loanId\":\"$LOAN_ID\",\"kind\":\"reminder\",\"status\":\"sent\",\"channel\":\"mock\"}"
check "unsigned request is rejected" "$DENY" "$(request POST "$P_EVENT" "$EVENT_BODY" "" "")"
check "tampered signature is rejected" "$DENY" "$(request POST "$P_EVENT" "$EVENT_BODY" "$NOW" "$TAMPERED")"
check "body changed after signing is rejected" "$DENY" "$(request POST "$P_EVENT" "$EVENT_BODY" "$NOW" "$(sign "$NOW" POST "$P_EVENT" '{"idempotencyKey":"other"}')")"
if [ -n "${VERIFY_LOAN_ID:-}" ]; then
  check "signed write-back is accepted" "200" "$(post_signed "$P_EVENT" "$EVENT_BODY")"
  check "replayed write-back (double reminder run) is accepted" "200" "$(post_signed "$P_EVENT" "$EVENT_BODY")"
  check_body "second run is reported as a duplicate, not a second send" '"duplicate"'
else
  echo "  skip  idempotent write-back checks (set VERIFY_LOAN_ID to a seeded loan id)"
  check "signed call with an unknown loan passes auth (rejected on content)" "200|400|404|422" "$(post_signed "$P_EVENT" "$EVENT_BODY")"
fi

echo "== $P_ERROR (POST) =="
ERR_BODY="{\"idempotencyKey\":\"n8n-error:$RUN_ID\",\"workflowName\":\"verify\",\"executionId\":\"$RUN_ID\",\"lastNodeExecuted\":\"verify\",\"message\":\"integration verification\"}"
check "unsigned request is rejected" "$DENY" "$(request POST "$P_ERROR" "$ERR_BODY" "" "")"
check "tampered signature is rejected" "$DENY" "$(request POST "$P_ERROR" "$ERR_BODY" "$NOW" "$TAMPERED")"
check "signed error report is accepted" "200" "$(post_signed "$P_ERROR" "$ERR_BODY")"
check "replayed error report is accepted" "200" "$(post_signed "$P_ERROR" "$ERR_BODY")"
check_body "replay is reported as a duplicate" '"duplicate"'
check "signed malformed JSON is a client error, not a 5xx" "400|422" "$(post_signed "$P_ERROR" '{not json')"

echo "== $P_CLERK (POST, Svix-signed by Clerk, not by us) =="
check "unsigned webhook is rejected with 401" "401" "$(request POST "$P_CLERK" '{"type":"user.created","data":{}}' "" "")"
FORGED="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 -X POST "$BASE$P_CLERK" -H 'Content-Type: application/json' \
  -H 'svix-id: msg_verify' -H "svix-timestamp: $NOW" -H 'svix-signature: v1,AAAA' --data-binary '{"type":"user.created","data":{}}' || true)"
check "forged Svix signature is rejected with 401" "401" "$FORGED"

echo "== unknown route =="
check "unknown path is 404" "404" "$(request GET "/n8n/does-not-exist" "" "$NOW" "$SIG")"

echo
echo "passed: $PASS  failed: $FAIL"
[ "$FAIL" -eq 0 ]
