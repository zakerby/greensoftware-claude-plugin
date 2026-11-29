---
name: green-fix
description: Fix green software findings from the green backlog produced by green-audit, one small verified change at a time (images, bundles, queries, caching, polling, Docker images, k8s sizing, CI waste, AI call economy). Use when the user asks to fix, remediate or apply green / eco-design improvements, or names a backlog item such as GB-003 or a priority such as P1.
argument-hint: "[GB-xxx | P1 | quick-wins | family name]"
---

# Green fix

> **Paths.** `<skill-dir>` is the directory containing this `SKILL.md`; resolve bundled files relative to it. `<report_dir>` is the report directory: `.green/` unless the user (or the `GREENSOFT_REPORT_DIR` environment variable, or the Claude Code plugin option `report_dir`) says otherwise.

Apply remediations from `<report_dir>/backlog.json`, keeping each change small,
reviewable and verified.

## Before starting

1. Read `<report_dir>/backlog.json`. If it does not exist, tell the user and offer to
   run `green-audit` first (or, for a single obvious issue they named, fix it directly and say no
   backlog was updated).
2. Select items from the argument the user passed:
   - `GB-xxx` (one or several IDs) → those items
   - `P1` / `P2` / `P3` → items with that priority and `status: "todo"`
   - `quick-wins` → `todo` items with impact `high`/`medium` and effort `S`
   - a family name (e.g. `Frontend`) → `todo` items of that family
   - nothing → the top 3 `todo` items by priority, then impact, then effort
3. Show the user the selected items (ID, title, effort) and the plan in a few lines. If an item
   changes behaviour users can see (removing a tracker, disabling autoplay, removing a feature,
   changing retention, scaling down an environment, changing a cloud region), ask for
   confirmation before changing it: these are product or ops decisions, not just code.

## For each item

1. **Re-check the evidence**: open the cited files; the code may have changed since the audit.
   If the problem is gone, mark the item `done` with a history note and move on.
2. **Make the smallest change that satisfies `acceptance`.** One item per commit-sized change.
   Follow the project's existing conventions, tools and libraries; do not introduce a new
   framework to fix a finding. Prefer configuration over code when both work (e.g. enabling
   compression in the server, a bundler option, a k8s resource block).
3. **Verify**:
   - run the scanner on the changed files:
     `node "<skill-dir>/../green-audit/scripts/green-scan.mjs" --files <changed files>`
   - run the project's tests, linter and build if they exist and are reasonably fast
   - when relevant, measure before/after (bundle size from the build output, image bytes, number
     of queries in a test log, image size with `docker image ls`) and record the numbers
4. **Update the backlog item**: `status: "done"` (or `"partial"`), and append to `history`
   `{ "date", "event": "fixed by green-fix", "change": "<one line>", "before": "...", "after": "..." }`.
   If the user decides not to fix it, set `status: "wontfix"` with their reason.

## Remediation playbook

Use these as starting points, adapted to the stack:

| Problem | Typical fix |
|---|---|
| Heavy images | resize to displayed size, convert to WebP/AVIF (`sharp`, `cwebp`, `avifenc`, framework image component), `srcset`/`sizes`, `loading="lazy"`, explicit width/height |
| GIFs | `ffmpeg -i in.gif -movflags faststart -pix_fmt yuv420p out.mp4` + `<video muted loop playsinline>` without autoplay, or static image |
| Fonts | system font stack, or WOFF2 subset (`glyphhanger`, `pyftsubset`), fewer weights, `font-display: swap` |
| Whole-library imports | per-function imports, native APIs, lighter alternatives; check bundle size before/after |
| Render-blocking / third-party scripts | `defer`, load after consent, remove unused tags (ask first) |
| Polling | SSE/WebSocket, or longer interval with backoff and `document.visibilityState` check |
| No compression / caching | enable Brotli/gzip; `Cache-Control: public, max-age=31536000, immutable` for fingerprinted assets; ETags for APIs |
| `SELECT *` | explicit column lists / ORM projections |
| N+1 queries | eager loading (`include`, `JOIN FETCH`, `Include()`, `select_related`/`prefetch_related`), batching, DataLoader |
| Unpaginated lists | limit/offset or cursor pagination with a sane default and max page size |
| Busy-wait loops | events/queues/webhooks; otherwise exponential backoff with jitter |
| Debug logs in prod | info level for prod profiles, sampling for traces, log retention |
| Docker images | multi-stage build, slim/distroless runtime, pinned tag, `.dockerignore` |
| k8s sizing | requests/limits from observed usage, HPA/KEDA, scale-to-zero or office-hours schedule for non-prod |
| Every-minute jobs | lower frequency, event triggers, time-shift non-urgent jobs (carbon-aware, see below) |
| CI waste | dependency cache, `concurrency` with `cancel-in-progress`, `paths` filters, drop redundant matrix entries |
| Storage growth | lifecycle/TTL rules, cold storage classes, cap artefact and backup retention |
| LLM calls | smaller model where quality allows, prompt caching, `max_tokens`, batch APIs for offline work, cache responses for identical inputs |

**Carbon-aware scheduling**: for jobs that can move in time (batch, reports, training, backups),
read grid carbon intensity before running, or schedule them in typically low-carbon hours for the
region. Options: the GSF Carbon Aware SDK (https://github.com/Green-Software-Foundation/carbon-aware-sdk),
Electricity Maps or WattTime APIs, or national grid APIs. Keep a deadline so jobs never wait
forever, and fall back to running immediately when the API is unavailable.

## Finish

Reply with a short table: item, what changed, measured effect, status. Mention remaining P1
items and suggest `green-review` before merging.
