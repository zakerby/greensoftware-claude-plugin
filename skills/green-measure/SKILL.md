---
name: green-measure
description: Set up environmental measurement for a codebase — choose a functional unit, compute a Software Carbon Intensity (SCI, ISO/IEC 21031) baseline, and wire repeatable measurements (EcoIndex/Lighthouse for web, CodeCarbon, Scaphandre, Kepler, cloud carbon tools, Impact Framework) into CI. Use when the user asks to measure, estimate or track energy, carbon, SCI or page weight, or after green-audit finds no measurement.
argument-hint: "[functional unit, e.g. 'per API request']"
---

# Green measure

> **Paths.** `<skill-dir>` is the directory containing this `SKILL.md`; resolve bundled files relative to it. `<report_dir>` is the report directory: `.green/` unless the user (or the `GREENSOFT_REPORT_DIR` environment variable, or the Claude Code plugin option `report_dir`) says otherwise.

Without measurement, green work is guesswork. This skill produces a first **SCI baseline** with
explicit assumptions, and a way to re-measure it over time.

## SCI in one line

`SCI = ((E × I) + M) per R`

- **E**: energy used by the software over a time window (kWh) — compute, memory, storage, network
- **I**: location-based carbon intensity of the electricity (gCO₂e/kWh) for where it runs
- **M**: embodied emissions of the hardware, amortised to the share and time the software uses
- **R**: the functional unit (per request, per user, per transaction, per build, per inference)

SCI is a rate, not a total: it is meant to go down as the software gets more efficient, whatever
the growth in usage. Spec: https://sci.greensoftware.foundation/ (SCI for AI extends it to model
training and inference).

## Steps

1. **Pick the functional unit (R)** with the user, from the user's argument or by proposing one that
   matches the service type: page view (web), API request, active user/day (SaaS),
   job run (batch), inference or 1k tokens (AI), CI pipeline run (dev tooling). Get or estimate the
   volume of R over the window (logs, analytics, APM). Ask the user rather than inventing traffic.

2. **Choose the measurement method** by what is available, best first:

| Context | Energy (E) | Notes |
|---|---|---|
| Web pages | EcoIndex (`ecoindex-cli`, GreenIT-Analysis extension), Lighthouse transfer size & request count | gives page weight / DOM / requests; convert to energy with a published per-GB model only as an estimate |
| Linux servers / VMs with RAPL | Scaphandre | per-process power |
| Kubernetes | Kepler | per-pod energy, Prometheus metrics |
| Python jobs, ML training | CodeCarbon | wraps code, logs kWh and CO₂e |
| Public cloud | AWS Customer Carbon Footprint Tool, Azure Emissions Impact Dashboard, Google Cloud Carbon Footprint, Cloud Carbon Footprint (open source) | monthly, account-level; allocate to the service by tags |
| No access to runtime | estimate from CPU utilisation × instance TDP × hours (Cloud Carbon Footprint coefficients, Boavizta API) | label clearly as an estimate |

   For **I**, use the regional grid intensity (Electricity Maps, WattTime, or the provider's
   published figures) for the hosting region found in IaC. For **M**, use Boavizta
   (https://www.boavizta.org/) or the provider's embodied figures, amortised over the hardware's
   expected lifetime and the share of it used.

3. **Compute the baseline** and write `<report_dir>/sci-baseline.md`:
   - functional unit, window, volume of R
   - each of E, I, M with value, unit, source and confidence (`measured` / `estimated` / `assumed`)
   - the SCI result with a low–high range when inputs are estimates
   - a short "what would move this number" list linked to backlog items, if a backlog exists

   Do the arithmetic in code (a short script or `node -e`), not in your head, and show the formula
   with the numbers.

4. **Make it repeatable** (propose, then implement what the user accepts):
   - web: a CI job running Lighthouse CI or `ecoindex-cli` on key URLs with a budget
     (page weight, requests, EcoIndex grade) that fails on regression
   - bundle/asset budgets: `size-limit` or the framework's budget option
   - backend/jobs: CodeCarbon or Kepler/Scaphandre metrics exported to the existing monitoring
   - an Impact Framework manifest (`<report_dir>/impact.yml`) that encodes the SCI
     pipeline so it can be recomputed with `if-run`. Check the current Impact Framework docs
     (https://if.greensoftware.foundation/) for the manifest syntax and plugin names before
     writing it, since they change between versions.

5. **Report back**: the SCI baseline with its range and main uncertainty, what was wired into CI,
   and which backlog items should reduce it most.

## Honesty rules

- Never present an estimate as a measurement. Every number carries its source and confidence.
- Prefer ranges over false precision; round to two significant figures.
- If a key input is unknown (traffic, region, hardware), stop and ask, or compute with a stated
  assumption the user can replace.
