#!/usr/bin/env node
// green-scan: fast, dependency-free static heuristics for green software anti-patterns.
// It finds *signals*, not proof. The green-audit skill uses it as a first pass and then
// reviews the code by hand; the PostToolUse hook uses it on each edited file.
//
// Usage:
//   node green-scan.mjs [dir]              human-readable summary of the whole repo
//   node green-scan.mjs [dir] --json       JSON findings (used by the green-audit skill)
//   node green-scan.mjs --files a.ts b.py  scan only these files (used by green-review)
//   node green-scan.mjs --hook [--format claude|copilot|codex]
//                                          read a PostToolUse payload on stdin (format auto-detected)
//   node green-scan.mjs --list-rules       print the rule catalog

import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// Rule catalog
// family = RGESN 2024 family (Strategy, Specifications, Architecture, UX/UI,
//          Contents, Frontend, Backend, Hosting, Algorithms)
// refs   = where the practice comes from. GSF pattern names come from
//          https://patterns.greensoftware.foundation ; GreenIT refs name the
//          practice theme from "Écoconception web : les 115 bonnes pratiques".
// ---------------------------------------------------------------------------

const WEB_TEMPLATES = /\.(html?|jsx|tsx|vue|svelte|astro|cshtml|razor|php|twig|erb|hbs|ejs|njk|liquid)$/i;
const SCRIPTS = /\.(m?js|cjs|jsx|tsx?|vue|svelte)$/i;
const BACKEND = /\.(m?js|cjs|tsx?|py|java|kt|cs|php|go|rb|rs|scala)$/i;
const CODE_AND_SQL = /\.(m?js|cjs|tsx?|py|java|kt|cs|php|go|rb|rs|scala|sql)$/i;
const YAML = /\.ya?ml$/i;
const CONFIG = /(\.(ya?ml|json|properties|toml|ini|env|conf)$)|(appsettings.*\.json$)/i;
const IS_TEST = /(^|[\\/])(tests?|__tests__|spec|specs|e2e|fixtures?|mocks?)([\\/])|\.(test|spec)\.[a-z]+$/i;

const lineRules = [
  {
    id: "GS-FE-001", severity: "low", family: "Frontend",
    title: "Image without lazy loading",
    files: WEB_TEMPLATES,
    test: (l) => /<img\b/i.test(l) && !/loading\s*=/i.test(l) && !/fetchpriority\s*=\s*["']?high/i.test(l),
    fix: 'Add loading="lazy" (and explicit width/height) to below-the-fold images.',
    refs: { gsf: "Defer offscreen images", greenit: "Images: load only what is displayed", rgesn: "Frontend" },
  },
  {
    id: "GS-FE-002", severity: "high", family: "UX/UI",
    title: "Video or audio that autoplays",
    files: WEB_TEMPLATES,
    test: (l) => /<(video|audio)\b[^>]*\bautoplay\b/i.test(l) || /\bautoPlay\s*(=|:)\s*\{?\s*true/.test(l),
    fix: "Remove autoplay; let the user start media. Use preload=\"none\" or \"metadata\" and a poster image.",
    refs: { greenit: "Avoid autoplay of videos and sounds", rgesn: "UX/UI" },
  },
  {
    id: "GS-FE-003", severity: "medium", family: "Frontend",
    title: "Short-interval polling with setInterval",
    files: SCRIPTS,
    test: (l) => {
      const m = l.match(/setInterval\s*\([\s\S]*?,\s*(\d[\d_]*)\s*\)/);
      return m ? Number(m[1].replace(/_/g, "")) < 10000 : false;
    },
    severityOf: (l) => {
      const m = l.match(/setInterval\s*\([\s\S]*?,\s*(\d[\d_]*)\s*\)/);
      return m && Number(m[1].replace(/_/g, "")) < 1000 ? "high" : "medium";
    },
    fix: "Replace polling with push (WebSocket/SSE), or poll less often, back off when idle and stop when the tab is hidden (document.visibilityState).",
    refs: { greenit: "Avoid unnecessary requests / polling", rgesn: "Frontend" },
  },
  {
    id: "GS-FE-004", severity: "low", family: "Frontend",
    title: "Remote web font (Google Fonts or similar)",
    files: /\.(html?|css|scss|less|jsx|tsx|vue|svelte|astro|cshtml|php|twig)$/i,
    test: (l) => /fonts\.(googleapis|gstatic)\.com|use\.typekit\.net|fonts\.bunny\.net/i.test(l),
    fix: "Prefer system fonts; otherwise self-host a subset WOFF2 with font-display: swap and limit weights/styles.",
    refs: { greenit: "Prefer system fonts, limit custom fonts", rgesn: "Frontend" },
  },
  {
    id: "GS-FE-005", severity: "medium", family: "Frontend",
    title: "Whole heavy library imported",
    files: SCRIPTS,
    test: (l) =>
      /(import\s+[\w*{}\s,]+\s+from\s+|require\s*\(\s*)["'](lodash|moment|jquery|rxjs|ramda|underscore)["']/.test(l) ||
      /import\s+\*\s+as\s+\w+\s+from\s+["'](lodash|date-fns|rxjs|@mui\/icons-material|antd)["']/.test(l),
    fix: "Import only what you use (lodash-es per-function imports, date-fns/dayjs instead of moment, native DOM APIs instead of jQuery) so bundlers can tree-shake.",
    refs: { gsf: "Remove unused assets", greenit: "Use only the needed parts of libraries", rgesn: "Frontend" },
  },
  {
    id: "GS-FE-006", severity: "low", family: "Contents",
    title: "Animated GIF referenced",
    files: /\.(html?|css|scss|less|jsx|tsx|vue|svelte|astro|cshtml|php|twig)$/i,
    test: (l) => /["'(\s][^"'()\s]+\.gif\b/i.test(l),
    fix: "Replace animated GIFs with a muted, non-autoplaying MP4/WebM, or a static WebP/AVIF.",
    refs: { gsf: "Deprecate GIFs for animated content", rgesn: "Contents" },
  },
  {
    id: "GS-FE-007", severity: "medium", family: "Strategy",
    title: "Third-party tracker or analytics tag",
    files: /\.(html?|jsx|tsx|vue|svelte|astro|m?js|ts|cshtml|php|twig)$/i,
    test: (l) => /googletagmanager\.com|google-analytics\.com|connect\.facebook\.net|static\.hotjar\.com|doubleclick\.net|snap\.licdn\.com|cdn\.segment\.com|clarity\.ms/i.test(l),
    fix: "Question each tracker: keep only the measurement you act on, prefer a lightweight first-party/cookieless analytics, and load it after consent.",
    refs: { gsf: "Avoid tracking unnecessary data", greenit: "Limit third-party services", rgesn: "Strategy" },
  },
  {
    id: "GS-FE-008", severity: "low", family: "Frontend",
    title: "Render-blocking script (no defer/async/module)",
    files: /\.(html?|cshtml|php|twig|erb|hbs|ejs|njk|liquid)$/i,
    test: (l) => /<script\b[^>]*\bsrc\s*=/i.test(l) && !/\b(defer|async)\b|type\s*=\s*["']?module/i.test(l),
    fix: "Add defer (or type=\"module\") to scripts that are not needed for first paint.",
    refs: { greenit: "Load JavaScript asynchronously / defer", rgesn: "Frontend" },
  },
  {
    id: "GS-BE-001", severity: "medium", family: "Backend",
    title: "SELECT * query",
    files: CODE_AND_SQL,
    test: (l) => /\bselect\s+\*\s+from\b/i.test(l),
    fix: "Select only the columns you use; it reduces I/O, memory and transferred data.",
    refs: { gsf: "Reduce transmitted data", greenit: "Avoid SELECT * in SQL queries", rgesn: "Backend" },
  },
  {
    id: "GS-BE-003", severity: "low", family: "Hosting",
    title: "Debug/verbose logging level in configuration",
    files: CONFIG,
    skipTests: true,
    test: (l) =>
      /(^|[\s{,])["']?(level|log_?level|logLevel|root|Default)["']?\s*[:=]\s*["']?(debug|trace|verbose)\b/i.test(l) ||
      /logging\.level\.[\w.]+\s*[=:]\s*(DEBUG|TRACE)/i.test(l),
    fix: "Use info/warn in production and keep debug for local profiles; also set a log retention period.",
    refs: { gsf: "Set storage retention policies", greenit: "Limit logs to what is needed", rgesn: "Hosting" },
  },
  {
    id: "GS-INF-001", severity: "medium", family: "Hosting",
    title: "Container image with :latest or no tag",
    files: /(^|[\\/])(Dockerfile[^\\/]*|Containerfile)$|\.dockerfile$/i,
    test: (l) => {
      const m = l.match(/^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)/i);
      if (!m || /^scratch$/i.test(m[1]) || m[1].includes("$")) return false;
      const img = m[1].split("@")[0];
      const last = img.split("/").pop();
      return !last.includes(":") || /:latest$/i.test(img);
    },
    fix: "Pin a precise, slim tag (or digest) so image size stays controlled and builds stay cacheable.",
    refs: { greenit: "Control the weight of deployed artefacts", rgesn: "Hosting" },
  },
  {
    id: "GS-INF-002", severity: "medium", family: "Hosting",
    title: "Full (non-slim) base image",
    files: /(^|[\\/])(Dockerfile[^\\/]*|Containerfile)$|\.dockerfile$/i,
    test: (l) => {
      const m = l.match(/^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)/i);
      if (!m) return false;
      const img = m[1].toLowerCase();
      if (/slim|alpine|distroless|chiseled|minimal|scratch|ubi-micro|-jre/.test(img)) return false;
      return /^(docker\.io\/)?(library\/)?(node|python|ruby|openjdk|eclipse-temurin|maven|gradle|golang|php|ubuntu|debian)(:|$)/.test(img) ||
        /mcr\.microsoft\.com\/dotnet\/sdk/.test(img);
    },
    fix: "Build in a full image but run in a slim/alpine/distroless/chiseled runtime image (multi-stage build).",
    refs: { gsf: "Containerize your workloads", greenit: "Control the weight of deployed artefacts", rgesn: "Hosting" },
  },
  {
    id: "GS-INF-003", severity: "high", family: "Hosting",
    title: "Job scheduled every minute",
    files: /\.(ya?ml|json|tf|cron|crontab|ts|js|py|cs|java)$|crontab$/i,
    test: (l) => /["'\s:=](\*|\*\/1)\s+\*\s+\*\s+\*\s+\*\s*["'\s]?$/.test(l) || /cron\s*\(\s*["']\*\s+\*\s+\*\s+\*\s+\*/.test(l) || /rate\(\s*1\s+minutes?\s*\)/.test(l),
    fix: "Run less often or event-driven; time-shift non-urgent jobs to low-carbon / off-peak windows.",
    refs: { gsf: "Time-shift Kubernetes cron jobs", rgesn: "Hosting" },
  },
  {
    id: "GS-AI-001", severity: "info", family: "Algorithms",
    title: "Generative AI / LLM API usage",
    files: BACKEND,
    test: (l) => /from\s+["']?(openai|anthropic|@anthropic-ai\/sdk|@google\/genai|mistralai|langchain[\w/-]*|ollama)["']?|import\s+(openai|anthropic)\b|require\(["'](openai|@anthropic-ai\/sdk)["']\)|Azure\.AI\.OpenAI|com\.openai/.test(l),
    fix: "Check the AI section of the audit: is AI needed here, smallest adequate model, prompt caching, max tokens, batching, result caching.",
    refs: { gsf: "Optimize the size of AI/ML models", rgesn: "Algorithms" },
  },
];

// Rules that need a window of lines (e.g. something inside a loop)
const windowRules = [
  {
    id: "GS-BE-002", severity: "medium", family: "Backend",
    title: "Possible N+1: data access inside a loop",
    files: BACKEND,
    skipTests: true,
    start: (l) => /^\s*(for\s*[\s(]|foreach\s*\(|while\s*\(|.*\.(forEach|map)\s*\(\s*(async\s*)?\(?)/.test(l),
    inWindow: (l) => /\bawait\s+[\w.$]*\.(find\w*|query\w*|execute\w*|fetch\w*|save\w*|select\w*|load\w*|get\w*Async|first\w*|insert\w*|update\w*|delete\w*|upsert\w*)\s*\(|\bawait\s+(fetch|axios(\.\w+)?)\s*\(|\.(executeQuery|findOne|findById|findUnique|FirstOrDefault\w*|SingleOrDefault\w*)\s*\(|cursor\.execute\(|session\.(get|query)\(|requests\.(get|post|put|patch|delete)\(|\.objects\.(get|filter)\(|[rR]epository\.\w+\(/.test(l),
    size: 6,
    fix: "Batch the calls (IN query, eager loading/JOIN, bulk API, DataLoader) or cache results outside the loop.",
    refs: { greenit: "Avoid queries in loops", rgesn: "Backend" },
  },
  {
    id: "GS-BE-004", severity: "medium", family: "Backend",
    title: "Busy wait / sleep-polling loop",
    files: BACKEND,
    skipTests: true,
    start: (l) => /^\s*(while\s*\(\s*(true|1)\s*\)|while\s+True\s*:|for\s*\(\s*;\s*;\s*\)|loop\s*\{|for\s*\{)/.test(l),
    inWindow: (l) => /\b(sleep|Sleep|delay|Delay|setTimeout|time\.sleep|Thread\.sleep|Task\.Delay|asyncio\.sleep)\s*\(/.test(l),
    size: 15,
    fix: "Use events, queues, webhooks or blocking waits instead of polling; if polling is unavoidable, use exponential backoff.",
    refs: { greenit: "Avoid unnecessary processing", rgesn: "Backend" },
  },
];

// Rules on whole file content
const fileRules = [
  {
    id: "GS-INF-004", severity: "medium", family: "Hosting",
    title: "Kubernetes workload without resource requests/limits",
    files: YAML,
    test: (txt) => {
      const docs = txt.split(/^---\s*$/m);
      return docs.some((d) => /^\s*kind:\s*(Deployment|StatefulSet|DaemonSet|Job|CronJob)\b/m.test(d) && /^\s*containers:/m.test(d) && !/^\s*resources:/m.test(d));
    },
    fix: "Set CPU/memory requests and limits from measured usage so nodes can be packed densely and right-sized.",
    refs: { gsf: "Match utilization requirements of virtual machines (VMs)", rgesn: "Hosting" },
  },
  {
    id: "GS-INF-005", severity: "low", family: "Hosting",
    title: "Single-stage Dockerfile that builds and runs",
    files: /(^|[\\/])(Dockerfile[^\\/]*|Containerfile)$|\.dockerfile$/i,
    test: (txt) => (txt.match(/^\s*FROM\s/gim) || []).length === 1 && /(npm (ci|install)|yarn install|pnpm install|mvn |gradle |dotnet (build|publish)|pip install|go build|cargo build)/.test(txt),
    fix: "Use a multi-stage build: compile in a builder stage, copy only the artefacts into a slim runtime stage.",
    refs: { gsf: "Containerize your workloads", rgesn: "Hosting" },
  },
  {
    id: "GS-CI-001", severity: "low", family: "Hosting",
    title: "CI workflow installs dependencies without a cache",
    files: /[\\/]\.github[\\/]workflows[\\/].+\.ya?ml$|\.gitlab-ci\.ya?ml$|azure-pipelines\.ya?ml$/i,
    test: (txt) => /(npm (ci|install)|yarn|pnpm install|pip install|mvn |gradle |dotnet restore)/.test(txt) && !/(actions\/cache|cache:\s*['"]?(npm|yarn|pnpm|pip|maven|gradle)|^\s*cache:|Cache@2|cache-dependency-path)/m.test(txt),
    fix: "Cache dependencies (actions/setup-* cache option, actions/cache, GitLab cache:) to avoid re-downloading on every run.",
    refs: { greenit: "Optimise build and integration pipelines", rgesn: "Hosting" },
  },
  {
    id: "GS-CI-002", severity: "low", family: "Hosting",
    title: "GitHub workflow without concurrency cancel or path filters",
    files: /[\\/]\.github[\\/]workflows[\\/].+\.ya?ml$/i,
    test: (txt) => /^on:|^"on":|^'on':/m.test(txt) && /\bpush\b|pull_request/.test(txt) && !/cancel-in-progress:\s*true/.test(txt) && !/^\s*paths(-ignore)?:/m.test(txt),
    fix: "Add `concurrency: { group: ${{ github.workflow }}-${{ github.ref }}, cancel-in-progress: true }` and paths filters so redundant runs are skipped.",
    refs: { greenit: "Optimise build and integration pipelines", rgesn: "Hosting" },
  },
];

// Asset rules (based on size/extension, not content)
const KB = 1024;
const assetRules = [
  {
    id: "GS-AS-001", family: "Contents", title: "Heavy image file",
    test: (f, size) => /\.(png|jpe?g|webp|avif|bmp|tiff?)$/i.test(f) && size > 300 * KB,
    severityOf: (f, size) => (size > 2048 * KB ? "high" : "medium"),
    fix: "Resize to the displayed dimensions and compress; serve responsive sizes (srcset).",
    refs: { gsf: "Serve images in modern formats", greenit: "Resize and compress images", rgesn: "Contents" },
  },
  {
    id: "GS-AS-002", family: "Contents", title: "Legacy image format (PNG/JPEG/BMP) over 100 KB",
    test: (f, size) => /\.(png|jpe?g|bmp)$/i.test(f) && size > 100 * KB,
    severityOf: () => "low",
    fix: "Convert to WebP or AVIF (keep SVG for icons and illustrations).",
    refs: { gsf: "Serve images in modern formats", rgesn: "Contents" },
  },
  {
    id: "GS-AS-003", family: "Contents", title: "Animated GIF file",
    test: (f, size) => /\.gif$/i.test(f) && size > 50 * KB,
    severityOf: () => "medium",
    fix: "Replace with a short MP4/WebM or a static image.",
    refs: { gsf: "Deprecate GIFs for animated content", rgesn: "Contents" },
  },
  {
    id: "GS-AS-004", family: "Frontend", title: "Font in TTF/OTF/EOT format",
    test: (f) => /\.(ttf|otf|eot)$/i.test(f),
    severityOf: () => "low",
    fix: "Serve WOFF2 only, subset to the glyphs you need, and limit the number of weights.",
    refs: { greenit: "Prefer system fonts, limit custom fonts", rgesn: "Frontend" },
  },
  {
    id: "GS-AS-005", family: "Contents", title: "Video/audio file committed to the repository",
    test: (f, size) => /\.(mp4|mov|avi|mkv|webm|wav|mp3|flac)$/i.test(f) && size > 1024 * KB,
    severityOf: (f, size) => (size > 10240 * KB ? "high" : "medium"),
    fix: "Compress (H.264/AV1 at a sensible bitrate), offer lower resolutions, or question whether the media is needed.",
    refs: { greenit: "Adapt media quality to context", rgesn: "Contents" },
  },
];

const HEAVY_DEPS = {
  moment: "dayjs or date-fns (or Intl/Temporal)",
  jquery: "native DOM APIs",
  lodash: "lodash-es with per-function imports, or native JS",
  underscore: "native JS",
  request: "native fetch",
  "core-js": "targeted polyfills based on a modern browserslist",
  bluebird: "native Promise",
  "aws-sdk": "modular @aws-sdk/client-* v3 packages",
};

// ---------------------------------------------------------------------------
// Walking
// ---------------------------------------------------------------------------

const IGNORED_DIRS = new Set([
  "node_modules", ".git", "dist", "build", "out", "target", "bin", "obj", "vendor", ".venv", "venv",
  "__pycache__", ".next", ".nuxt", ".svelte-kit", "coverage", ".green", ".idea", ".vscode", ".gradle",
  ".terraform", "packages-cache", ".cache", ".turbo", ".parcel-cache",
]);
const MAX_TEXT_SIZE = 1024 * KB;
const BINARY = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|ico|woff2?|ttf|otf|eot|mp4|mov|avi|mkv|webm|wav|mp3|flac|zip|gz|tgz|jar|war|dll|exe|so|dylib|pdf|class|pyc|lock)$/i;

function walk(root) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!IGNORED_DIRS.has(e.name)) stack.push(p);
      } else if (e.isFile()) {
        out.push(p);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Scanning
// ---------------------------------------------------------------------------

function makeFinding(rule, file, root, line, snippet, severity) {
  return {
    rule: rule.id,
    severity: severity || rule.severity,
    family: rule.family,
    title: rule.title,
    file: path.relative(root, file) || path.basename(file),
    line,
    snippet: snippet ? snippet.trim().slice(0, 160) : undefined,
    fix: rule.fix,
    refs: rule.refs,
  };
}

function scanFile(file, root, findings) {
  const rel = path.relative(root, file) || file;
  const isTest = IS_TEST.test(rel);
  let size = 0;
  try { size = fs.statSync(file).size; } catch { return; }

  for (const r of assetRules) {
    if (r.test(file, size)) findings.push(makeFinding(r, file, root, undefined, `${Math.round(size / KB)} KB`, r.severityOf(file, size)));
  }
  if (BINARY.test(file) || size > MAX_TEXT_SIZE) return;

  let txt;
  try { txt = fs.readFileSync(file, "utf8"); } catch { return; }
  if (txt.includes("\u0000")) return;
  if (/\.min\.(js|css)$/i.test(file)) return;
  const lines = txt.split(/\r?\n/);

  for (const r of lineRules) {
    if (!r.files.test(file) || (r.skipTests && isTest)) continue;
    lines.forEach((l, i) => {
      if (l.length > 2000) return;
      if (/green-scan-ignore/.test(l)) return;
      if (r.test(l)) findings.push(makeFinding(r, file, root, i + 1, l, r.severityOf ? r.severityOf(l) : undefined));
    });
  }

  for (const r of windowRules) {
    if (!r.files.test(file) || (r.skipTests && isTest)) continue;
    const reported = new Set();
    lines.forEach((l, i) => {
      if (!r.start(l)) return;
      for (let j = i + 1; j <= Math.min(i + r.size, lines.length - 1); j++) {
        if (r.inWindow(lines[j]) && !reported.has(j) && !/green-scan-ignore/.test(lines[j])) {
          reported.add(j);
          findings.push(makeFinding(r, file, root, j + 1, lines[j]));
          break;
        }
      }
    });
  }

  for (const r of fileRules) {
    if (!r.files.test(file) || /green-scan-ignore-file/.test(txt)) continue;
    if (r.test(txt)) findings.push(makeFinding(r, file, root, undefined, undefined));
  }

  if (path.basename(file) === "package.json" && !rel.includes("node_modules")) {
    try {
      const pkg = JSON.parse(txt);
      const deps = Object.assign({}, pkg.dependencies || {});
      for (const [dep, alt] of Object.entries(HEAVY_DEPS)) {
        if (deps[dep]) {
          findings.push(makeFinding({
            id: "GS-DEP-001", severity: "medium", family: "Frontend", title: `Heavy dependency: ${dep}`,
            fix: `Consider ${alt}.`, refs: { gsf: "Remove unused assets", greenit: "Use only the needed parts of libraries", rgesn: "Frontend" },
          }, file, root, undefined, `"${dep}": "${deps[dep]}"`));
        }
      }
      const n = Object.keys(deps).length;
      if (n > 60) {
        findings.push(makeFinding({
          id: "GS-DEP-002", severity: "low", family: "Architecture", title: `Large number of runtime dependencies (${n})`,
          fix: "Remove unused dependencies (depcheck/knip), merge overlapping ones, move build-only ones to devDependencies.",
          refs: { gsf: "Remove unused assets", rgesn: "Architecture" },
        }, file, root, undefined, `${n} dependencies`));
      }
    } catch { /* ignore invalid json */ }
  }
}

// Repo-level checks that need several files at once
function repoChecks(files, root, findings) {
  const read = (f) => { try { return fs.statSync(f).size < MAX_TEXT_SIZE ? fs.readFileSync(f, "utf8") : ""; } catch { return ""; } };
  const tfFiles = files.filter((f) => /\.tf$/.test(f));
  const tf = tfFiles.map(read).join("\n");
  const bucketFile = tfFiles.find((f) => /resource\s+"aws_s3_bucket"/.test(read(f)));
  if (bucketFile && !/aws_s3_bucket_lifecycle_configuration|lifecycle_rule/.test(tf)) {
    findings.push(makeFinding({
      id: "GS-INF-006", severity: "low", family: "Hosting", title: "S3 bucket(s) without lifecycle / retention rules",
      fix: "Add lifecycle rules: expire temporary data, move cold data to cheaper storage classes, cap version history.",
      refs: { gsf: "Set storage retention policies", rgesn: "Hosting" },
    }, bucketFile, root, undefined, "aws_s3_bucket"));
  }
  const REPLICAS = /^\s*replicas:\s*([3-9]|\d{2,})\s*$/m;
  const yamlFiles = files.filter((f) => YAML.test(f));
  const yamls = yamlFiles.map(read).join("\n---\n");
  const replicaFile = yamlFiles.find((f) => REPLICAS.test(read(f)));
  if (replicaFile && !/HorizontalPodAutoscaler|ScaledObject|VerticalPodAutoscaler/.test(yamls)) {
    findings.push(makeFinding({
      id: "GS-INF-007", severity: "medium", family: "Hosting", title: "Fixed replica count with no autoscaler",
      fix: "Add an HPA/KEDA ScaledObject so capacity follows load, and scale non-production environments down outside working hours.",
      refs: { gsf: "Scale infrastructure with user load", rgesn: "Hosting" },
    }, replicaFile, root, undefined, "replicas >= 3"));
  }
}

function detectStack(files, root) {
  const has = (re) => files.some((f) => re.test(path.relative(root, f)));
  const stack = [];
  const checks = [
    ["Node/JavaScript", /(^|[\\/])package\.json$/], ["TypeScript", /tsconfig\.json$/],
    ["Python", /(requirements.*\.txt|pyproject\.toml|setup\.py)$/], ["Java/Kotlin", /(pom\.xml|build\.gradle(\.kts)?)$/],
    [".NET", /\.(csproj|sln|fsproj)$/], ["PHP", /composer\.json$/], ["Go", /go\.mod$/], ["Rust", /Cargo\.toml$/],
    ["Ruby", /Gemfile$/], ["Docker", /Dockerfile/i], ["Kubernetes/Helm", /(Chart\.yaml|kustomization\.ya?ml)$|(^|[\\/])(k8s|kubernetes|helm|manifests)[\\/]/],
    ["Terraform", /\.tf$/], ["GitHub Actions", /\.github[\\/]workflows/], ["GitLab CI", /\.gitlab-ci\.ya?ml$/],
    ["Mobile (Android)", /AndroidManifest\.xml$/], ["Mobile (iOS)", /\.xcodeproj/],
  ];
  for (const [name, re] of checks) if (has(re)) stack.push(name);
  return stack;
}

const SEV_ORDER = { high: 0, medium: 1, low: 2, info: 3 };

function summarize(findings) {
  const bySeverity = {}, byFamily = {}, byRule = {};
  for (const f of findings) {
    bySeverity[f.severity] = (bySeverity[f.severity] || 0) + 1;
    byFamily[f.family] = (byFamily[f.family] || 0) + 1;
    byRule[f.rule] = (byRule[f.rule] || 0) + 1;
  }
  return { total: findings.length, bySeverity, byFamily, byRule };
}

function printHuman(result, maxPerRule = 5) {
  const { stack, summary, findings } = result;
  console.log(`green-scan — ${result.filesScanned} files scanned`);
  console.log(`Stack: ${stack.join(", ") || "unknown"}`);
  console.log(`Findings: ${summary.total} ` + JSON.stringify(summary.bySeverity));
  const groups = new Map();
  for (const f of findings) {
    if (!groups.has(f.rule)) groups.set(f.rule, []);
    groups.get(f.rule).push(f);
  }
  for (const [rule, list] of groups) {
    const f0 = list[0];
    console.log(`\n[${f0.severity.toUpperCase()}] ${rule} ${f0.title} (${list.length})`);
    for (const f of list.slice(0, maxPerRule)) console.log(`  - ${f.file}${f.line ? ":" + f.line : ""}${f.snippet ? "  " + f.snippet : ""}${f.fix !== f0.fix ? "  → " + f.fix : ""}`);
    if (list.length > maxPerRule) console.log(`  … ${list.length - maxPerRule} more`);
    console.log(`  fix: ${f0.fix}`);
  }
}

function scan(root, onlyFiles) {
  const files = onlyFiles ? onlyFiles.map((f) => path.resolve(f)).filter((f) => fs.existsSync(f)) : walk(root);
  const findings = [];
  for (const f of files) scanFile(f, root, findings);
  if (!onlyFiles) repoChecks(files, root, findings);
  findings.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || a.rule.localeCompare(b.rule) || a.file.localeCompare(b.file));
  return {
    tool: "green-scan", version: "0.1.0", root, generatedAt: new Date().toISOString(),
    filesScanned: files.length, stack: onlyFiles ? [] : detectStack(files, root), summary: summarize(findings), findings,
  };
}

// ---------------------------------------------------------------------------
// Hook mode: PostToolUse-style payload on stdin. Understands Claude Code, GitHub Copilot
// (camelCase and VS Code-compatible snake_case) and Codex payloads; the output format is picked
// from --format claude|copilot|codex or auto-detected from the payload.
// ---------------------------------------------------------------------------

function detectFormat(p) {
  if (p.turn_id) return "codex";
  if (p.toolName !== undefined || p.tool_result !== undefined || p.toolResult !== undefined) return "copilot";
  return "claude";
}

function parseMaybeJson(v) {
  if (typeof v !== "string") return v;
  try { return JSON.parse(v); } catch { return v; }
}

// Files touched by the tool call, plus the text the call added (to report only new signals).
function touched(p) {
  const raw = parseMaybeJson(p.tool_input ?? p.toolArgs ?? {});
  const files = [];
  const added = [];
  if (typeof raw === "string") { // e.g. a bare apply_patch body
    collectPatch(raw, files, added);
  } else if (raw && typeof raw === "object") {
    for (const k of ["file_path", "path", "filePath", "notebook_path"]) if (typeof raw[k] === "string") files.push(raw[k]);
    for (const k of ["new_string", "new_str", "newText", "file_text", "content"]) if (typeof raw[k] === "string") added.push(raw[k]);
    if (Array.isArray(raw.edits)) for (const e of raw.edits) for (const k of ["new_string", "newText"]) if (typeof e?.[k] === "string") added.push(e[k]);
    if (typeof raw.command === "string" && /\*\*\* (Add|Update) File:/.test(raw.command)) collectPatch(raw.command, files, added);
  }
  return { files, added };
}

function collectPatch(text, files, added) {
  for (const m of text.matchAll(/^\*\*\* (?:Add|Update) File:\s*(.+?)\s*$/gm)) files.push(m[1]);
  for (const l of text.split(/\r?\n/)) if (l.startsWith("+") && !l.startsWith("+++")) added.push(l.slice(1));
}

function runHook() {
  let raw = "";
  try { raw = fs.readFileSync(0, "utf8"); } catch { process.exit(0); }
  let payload;
  try { payload = JSON.parse(raw); } catch { process.exit(0); }
  const fmtArg = args.indexOf("--format");
  const format = fmtArg >= 0 ? args[fmtArg + 1] : detectFormat(payload);
  const cwd = payload.cwd || process.cwd();
  const { files: rawFiles, added } = touched(payload);
  const files = [...new Set(rawFiles.map((f) => path.resolve(cwd, f)))].filter((f) => fs.existsSync(f));
  if (!files.length) process.exit(0);
  const root = process.env.CLAUDE_PROJECT_DIR || cwd;
  const res = scan(root, files);
  // For edits, only report what the edit itself introduced, so legacy files do not repeat the
  // same warnings on every change. A whole-file write (no added text known) reports everything.
  let relevant = res.findings.filter((f) => f.severity !== "info");
  if (added.length) {
    const addedText = added.join("\n");
    relevant = relevant.filter((f) => f.line && f.snippet && addedText.includes(f.snippet.slice(0, 120)));
  }
  if (!relevant.length) process.exit(0);

  const strict = /^(1|true|yes)$/i.test(process.env.GREENSOFT_STRICT_HOOK || process.env.CLAUDE_PLUGIN_OPTION_STRICT_HOOK || "");
  const lines = relevant.slice(0, 8).map((f) => `- [${f.severity}] ${f.rule} ${f.title} at ${f.file}${f.line ? ":" + f.line : ""} → ${f.fix}`);
  const msg = `green-software: the edited file has ${relevant.length} green anti-pattern signal(s):\n${lines.join("\n")}\n` +
    `Fix them if they are in scope of the current task, or keep going and mention them to the user. Add a "green-scan-ignore" comment on a line that is a deliberate exception.`;

  const hasHigh = relevant.some((f) => f.severity === "high");
  let out;
  if (format === "copilot") out = { additionalContext: msg }; // postToolUse cannot block in Copilot
  else if (strict && hasHigh) out = { decision: "block", reason: msg }; // Claude Code and Codex
  else out = { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: msg } };
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
if (args.includes("--hook")) {
  runHook();
} else if (args.includes("--list-rules")) {
  const all = [...lineRules, ...windowRules, ...fileRules, ...assetRules.map((r) => ({ ...r, severity: "varies" }))];
  for (const r of all) console.log(`${r.id}\t${r.severity}\t${r.family}\t${r.title}`);
  console.log("GS-DEP-001\tmedium\tFrontend\tHeavy dependency\nGS-DEP-002\tlow\tArchitecture\tLarge number of runtime dependencies\nGS-INF-006\tlow\tHosting\tS3 bucket without lifecycle rules\nGS-INF-007\tmedium\tHosting\tFixed replica count with no autoscaler");
} else {
  const json = args.includes("--json");
  const fi = args.indexOf("--files");
  const onlyFiles = fi >= 0 ? args.slice(fi + 1).filter((a) => !a.startsWith("--")) : null;
  const positional = args.filter((a, i) => !a.startsWith("--") && (fi < 0 || i < fi));
  const root = path.resolve(positional[0] || ".");
  const res = scan(root, onlyFiles);
  if (json) process.stdout.write(JSON.stringify(res, null, 2) + "\n");
  else printHuman(res);
}
