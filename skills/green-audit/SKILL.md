---
name: green-audit
description: Audit a codebase for green software / eco-design practices (Green Software Foundation principles and patterns, GreenIT.fr 115 web eco-design best practices, RGESN 2024) and produce a scored report plus a prioritised green backlog. Use when the user asks for a green, sustainability, eco-design, carbon or energy audit of a repository, or before using green-fix.
argument-hint: "[path or scope, e.g. ./apps/web]"
---

# Green audit

Produce an evidence-based audit of how well this codebase follows green software practices, and
a machine-readable backlog that the `green-fix` skill can work through.

> **Paths.** `<skill-dir>` is the directory containing this `SKILL.md`; resolve bundled files relative to it. `<report_dir>` is the report directory: `.green/` unless the user (or the `GREENSOFT_REPORT_DIR` environment variable, or the Claude Code plugin option `report_dir`) says otherwise.

Outputs (in `<report_dir>/` at the project root, default `.green/`):

- `audit-YYYY-MM-DD.md` — human report following `references/report-template.md`
- `backlog.json` — prioritised findings (schema below); merge with an existing one, never wipe it
- `scan.json` — raw output of the static scanner

## Principles

- **Evidence over opinion.** Every finding cites a file and line (or config/IaC resource). No
  generic advice that could apply to any repo.
- **Scanner signals are hypotheses.** Open each flagged location and confirm it before reporting.
  Drop false positives; note them in the appendix if there are many.
- **Proportionate.** A static marketing site and a GPU training pipeline do not have the same
  stakes. Mark irrelevant checklist items `n/a` rather than failing them.
- **Read-only.** The audit never modifies source code. Only write inside the report directory.
- **Honest references.** Name the GSF pattern / GreenIT practice / RGESN family as given in the
  checklist and scanner; do not invent criterion numbers.

## Steps

### 1. Scope and context

1. Determine the scope: the argument the user passed (the text after the skill name), if given, otherwise the repository root. Note excluded
   areas (vendored code, generated files).
2. Read the README, top-level manifests and any architecture docs. Identify the **service type**
   (web front, API, batch/data, mobile, AI/ML, infrastructure, library/CLI) and **hosting**
   (cloud provider and region, k8s, serverless, on-prem) from IaC and CI.
3. If `<report_dir>/backlog.json` exists, read it: this audit updates it.

### 2. Static scan

Run the bundled scanner (Node.js only, no dependencies):

```bash
mkdir -p <report_dir>
node "<skill-dir>/scripts/green-scan.mjs" <scope> --json > <report_dir>/scan.json
node "<skill-dir>/scripts/green-scan.mjs" <scope>
```

The human-readable output gives counts by rule and the first occurrences. Use the JSON for
details. `node .../green-scan.mjs --list-rules` lists every rule. The rules live in
`references/rules.yaml` (patterns, thresholds, severities, fixes and GSF/GreenIT/RGESN references);
if the user wants to tune or add a rule, edit that file (its header documents the format) instead
of the script, and re-run with `--rules <file>` to try a variant.

### 3. Manual review against the checklist

Read `references/checklist.md`. For each family, answer the applicable items with evidence. The
scanner only covers what is detectable by pattern; most of the value is in the items it cannot
see (caching strategy, payload sizes, data retention, autoscaling, AI usage, measurement).

Useful targeted checks:

- **Frontend**: bundler config (tree-shaking, code splitting, minification, compression), image
  pipeline, cache headers, framework fit (SPA for a mostly-static site?), perf budgets in CI.
- **Backend**: ORM usage (eager vs lazy loading, N+1), pagination on list endpoints, response
  compression, caching, retry/backoff, polling, log levels, data TTLs.
- **Hosting**: k8s requests/limits and autoscaling, environment count and schedules, image
  sizes, region, storage lifecycle, CI waste.
- **Algorithms / AI**: model choice, prompt caching, `max_tokens`, batching, result caching,
  training runs and their tracking.

For a large repository (several apps or more than a few thousand files), split the review by
area and delegate each area to a read-only sub-auditor in parallel (the `green-auditor` agent where the
harness has subagents; the brief is `references/area-auditor.md`), giving it the path of this skill folder (`<skill-dir>`), the area path, the
service type, the relevant checklist families and the scanner findings for that path. Merge its
results yourself. If the harness has no subagents, review the areas one at a time following the
same brief.

### 4. Score and prioritise

- Score each family 0–3 using the maturity scale in the checklist; compute the overall average
  over applicable families.
- For each confirmed problem, create a backlog item and rate:
  - **impact** (`high` / `medium` / `low`): how much energy, data transfer, hardware or storage it
    wastes, weighted by how often the code path runs (a per-request hot path beats an admin page).
  - **effort** (`S` < ½ day, `M` ≤ 3 days, `L` more).
  - **priority**: `P1` = high impact with S/M effort (quick wins and big wins), `P2` = medium
    impact or high impact with L effort, `P3` = the rest.
- Group repeated occurrences of the same issue into one item with a list of evidence locations.

### 5. Write the outputs

1. Write `backlog.json`:

```json
{
  "schema": "green-backlog/1",
  "project": "<name>",
  "audits": [{ "date": "YYYY-MM-DD", "commit": "<sha|uncommitted>", "scope": "<path>", "maturity": 1.4 }],
  "items": [
    {
      "id": "GB-001",
      "title": "Product images are 1–3 MB JPEGs",
      "family": "Contents",
      "severity": "high",
      "impact": "high",
      "effort": "S",
      "priority": "P1",
      "rules": ["GS-AS-001"],
      "evidence": [{ "file": "public/img/hero.jpg", "line": null, "note": "2.4 MB" }],
      "recommendation": "Resize to 1600px max, convert to AVIF/WebP, add srcset.",
      "acceptance": "No image in public/ above 300 KB; scanner rule GS-AS-001 clean.",
      "refs": { "gsf": "Serve images in modern formats", "greenit": "Resize and compress images", "rgesn": "Contents" },
      "status": "todo",
      "history": [{ "date": "YYYY-MM-DD", "event": "created by green-audit" }]
    }
  ]
}
```

   When a backlog exists: keep IDs stable, update evidence for items still present, set items that
   are no longer found to `status: "done"` with a history entry, append new items with the next
   free ID, and append to `audits`. Never delete items or change `wontfix` decisions.
   `acceptance` must be checkable (a scanner rule, a size, a test, a metric).

2. Write `audit-YYYY-MM-DD.md` following `references/report-template.md`. Keep the executive
   summary readable by a non-specialist manager.

3. Suggest adding `<report_dir>/scan.json` to `.gitignore` and committing the report
   and backlog, but do not change `.gitignore` without asking.

### 6. Report back

Reply with: overall maturity, the 3 most important findings, the quick wins, and the next step
(usually `/green-software:green-fix P1` to start fixing, or `/green-software:green-measure` when
there is no measurement at all). Keep it short; the report has the details.
