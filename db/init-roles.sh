#!/usr/bin/env bash
# One-time, idempotent: create the database and the three login roles, set their passwords from the
# Keychain, lock the database down. Safe to run again (it re-applies passwords, so it doubles as
# "rotate": change the Keychain entry first, then run this, then update clients).
#   tracker_owner   owns the schema, runs migrations (db/migrate.sh)
#   tracker_writer  scripts/lead.py: DML on tracker data, no DDL, event/note append-only
#   tracker_reader  dashboard: SELECT on tracker data, full DML on schema ui only
# Needs: container running (db/up.sh) and Keychain entries (db/secrets.sh init).
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_container

# Wait for the server (the healthcheck may still be in its start period).
for _ in $(seq 1 30); do
  docker exec "$TRACKER_CONTAINER" pg_isready -U postgres -q && break
  sleep 1
done
docker exec "$TRACKER_CONTAINER" pg_isready -U postgres -q || die "postgres is not accepting connections"

PW_OWNER="$(secret_get tracker_owner)"
PW_WRITER="$(secret_get tracker_writer)"
PW_READER="$(secret_get tracker_reader)"
case "$TRACKER_DB" in *[!a-z0-9_]*) die "TRACKER_DB must match [a-z0-9_]+" ;; esac

# Passwords go through stdin as psql variables (:'name' quotes them as literals).
# Roles first (cluster-wide), then the database, then database-level settings.
{
  printf '\\set pw_owner  %s\n' "'$PW_OWNER'"
  printf '\\set pw_writer %s\n' "'$PW_WRITER'"
  printf '\\set pw_reader %s\n' "'$PW_READER'"
  cat <<SQL
SET password_encryption = 'scram-sha-256';
SET log_statement = 'none';

SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', r)
  FROM unnest(ARRAY['tracker_owner','tracker_writer','tracker_reader']) AS r
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r)
\gexec

ALTER ROLE tracker_owner  PASSWORD :'pw_owner'  CONNECTION LIMIT 5;
ALTER ROLE tracker_writer PASSWORD :'pw_writer' CONNECTION LIMIT 10;
ALTER ROLE tracker_reader PASSWORD :'pw_reader' CONNECTION LIMIT 10;

SELECT format('CREATE DATABASE %I OWNER tracker_owner ENCODING ''UTF8''', '$TRACKER_DB')
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '$TRACKER_DB')
\gexec

REVOKE ALL ON DATABASE $TRACKER_DB FROM PUBLIC;
GRANT CONNECT ON DATABASE $TRACKER_DB TO tracker_owner, tracker_writer, tracker_reader;

ALTER ROLE tracker_owner  IN DATABASE $TRACKER_DB SET search_path = tracker, pg_catalog;
ALTER ROLE tracker_writer IN DATABASE $TRACKER_DB SET search_path = tracker, pg_catalog;
ALTER ROLE tracker_reader IN DATABASE $TRACKER_DB SET search_path = tracker, ui, pg_catalog;
ALTER ROLE tracker_writer IN DATABASE $TRACKER_DB SET statement_timeout = '10s';
ALTER ROLE tracker_writer IN DATABASE $TRACKER_DB SET lock_timeout = '3s';
ALTER ROLE tracker_reader IN DATABASE $TRACKER_DB SET statement_timeout = '10s';
SQL
} | psql_super -v ON_ERROR_STOP=1 -f -

# No one but the owner creates anything in public.
printf 'REVOKE ALL ON SCHEMA public FROM PUBLIC;\n' \
  | docker exec -i "$TRACKER_CONTAINER" psql -X -q -U postgres -d "$TRACKER_DB" -v ON_ERROR_STOP=1 -f -

unset PW_OWNER PW_WRITER PW_READER
echo "roles and database '$TRACKER_DB' ready. Next: db/migrate.sh"
