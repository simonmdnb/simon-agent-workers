# Shared helpers for the db/ scripts. Source it, do not run it.
# Every name can be overridden by the environment; the defaults are the production values.
# (The overrides exist so the scripts can be tested against a throwaway container.)

TRACKER_CONTAINER="${TRACKER_CONTAINER:-agent-tracker-pg}"
TRACKER_DB="${TRACKER_DB:-tracker}"
TRACKER_PORT="${TRACKER_PG_PORT:-5434}"
TRACKER_KEYCHAIN_SERVICE="${TRACKER_KEYCHAIN_SERVICE:-agent-tracker-pg}"
DB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

die() { echo "ERROR: $*" >&2; exit 1; }

# Keychain account names. `postgres` is the container superuser, used only for init and doctor.
TRACKER_SECRET_NAMES="postgres tracker_owner tracker_writer tracker_reader"

secret_get() {  # secret_get <name>; prints the password, nothing else
  security find-generic-password -s "$TRACKER_KEYCHAIN_SERVICE" -a "$1" -w 2>/dev/null \
    || die "no Keychain entry '$1' in service '$TRACKER_KEYCHAIN_SERVICE'. Run db/secrets.sh init"
}

# Superuser over the container's local socket. No password on the socket inside the container;
# only someone who can already run `docker exec` gets here.
psql_super() { docker exec -i "$TRACKER_CONTAINER" psql -X -q -U postgres "$@"; }

# Role over TCP inside the container with its Keychain password (scram-sha-256).
# The password travels in the environment of the docker CLI (`-e PGPASSWORD` without a value),
# never in an argument list, so it does not show up in `ps`.
psql_as() {  # psql_as <role> <psql args...>
  local role="$1"; shift
  PGPASSWORD="$(secret_get "$role")" \
    docker exec -i -e PGPASSWORD "$TRACKER_CONTAINER" \
    psql -X -q -h 127.0.0.1 -U "$role" -d "$TRACKER_DB" "$@"
}

require_container() {
  docker inspect -f '{{.State.Running}}' "$TRACKER_CONTAINER" 2>/dev/null | grep -q true \
    || die "container '$TRACKER_CONTAINER' is not running. Start it with db/up.sh"
}

sha256_of() { shasum -a 256 "$1" | cut -d' ' -f1; }
