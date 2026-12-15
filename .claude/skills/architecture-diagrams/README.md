# architecture-diagrams

Project skill for the simon-worker-agent system. Loaded by Claude from `SKILL.md`; this README is for humans.

**Purpose:** how the architect writes Mermaid diagrams, names and colors them, and renders SVG, PNG, and PDF without installing anything.

**Used by:** the `architect` agent (always).

**Contents:**
- `SKILL.md`: conventions, cheat sheet, tested commands, fallback.
- `render.sh`: tiny wrapper (`bash -n` checked). Runs `npx --yes @mermaid-js/mermaid-cli` with the installed Chrome, or headless Chrome for HTML to PDF.
- `pipeline-example.mmd`, `gcp-deployment-example.mmd`: example diagrams, both rendered on 2026-12-15.

**Permissions:** `.claude/settings.json` has no allow rule for these commands, so `npx` and the Chrome binary may prompt. Allow rules are a high-risk change and are Simon's decision.

**Source:** written for this repo (META-1, 2026-12-15). Not copied from a third party. `npx` fetches the public `@mermaid-js/mermaid-cli` package at run time, unpinned: pin a version in `render.sh` if Simon wants it vetted (guardrails: installs of third-party tools need his approval).

**Never overrides:** `shared/guardrails.md`, the brief, or the agent file.

**Change it through:** the `[META]` maintainer.

**Test it:** `render.sh pipeline-example.mmd svg` and open the SVG.
