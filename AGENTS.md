# AGENTS.md

Guidance for coding agents (Claude Code, Copilot, Codex, Antigravity, Pi) working in this repository.

## What this repo is

A marketplace holding one plugin, `greensoft` (the repo root), that audits codebases against green software practices (Green Software Foundation, GreenIT.fr 115 best practices, RGESN 2024). It is meant to run on several agent harnesses. There is no build step, package.json, or test suite: the plugin is mostly prompt files plus dependency-free Node scripts.

## Commands

```bash
# Scanner (Node only)
node skills/green-audit/scripts/green-scan.mjs .             # human summary
node skills/green-audit/scripts/green-scan.mjs . --json
node skills/green-audit/scripts/green-scan.mjs --files a.ts b.py
node skills/green-audit/scripts/green-scan.mjs --list-rules
node skills/green-audit/scripts/green-scan.mjs . --rules my-rules.yaml   # use another rule referential

# Test hook mode by hand (format is auto-detected from the payload, or --format claude|copilot|codex)
echo '{"tool_name":"Write","tool_input":{"file_path":"x.html"}}' | node <scanner> --hook

# Copy the skills into a harness's skills folder
node scripts/install.mjs --target agents|codex|copilot|antigravity|pi|claude [--global]

# Claude Code: try the plugin without installing
claude --plugin-dir .
```

Suppress a scanner finding with a `green-scan-ignore` comment on the line (`green-scan-ignore-file` for file-level rules).

## Architecture

The core is harness-neutral; harness-specific files are thin adapters.

- `skills/` — the portable core, in Agent Skills format (all five harnesses read it): `green-audit`, `green-fix`, `green-review`, `green-measure`. They pipeline through files in the report dir (`.green/` by default): audit writes `audit-YYYY-MM-DD.md`, `backlog.json`, `scan.json`; fix consumes and updates `backlog.json`; measure writes `sci-baseline.md`. The audit merges into an existing backlog, never wipes it.
  - Skills must stay harness-neutral: no `${CLAUDE_PLUGIN_ROOT}`, `${user_config.*}` or `$ARGUMENTS`. Bundled files are referenced as `<skill-dir>/...` (the folder holding that `SKILL.md`; other skills reach the scanner via `<skill-dir>/../green-audit/scripts/`), and the report dir as `<report_dir>`. Skills are copied as sibling folders, so cross-skill relative paths are safe.
  - `green-audit/scripts/green-scan.mjs` — the single scanner: whole-repo (human/`--json`), `--files`, and `--hook`. It contains no rules: they are data in `green-audit/references/rules.yaml` (IDs `GS-<FAMILY>-NNN`; the file header documents the six rule types and every field). The scanner validates the file on load (errors name the rule and field) and compiles it; `--list-rules` is generated from it, so adding a rule means editing only the YAML. A rule file that fails to load exits 2, except in `--hook` mode, which fails open (exit 0). `--hook` normalizes Claude Code, Copilot (camelCase and snake_case) and Codex (`apply_patch` text) payloads and answers in each harness's output shape; strict mode (`GREENSOFT_STRICT_HOOK` or `CLAUDE_PLUGIN_OPTION_STRICT_HOOK`) only blocks on Claude Code and Codex.
  - `green-audit/scripts/yaml-lite.mjs` — dependency-free parser for the YAML subset `rules.yaml` uses (block maps/lists, quoted and block scalars, single-line flow collections). It throws on anything outside that subset, so do not use anchors, tags or multi-line plain scalars in the referential. Write regexes in 'single quotes', or in a `|-` block when the regex contains a single quote.
  - `green-audit/references/` — `rules.yaml` (the scanner rule referential), `checklist.md` (60 items, manual-review source of truth), `report-template.md`, `area-auditor.md` (the sub-auditor brief; used by subagents, or sequentially when the harness has none).
- `.claude-plugin/plugin.json` + `.claude-plugin/marketplace.json` — Claude Code manifest (declares `strict_hook`, `report_dir`); Copilot CLI also reads these.
- `.codex-plugin/plugin.json` + `.agents/plugins/marketplace.json` — Codex plugin and marketplace.
- `hooks/hooks.json`, `agents/green-auditor.md` — Claude Code hook and subagent (agent body just points at `area-auditor.md`).
- `adapters/` — copy-in templates for other harnesses: Copilot hook, Codex hook and subagent TOML, Pi extension. Written from vendor docs; Antigravity has no adapter (skills only).
- `scripts/install.mjs` — copies the skill folders into the target harness's skills directory.

## Conventions

- Scanner findings are heuristic signals; skills tell the agent to confirm each by reading the code. Audits must cite file and line evidence and only name real GSF/GreenIT/RGESN references (no invented criterion numbers).
- The audit skill is read-only on source code; only the report directory is written.
- When adding or changing a scanner rule, keep rule IDs/families consistent with `references/checklist.md` and the README's rule summary.
- Keep Windows-safe: scripts use Node (no bash/python), paths via `node:path`.
