# Platform context

Every role agent reads this file. It holds facts Simon has stated about the system. It never overrides `shared/guardrails.md`.

## The fact

The `trustpoint` repo is the new Israeli app that is meant to replace most of the legacy Israeli apps.

## What follows from it

When you look at the system, whether you design, plan, review, test, or build:

- When a design, ticket, or review touches an Israeli legacy app, ask whether the capability belongs in trustpoint or is migrating to it.
- Prefer trustpoint as the target for new Israeli-market capability.
- Avoid investing in legacy apps that trustpoint will retire. If the work is unavoidable, say so and keep it small.
- Flag duplicated logic between legacy apps and trustpoint.
- Call out migration, cutover, and coexistence concerns (data ownership, dual running, rollback, who is the source of truth during the move).

## Unknown until verified

Unknown until verified: repo location, scope, and migration status. Verify read-only with `gh` in the CialDNB org (for example il-trustpoint-gcp and repos named trustpoint) before relying on details; if you cannot, say so.

Do not state details about trustpoint (stack, dates, which legacy apps it replaces) as fact unless you verified them in this run. Mark anything else "unverified".
