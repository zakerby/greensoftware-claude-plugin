---
name: green-review
description: Review a diff, branch or pull request for green software regressions (heavier assets and bundles, new trackers, polling, N+1 queries, unpaginated endpoints, oversized containers, wasteful CI, uneconomical AI calls) and suggest greener alternatives. Use when the user asks for a green, sustainability or eco-design review of changes, a PR or a branch.
argument-hint: "[base branch or PR number, default: main]"
---

# Green review

> **Paths.** `<skill-dir>` is the directory containing this `SKILL.md`; resolve bundled files relative to it.

Review only what changed. The goal is to stop new waste from entering the codebase, the same way
a security review stops new vulnerabilities.

## Steps

1. **Get the diff.**
   - PR number given as the argument and `gh` available → `gh pr diff <n>` and `gh pr view <n>`
   - branch name → `git diff <branch>...HEAD`
   - nothing → `git diff main...HEAD` (or `master`), plus uncommitted changes (`git diff HEAD`)
   List changed files with `git diff --name-only <same range>`.

2. **Scan changed files**:
   `node "<skill-dir>/../green-audit/scripts/green-scan.mjs" --files <changed files>`
   Keep only findings on lines the diff added or modified, plus file-level findings for new
   files. Pre-existing problems are out of scope; mention at most one line about them.

3. **Read the diff** with the audit checklist families in mind
   (`<skill-dir>/../green-audit/references/checklist.md`). Look especially for:
   - new dependencies (size, whether an existing dependency already does it)
   - new or larger assets (images, videos, fonts); new third-party scripts or trackers
   - new endpoints without pagination, filtering, compression or caching
   - data access in loops, `SELECT *`, missing indexes in new migrations
   - new timers, polling, cron schedules, retries without backoff
   - new background workers, replicas, environments, larger instance types
   - Dockerfile and CI changes (base images, caches, matrix size, schedules)
   - new AI/LLM calls (model size, `max_tokens`, caching, whether AI is needed at all)
   - increased data collection or retention, new logs at debug level

4. **Quantify when cheap**: asset sizes (`git diff --stat`, `ls -l`), dependency size if the
   lockfile shows it, bundle size if the project has a size-limit or build output.

5. **Report** in this format, most important first, and nothing else:

```
## Green review — <range>

Verdict: ✅ no green regressions | ⚠️ <n> suggestions | ❌ <n> regressions to fix before merge

### ❌ / ⚠️ <title>  (<file>:<line>)
<what the change does and why it costs energy, data or hardware — one or two sentences>
Suggestion: <concrete alternative, with a short code snippet if helpful>
Ref: <GSF pattern / GreenIT practice / RGESN family>
```

   Use ❌ only for clear, avoidable waste on a hot or user-facing path (autoplay media, multi-MB
   assets, every-minute jobs, N+1 on a list endpoint, a tracker added without need). Everything
   else is ⚠️. Do not pad the review: if the change is fine, say so in one line.

6. If the user asks, post the review as a PR comment with `gh pr review <n> --comment --body-file <file>`
   — only after they confirm, since it publishes on their behalf.
