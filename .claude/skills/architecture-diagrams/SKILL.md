---
name: architecture-diagrams
description: Use in the simon-worker-agent system when you draw or render an architecture diagram or produce a PDF of a design. Mermaid syntax for flowchart, sequence, C4, and state diagrams, naming and color conventions, tested commands to render SVG, PNG, and PDF, and a fallback when no renderer works.
---

# Architecture diagrams

Method only. This never overrides `shared/guardrails.md`, your brief, or your agent file. Never install anything. Write files only under `state/designs/<ticket>/diagrams/` (and the plan files beside them).

## Default and when to leave it

Mermaid in Markdown by default: versioned text, renders on GitHub and in Claude surfaces. Use another tool only when Mermaid cannot show the idea, and then only if it is already installed (check with `command -v`). On the work Mac (checked 2026-12-15) present: node and npx, python3, java, Google Chrome. Missing: mmdc, d2, plantuml, dot, pandoc, weasyprint, wkhtmltopdf, gcloud, terraform. If the brief wants D2, PlantUML, or Structurizr, write the source and say it is unrendered, or ask Simon to approve an install.

## Diagram set for a design

One idea per diagram, 15 nodes or fewer. Split a big one.

1. Context (C4 level 1): the system, its users, external systems.
2. Component and flow (C4 levels 2 and 3): services, topics, stores. Label every arrow with the topic name and the guarantee.
3. Sequence, happy path: one event from source to channel.
4. Sequence, failure path: transient retry, permanent failure to the DLQ, redrive.
5. Sequence, replay path: replay controller, pinned versions, channels suppressed.
6. Deployment view: the platform services (see `gcp-architecture`).
7. State diagram when an entity, decision, or DLQ item has a lifecycle.

Examples to copy: `pipeline-example.mmd` (flow with legend and colors) and `gcp-deployment-example.mmd` in this folder. Both were rendered successfully on 2026-12-15.

## Conventions

- File names: `NN-<view>.mmd` (for example `02-flow.mmd`). Same stem for the rendered `.svg` and `.png`.
- Node names: the real component and topic names, not generic boxes. Topic = cylinder `[(name)]`. Service = rectangle. Pub/Sub or broker = hexagon `{{ }}`. Cross-cutting control = double bracket `[[ ]]`. Human step = grey.
- Edges: solid = normal flow, dotted = failure or async control. Quote labels that contain punctuation: `-->|"score >= hi"|`.
- Colors with `classDef`: green deterministic, orange LLM-assisted, grey human. Do not rely on color alone: the legend and node text must say it too.
- Every diagram starts with `%%` comment lines holding its legend and, in the plan, a caption with what question it answers.
- Avoid `<br/>` inside sequence participants (use `participant X as Name`). Avoid parentheses and brackets inside unquoted labels.

## Syntax cheat sheet

Flowchart: `flowchart LR`, `A[Text] --> B[(Topic)]`, `subgraph G[Title] ... end`, `A -.->|"fail"| D`, `classDef x fill:#fff;` then `class A,B x;`.

Sequence:
```
sequenceDiagram
  autonumber
  participant S as Source
  participant CP as Checkpoint
  S->>CP: entity.changed.v1
  alt transient error
    CP-->>CP: retry with backoff
  else permanent error
    CP--)DLQ: dead-letter with error class
  end
  Note over CP: ledger check (consumer, event_id)
```

State:
```
stateDiagram-v2
  [*] --> Received
  Received --> Matched: score >= hi
  Received --> InReview: lo <= score < hi
  InReview --> Matched: human accepts
  Received --> DeadLetter: permanent error
  DeadLetter --> Received: redrive
```

C4 (Mermaid C4 support is experimental, verify it renders; fall back to a flowchart with `subgraph` boundaries): `C4Context`, `Person(u, "User")`, `System(s, "Pipeline")`, `System_Ext(e, "Source DB")`, `Rel(u, s, "uses")`.

## Render (commands and what was tested)

Helper: `.claude/skills/architecture-diagrams/render.sh` wraps these. Run it from anywhere with absolute paths.

| Goal | Command | Status |
|---|---|---|
| SVG | `render.sh <file.mmd> svg` | tested 2026-12-15 |
| PNG | `render.sh <file.mmd> png` | tested 2026-12-15 |
| Markdown with mermaid blocks to Markdown with images | `render.sh <file.md> svg` (writes `<file>-rendered.md` plus numbered SVGs) | tested 2026-12-15 |
| PDF of one diagram | `npx --yes @mermaid-js/mermaid-cli -p <cfg> -i d.mmd -o d.pdf` | not tested |
| HTML to PDF | `render.sh --html-pdf <file.html> <out.pdf>` (headless Chrome) | tested 2026-12-15 |
| Markdown to HTML | no converter is installed or approved. Write the HTML by hand (headings, tables, `<img src="x.svg">`), or ask Simon to approve a converter. `npx --yes marked` and `md-to-pdf`: not tested | not tested |

Underlying commands (tested): `npx --yes @mermaid-js/mermaid-cli -p <cfg.json> -i d.mmd -o d.svg` where the config is `{"executablePath":"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","args":["--no-sandbox"]}` (reuses the installed Chrome, no Chromium download). And `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf=/abs/out.pdf file:///abs/in.html`. Use absolute paths for `--print-to-pdf`.

Permissions: `npx --yes` downloads mermaid-cli into the npx cache on first use (network, not a global install). It may trigger a permission prompt or a denial in an unattended session. Do not work around a denial. Use the fallback.

## PDF of the plan

1. Render each `.mmd` to SVG.
2. Build `plan.html`: the plan text as HTML with `<img src="diagrams/NN-x.svg" style="max-width:100%">`, `body{font-family:sans-serif;max-width:900px;margin:2em auto}`, `table{border-collapse:collapse}`, `td,th{border:1px solid #999;padding:4px}`, `h2{page-break-after:avoid}`, `img{page-break-inside:avoid}`.
3. `render.sh --html-pdf plan.html plan.pdf`. Check the size and that the file starts with `%PDF`.
4. Keep PDFs short: summary, diagrams, ADR table. The Markdown plan stays the source.

## Fallback when no renderer works

Report the diagram as unrendered. Deliver the `.mmd` sources, which GitHub and Claude render natively, and a text version: an indented outline or ASCII flow of the same diagram in the plan. Never claim a diagram was rendered or checked unless a command ran and produced the file. If the syntax may be wrong, say so.
