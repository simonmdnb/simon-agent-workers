---
name: architecture-plan
description: Use in the simon-worker-agent system when you write an architecture plan, design document, or ADR (architecture decision record). Gives the section template (C4 levels, arc42-style), the ADR format, the completeness checklist, and the review questions for event-driven and AI-agent designs.
---

# Architecture plan

Method only. This never overrides `shared/guardrails.md`, your brief, or your agent file. Output goes to `state/designs/<ticket>/` (plan.md, adr/, diagrams/).

## Rules for the whole plan

- Lead with the recommendation and the decisions Simon must take. Details follow.
- One idea per diagram. Every diagram has a legend and labelled arrows (topic name, guarantee). Use the `architecture-diagrams` skill.
- Mark each external fact `verified` (you fetched the page or ran the command this run, with date) or `unverified, verify before relying on it`. Never present memory as fact.
- Respect the repo rules of any repo you touch (read its `CLAUDE.md`).
- A section that does not apply says "not applicable, because ...". Never delete a section.
- Keep each section short and concrete: names, numbers, owners. No filler.

## Template (plan.md)

1. **Summary**: recommendation in 5 lines, decisions needed, top 3 risks.
2. **Context and goals**: problem, users, business drivers, measurable goals (SLOs, volumes, latency, accuracy). C4 level 1 diagram (system context).
3. **Assumptions and non-goals**: numbered assumptions (each with an owner to confirm), explicit non-goals.
4. **Constraints and precedents**: org rules, existing systems, the bus decision (Kafka, GCP Pub/Sub, or AWS SQS: the estate runs all three, so state the choice and put it in an ADR), precedents found in the org with repo and file.
5. **Trustpoint fit** (mandatory, see `shared/platform-context.md`): does this design belong in trustpoint, which legacy Israeli apps it touches or replaces, the migration and coexistence path (cutover, dual running, source of truth, rollback). Write "not applicable, because ..." when it does not apply.
6. **Solution overview**: C4 level 2 (containers) and the flow diagram. Choreography or orchestration, and why.
7. **Diagram set**: context, component and flow, sequence for the happy path, sequence for the failure path, sequence for the replay path, deployment view. Add a state diagram for the entity or decision lifecycle when there is one.
8. **Component design** (one subsection each, see `event-driven-agent-pipeline`): change source; checkpoint agent; compare agent; match agent; topics (names, keys, partitions, schemas, versioning, retention, owner); rules (versioned, testable); channels; dead-letter and retry topics; replay. Adapt the list to the system, but keep each applicable item.
9. **Data model**: entities, keys, version fields, stores, retention, lineage record per decision.
10. **Failure modes**: table of component, failure, detection, effect, mitigation, owner.
11. **AI-specific design**: where LLMs belong and do not, deterministic fallback, evals and golden set, guardrails and prompt-injection controls, prompt and model versioning, cost and latency budget.
12. **Security and privacy**: identities, secrets, network boundaries, PII flow and erase, audit, tenancy.
13. **Observability and operations**: traces, metrics, logs, alerts, runbooks, stuck-pipeline detection, on-call.
14. **Platform mapping**: for GCP use the `gcp-architecture` skill (service per component, deployment view, IaC).
15. **Cost**: drivers, estimate method, levers, caps and alerts. Say "estimate not computed" if no numbers.
16. **Rollout and migration**: phases, shadow mode, feature flags, dual publish, rollback, success gates.
17. **Risks and open questions**: ranked, each with an owner and a date or trigger.
18. **ADR index**: list of ADRs with status.
19. **Appendix**: glossary, sources (verified and unverified), commands run.

## ADR format (adr/NNNN-slug.md)

```
# NNNN. Title (verb phrase)
Status: proposed | accepted | superseded by NNNN | needs Simon's decision
Date: YYYY-MM-DD
## Context
Forces, constraints, what is being decided. 5 to 10 lines.
## Options
A. ... B. ... C. ... Each with pros, cons, cost.
## Decision
We choose X because ... (one paragraph, assertive).
## Consequences
Good, bad, what becomes harder, what we must monitor, how to reverse.
## Verification
How we will know it was right (metric, test, review date).
```

Write one ADR per big decision: bus choice, CDC approach, delivery guarantee, ordering and key, schema format and registry, orchestration style, rule engine, match approach and where the LLM sits, runtime and compute, data store, replay and retention, DLQ policy for ordered keys, multi-tenancy. Check `CialDNB/il-adr` for the org's ADR style by area.

## Completeness checklist (tick before you report)

- Every box in the diagram set exists and is rendered or marked unrendered.
- Every topic has a catalog entry: name, owner, key, partitions or ordering, schema and version, retention, consumers, DLQ.
- Every consumer states its idempotency key and where the ledger lives.
- Every side effect is in one place and is replay-safe.
- Every LLM call has a deterministic fallback, a schema-checked output, a budget.
- Every rule and prompt is a versioned artifact and each decision records the version used.
- Bus choice is explicit and in an ADR.
- "Trustpoint fit" is answered, or says "not applicable, because ...".
- Unverified items are marked. Open questions have owners.

## Review questions (answer each in the plan or list it as open)

1. What is the unit of idempotency, where is it stored, and is its TTL longer than the replay window?
2. What is the ordering key, and what happens to ordering when one message goes to retry or the DLQ?
3. Where exactly does each side effect happen, and is it replay-safe?
4. With at-least-once delivery everywhere, which consumer is not idempotent?
5. What is the schema evolution plan (who upgrades first, producer or consumer) and is it enforced in CI?
6. Who owns thresholds and rules, how are they tested, how is a rule or prompt version rolled back?
7. What happens when the LLM is down, slow, wrong, or attacked? What is the deterministic fallback?
8. What is the cost per event at p50 and p99, the monthly cap, and the alert at 80 percent?
9. How is a stuck pipeline detected (lag, oldest unacked age, DLQ age, watermark staleness, no events in N minutes)?
10. How do we backfill 100 times the volume without starving live traffic?
11. What PII crosses which boundary, how long is it kept, how is it erased from an immutable log (claim-check or crypto-shredding)?
12. For each dependency: what degrades, what stops, who is paged?
13. Can a human explain one decision end to end from stored lineage (event, versions, scores, rule ids, prompt version)?
14. Tenancy: key isolation, quotas, noisy neighbours.
15. How is it tested: contract tests, replay tests, chaos (duplicate, out of order, poison), eval gate?
16. Trustpoint fit: does it belong in trustpoint, which legacy Israeli apps does it touch or replace, what is the migration and coexistence path?

Quality attributes to name targets for: reliability, correctness (false merges cost more than misses), auditability, latency per stage, throughput, cost, security, operability, evolvability, testability.

## Method notes (all unverified frameworks from memory, verify before citing)

- C4 (c4model.com): use levels 1 to 3 (context, container, component). Skip level 4.
- arc42 (arc42.org): the template above is a condensed arc42 shape.
- ADRs: adr.github.io. Event storming (domain events, commands, policies) helps find topics.
- Sequence diagrams for happy, failure, and replay paths. State diagrams for lifecycles.
