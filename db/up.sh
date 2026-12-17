#!/usr/bin/env bash
# Start (or keep running) the tracker container. Loads the superuser password from the Keychain
# into the environment of docker compose; it is only read when the data volume is empty.
# Run `db/secrets.sh init` first.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cd "$DB_DIR"
export POSTGRES_PASSWORD
POSTGRES_PASSWORD="$(secret_get postgres)"
docker compose up -d
echo "started. Next: db/init-roles.sh (once), then db/migrate.sh"
