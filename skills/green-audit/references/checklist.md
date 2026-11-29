# Green software audit checklist

Each item is a question to answer **from evidence in the repository** (code, config, docs,
IaC, CI). Mark each one: `pass`, `partial`, `fail`, `n/a` (not applicable to this service) or
`unknown` (cannot be decided from the code: ask the team or list it as an open question).

Items are grouped by the 9 families of the French RGESN 2024 (Référentiel Général
d'Écoconception de Services Numériques, 78 criteria) so the report can be mapped to an
eco-design declaration. Each family also says which Green Software Foundation principle it
serves and which theme of GreenIT.fr's *115 web eco-design best practices* it touches.
The references name practices; they do not claim exact criterion numbers. When the team needs
the official criterion number, check the source documents listed at the end.

GSF principles used below: **CE** carbon efficiency · **EE** energy efficiency ·
**CA** carbon awareness · **HE** hardware efficiency (embodied carbon) · **M** measurement.

---

## 1. Strategy (RGESN "Stratégie") — CE, M

| ID | Question | Where to look |
|---|---|---|
| ST-1 | Is the service's usefulness and target audience written down, with features justified by a user need? | README, docs/, ADRs, product specs |
| ST-2 | Is there an environmental objective or budget (page weight, requests, SCI target, cloud spend)? | docs, perf budgets (`budget.json`, `bundlesize`, `size-limit`), CI |
| ST-3 | Is someone responsible for eco-design, and is there an eco-design declaration or roadmap? | CONTRIBUTING, docs, `.green/` |
| ST-4 | Are third-party services (analytics, trackers, chat widgets, A/B tools) inventoried and justified? | HTML heads, tag managers, `package.json` (scanner GS-FE-007) |
| ST-5 | Is there a decommissioning plan for unused features, environments and data? | docs, IaC |

## 2. Specifications (RGESN "Spécifications") — CE, HE

| ID | Question | Where to look |
|---|---|---|
| SP-1 | Does the service support older devices and browsers/OS versions (no forced hardware renewal)? | browserslist, minSdkVersion, supported OS docs |
| SP-2 | Does it work on slow/unstable connections (offline mode, graceful degradation)? | service worker, retry logic, docs |
| SP-3 | Are non-functional requirements (perf budgets, data retention, SLOs) specified, with sobriety in mind (no over-specified availability)? | NFR docs, SLO configs |
| SP-4 | Are features measured for actual usage so dead features can be removed? | feature flags, analytics events |

## 3. Architecture (RGESN "Architecture") — EE, HE

| ID | Question | Where to look |
|---|---|---|
| AR-1 | Is the architecture proportionate (no microservices/service mesh/k8s where a monolith or serverless fits)? | repo layout, IaC, compose files |
| AR-2 | Is there caching at the right layers (HTTP cache headers, CDN, application cache, memoization)? | server config, middleware, `Cache-Control`, Redis usage |
| AR-3 | Are expensive or non-urgent tasks asynchronous/batched instead of done per request? | queues, workers, cron |
| AR-4 | Are dependencies kept to what is needed (no duplicated libraries, unused packages)? | manifests (scanner GS-DEP-*) |
| AR-5 | Is the chosen language/runtime efficient for hot paths (compiled/JIT where CPU-bound)? | hot code paths, profiles |
| AR-6 | Are inter-service calls minimised (chatty APIs, sync chains, polling between services)? | HTTP clients, gRPC, event bus |

## 4. UX/UI (RGESN "Expérience et interface utilisateur") — EE, CE

| ID | Question | Where to look |
|---|---|---|
| UX-1 | No autoplay of video/audio, no infinite scroll, no attention-capturing dark patterns? | templates (scanner GS-FE-002) |
| UX-2 | Is pagination or "load more" used instead of loading everything? | list endpoints and views |
| UX-3 | Are user journeys short (few steps/pages for key tasks)? | routes, flows |
| UX-4 | Are notifications/emails opt-in and limited? | notification services, email templates |
| UX-5 | Is the UI light: system fonts, limited animations, no carousels, sober design? | CSS, components (GS-FE-004) |
| UX-6 | Is there a dark/eco mode or reduced-motion support where screens are OLED-heavy? | CSS `prefers-color-scheme`, `prefers-reduced-motion` |

## 5. Contents (RGESN "Contenus") — EE, CE

| ID | Question | Where to look |
|---|---|---|
| CO-1 | Are images resized, compressed and served in modern formats (WebP/AVIF, SVG for icons)? | assets (scanner GS-AS-*) |
| CO-2 | Are videos compressed, with quality adapted to context and no autoplay? | media, players |
| CO-3 | Are documents offered in light formats and sizes (PDF weight, no huge downloads)? | public/, docs |
| CO-4 | Is content lifecycle managed (archiving, deleting obsolete content)? | CMS config, cleanup jobs |

## 6. Frontend (RGESN "Frontend") — EE, HE

| ID | Question | Where to look |
|---|---|---|
| FE-1 | Is there a performance/weight budget enforced in CI (bundle size, page weight, requests)? | CI, `size-limit`, Lighthouse CI |
| FE-2 | Are JS/CSS minified, compressed (Brotli/gzip), tree-shaken and code-split? | bundler config, server compression |
| FE-3 | Are images lazy-loaded and given explicit dimensions? | templates (GS-FE-001) |
| FE-4 | Are scripts deferred and third parties limited? | `<script>` tags (GS-FE-008) |
| FE-5 | Are static assets cached long-term with fingerprinting (immutable cache)? | server/CDN config |
| FE-6 | Is client-side polling avoided or adaptive (visibility, backoff)? | timers (GS-FE-003) |
| FE-7 | Is the DOM size reasonable and are heavy frameworks justified for the page type (static site vs SPA)? | framework choice, SSR/SSG |

## 7. Backend (RGESN "Backend") — EE

| ID | Question | Where to look |
|---|---|---|
| BE-1 | Are queries efficient: no `SELECT *`, indexes on filtered columns, no N+1? | ORM code, SQL, migrations (GS-BE-001/002) |
| BE-2 | Are API responses paginated, filtered and compressed; are payloads minimal (no over-fetching)? | controllers, serializers, GraphQL |
| BE-3 | Is server-side caching used for stable data? | cache annotations, Redis, memo |
| BE-4 | Are busy waits and fixed-interval polling replaced by events/backoff? | loops (GS-BE-004) |
| BE-5 | Are logs at an appropriate level with retention, and is telemetry sampled? | logging config (GS-BE-003), OTel sampling |
| BE-6 | Are data stored only as long as needed (TTL, purges, retention policies)? | DB TTLs, cleanup jobs, lifecycle rules |
| BE-7 | Are batch jobs efficient (incremental instead of full recompute, bulk operations)? | jobs, ETL |

## 8. Hosting (RGESN "Hébergement") — CA, HE, EE

| ID | Question | Where to look |
|---|---|---|
| HO-1 | Are resources right-sized (requests/limits, instance types) and autoscaled with load? | k8s manifests, IaC (GS-INF-004/007) |
| HO-2 | Are non-production environments scaled down or stopped outside working hours, and is their number minimal? | IaC, schedules |
| HO-3 | Are container images slim, pinned and built multi-stage? | Dockerfiles (GS-INF-001/002/005) |
| HO-4 | Is the hosting region chosen with grid carbon intensity in mind (as well as latency and data residency)? | IaC region variables |
| HO-5 | Are non-urgent workloads time- or location-shifted to low-carbon periods (carbon-aware scheduling)? | cron, batch schedulers (GS-INF-003) |
| HO-6 | Do CI/CD pipelines avoid waste (dependency cache, cancel redundant runs, path filters, no nightly full builds without need)? | workflows (GS-CI-*) |
| HO-7 | Are storage retention / lifecycle rules defined for buckets, backups, artefacts and logs? | IaC (GS-INF-006) |
| HO-8 | Does the provider publish energy/carbon data (PUE, renewable share, carbon reporting) and is it used? | docs, cloud carbon tools |

## 9. Algorithms (RGESN "Algorithmie", including AI) — EE, CE, M

| ID | Question | Where to look |
|---|---|---|
| AL-1 | Is AI/ML used only where a simpler approach (rules, search, SQL) would not do? | AI calls (GS-AI-001), product docs |
| AL-2 | Is the smallest adequate model used (and quantised/distilled where self-hosted)? | model names, configs |
| AL-3 | Are LLM calls economical: prompt caching, `max_tokens`, short prompts, batching, response caching? | SDK calls |
| AL-4 | Are training/fine-tuning runs justified, tracked (energy/CO₂) and scheduled in low-carbon windows? | training scripts, CodeCarbon, MLflow |
| AL-5 | Are algorithms of appropriate complexity for data sizes (no quadratic loops on large sets)? | hot loops |
| AL-6 | Is inference energy measured or estimated (SCI for AI)? | monitoring |

---

## Measurement (GSF principle M) — cross-cutting

| ID | Question |
|---|---|
| ME-1 | Is any environmental metric tracked (page weight, EcoIndex, energy via RAPL/Scaphandre/Kepler, cloud carbon footprint, SCI)? |
| ME-2 | Is a functional unit defined (per request, per user, per transaction) so an SCI score can be computed? |
| ME-3 | Are metrics tracked over time (CI, dashboard) rather than measured once? |

## Maturity score per family

Score each family from 0 to 3 after answering its items:

- **0 – Not addressed**: most applicable items fail or are unknown.
- **1 – Ad hoc**: some good practices exist, none are enforced.
- **2 – Practised**: most applicable items pass; gaps are known.
- **3 – Enforced and measured**: items pass and are guarded by CI checks, budgets or metrics.

Overall maturity = average of applicable families (one decimal).

## Sources

- Green Software Foundation — principles, SCI (ISO/IEC 21031:2024), patterns catalog: https://greensoftware.foundation/ · https://patterns.greensoftware.foundation
- GreenIT.fr / Collectif Conception Numérique Responsable — 115 web eco-design best practices: https://github.com/cnumr/best-practices
- RGESN 2024 (Arcep, Arcom, ADEME, DINUM): https://ecoresponsable.numerique.gouv.fr/publications/referentiel-general-ecoconception/
- GreenIT.fr Benchmark Green IT (organisation-level footprint, 16 impact indicators): https://www.greenit.fr/benchmark-green-it-en/
