# event-driven-agent-pipeline

Project skill for the simon-worker-agent system. Loaded by Claude from `SKILL.md`; this README is for humans.

**Purpose:** reference design and failure-mode catalog for pipelines with a change source, checkpoint, compare and match agents, topics, rules, channels, DLQ, and replay, plus where an LLM belongs.

**Used by:** the `architect` agent.

**Source:** written for this repo (META-1, 2026-12-15) from an internal research brief and CialDNB repos found with read-only `gh` (cial-api, dbms, saturn-platform, il-backoffice-admin, c360-api). Items from memory are tagged unverified inside the skill.

**Never overrides:** `shared/guardrails.md`, the brief, or the agent file.

**Change it through:** the `[META]` maintainer.

**Test it:** spawn the architect on a throwaway design ticket and check the plan covers every component section, with failure modes.
