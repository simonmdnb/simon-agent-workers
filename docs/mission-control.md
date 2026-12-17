# Mission Control

One screen for the agent team: tickets, agents, PRs, limits, metrics, live activity. Runs on your machine.

## Run it

From the repo root. Docker must be running.

```bash
npm install        # once
npm run dev        # builds the contract, starts Postgres (docker), the API on :4100, the web app on :5173
```

Open http://localhost:5173. Press `Cmd+K` for the command palette.

| Script | What it does |
|---|---|
| `npm run dev` | contract in watch mode, API, web, after `db:up` |
| `npm run build` | builds contract, API, web |
| `npm run typecheck` | checks the generated files are current, then type-checks every workspace |
| `npm test` | same check, then runs every workspace's tests |
| `npm run gen` / `gen:check` | regenerate / verify the files generated from `shared/schemas` |
| `npm run db:up` / `db:down` | start / stop the Postgres container |

## Layout

```
apps/web            React + Vite + TanStack Query
apps/api            Fastify API, ingestor, Postgres repository
packages/contract   types and zod schemas generated from shared/schemas, plus the API wire types
shared/schemas      the single source of truth for state and report shapes
```

One npm workspace root, one lockfile. Apps import `@mc/contract`; nothing is typed twice.

## How it works

```
state files (written by scripts/lead.py and the agents)
        |  StateSource (file layout lives only in apps/api/src/state-source.ts)
        v
   Ingestor ---- diff ----> Repository (interface) ---> PostgresRepository
        |                        ^
        | SSE /api/stream        | REST /api/*
        v                        |
   apps/web  <-------------------+
```

- The state files stay the source of truth. The API never writes them. Settings changes call `python3 scripts/lead.py set <name> <value>`, so range checks are the same as from Slack.
- Postgres holds what the files cannot: the event history, metrics and your saved dashboard layout.
- `Repository` (`apps/api/src/store/repository.ts`) is the only way the API touches storage. Postgres is the one implementation.
- `StateSource` is the only place that knows where state lives on disk. A change of layout (for example `tasks/<TICKET>/`) is a change to `FileStateSource` alone.
- `EventSource` (`apps/api/src/event-source.ts`) is the slot for an event log written by the Lead. None is implemented yet; the ingestor already accepts a list of them.
- The API binds to 127.0.0.1 and only allows the local web origin.

## The contract package

`packages/contract/scripts/generate.mjs` reads `shared/schemas/*.json` and writes `packages/contract/src/generated/` (TypeScript types and zod schemas). The output is committed. `npm run gen:check` fails when it is stale, and `typecheck`, `test`, `build` and `dev` run it first. After editing a schema, run `npm run gen` and commit the result.

It generates structural rules only (types, enums, required fields, patterns, ranges). Cross-field rules (`allOf`, `if/then`) stay with `scripts/lead.py` and `scripts/validate-state.sh`. The generator fails on any schema keyword it does not know, so a new keyword forces a decision.

## Configure

- Overview: **Customize** to drag, resize, add and remove widgets. Saved to Postgres. **Reset** restores the default.
- Settings: team limits, theme, accent, density, motion.
- Environment (all optional, set in your shell, see `.env.example`): `PORT`, `HOST`, `DATABASE_URL`, `REPO_ROOT`, `WEB_ORIGINS`.

Postgres listens on **5433**, because 5432 is used by the `trustpoint-postgres` container.

## Add a widget

1. Write a component in `apps/web/src/components/widgets/`.
2. Register it in `registry.tsx`.
3. Add its key to `WIDGET_KEYS` in `packages/contract/src/dashboard.ts`.
