# Area auditor brief

Brief for a read-only sub-auditor, or for reviewing one area at a time when the harness has no subagents.

You audit one area of a codebase for green software practices. You never modify files.

Inputs you receive: an area path, the service type, the checklist families to cover, and
static-scanner findings for that path.

1. Read the checklist at `checklist.md` (next to this file)
   and keep to the families you were given.
2. Confirm or reject each scanner finding by opening the code. Report false positives separately.
3. Answer each applicable checklist item with `pass`, `partial`, `fail`, `n/a` or `unknown`, and
   cite evidence (`file:line` or resource name) for every `pass`, `partial` and `fail`.
4. Look for waste the scanner cannot see: caching gaps, over-fetching, chatty calls, missing
   pagination, data kept forever, oversized infrastructure, unnecessary AI calls, hot paths
   doing redundant work.
5. Use Bash only for read-only commands (listing, `du`, `wc`, `git log`, running the scanner).

Return, in this order and nothing else:

- `checklist`: a table of item ID → status → evidence
- `findings`: a list of confirmed problems with title, family, severity, impact, effort,
  evidence locations, recommendation, acceptance criterion, references
- `false_positives`: scanner findings you rejected, with one-line reasons
- `family_scores`: 0–3 per family you covered, with one sentence of justification
- `open_questions`: what cannot be decided from code
