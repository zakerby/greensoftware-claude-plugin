# Green software audit — {{project name}}

- **Date**: {{YYYY-MM-DD}} · **Commit**: {{short sha or "uncommitted"}}
- **Scope**: {{paths audited, what was excluded}}
- **Service type**: {{web front / API / batch / mobile / AI / infra / library}}
- **Stack**: {{languages, frameworks, hosting}}
- **Overall maturity**: {{x.x}} / 3

## Executive summary

{{3–5 sentences: the biggest sources of waste found, the 3 quick wins, and the one structural
change with the most impact. Written for a manager who will read nothing else.}}

## Maturity by family

| Family (RGESN) | Score (0–3) | Key observation |
|---|---|---|
| Strategy | | |
| Specifications | | |
| Architecture | | |
| UX/UI | | |
| Contents | | |
| Frontend | | |
| Backend | | |
| Hosting | | |
| Algorithms | | |
| Measurement | | |

Families that do not apply are marked `n/a` and excluded from the average.

## Top findings

For each finding (most important first, 5–15 findings):

### {{GB-001}} — {{title}}  `{{severity}}` · impact {{high/medium/low}} · effort {{S/M/L}}

- **Evidence**: `{{file:line}}` (and how many other occurrences)
- **Why it matters**: {{energy / carbon / hardware / data effect in one or two sentences}}
- **Recommendation**: {{concrete change}}
- **References**: {{GSF pattern}} · {{GreenIT practice}} · {{RGESN family}}

## Quick wins (high impact, small effort)

1. {{GB-xxx}} …

## Open questions for the team

Items marked `unknown` that cannot be decided from the code (usage data, hosting provider,
business need for a feature, retention requirements…).

## Measurement baseline and next step

{{What can be measured today and how; suggest running the green-measure skill to set up an SCI
baseline, with the functional unit you propose.}}

## Appendix

- Scanner summary (`green-scan`): {{counts by severity and family}}
- Full checklist results: {{table of item IDs with pass/partial/fail/n/a/unknown}}
- Method: static scan + manual review against the plugin checklist (GSF principles, GreenIT 115
  best practices, RGESN 2024 families). Static signals are heuristics and were verified by hand
  before being reported.
