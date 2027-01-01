#!/bin/sh
# Entry point for the EXISTING private management scheduler or startup hook.
# This does not register a cron job, purchase a runner, or create any token.
# Set env using the same private facility currently used by pro-cycle.mjs.
set -eu
cd "$(dirname "$0")/.."
: "${CLOUDFLARE_ACCOUNT_ID:?existing D1 account ID required}"
: "${POKECA_D1_ID:?existing D1 database ID required}"
: "${CLOUDFLARE_API_TOKEN:?existing scoped token required}"
: "${POKECA_EVIDENCE_DIR:?existing private evidence directory required}"
[ "${POKECA_FREE_D1:-}" = 1 ] || { echo 'free D1 configuration required' >&2; exit 1; }
[ "${POKECA_PRO_APPROVAL:-}" = enabled ] || { echo 'existing approval authorization required' >&2; exit 1; }
# No args = a single scheduled check. --watch for the one existing live
# management process. Do not leave a legacy un-fenced process running.
case "${1:-}" in
  '') exec node research/shared-learning/durable-cycle.mjs --activate ;;
  --watch) exec node research/shared-learning/durable-cycle.mjs --activate --watch ;;
  *) echo 'use no argument or --watch' >&2; exit 1 ;;
esac
