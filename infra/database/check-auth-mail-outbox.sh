#!/usr/bin/env sh
set -eu
# psql TLS form C (infra/database/psql-tls.sh).
. "$(dirname -- "$0")/psql-tls.sh"

usage() {
  cat <<'USAGE'
Usage: infra/database/check-auth-mail-outbox.sh [--dry-run]

Reads AuthMailOutboxEvent read-only on the migration connection before the API
deploy document rolls out, by the Auth stage the document read from the ingress:
  closed  fails when a row was created at or after AUTH_MAIL_OUTBOX_CLOSED_SINCE.
          With signup, login and password reset closed no auth mail row is
          expected; a dispatcher that cannot send ends a row as FAILED or
          UNKNOWN, so the check counts every status. Rows created before that
          time (while Auth was open) are counted by status and do not stop.
  open    prints the row count by mail kind, status and provider error category
          and passes (rows are the normal result of open signup and login).
Output has counts and enum values only (no address, id or payload).
Required env:
  MIGRATION_DATABASE_URL
  AUTH_MAIL_OUTBOX_STAGE         closed | open
  AUTH_MAIL_OUTBOX_CLOSED_SINCE  (closed) UTC time YYYY-MM-DDTHH:MM:SSZ
Optional:
  DB_GRANT_SCHEMA                target schema (default: public)
USAGE
}

fail() {
  echo "$1" >&2
  exit "${2:-1}"
}

dry_run=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --)
      shift
      continue
      ;;
    --dry-run)
      dry_run=true
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      exit 64
      ;;
  esac
  shift
done

schema="${DB_GRANT_SCHEMA:-public}"
case "$schema" in
  ''|*[!A-Za-z0-9_]*) fail 'invalid identifier env: DB_GRANT_SCHEMA' 64 ;;
esac

if [ -z "${MIGRATION_DATABASE_URL:-}" ]; then
  fail 'missing required env: MIGRATION_DATABASE_URL' 64
fi

stage="${AUTH_MAIL_OUTBOX_STAGE:-}"
since="${AUTH_MAIL_OUTBOX_CLOSED_SINCE:-}"
case "$stage" in
  closed)
    # The value goes into the SQL text, so only this exact shape is accepted.
    case "$since" in
      [0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]:[0-5][0-9]Z) ;;
      *) fail 'invalid env: AUTH_MAIL_OUTBOX_CLOSED_SINCE must be YYYY-MM-DDTHH:MM:SSZ' 64 ;;
    esac
    ;;
  open) ;;
  *) fail 'invalid env: AUTH_MAIL_OUTBOX_STAGE must be closed or open' 64 ;;
esac

if [ "$dry_run" = true ]; then
  if [ "$stage" = closed ]; then
    echo "dry-run: would count AuthMailOutboxEvent rows in schema $schema created at or after $since read-only using MIGRATION_DATABASE_URL and fail unless 0"
  else
    echo "dry-run: would print AuthMailOutboxEvent row counts by kind, status and category in schema $schema read-only using MIGRATION_DATABASE_URL"
  fi
  exit 0
fi

if ! command -v psql >/dev/null 2>&1; then
  fail 'missing required command: psql' 69
fi

table="\"$schema\".\"AuthMailOutboxEvent\""
read_only() {
  db_psql "$MIGRATION_DATABASE_URL" -X -q -A -t -F ' ' -v ON_ERROR_STOP=1 \
    -c 'SET default_transaction_read_only = on' -c "$1"
}
# Grouped counts: one line per mail kind, status and provider error category (enum values and a count only).
grouped() {
  read_only "SELECT 'mailKind=' || kind || ' status=' || state || ' category=' || category || ' count=' || rows FROM (SELECT \"mailKind\"::text AS kind, status::text AS state, coalesce(\"providerErrorCategory\", 'none') AS category, count(*) AS rows FROM $table $1 GROUP BY 1, 2, 3) AS grouped ORDER BY 1" ||
    fail 'failed check: MIGRATION_DATABASE_URL cannot read AuthMailOutboxEvent' 1
}

if [ "$stage" = open ]; then
  lines="$(grouped '')"
  echo "auth mail outbox stage=open (rows do not stop the deploy)"
  if [ -n "$lines" ]; then printf '%s\n' "$lines" | sed 's/^/auth mail outbox row /'; fi
  exit 0
fi

counts="$(read_only "SELECT count(*) FILTER (WHERE \"createdAt\" >= TIMESTAMPTZ '$since'), count(*) FILTER (WHERE \"createdAt\" < TIMESTAMPTZ '$since') FROM $table")" ||
  fail 'failed check: MIGRATION_DATABASE_URL cannot read AuthMailOutboxEvent' 1
after="${counts% *}"
before="${counts#* }"
case "$after$before" in
  ''|*[!0-9]*) fail 'failed check: unexpected AuthMailOutboxEvent count output' 1 ;;
esac
if [ "$before" != 0 ]; then
  lines="$(grouped "WHERE \"createdAt\" < TIMESTAMPTZ '$since'")"
  echo "auth mail outbox stage=closed since=$since: $before rows from before Auth closed (not a stop)"
  printf '%s\n' "$lines" | sed 's/^/auth mail outbox earlier row /'
fi
if [ "$after" = 0 ]; then
  echo "auth mail outbox stage=closed since=$since: no row since Auth closed"
  exit 0
fi
lines="$(grouped "WHERE \"createdAt\" >= TIMESTAMPTZ '$since'")"
printf '%s\n' "$lines" | sed 's/^/auth mail outbox closed-stage row /' >&2
fail "auth mail outbox has $after rows created since Auth closed ($since); stop before rollout (see the API stage deploy runbook)" 1
