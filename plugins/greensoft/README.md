# green-software — a Claude Code plugin for green software practices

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
| Skill | `/green-software:green-audit [path]` | Static scan + manual review against a 60-item checklist; writes a scored report (maturity 0–3 per family) and a prioritised `backlog.json` |
| Skill | `/green-software:green-fix [GB-xxx\|P1\|quick-wins\|family]` | Works through the backlog one small, verified change at a time and records before/after |
| Skill | `/green-software:green-review [base\|PR#]` | Reviews a diff/PR for green regressions only |
| Skill | `/green-software:green-measure [functional unit]` | Builds an SCI baseline with explicit assumptions and wires repeatable measurement into CI |
| Agent | `green-auditor` | Read-only sub-auditor used to audit large repos area by area in parallel |
| Hook | PostToolUse on Write/Edit | Runs the scanner on every file Claude edits and tells Claude about new anti-patterns (warn mode), or sends high-severity ones back to be fixed (strict mode) |
| Script | `scripts/green-scan.mjs` | Dependency-free Node scanner (~30 rules: images, GIFs, fonts, autoplay, polling, trackers, heavy libs, `SELECT *`, N+1, busy waits, debug logs, Docker images, k8s resources/autoscaling, every-minute crons, CI caching, S3 lifecycle, AI usage) |

Outputs go to `.green/` at the project root (configurable):

```
.green/
├── audit-2026-11-29.md   # human report
├── backlog.json          # prioritised findings, updated by audit and fix
├── scan.json             # raw scanner output (can be git-ignored)
└── sci-baseline.md       # from green-measure
```

## Install

From a local clone:

```bash
claude plugin marketplace add ./green-software-marketplace
claude plugin install green-software@green-software-marketplace
```

Or push this folder to a Git repository and run `/plugin marketplace add <owner>/<repo>` inside
Claude Code. To try it without installing: `claude --plugin-dir ./green-software`.

Requires Node.js (already present wherever Claude Code runs).

### Options

| Option | Default | Effect |
|---|---|---|
| `strict_hook` | `false` | `true` sends high-severity findings in edited files back to Claude to fix before continuing |
| `report_dir` | `.green` | where reports and the backlog are written |

## Typical workflow

1. `/green-software:green-audit` — get the baseline report and backlog
2. `/green-software:green-measure per page view` — get an SCI baseline
3. `/green-software:green-fix quick-wins` — fix the cheapest high-impact items
4. `/green-software:green-review` before each merge — stop regressions
5. Re-run the audit each quarter; it updates the same backlog and tracks maturity over time

## Using the scanner on its own

```bash
node scripts/green-scan.mjs .            # summary
node scripts/green-scan.mjs . --json     # JSON for CI
node scripts/green-scan.mjs --list-rules
```

Silence a deliberate exception with a `green-scan-ignore` comment on the line
(`green-scan-ignore-file` for file-level rules).

## Limits

- The scanner is heuristic: it flags signals that the audit then confirms by reading the code.
- References name practices and families; check the source documents when you need official
  criterion numbers for a formal RGESN declaration.
- SCI figures are only as good as their inputs; the measure skill labels every input as measured,
  estimated or assumed.
