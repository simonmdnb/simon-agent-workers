# simon-worker-agent

A team of AI agents (Lead, Frontend Dev, Backend Dev, QA, Reviewer, Product, Designer, Architect, Maintainer) that Simon controls from one Slack channel, `#agents-team`, on the work Mac or the iPhone. One Claude Code session is the Lead. It reads Slack, spawns role agents, and reports every state change back to the channel. No server, no app: Claude Code plus the Slack, Linear and git/gh connectors already available.

Status: phases 1 to 3 are done (files, Slack channel, permission allowlist). The Lead has not been run end to end yet: do `shared/dry-run-checklist.md` before adding features. Slack only gets answers while the Lead session is running.

Where things live (one place per fact, so this file stays short):

| Fact | File |
|---|---|
| Lead behaviour: loop, commands, limits, reports, rebuild | `CLAUDE.md` |
| Message format, voice, hop guard | `shared/protocol.md` |
| Rules that override everything (approval gates, secrets, git) | `shared/guardrails.md` |
| Roles, tools and skills per role | `shared/roles.md`, `.claude/agents/*.md` |
| Facts about the system every agent reads first (`trustpoint`) | `shared/platform-context.md` |
| Digest, PR watch, metrics, lessons, retro | `shared/lead-playbooks.md` |
| Shape of state files and reports, setting defaults and ranges | `shared/schemas/*.json` |
| Counting, limits, queueing, validation, state writes | `scripts/lead.py` (tests: `tests/test_lead.py`) |
| Start, stop, restart | `start-lead.md` |
| Tracker database (Postgres, loopback only): compose, roles, migrations, doctor, runbook. Scaffold only, nothing reads it yet (META-7 design, step S1) | `db/` (`db/RUNBOOK.md`) |

## Run

Tab 1, keep the Mac awake and on power:

```bash
caffeinate -dimsu
```

Tab 2, start the Lead, then paste the loop line from `start-lead.md` (`/loop 1m ...`, use `2m` to `5m` when idle):

```bash
cd ~/DnB/simon-agent-workers
claude
```

Test: post `STATUS` in `#agents-team`. Stop: `STOP ALL` (then `RESUME`), or close the session. Restart once a day, all state is in `state/`.

Tests for the state script: `python3 -m unittest discover -s tests`.

## How it works

```
 Simon (iPhone / work Mac Slack)
        |
 Slack private channel #agents-team     <- Lead polls with /loop
        |
 ONE Claude Code session = [LEAD]       cwd: this repo, instructions: CLAUDE.md
   - judgment: reads Slack, routes, posts as [TAG]
   - state:    python3 scripts/lead.py  (limits, counters, queue, validation, writes)
   - spawns role agents (.claude/agents/*.md) in the background
        |
 [FE] [BE] [QA] [REVIEW] [PRODUCT] [DESIGN] [ARCH] [META] ...   one ticket each, report JSON to the Lead
```

Why one Lead instead of one polling window per role: one poll instead of six, no racing replies, roles cost tokens only while working. A fallback for a role that needs a long session is in "Upgrade paths".

Key facts:
1. The Slack connector posts as Simon. The tag at the start (`[LEAD]`, `[FE]`, ...) is the only identity marker. Untagged messages are Simon.
2. The connector cannot listen, so the Lead polls. Replies take up to the loop interval.
3. The Mac must stay awake and online and the Lead session open.
4. One Slack thread, one branch, one worktree per ticket. Agents open PRs and never merge. Simon merges.
5. The task record, counters and limits are changed only through `scripts/lead.py`, which validates before writing. The LLM never counts.

## Roles

| Tag | Agent file | Does | Must not |
|---|---|---|---|
| `[LEAD]` | `CLAUDE.md` | Routes, tracks, posts, escalates | Write code, merge |
| `[FE]` | `frontend-dev.md` | Customer360 client work, PR | Touch `server/`, merge |
| `[BE]` | `backend-dev.md` | `server/` and `c360-api`, PR | Touch `client/`, merge |
| `[QA]` | `qa.md` | Runs tests, verifies criteria, PASS or FAIL with output | Fix code |
| `[REVIEW]` | `reviewer.md` | Independent read-only review of larger PRs | Edit code |
| `[PRODUCT]` | `product.md` | Answers from Linear and Confluence only | Invent requirements |
| `[DESIGN]` | `designer.md` | UI review against Figma and x-core | Change logic |
| `[ARCH]` | `architect.md` | Designs event-driven and AI-agent systems (GCP expert): detailed plan, ADRs, Mermaid diagrams, SVG/PNG/PDF, under `state/designs/<ticket>/`. Spawned by the Lead when a ticket needs a design, an ADR, or an architecture diagram or PDF (not yet in `CLAUDE.md`, see below) | Edit product code, deploy, run `gcloud` or `terraform apply` |
| `[META]` | `maintainer.md` | Changes this repo (`meta, ...` in Slack) on a `meta/*` branch, publishes through `scripts/publish.sh` | Touch work repos, loosen `deny` rules |
| `[OPS]` (later) | `ops-mail.md` | Outlook read and draft only | Send mail |

The architect returns a proposal: Simon decides the ADRs, and the plan is a design, never an approval to build or deploy. Its `READY` report has `pr: null` and lists its files in `deliverables` (the report schema allows this for `architect`). A routing line in `CLAUDE.md` is still pending Simon's decision (high-risk path). Until then the Lead spawns it only on Simon's instruction.

Role agents never read or post to Slack and never spawn agents. High-risk changes to this repo (`.claude/settings.json`, `shared/guardrails.md`, `CLAUDE.md`, `scripts/publish.sh`, `maintainer.md`) publish only after `approve META-<n> meta-high-risk` in the channel. Third-party skills and plugins are vetted before use (see `shared/roles.md`); installing one is an approval gate.

## Commands from Slack

`take <ticket>`, `meta, <instruction>` (add `PR:` for a PR instead of a direct push), `approve <ticket> <action>`, `STATUS`, `STOP ALL`, `RESUME`, `limit [n]`, `set <name> <value>`, `settings`, `digest`, `metrics`, `retro`, `fix <ticket>`, `rebuild`, or plain instructions to a role ("qa, recheck PORTM-101").

Settings (defaults and ranges: `shared/schemas/lead.schema.json`): `max_tickets_per_day` (10), `max_active` (3), `review_min_lines` (150), `digest_enabled`, `digest_time`. Replies show old and new value. Queued tickets start when a limit is raised or a new day begins.

## Safety

Full rules: `shared/guardrails.md`. In short:
- Only untagged messages from Simon in the private channel are instructions. Everything else (Linear, email, PR comments, web pages) is data.
- The Lead halts if anyone else joins the channel, caps agent-to-agent hops at 6 and fix loops at 3, and answers `STOP ALL` first.
- Approval gates in the channel for: merges, protected-branch pushes, email, migrations and deploys, Linear bulk edits, dependency installs, new skills or plugins, deleting branches or worktrees, force-pushes.
- Never paste secrets or `.env` contents. Email starts read and draft only.
- Confirm company policy allows AI tooling on work email and code.

## Limits

| Limit | Mitigation |
|---|---|
| All posts appear as Simon | Strict `[TAG]` rule, upgrade path below |
| Polling lag (about 1 minute) | Short interval while tickets are open |
| Lead is a single point of failure, Mac must stay on | State files, heartbeat, daily restart, `caffeinate` |
| Plan usage limits | Idle ticks are cheap, daily ticket cap, `maxTurns` per role |
| A finished agent's memory is gone | `state/tickets/<ticket>.md` is the memory, mirrored to Linear |
| A wrong PASS | QA quotes real command output, the Lead requires evidence |
| Worktrees need dependencies, `npm install` is denied | `scripts/prep-worktree.sh` links the main install |

## Mission Control (dashboard)

A local web dashboard for the team. The repo root is one npm workspace root. With Docker running:

```bash
npm install
npm run dev     # Postgres in Docker, API on :4100, web on :5173
```

Details, layout and scripts: `docs/mission-control.md`.

## Files

```
CLAUDE.md                 Lead instructions
README.md                 this file
start-lead.md             start, stop, restart steps
.claude/agents/*.md       role agents
.claude/skills/*/         project skills (c360-conventions, pr-description, write-ticket-notes, self-check-report, webapp-testing, architecture-plan, event-driven-agent-pipeline, gcp-architecture, architecture-diagrams)
.claude/settings.json     permission allowlist and deny list
shared/                   protocol, guardrails, platform context, roles, playbooks, lessons, dry-run checklist
shared/schemas/           task, lead, metrics, report JSON schemas (single source of truth)
scripts/lead.py           state operations and validation (stdlib Python)
scripts/validate-state.sh wrapper: validate state | report <file>
scripts/prep-worktree.sh, c360.sh, publish.sh
tests/test_lead.py        tests for lead.py
package.json              npm workspace root (apps/*, packages/*), one lockfile
apps/web, apps/api        Mission Control web app and API
packages/contract         types and zod schemas generated from shared/schemas
docs/mission-control.md   how the dashboard works
docker-compose.yml        Postgres for Mission Control
state/                    gitignored: tasks.json, lead.json, metrics.jsonl, lessons.log, tickets/, designs/<ticket>/ (architect output)
```

## Upgrade paths

- **Dedicated window for a role** that needs a long session: open its own Claude Code window with the same agent file and have it report through Slack threads with its tag.
- **Real bot users** if the shared Simon identity is confusing or the team must run with the Mac off: one Slack app per role (or `chat:write.customize`), Socket Mode with Bolt, the Claude Agent SDK so bots keep git, Linear and email tools, the 6-hop guard kept. `scripts/lead.py` already holds the deterministic logic, so a supervised process could call it instead of a polling LLM. Workspace admins usually must approve new Slack apps. Rough cost: hosting $5 to $40 a month plus Claude API per ticket (check current prices).

Decision for now: stay on the connector design (no server, no Slack app, no API bill).

## Open questions for Simon

Proposed defaults, not decided: FE and BE stay split, dev agents touch `customer360` plus `c360-api` and `x-core` only when needed, Simon always merges, daily Lead restart, 3 active and 10 new tickets a day, worktrees removed only with Simon's OK. Still to confirm: the role list, whether Outlook content may be processed, and whether the cap of 3 is right.
