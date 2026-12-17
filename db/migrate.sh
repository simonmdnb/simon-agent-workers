#!/usr/bin/env bash
# Forward-only migration runner for the agent tracker database.
#   db/migrate.sh            apply every pending migration in db/migrations/ (as tracker_owner)
#   db/migrate.sh --plan     show applied and pending, change nothing
#
# Rules (all enforced here):
#   - one migration = one transaction (psql -1, ON_ERROR_STOP). It either fully applies or leaves nothing.
#   - tracker.schema_migrations records id and sha256 of every applied file.
#   - an applied file whose checksum changed is REFUSED (exit 1). Never edit an applied migration; add a new one.
#   - an applied migration whose file is gone is REFUSED. A pending number below the highest applied is REFUSED.
#   - re-running with nothing pending prints "nothing to do" and exits 0.
# Connects through `docker exec` into the container as tracker_owner (password from the Keychain, scram over
# TCP inside the container). Migration files must not contain BEGIN or COMMIT.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

MIG_DIR="${TRACKER_MIGRATIONS_DIR:-$DB_DIR/migrations}"
MODE="apply"
case "${1:-}" in
  "") ;;
  --plan) MODE="plan" ;;
  *) die "usage: db/migrate.sh [--plan]" ;;
esac

require_container
run_owner() { psql_as tracker_owner -v ON_ERROR_STOP=1 "$@"; }

# Bootstrap: schema and bookkeeping table (idempotent).
run_owner -c "SET client_min_messages = warning;
CREATE SCHEMA IF NOT EXISTS tracker;
CREATE TABLE IF NOT EXISTS tracker.schema_migrations (
  id         text PRIMARY KEY CHECK (id ~ '^[0-9]{3}_[a-z0-9_]+\$'),
  checksum   text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}\$'),
  applied_at timestamptz NOT NULL DEFAULT now(),
  applied_by text NOT NULL DEFAULT current_user);" >/dev/null

APPLIED="$(run_owner -At -F '|' -c "SELECT id, checksum FROM tracker.schema_migrations ORDER BY id")"
MAX_APPLIED="$(printf '%s\n' "$APPLIED" | tail -n1 | cut -d'|' -f1)"

shopt -s nullglob
FILES=("$MIG_DIR"/*.sql)
[ "${#FILES[@]}" -gt 0 ] || die "no migration files in $MIG_DIR"

# Every applied migration must still exist, unchanged.
while IFS='|' read -r aid asum; do
  [ -n "$aid" ] || continue
  f="$MIG_DIR/$aid.sql"
  [ -f "$f" ] || die "REFUSED: applied migration $aid has no file in $MIG_DIR"
  [ "$(sha256_of "$f")" = "$asum" ] || die "REFUSED: applied migration $aid was changed (checksum differs). Never edit an applied migration; add a new one."
done <<< "$APPLIED"

PENDING=()
prev=""
for f in "${FILES[@]}"; do
  base="$(basename "$f" .sql)"
  [[ "$base" =~ ^[0-9]{3}_[a-z0-9_]+$ ]] || die "bad migration file name: $base.sql (want NNN_name.sql)"
  [ "${base:0:3}" != "$prev" ] || die "duplicate migration number ${base:0:3}"
  prev="${base:0:3}"
  if ! printf '%s\n' "$APPLIED" | cut -d'|' -f1 | grep -qx "$base"; then
    if [ -n "$MAX_APPLIED" ] && [[ "$base" < "$MAX_APPLIED" ]]; then
      die "REFUSED: pending migration $base sorts before the highest applied one ($MAX_APPLIED). Forward-only: renumber it."
    fi
    if grep -Eqi '^[[:space:]]*(begin|commit|rollback)[[:space:]]*;' "$f"; then
      die "$base.sql contains BEGIN/COMMIT/ROLLBACK; the runner wraps each file in one transaction"
    fi
    PENDING+=("$f")
  fi
done

if [ "${#PENDING[@]}" -eq 0 ]; then
  echo "nothing to do ($(printf '%s\n' "$APPLIED" | grep -c .) applied)"
  exit 0
fi

if [ "$MODE" = "plan" ]; then
  echo "applied: $(printf '%s\n' "$APPLIED" | grep -c .)"
  for f in "${PENDING[@]}"; do echo "pending: $(basename "$f" .sql)"; done
  exit 0
fi

for f in "${PENDING[@]}"; do
  id="$(basename "$f" .sql)"
  sum="$(sha256_of "$f")"
  echo "applying $id ($sum)"
  {
    echo "SELECT pg_advisory_xact_lock(727401);"        # two runners cannot interleave; the PK catches a double apply
    cat "$f"
    echo
    echo "INSERT INTO tracker.schema_migrations (id, checksum) VALUES ('$id', '$sum');"
  } | run_owner -1 -f - >/dev/null
  echo "applied  $id"
done
echo "done: ${#PENDING[@]} applied"
