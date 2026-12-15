# gcp-architecture

Project skill for the simon-worker-agent system. Loaded by Claude from `SKILL.md`; this README is for humans.

**Purpose:** GCP service mapping, Pub/Sub failure and replay details, security and cost notes for the architect, with verified and unverified items separated.

**Used by:** the `architect` agent.

**Source:** written for this repo (META-1, 2026-12-15). Items tagged [V] were fetched from docs.cloud.google.com on 2026-12-15 by the research pass (Pub/Sub exactly-once, handling failures, replay, Agent Engine overview). Everything else is from memory and tagged [U]. Re-verify before the skill is relied on, and update the tags when you do.

**Never overrides:** `shared/guardrails.md`, the brief, or the agent file. It never authorizes running `gcloud` or `terraform`.

**Change it through:** the `[META]` maintainer.

**Test it:** spawn the architect on a throwaway GCP design ticket and check that unverified claims are marked and the bus choice is explicit.
