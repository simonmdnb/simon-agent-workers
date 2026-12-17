# Agent tracker database: runbook

The one Postgres of the agent system (META-7 design, step S1). Container `agent-tracker-pg`, Postgres 17 (alpine, pinned by digest), database `tracker`, published on `127.0.0.1:5434` only, data in the named volume `agent_tracker_pgdata`.

Roles (created by `init-roles.sh`, passwords in the macOS Keychain, service `agent-tracker-pg`):

| Role | Used by | Can |
|---|---|---|
| `tracker_owner` | `migrate.sh` | owns schema `tracker`, runs migrations. Never used by agents. |
| `tracker_writer` | `scripts/lead.py` (later) | DML on tracker data. No DDL. `event` and `note` are insert-only. Cannot change the registry tables. |
| `tracker_reader` | dashboard (later) | SELECT on schema `tracker`. Full DML and DDL in schema `ui` only. |

Passwords are never in the repo, in `.env`, or on a command line. The scripts read them from the Keychain and pass them through the environment of `docker exec`.

## First start (once)

Run from the repo root, in your own terminal:

```bash
db/secrets.sh init        # creates 4 random passwords in the Keychain, keeps existing ones
db/up.sh                  # docker compose up -d, loads the superuser password from the Keychain
db/init-roles.sh          # creates database and the 3 login roles, sets passwords, locks the database down
db/migrate.sh --plan      # shows what would be applied
db/migrate.sh             # applies db/migrations/*.sql, one transaction each
db/doctor.sh              # must end with "doctor: 0 failed"
```

The first apply of the tracker migrations needs Simon's approval (`shared/guardrails.md`, database migrations). Running these commands yourself is that approval.

## Daily

```bash
db/doctor.sh                                  # health, version, migrations, roles, loopback port, backup age
docker compose -f db/docker-compose.yml ps    # state
docker logs --tail 100 agent-tracker-pg       # logs (rotated, 5 x 10 MB)
```

The container restarts by itself (`restart: unless-stopped`) when Docker Desktop starts.

## Stop and start

```bash
docker compose -f db/docker-compose.yml stop      # stop, data stays
db/up.sh                                          # start again
```

`restart` and `stop` do not touch the volume. While the database is stopped, `lead.py` fails loudly (exit 75, ADR 0006); nothing is written anywhere else.

## Migrations

- Add `db/migrations/NNN_name.sql` with the next number. Forward-only: no down files.
- One file = one transaction. Do not write BEGIN or COMMIT in it. The runner refuses a file that does.
- Start the file with `SET LOCAL search_path = tracker, pg_catalog;`. Give every function `SET search_path = tracker, pg_catalog`.
- Grant explicitly in the same file for each new table (`tracker_reader`, `tracker_writer`). There are no default privileges, so a forgotten grant fails loudly.
- Never edit an applied file. `migrate.sh` refuses the whole run if a checksum differs, if an applied file is missing, or if a new file sorts below the highest applied one. Fix mistakes with a new migration.
- Adding an app: one migration with `INSERT` rows for `system`, `alias_type`, `ref_kind`, plus the canonicalizer module.

## Upgrade

Minor version (17.x to 17.y, same major): pull the new digest, test on a throwaway container first, then switch.

```bash
docker buildx imagetools inspect postgres:17-alpine     # note "Digest: sha256:..." of the index
# edit the digest in db/docker-compose.yml, commit it, then:
db/doctor.sh                                            # before
# take a dump first: see "Backup and restore"
db/up.sh                                                # recreates the container on the new image, same volume
db/doctor.sh                                            # after
```

Major version (17 to 18): never in place. Take a dump, start a second container on a new volume and port, restore into it, run `doctor.sh` against it, then switch ports. Postgres refuses to start on a data directory of another major version, which is the safe failure.

## Backup and restore

Status: no scheduled backup exists yet (design step S7). Until then, run this by hand before any upgrade and before the legacy import.

```bash
umask 077
mkdir -p ~/Backups/agent-tracker
docker exec agent-tracker-pg pg_dump -U postgres -d tracker -Fc --no-password \
  > ~/Backups/agent-tracker/tracker-$(date +%Y%m%d-%H%M%S).dump
ls -l ~/Backups/agent-tracker/
```

The dump holds the same data as the database: keep it outside the repo and outside any shared sync folder. `doctor.sh` warns when the newest `*.dump` there is older than 26 hours.

Restore always goes into a scratch database first, never over the live one:

```bash
docker exec agent-tracker-pg psql -U postgres -c "CREATE DATABASE tracker_restore_test OWNER tracker_owner"
docker exec -i agent-tracker-pg pg_restore -U postgres -d tracker_restore_test --exit-on-error \
  < ~/Backups/agent-tracker/tracker-<timestamp>.dump
docker exec agent-tracker-pg psql -U postgres -d tracker_restore_test -c "SELECT count(*) FROM tracker.schema_migrations"
docker exec agent-tracker-pg psql -U postgres -c "DROP DATABASE tracker_restore_test"
```

Disaster restore (volume lost): `db/secrets.sh status`, `db/up.sh`, `db/init-roles.sh`, then `pg_restore -U postgres -d tracker --exit-on-error` into the empty `tracker` database, then `db/doctor.sh`. Status of this procedure: written, not yet rehearsed (S1 verified migrations and grants only). Rehearse it once before the legacy state files are dropped.

## Rotate a password

```bash
security add-generic-password -U -s agent-tracker-pg -a tracker_writer -w "$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 36)"
db/init-roles.sh        # re-applies every password from the Keychain
```

Then restart whatever uses that role.

## Never run

| Command | Why |
|---|---|
| `docker compose down -v`, `docker volume rm agent_tracker_pgdata`, `docker volume prune` | deletes the data. There is no undo. |
| `docker system prune --volumes` | same, for every unused volume |
| Changing the port mapping to `0.0.0.0` or a bare `5434:5432` | exposes the database to the network. It must stay `127.0.0.1:` |
| Editing an applied migration | the runner refuses it; the checksum is the audit trail |
| `DROP DATABASE tracker`, `DROP SCHEMA tracker CASCADE` | data loss. Only after a verified dump, and only by Simon. |
| Connecting an agent as `tracker_owner` or `postgres` | agents use `tracker_writer` only |
| Putting a password in a file, a command argument, `.env`, a commit, or Slack | the Keychain is the only store |
| `UPDATE` or `DELETE` on `tracker.event` as superuser | the log is the audit trail. Erasure is a separate audited procedure (design section 12, S7). |

## Agent reach spike

`db/spike-agent-reach.sh` answers: can a Bash tool call inside a Claude Code agent session reach the database over TCP (`127.0.0.1:5434`) and through `docker exec`? Run it from an agent session, not from your terminal. The result decides ADR 0002 (psycopg over TCP, or `docker exec psql` with no install).

## Files

| File | Purpose |
|---|---|
| `docker-compose.yml` | the container, loopback port, volume, healthcheck, log rotation |
| `.env.example` | the only override (`TRACKER_PG_PORT`). No secrets. |
| `lib.sh`, `secrets.sh`, `up.sh` | helpers, Keychain passwords, start |
| `init-roles.sh` | database and login roles, idempotent |
| `migrate.sh`, `migrations/` | forward-only runner with checksums, and the SQL |
| `doctor.sh` | read-only health and grant checks |
| `spike-agent-reach.sh` | reach test from an agent session |
