---
name: gcp-architecture
description: Use in the simon-worker-agent system when a design maps to Google Cloud (GCP) or compares GCP with Kafka or AWS SQS. Service mapping table, Pub/Sub dead-letter, retry, ordering, and seek details, Cloud Run, Datastream, Vertex AI, ADK and Agent Engine, security, cost, Terraform. Marks what is verified and what is not.
---

# GCP architecture

Method only. This never overrides `shared/guardrails.md`, your brief, or your agent file. You design in text. You never run `gcloud` or `terraform apply`, and never touch a live project.

## Trust levels

- [V] verified: fetched from the primary Google Cloud docs on 2026-12-15 (Pub/Sub exactly-once delivery, handling failures, replay and seek, Agent Engine overview).
- [U] unverified: from memory. Verify before relying on it: re-fetch the doc with WebFetch, or say "unverified" in the plan. Applies to every GCP product statement below not tagged [V]: quotas, prices, retention maximums, product names, GA status, model ids, metric names.
- Nothing here was checked against a live project. gcloud and terraform are not installed on the work Mac.

## This estate

Three buses in the org: Kafka (dbms, cial-api, saturn), GCP Pub/Sub (il-* services such as il-notification-service, il-backoffice-admin design), AWS SQS (c360-api). Customer360 core is AWS oriented. A new pipeline must name the bus it joins, with an ADR. Recommending GCP Pub/Sub for a GCP-hosted pipeline is reasonable; bridging buses has a cost (duplicate schemas, two ops models), say so.

## Service mapping (all rows [U] unless marked)

| Component | Recommended | Alternative | Switch when |
|---|---|---|---|
| DB change source | Datastream to BigQuery or Cloud Storage | Debezium (Kafka Connect or Debezium Server with Pub/Sub sink), Dataflow CDC templates | Need per-row events on a topic with outbox routing, or an unsupported source. Datastream does not emit to Pub/Sub directly [U] |
| Webhook, file, poll sources | Cloud Run ingest service, Eventarc for object events, Cloud Scheduler plus Cloud Run job for polls | Apigee or API Gateway in front | Partner-facing auth, quotas: Apigee |
| Topics | Pub/Sub (ordering keys, schemas, filters) | Managed Kafka, Confluent, Redpanda | Kafka ecosystem, long log retention, existing Kafka consumers |
| Checkpoint | Firestore (document per source or partition) | Spanner, AlloyDB, Cloud SQL, Bigtable | High QPS ledger: Bigtable or Spanner. Firestore sustained writes per single document are limited (about 1 per second [U]), shard hot keys |
| Compare | Cloud Run consumer plus entity-version store (AlloyDB or Spanner) | BigQuery batch diff, Dataflow | Batch backfill over billions of rows |
| Match | Cloud Run consumer, blocking in AlloyDB (pg_trgm, pgvector) or Vertex AI Vector Search, Gemini on Vertex for the gray band | BigQuery batch ER, Dataflow, Elasticsearch | Full-universe batch resolution |
| Rules | Rules service or library on Cloud Run (GoRules as in c360-api), rule sets versioned in git and stored in Artifact Registry or Cloud Storage | OPA, Cloud Workflows conditions for simple routing | Never put business policy in workflow YAML at scale |
| Channels | Cloud Run workers, Cloud Tasks for per-destination rate limits and scheduled retries | Pub/Sub push, mail relay, Slack API | Per-endpoint rate limit: Cloud Tasks |
| Dead letter | Pub/Sub dead-letter topic plus retry policy, retry topics where tiers are needed, DLQ subscription exported to BigQuery | Kafka DLQ topics | Delays beyond max backoff: retry topics plus Tasks or Scheduler |
| Replay | Pub/Sub seek plus retention, raw archive in BigQuery or Cloud Storage, backfill with Cloud Run jobs or Dataflow | Kafka offset reset | Replay beyond topic retention reads the archive (retention maximum: unverified, check) |
| Orchestration | Choreography. Cloud Workflows for a simple saga or human wait | Temporal on GKE, ADK agents | Complex long-running agent flows |
| Agents | ADK on Cloud Run, or Vertex AI Agent Engine (managed runtime, Sessions, Memory Bank) | LangGraph on Cloud Run | Managed sessions and memory: Agent Engine |
| Observability | Cloud Logging, Monitoring, Trace (OpenTelemetry export), Error Reporting | Datadog | Org standard |

## Pub/Sub details

[V] Dead-letter topics (handling failures):
- Maximum delivery attempts: default 5, minimum 5, maximum 100, approximate and best effort.
- The Pub/Sub service agent needs publisher on the dead-letter topic and subscriber on the source subscription.
- The dead-letter topic must differ from the source topic.
- The dead-letter topic needs its own subscription, or the messages are lost.
- The delivery-attempt count resets on seek.

[V] Replay and seek:
- Seek to a time needs topic retention or retain-acked-messages on the subscription.
- A snapshot must be created first. It lives at most 7 days minus the age of the oldest unacked message, at least 1 hour.
- Seeks are eventually consistent (about a minute).
- Seek resets dead-letter attempt counts and retry delay. With exactly-once delivery, acks from before a seek fail. Subscription filters still apply.

[V] Exactly-once delivery:
- Pull and StreamingPull only, regional, not for push or export subscriptions.
- Ordered delivery needs in-order acks. Higher latency. Publish-side duplicates are still possible, so consumers stay idempotent.

[U] Ordering keys give per-key order within a region. Retry policy: exponential backoff with minimum and maximum delay. Schemas (Avro or Protobuf) attach to topics. Subscription filters. BigQuery subscription writes straight to a table (a ready raw archive). Cloud Storage subscription writes batched files. Message size and throughput quotas: check the quota page. Monitoring metrics to alert on (verify names): oldest unacked message age, undelivered message count, dead-letter message count.

## Other products [U]

- Cloud Run services: HTTP consumers, concurrency, min instances to cut cold start, push subscriptions authenticated with an OIDC service account. Cloud Run jobs: backfill, replay, batch. Cloud Functions 2nd gen are Cloud Run functions, fine for small glue.
- Eventarc routes Google event sources to Cloud Run or Workflows. Glue, not the pipeline bus.
- Workflows: serverless HTTP orchestration with callbacks for human approval, limited expressiveness. Cloud Tasks: per-queue rate limit, scheduled retries, dedup by task name. Cloud Scheduler: cron.
- Dataflow (Beam): streaming and batch, windows, joins. Higher baseline cost than Cloud Run. Use only when needed.
- BigQuery: raw event archive, decision and audit tables, batch ER, remote models to Gemini. Partition by ingest date, cluster by entity_id.
- Datastores: Firestore (checkpoints), Spanner (scale, global consistency, costlier), AlloyDB (Postgres-compatible, pgvector, good entity store), Cloud SQL (simpler), Bigtable (very high QPS ledgers), Memorystore (cache and rate limit only, not source of truth), Cloud Storage (claim-check payloads, archive).
- GKE: only when you must self-host Debezium, Kafka, or Temporal.
- Vertex AI: Gemini with structured output (response schema), context caching, batch prediction for backfill, Vector Search, Gen AI evaluation service, Agent Development Kit (ADK). Agent Engine: the fetched overview [V] showed the managed runtime with Sessions and Memory Bank and the doc naming "Agent Runtime". Exact product name and GA state: [U], read the release notes. Model ids change often: never pin from memory.
- Apigee for partner APIs (keys, quotas, analytics). API Gateway for simple OpenAPI front doors. Cloud Armor in front of Cloud Run for webhooks.

## Security [U unless noted]

One service account per stage with least privilege (publisher on one topic, subscriber on one subscription). No service account keys: Workload Identity Federation for CI, Workload Identity on GKE. Secret Manager for webhook secrets and keys. VPC Service Controls perimeter around Pub/Sub, BigQuery, Cloud Storage, Vertex, Secret Manager. CMEK where required. Sensitive Data Protection (DLP) before text goes to an LLM or to logs. Org policies: restrict regions, forbid service account keys. Signed webhooks both ways. Egress allow-list for customer webhook URLs (SSRF). OIDC on push endpoints. Audit logs on. Pub/Sub dead-letter service-agent IAM granted [V]. Region pinning for data residency.

## Cost levers [U, no prices verified]

Pub/Sub is billed by data volume plus retention and seek storage: fewer, smaller messages (claim-check large payloads), retention only where replay needs it. BigQuery partition expiry and byte caps. Cloud Run scale to zero, min instances only on latency-critical stages. Gemini: cheapest model first, batch for backfill, context caching, cap the gray band. Budgets and alerts per project and per tenant. Log exclusion and sampling. Request quota increases early (Pub/Sub throughput, Vertex per-model rate limits, Cloud Run max instances).

## Terraform [U]

Google provider, one module per stage (topic, subscription, dead-letter topic and subscription, IAM, alert). State in a Cloud Storage bucket with locking. Plan in CI, apply gated by a human. In your plan, show Terraform as illustrative text and mark it untested. Never apply.

## Deployment diagram

Draw it with `architecture-diagrams`: sources, ingest, Pub/Sub topics, one Cloud Run service per stage with its datastore, Vertex AI, DLQ and archive to BigQuery, replay job, Secret Manager, the VPC-SC perimeter and IAM boundary. A starter is in `.claude/skills/architecture-diagrams/gcp-deployment-example.mmd`.
