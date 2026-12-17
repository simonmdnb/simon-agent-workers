#!/usr/bin/env bash
# Health check for the agent tracker database. Read-only. Exit 0 = all checks pass, 1 = at least one failed.
#   db/doctor.sh
# Checks: container running and healthy, server version 17, published port bound to 127.0.0.1 only,
# migrations applied and unchanged, login roles exist with the expected attributes, role grants hold
# (writer has no DDL, event is append-only for it, reader cannot write tracker data), last backup age.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

FAILS=0
ok()   { printf 'ok    %s\n' "$*"; }
bad()  { printf 'FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }
warn() { printf 'warn  %s\n' "$*"; }

# 1. container and health
state="$(docker inspect -f '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}nohealth{{end}}' "$TRACKER_CONTAINER" 2>/dev/null || true)"
case "$state" in
  "true healthy") ok "container $TRACKER_CONTAINER running, healthy" ;;
  "")             bad "container $TRACKER_CONTAINER does not exist"; echo "doctor: $FAILS failed"; exit 1 ;;
  *)              bad "container state: $state" ;;
esac

# 2. version
ver="$(docker exec "$TRACKER_CONTAINER" psql -X -At -U postgres -d postgres -c "SHOW server_version" 2>/dev/null || true)"
case "$ver" in 17.*) ok "postgres $ver" ;; *) bad "postgres version '$ver' (want 17.x)" ;; esac

# 3. port bound to loopback only
binds="$(docker inspect -f '{{range $p, $b := .NetworkSettings.Ports}}{{range $b}}{{.HostIp}}:{{.HostPort}} {{end}}{{end}}' "$TRACKER_CONTAINER" 2>/dev/null)"
if [ -z "${binds// /}" ]; then
  bad "no published port"
elif printf '%s\n' $binds | grep -qv '^127\.0\.0\.1:'; then
  bad "port exposed beyond loopback: $binds"
else
  ok "published on loopback only: $binds"
fi

# 4. migrations (checksums compared with the files)
if applied="$(psql_as tracker_owner -At -F '|' -c "SELECT id, checksum FROM tracker.schema_migrations ORDER BY id" 2>/dev/null)"; then
  n=0; drift=0
  while IFS='|' read -r aid asum; do
    [ -n "$aid" ] || continue
    n=$((n + 1))
    f="$DB_DIR/migrations/$aid.sql"
    if [ ! -f "$f" ] || [ "$(sha256_of "$f")" != "$asum" ]; then drift=$((drift + 1)); bad "migration $aid: file missing or changed"; fi
  done <<< "$applied"
  [ "$drift" -eq 0 ] && ok "$n migrations applied, checksums match"
  pending=0
  for f in "$DB_DIR"/migrations/*.sql; do
    printf '%s\n' "$applied" | cut -d'|' -f1 | grep -qx "$(basename "$f" .sql)" || pending=$((pending + 1))
  done
  [ "$pending" -eq 0 ] && ok "no pending migrations" || bad "$pending pending migration(s): run db/migrate.sh"
else
  bad "cannot read tracker.schema_migrations as tracker_owner (roles or migrations missing?)"
fi

# 5. roles and grants (run as the roles themselves, inside rolled-back transactions)
roles="$(docker exec "$TRACKER_CONTAINER" psql -X -At -U postgres -d postgres -c \
  "SELECT string_agg(rolname, ',' ORDER BY rolname) FROM pg_roles WHERE rolname IN ('tracker_owner','tracker_writer','tracker_reader') AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole" 2>/dev/null)"
[ "$roles" = "tracker_owner,tracker_reader,tracker_writer" ] && ok "roles: login, no superuser/createdb/createrole" || bad "roles check: got '$roles'"

denied() {  # denied <role> <sql>: pass when the statement is refused
  local out
  if out="$(printf 'BEGIN;\n%s\nROLLBACK;\n' "$2" | psql_as "$1" -v ON_ERROR_STOP=1 2>&1)"; then return 1; fi
  printf '%s' "$out" | grep -Eqi 'permission denied|append-only|must be owner'
}
denied tracker_writer "CREATE TABLE tracker.doctor_probe (x int);" && ok "writer cannot run DDL" || bad "writer can run DDL"
denied tracker_writer "UPDATE tracker.event SET type = type;"      && ok "writer cannot update event"  || bad "writer can update event"
denied tracker_writer "DELETE FROM tracker.event;"                 && ok "writer cannot delete event"  || bad "writer can delete event"
denied tracker_reader "INSERT INTO tracker.event (actor_kind, type) VALUES ('system','doctor.probe');" && ok "reader cannot write tracker data" || bad "reader can write tracker data"
denied tracker_reader "CREATE TABLE tracker.doctor_probe (x int);" && ok "reader cannot run DDL in tracker" || bad "reader can run DDL in tracker"

# 6. backups (placeholder until the backup script exists: S7). Looks for the newest dump in the backup dir.
BACKUP_DIR="${TRACKER_BACKUP_DIR:-$HOME/Backups/agent-tracker}"
newest="$(ls -t "$BACKUP_DIR"/*.dump 2>/dev/null | head -n1 || true)"
if [ -z "$newest" ]; then
  warn "no backup found in $BACKUP_DIR (backup job not built yet, see RUNBOOK.md)"
else
  age_h=$(( ( $(date +%s) - $(stat -f %m "$newest") ) / 3600 ))
  [ "$age_h" -le 26 ] && ok "last backup ${age_h}h old" || warn "last backup ${age_h}h old (older than 26h)"
fi

echo "doctor: $FAILS failed"
[ "$FAILS" -eq 0 ]
