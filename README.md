# GreenSoft — green software practices for AI coding agents

Audit a codebase against green software practices, then fix, review and measure.

Grounded in:
- **Green Software Foundation** — principles (carbon efficiency, energy efficiency, carbon awareness,
  hardware efficiency, measurement), the Software Carbon Intensity spec (SCI, ISO/IEC 21031:2024)
  and the Green Software Patterns catalog — https://greensoftware.foundation/
- **GreenIT.fr / Collectif Conception Numérique Responsable** — *Écoconception web : les 115 bonnes
  pratiques* — https://github.com/cnumr/best-practices
- **RGESN 2024** (French general eco-design framework for digital services, 78 criteria in 9
  families), used to structure the audit so it maps onto an eco-design declaration.

The GreenIT.fr *Benchmark Green IT* measures an organisation's whole IT footprint (16 LCA
indicators); this plugin works one level below, on a codebase, and its SCI baseline can feed that
kind of organisation-level reporting.

## What's inside

| Component | Name | What it does |
|---|---|---|
| Skill | `/greensoft:green-audit [path]` (`/green-audit` outside Claude Code) | Static scan + manual review against a 60-item checklist; writes a scored report (maturity 0–3 per family) and a prioritised `backlog.json` |
| Skill | `/greensoft:green-fix [GB-xxx\|P1\|quick-wins\|family]` | Works through the backlog one small, verified change at a time and records before/after |
| Skill | `/greensoft:green-review [base\|PR#]` | Reviews a diff/PR for green regressions only |
| Skill | `/greensoft:green-measure [functional unit]` | Builds an SCI baseline with explicit assumptions and wires repeatable measurement into CI |
| Agent | `green-auditor` | Read-only sub-auditor used to audit large repos area by area in parallel |
| Hook | PostToolUse on file edits (Claude Code, Copilot, Codex, Pi) | Runs the scanner on every file the agent edits and tells it about new anti-patterns (warn mode), or sends high-severity ones back to be fixed (strict mode) |
| Script | `skills/green-audit/scripts/green-scan.mjs` | Dependency-free Node scanner (~30 rules: images, GIFs, fonts, autoplay, polling, trackers, heavy libs, `SELECT *`, N+1, busy waits, debug logs, Docker images, k8s resources/autoscaling, every-minute crons, CI caching, S3 lifecycle, AI usage) |

Outputs go to `.green/` at the project root (configurable):

```
.green/
├── audit-2026-11-29.md   # human report
├── backlog.json          # prioritised findings, updated by audit and fix
├── scan.json             # raw scanner output (can be git-ignored)
└── sci-baseline.md       # from green-measure
```

## Install

The skills follow the open **Agent Skills** format (`SKILL.md` + `scripts/` + `references/`), so the
same files run on Claude Code, GitHub Copilot, Codex, Antigravity and Pi. Only hooks, subagents and
packaging differ per harness.

| Harness | Skills | Packaged install | Edit hook | Subagent |
|---|---|---|---|---|
| **Claude Code** | yes | `claude plugin marketplace add .` then `claude plugin install greensoft@greensoft` (or `claude --plugin-dir .`) | bundled (`hooks/hooks.json`) | `agents/green-auditor.md` |
| **GitHub Copilot** (CLI, VS Code, cloud agent) | yes | `copilot plugin marketplace add .` then `copilot plugin install greensoft@greensoft` (reads `.claude-plugin/`) | `adapters/copilot/greensoft.json` → `.github/hooks/` (warn only; Copilot `postToolUse` cannot block) | `agents/green-auditor.md` is picked up as a plugin agent |
| **Codex** | yes | `codex plugin marketplace add .` (reads `.agents/plugins/marketplace.json`) | `adapters/codex/hooks.json` → `.codex/hooks.json` (needs `/hooks` review) | `adapters/codex/green-auditor.toml` → `.codex/agents/` |
| **Antigravity** | yes | `node scripts/install.mjs --target antigravity` | none (not wired up) | none; the skill reviews areas sequentially |
| **Pi** | yes | `node scripts/install.mjs --target pi` | `adapters/pi/greensoft.ts` → `.pi/extensions/` (experimental) | none (Pi has no native subagents); sequential |

Any harness can also use the installer, which just copies the skill folders to the right place
(`--global` for the user profile, `--dest DIR` for a custom folder):

```bash
node scripts/install.mjs --target agents|codex|copilot|antigravity|pi|claude [--global]
```

Skills are then invoked by each harness's own mechanism: `/greensoft:green-audit` in Claude Code,
`/green-audit` or `/skill:green-audit` elsewhere, or just ask for a green audit and the agent picks
the skill from its description.

**Hook prerequisite.** The Copilot and Codex hook templates call the scanner at a project-relative
path (`.github/skills/...` for Copilot, `.agents/skills/...` for Codex). Packaged and `--global`
installs do not create those copies, so for these hooks also run a project-local install from the
repo root (`node scripts/install.mjs --target copilot` or `--target agents`, without `--global`),
or edit the hook command to point at your global scanner. The Codex auditor TOML falls back to
`~/.agents/skills` when the project has no copy; the Pi extension also searches the global folders.

Requires Node.js (the scanner and installer have no other dependency).

**Status of the non-Claude adapters.** They were written from each vendor's documentation and the
hook payload handling is tested with sample payloads, but they have not been run inside the real
Copilot, Codex, Antigravity or Pi. Known open points: whether Copilot expands a plugin root
variable inside plugin hook commands (the adapter uses project-relative paths instead); how Codex
reports file paths for `apply_patch` (the scanner parses the patch text); the Pi `write`/`edit`
event field names. Plugin hooks in Codex only apply to manually installed desktop plugins.

### Options

| Option | Default | Effect |
|---|---|---|
| `strict_hook` | `false` | `true` sends high-severity findings in edited files back to Claude to fix before continuing |
| `report_dir` | `.green` | where reports and the backlog are written |

## Typical workflow

1. `/greensoft:green-audit` — get the baseline report and backlog
2. `/greensoft:green-measure per page view` — get an SCI baseline
3. `/greensoft:green-fix quick-wins` — fix the cheapest high-impact items
4. `/greensoft:green-review` before each merge — stop regressions
5. Re-run the audit each quarter; it updates the same backlog and tracks maturity over time

## Using the scanner on its own

```bash
node skills/green-audit/scripts/green-scan.mjs .            # summary
node skills/green-audit/scripts/green-scan.mjs . --json     # JSON for CI
node skills/green-audit/scripts/green-scan.mjs --list-rules
node skills/green-audit/scripts/green-scan.mjs . --rules my-rules.yaml   # your own rule referential
```

Silence a deliberate exception with a `green-scan-ignore` comment on the line
(`green-scan-ignore-file` for file-level rules).

### Rules referential

The scanner's rules are data, not code: `skills/green-audit/references/rules.yaml`. Each rule has an
ID, severity, RGESN family, title, fix and references (GSF / GreenIT / RGESN), plus a `type`
(`line`, `window`, `file`, `asset`, `repo`, `heavy_dependency`, `dependency_count`) and that type's
patterns or thresholds. The header of the file documents the format. Edit it to tune a threshold,
add a tracker domain or add a rule; copy it and pass `--rules` to use a team-specific set. The
scanner validates the file when it loads it and names the rule and field of any error.

## Limits

- The scanner is heuristic: it flags signals that the audit then confirms by reading the code.
- References name practices and families; check the source documents when you need official
  criterion numbers for a formal RGESN declaration.
- SCI figures are only as good as their inputs; the measure skill labels every input as measured,
  estimated or assumed.
