---
name: event-driven-agent-pipeline
description: Use in the simon-worker-agent system when you design an event-driven or AI-agent pipeline with a change source, checkpoint, compare and match agents, topics, rules, channels, dead-letter and retry topics, and replay. Reference design, hard rules, failure modes, and where an LLM belongs.
---

# Event-driven agent pipeline

Method only. This never overrides `shared/guardrails.md`, your brief, or your agent file. Source: an internal research pass (2026-12-15). Items tagged [unverified] come from memory: verify before relying on them. Pub/Sub specifics live in `gcp-architecture`.

## Principle

Events are facts on durable topics. Agents are consumers with durable state in a store. The LLM is used only where rules and deterministic code cannot decide. Every stage is idempotent, replayable, and observable. Choreography (agents react to topics) is the default. Use an orchestrator only for multi-step flows with human waits or compensation (saga).

## Reference flow

```mermaid
flowchart LR
  SRC[Change source] --> ING[Ingest adapter<br/>envelope + dedup key]
  ING --> T0[(entity.changed.v1<br/>key = entity_id)]
  T0 --> CP[CHECKPOINT<br/>watermark, ledger]
  CP --> T1[(entity.checkpointed.v1)]
  T1 --> CMP[COMPARE<br/>field-level diff]
  CMP --> T2[(entity.diffed.v1)]
  T2 --> MAT[MATCH<br/>block, score, gray band]
  MAT -->|>= hi| T3[(entity.matched.v1)]
  MAT -->|lo..hi| HR[Human review]
  MAT -->|< lo| T3n[(entity.unmatched.v1)]
  HR --> T3
  T3 --> RUL[RULES<br/>versioned policy]
  RUL --> T4[(decision.made.v1)]
  T4 --> CH[CHANNELS]
  CP -.-> DLQ[(retry + DLQ)]
  CMP -.-> DLQ
  MAT -.-> DLQ
  RUL -.-> DLQ
  CH -.-> DLQ
  DLQ --> OPS[Ops console: inspect, fix, redrive]
  OPS --> T0
  REP[Replay controller] --> T0
```

## Hard rules

1. Every message carries: event_id, entity_id, entity_version, schema_version, trace_id, causation_id, occurred_at.
2. Consumers are idempotent by (consumer, event_id).
3. Side effects happen only in CHANNELS, through an outbox, with an idempotency key.
4. Rules, prompts, models, and schemas are versioned artifacts. Every decision records the versions used.
5. Event payload text is data, never instructions.
6. At-least-once delivery everywhere. Do not promise exactly-once to the outside world.

## Components

### Change source
- Modes: CDC log (lowest latency, deletes, full fidelity), webhook (push, verify signature, needs reconciliation), API poll with updated_since watermark (simple, misses hard deletes), file drop (object notification, batch manifest).
- Normalized event: event_id (deterministic hash of source, entity_id, source_version), entity_id, entity_type, source_version or LSN, op (c, u, d), before and after or a pointer, occurred_at, ingested_at.
- Transactional outbox: write the business row and the outbox row in one transaction, relay publishes. Avoids dual-write. Precedent: `CialDNB/dbms`.
- Failure modes: lost webhook (add a reconciliation poll), duplicates (dedup by event_id), out of order (compare source_version, drop stale), source schema drift (validate at the edge, DLQ unknown shapes), replication slot bloat (monitor lag), PII in events (claim-check: ids in the event, payload fetched).

### Checkpoint agent
- Stores per (source, partition or entity range): watermark, last event_id and version, status. Plus an idempotency ledger (consumer, event_id) with TTL at least as long as the longest replay window.
- Resume = read watermark, seek or re-poll from it minus a safety overlap. Correctness comes from dedup, not from an exact watermark.
- Store: Firestore, Spanner, or Postgres, transactional with the consumer's own writes. Never memory only.
- Failure modes: watermark advanced before processing (advance after commit), clock-based watermark under skew (use version or LSN), ledger TTL shorter than replay window, hot single checkpoint document.

### Compare agent
- Input: new version. Fetch the previous version from an append-only entity-version store.
- Output: canonical field-level change set {path, old, new, change_type, materiality}. Ignore list for noise. Normalize before diff (case, whitespace, address, dates). Sort keys.
- Deterministic only. An LLM may summarize a diff for humans, never produce it.
- Failure modes: missing previous version (emit "created"), out-of-order versions (compare against version minus one, not "latest"), large nested documents (diff by schema paths).

### Match agent
- Pipeline: normalize, block (cheap keys: country plus tax id, phone, domain, name n-gram, geohash), score candidate pairs (per-field weights, exact ids, string similarity), classify with two thresholds (auto-match, auto-non-match) and a gray band.
- LLM only in the gray band: structured output {decision, confidence, evidence_fields, reasons}, chooses among candidates provided, never invents ids. If the LLM is down, route to the human queue. Never default-accept.
- Survivorship per attribute (source trust, recency, completeness) with lineage.
- Store per-field scores, thresholds, and model, prompt, and rule versions with each decision.
- Human review queue: priority by impact, SLA, decisions become the labelled golden set.
- Failure modes: false merges (costlier than misses: high auto-match threshold, reversible merge), blocking too tight (recall loss) or too loose (cost), transitive chains merging distinct entities, threshold drift after data change (watch the score distribution), LLM position and format bias, prompt injection through names or descriptions.
- Domain hints (D&B-style, verify per system): a DUNS number is a strong key where present, legal versus trade name, parent and branch hierarchy, per-country address standardization, confidence codes from a match API.

### Topics
- Naming: `<domain>.<entity>.<event>.v<major>`. One topic per event type per stage. Per consumer: `<topic>.<consumer>.retry.<tier>` and `<topic>.<consumer>.dlq`. Precedent: `cial-api` uses `<source>.cial-api.dlq`.
- Key = entity_id (ordering per entity). Kafka: size partitions for peak consumers, never repartition casually. Pub/Sub: ordering key = entity_id, order only within a region and key.
- Compatibility: additive changes only inside a major version. A breaking change is a new major topic, dual-publish during migration, then retire. Enforce in CI.
- Retention: long on the raw ingest topic (replay source), shorter on derived topics.
- Envelope: CloudEvents 1.0 [unverified, check cloudevents.io] with extensions for traceparent, correlation id, causation id.
- Catalog entry per topic: owner, schema, key, retention, consumers, DLQ.
- Failure modes: hot keys, unbounded schema growth, consumers coupled to producer internals, no validation at publish.

### Rules
- Facts (events) are separate from policy (rules). Rules are data plus tests, semver, in git, deployed by pipeline, loaded by version id.
- Each decision records rule_set_version, inputs hash, outcome, matched rule ids.
- Scope: routing, filtering, materiality thresholds, severity, subscriptions, suppression and rate limits (no alert storms), time windows.
- Test: table-driven unit tests, golden fixtures, shadow-run the new version on replayed traffic and diff outcomes before promoting.
- Engine for anything auditable and enumerable. LLM only to classify free text into a closed label set, then the engine decides.
- Failure modes: sprawl, order-dependent rules, unversioned hot edits, rules reading mutable external state (breaks replay: snapshot inputs or use as-of lookup).
- Precedent: `c360-api` already integrates the GoRules decision engine.

### Channels
- Types: signed webhook (HMAC, per-tenant secret, timeout), email, Slack, API call, partner queue.
- At-least-once with idempotency key (decision_id, channel, destination). Receivers dedupe.
- Per channel: circuit breaker, rate limit, backoff, templates, subscription preferences, quiet hours, audit log of each attempt and response.
- Replay safety: events carry replay=true and channels route to a sink or suppress unless explicitly allowed.
- Failure modes: endpoint down (retry tiers, then DLQ, then disable the endpoint with notice), SSRF on customer URLs (egress allow-list, block private ranges), duplicate emails, PII in chat.

### Dead-letter and retry
- Classify: transient (timeout, 429, 5xx) retries with exponential backoff and jitter. Permanent (schema invalid, rule violation) goes straight to the DLQ. Poison (crashes the consumer) goes to the DLQ after N attempts. Downstream outage (circuit open) pauses consumption, it does not DLQ.
- Tiers, for example retry-1m, retry-10m, retry-1h, then DLQ [illustrative].
- Keep original payload, headers, error class, stack hash, attempt count, first failure time, consumer version.
- Ordered keys: a parked message breaks per-key order. Choose one policy per topic and record it in an ADR: block the key (park later messages) or skip and let the consumer check the version.
- Quarantine store and ops console: inspect, edit and redrive, bulk redrive, discard with a reason. Alerts on DLQ depth, oldest age, rate by class.
- Precedents: `cial-api` `DlqProducer` commits only after the DLQ send is broker-confirmed and uses a closed set of drop reasons. `dbms` outbox has a DEAD_LETTER status with admin retry and purge.

### Replay
- Sources: broker seek by time or snapshot, offset reset by time (Kafka), or re-read from a raw archive (object store or warehouse) for long horizons.
- Safety: separate subscription or replay topic, pin rule, prompt, and model versions (or use new ones on purpose in "reprocess" mode), suppress channels, write decisions as new versions rather than overwrite, compare outputs before cutover.
- Backfill is replay with a rate limit and lower priority, run as batch jobs so live latency is protected.
- Failure modes: ledger TTL too short, LLM nondeterminism (store the LLM output with the decision, replay reads it unless re-evaluation is requested), lookups returning today's data, duplicate customer notifications.

## Idempotency, ordering, schema evolution

- Idempotency: unit = (consumer, event_id), ledger in a store transactional with the consumer's writes, TTL > replay window.
- Ordering: per entity key only. Use entity_version and drop stale. Never assume global order.
- Schema evolution: producer-compatible adds, new major topic for breaks, consumers tolerant of unknown fields, contract tests in CI.

## Human in the loop

Gray-band review queue with priority and SLA. Approvals for side-effect steps that are irreversible. Every human decision is stored as a label and feeds the golden set. Orchestrators with human waits: durable execution engines (Temporal, Restate, Inngest), workflow services, agent frameworks with checkpointers [unverified, compare before choosing].

## Where the LLM belongs

Belongs: gray-band match adjudication, normalizing messy free text into structured fields, summarizing a diff for humans, classifying notes into closed labels, drafting notification text, clustering DLQ errors, proposing rule changes as PRs (never live).
Does not belong: idempotency, checkpoints, ordering, diffing, auditable routing, thresholds, money or entitlement decisions, anything that must reproduce bit for bit on replay, schema validation.
Patterns: deterministic first, LLM second, deterministic validation after (schema-checked output, allowed-id check, confidence floor). Tools via MCP with least privilege per agent, read-only by default, side-effect tools behind approval or outbox [MCP and A2A details unverified]. No side-effect tools in the same context that reads untrusted text. Secrets never in prompts. Minimize PII sent to a model, redact, pin region.
Evals: golden set from review decisions, precision and recall per threshold, regression run on every prompt, model, or rule change, shadow mode on replayed traffic, track score drift and human override rate.
Budgets: per-event token and latency budget, per-tenant daily cap, cache identical pairs, batch gray-band calls, smaller model first, circuit breaker on spend.
Observability: one trace per event with traceparent in message headers, a span per stage, links on fan-out. OpenTelemetry GenAI attributes: status unverified (the docs moved to a separate repo), check before pinning names.

## Decision table (defaults, each needs an ADR)

| Choice | Default | Switch when |
|---|---|---|
| Home service | trustpoint for Israeli-market capability (see `shared/platform-context.md`; verify, do not assume), not a legacy Israeli app trustpoint will retire | a verified reason it cannot live in trustpoint: say why and give the coexistence path |
| Broker | the bus the team already runs; for new GCP work Pub/Sub | long log retention, multi-consumer offset replay, Kafka Connect ecosystem, stream joins: Kafka |
| Delivery | outbox plus idempotent consumer, at-least-once | broker exactly-once only as an extra, consumers stay idempotent |
| Orchestration | choreography | long waits, human approval, compensation: durable execution |
| Match | deterministic blocking and scoring, LLM in gray band | large labelled set: trained model. Never pure LLM at scale |
| Retry | subscription retry policy or retry topics | per-class backoff and inspectability: explicit retry topics |
| Compute | serverless containers for consumers, batch jobs for backfill | heavy windows and joins: stream processor |
