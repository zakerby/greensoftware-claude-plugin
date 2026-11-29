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
//   add --rules FILE to any mode to use another rule referential (default: ../references/rules.yaml)

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseYaml } from "./yaml-lite.mjs";

// ---------------------------------------------------------------------------
// Rule referential: ../references/rules.yaml (the header of that file documents the format).
// Rules are data; this section validates them and compiles them into the matcher objects
// used by the scanner below.
// ---------------------------------------------------------------------------

const KB = 1024;
const IS_TEST = /(^|[\\/])(tests?|__tests__|spec|specs|e2e|fixtures?|mocks?)([\\/])|\.(test|spec)\.[a-z]+$/i;
const SEVERITIES = new Set(["high", "medium", "low", "info"]);

// --rules FILE swaps the referential; it is removed from args so it is not read as a path.
const rawArgs = process.argv.slice(2);
const rulesIdx = rawArgs.indexOf("--rules");
const RULES_FILE = rulesIdx >= 0
  ? path.resolve(rawArgs[rulesIdx + 1] || "")
  : fileURLToPath(new URL("../references/rules.yaml", import.meta.url));
const args = rulesIdx >= 0 ? rawArgs.filter((_, i) => i !== rulesIdx && i !== rulesIdx + 1) : rawArgs;

function loadRules(file) {
  const name = path.basename(file);
  const doc = parseYaml(fs.readFileSync(file, "utf8"), name);
  if (!doc || typeof doc !== "object" || !Array.isArray(doc.rules)) throw new Error(`${name}: expected a top-level "rules" list`);
  const sets = doc.file_sets || {};
  const out = { all: [], line: [], window: [], file: [], asset: [], repo: [], heavy: [], depCount: [] };
  const seen = new Set();

  doc.rules.forEach((r, idx) => {
    const bad = (msg) => { throw new Error(`${name}: rule ${r && r.id ? r.id : "#" + (idx + 1)}: ${msg}`); };
    if (!r || typeof r !== "object") bad("must be a mapping");
    for (const k of ["id", "type", "severity", "family", "title", "fix"]) if (typeof r[k] !== "string" || !r[k]) bad(`"${k}" is required`);
    if (!SEVERITIES.has(r.severity)) bad(`severity must be one of ${[...SEVERITIES].join(", ")}`);
    if (seen.has(r.id)) bad("duplicate id");
    seen.add(r.id);

    const flagSet = (...parts) => [...new Set(parts.join(""))].join("");
    // g and y make a RegExp stateful (lastIndex), which breaks repeated .test()/.match() calls, so they
    // are rejected except where the pattern is used for counting or splitting.
    const rx = (p, extra = "", stateful = false) => {
      let src, flags;
      if (typeof p === "string") { src = p; flags = flagSet(r.flags || "", extra); }
      else if (p && typeof p.regex === "string") { src = p.regex; flags = flagSet(p.flags || "", extra); }
      else bad("a pattern must be a string or { regex, flags }");
      if (!stateful && /[gy]/.test(flags)) bad(`flags "g" and "y" are not allowed on pattern ${JSON.stringify(src)} (only on "count")`);
      try { return new RegExp(src, flags); } catch (e) { return bad(`invalid regex ${JSON.stringify(src)}: ${e.message}`); }
    };
    const list = (v, field, required) => {
      const a = v == null ? [] : Array.isArray(v) ? v : [v];
      if (required && !a.length) bad(`"${field}" is required`);
      return a.map((p) => rx(p));
    };
    const filesRe = () => {
      let s = r.files;
      if (typeof s !== "string") bad('"files" is required');
      if (s.startsWith("@")) { s = sets[s.slice(1)]; if (typeof s !== "string") bad(`unknown file set ${r.files}`); }
      try { return new RegExp(s, "i"); } catch (e) { return bad(`invalid "files" regex: ${e.message}`); }
    };
    const num = (v, field) => { if (typeof v !== "number" || Number.isNaN(v)) bad(`"${field}" must be a number`); return v; };
    const sev = (v) => { if (!SEVERITIES.has(v)) bad(`invalid severity ${JSON.stringify(v)}`); return v; };

    const base = { id: r.id, type: r.type, severity: r.severity, family: r.family, title: r.title, fix: r.fix, refs: r.refs };
    let rule;

    switch (r.type) {
      case "line": {
        const match = list(r.match, "match");
        const exclude = list(r.exclude, "exclude");
        let number = null;
        if (r.number) {
          const re = rx(r.number.regex);
          if (new RegExp(re.source + "|").exec("").length < 2) bad('"number.regex" needs a capture group for the number');
          number = {
            re, below: num(r.number.below, "number.below"),
            escalate: (r.number.escalate || []).map((e) => ({ below: num(e.below, "escalate.below"), severity: sev(e.severity) })).sort((a, b) => a.below - b.below),
          };
        }
        if (!match.length && !number) bad('needs "match" or "number"');
        const value = (l) => { const m = l.match(number.re); return m ? Number(m[1].replace(/_/g, "")) : null; };
        rule = {
          ...base, files: filesRe(), skipTests: !!r.skip_tests,
          test: (l) => {
            if (match.length && !match.some((x) => x.test(l))) return false;
            if (exclude.some((x) => x.test(l))) return false;
            if (!number) return true;
            const v = value(l);
            return v !== null && v < number.below;
          },
          severityOf: number && number.escalate.length ? (l) => { const v = value(l); return (number.escalate.find((e) => v < e.below) || {}).severity; } : undefined,
        };
        out.line.push(rule);
        break;
      }
      case "window": {
        const start = list(r.start, "start", true), inWindow = list(r.in_window, "in_window", true);
        rule = {
          ...base, files: filesRe(), skipTests: !!r.skip_tests, size: num(r.size, "size"),
          start: (l) => start.some((x) => x.test(l)), inWindow: (l) => inWindow.some((x) => x.test(l)),
        };
        out.window.push(rule);
        break;
      }
      case "file": {
        const require = list(r.require, "require"), forbid = list(r.forbid, "forbid");
        const split = r.split ? rx(r.split, "m", true) : null;
        const count = r.count ? { re: rx({ regex: r.count.regex, flags: r.count.flags || "" }, "g", true), equals: num(r.count.equals, "count.equals") } : null;
        if (!require.length && !count) bad('needs "require" or "count"');
        rule = {
          ...base, files: filesRe(), skipTests: !!r.skip_tests,
          test: (txt) => (split ? txt.split(split) : [txt]).some((c) =>
            require.every((x) => x.test(c)) && !forbid.some((x) => x.test(c)) && (!count || (c.match(count.re) || []).length === count.equals)),
        };
        out.file.push(rule);
        break;
      }
      case "asset": {
        const files = filesRe();
        const min = r.larger_than_kb == null ? null : num(r.larger_than_kb, "larger_than_kb");
        const escalate = (r.escalate || []).map((e) => ({ above: num(e.above_kb, "escalate.above_kb"), severity: sev(e.severity) })).sort((a, b) => b.above - a.above);
        rule = {
          ...base, varies: escalate.length > 0,
          test: (f, size) => files.test(f) && (min === null || size > min * KB),
          severityOf: (f, size) => (escalate.find((e) => size > e.above * KB) || {}).severity || r.severity,
        };
        out.asset.push(rule);
        break;
      }
      case "repo": {
        rule = { ...base, files: filesRe(), trigger: rx(r.trigger), absent: rx(r.absent), evidence: r.evidence };
        out.repo.push(rule);
        break;
      }
      case "heavy_dependency": {
        if (!r.packages || typeof r.packages !== "object" || !Object.keys(r.packages).length) bad('"packages" is required');
        if (typeof r.manifest !== "string") bad('"manifest" is required');
        rule = { ...base, manifest: r.manifest, section: r.section || "dependencies", packages: r.packages };
        out.heavy.push(rule);
        break;
      }
      case "dependency_count": {
        if (typeof r.manifest !== "string") bad('"manifest" is required');
        rule = { ...base, manifest: r.manifest, section: r.section || "dependencies", max: num(r.max, "max") };
        out.depCount.push(rule);
        break;
      }
      default:
        bad(`unknown type ${JSON.stringify(r.type)}`);
    }
    out.all.push(rule);
  });
  return out;
}

let RULES;
try {
  RULES = loadRules(RULES_FILE);
} catch (e) {
  console.error(`green-scan: cannot load rules (${RULES_FILE}): ${e.message}`);
  process.exit(args.includes("--hook") ? 0 : 2); // a broken referential must never break an agent's edit
}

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

  for (const r of RULES.asset) {
    if (r.test(file, size)) findings.push(makeFinding(r, file, root, undefined, `${Math.round(size / KB)} KB`, r.severityOf(file, size)));
  }
  if (BINARY.test(file) || size > MAX_TEXT_SIZE) return;

  let txt;
  try { txt = fs.readFileSync(file, "utf8"); } catch { return; }
  if (txt.includes("\u0000")) return;
  if (/\.min\.(js|css)$/i.test(file)) return;
  const lines = txt.split(/\r?\n/);

  for (const r of RULES.line) {
    if (!r.files.test(file) || (r.skipTests && isTest)) continue;
    lines.forEach((l, i) => {
      if (l.length > 2000) return;
      if (/green-scan-ignore/.test(l)) return;
      if (r.test(l)) findings.push(makeFinding(r, file, root, i + 1, l, r.severityOf ? r.severityOf(l) : undefined));
    });
  }

  for (const r of RULES.window) {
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

  for (const r of RULES.file) {
    if (!r.files.test(file) || (r.skipTests && isTest) || /green-scan-ignore-file/.test(txt)) continue;
    if (r.test(txt)) findings.push(makeFinding(r, file, root, undefined, undefined));
  }

  const base = path.basename(file);
  const heavy = RULES.heavy.filter((r) => r.manifest === base);
  const counts = RULES.depCount.filter((r) => r.manifest === base);
  if ((heavy.length || counts.length) && !rel.includes("node_modules")) {
    try {
      const pkg = JSON.parse(txt);
      for (const r of heavy) {
        const deps = pkg[r.section] || {};
        for (const [dep, alt] of Object.entries(r.packages)) {
          if (deps[dep]) {
            findings.push(makeFinding({ ...r, title: `${r.title}: ${dep}`, fix: r.fix.replace("{alternative}", alt) },
              file, root, undefined, `"${dep}": "${deps[dep]}"`));
          }
        }
      }
      for (const r of counts) {
        const n = Object.keys(pkg[r.section] || {}).length;
        if (n > r.max) findings.push(makeFinding({ ...r, title: `${r.title} (${n})` }, file, root, undefined, `${n} dependencies`));
      }
    } catch { /* ignore invalid json */ }
  }
}

// Repo-level checks that need several files at once
function repoChecks(files, root, findings) {
  const cache = new Map();
  const read = (f) => {
    if (!cache.has(f)) {
      let t = "";
      try { t = fs.statSync(f).size < MAX_TEXT_SIZE ? fs.readFileSync(f, "utf8") : ""; } catch { /* unreadable */ }
      cache.set(f, t);
    }
    return cache.get(f);
  };
  for (const r of RULES.repo) {
    const matching = files.filter((f) => r.files.test(f));
    const hit = matching.find((f) => r.trigger.test(read(f)));
    if (hit && !r.absent.test(matching.map(read).join("\n"))) findings.push(makeFinding(r, hit, root, undefined, r.evidence));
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

// Files touched by the tool call, the text the call added (to report only new signals), and the
// files written whole (new or fully replaced), for which every finding is relevant.
function touched(p) {
  const raw = parseMaybeJson(p.tool_input ?? p.toolArgs ?? {});
  const files = [];
  const added = [];
  const whole = [];
  let patched = false; // a patch was seen, even if it only removes lines
  if (typeof raw === "string") { // e.g. a bare apply_patch body
    patched = collectPatch(raw, files, added, whole);
  } else if (raw && typeof raw === "object") {
    for (const k of ["file_path", "path", "filePath", "notebook_path"]) if (typeof raw[k] === "string") files.push(raw[k]);
    for (const k of ["new_string", "new_str", "newText", "file_text", "content"]) if (typeof raw[k] === "string") added.push(raw[k]);
    // A whole-file write (content / file_text, or a create command) has no partial-edit context.
    if (["file_text", "content"].some((k) => typeof raw[k] === "string") || raw.command === "create") whole.push(...files);
    if (Array.isArray(raw.edits)) for (const e of raw.edits) for (const k of ["new_string", "newText"]) if (typeof e?.[k] === "string") added.push(e[k]);
    if (typeof raw.command === "string" && /\*\*\* (Add|Update) File:/.test(raw.command)) patched = collectPatch(raw.command, files, added, whole);
  }
  return { files, added, whole, patched };
}

function collectPatch(text, files, added, whole) {
  for (const m of text.matchAll(/^\*\*\* (Add|Update) File:\s*(.+?)\s*$/gm)) {
    files.push(m[2]);
    if (m[1] === "Add") whole.push(m[2]);
  }
  // A rename ("*** Move to:") leaves the file at its destination path only.
  for (const m of text.matchAll(/^\*\*\* Move to:\s*(.+?)\s*$/gm)) files.push(m[1]);
  for (const l of text.split(/\r?\n/)) if (l.startsWith("+") && !l.startsWith("+++")) added.push(l.slice(1));
  return /^\*\*\* (?:Add|Update) File:/m.test(text);
}

// Remembers which file-level findings the hook already reported (best effort, never throws).
const SEEN_FILE = path.join(os.tmpdir(), "greensoft-hook-seen.json");
const seenKey = (root, f) => `${path.resolve(root, f.file)}|${f.rule}`;
function loadSeen() {
  try { return new Set(JSON.parse(fs.readFileSync(SEEN_FILE, "utf8"))); } catch { return new Set(); }
}
function saveSeen(set) {
  try { fs.writeFileSync(SEEN_FILE, JSON.stringify([...set].slice(-500))); } catch { /* best effort */ }
}

function runHook() {
  let raw = "";
  try { raw = fs.readFileSync(0, "utf8"); } catch { process.exit(0); }
  let payload;
  try { payload = JSON.parse(raw); } catch { process.exit(0); }
  const fmtArg = args.indexOf("--format");
  const format = fmtArg >= 0 ? args[fmtArg + 1] : detectFormat(payload);
  const cwd = payload.cwd || process.cwd();
  const { files: rawFiles, added, whole: rawWhole, patched } = touched(payload);
  const files = [...new Set(rawFiles.map((f) => path.resolve(cwd, f)))].filter((f) => fs.existsSync(f));
  if (!files.length) process.exit(0);
  const root = process.env.CLAUDE_PROJECT_DIR || cwd;
  const wholeRel = new Set(rawWhole.map((f) => path.relative(root, path.resolve(cwd, f)) || path.basename(f)));
  const res = scan(root, files);
  // For edits, only report what the edit itself introduced, so legacy files do not repeat the
  // same warnings on every change. Whole-file writes and new files report everything.
  let relevant = res.findings.filter((f) => f.severity !== "info");
  if (added.length || patched) { // a removal-only patch has no added text: nothing new to report
    const addedText = added.join("\n");
    // File-level findings (no line) cannot be tied to the edit and the pre-edit file is gone, so
    // on a partial edit each one is reported once per file and rule, then remembered.
    const seen = loadSeen();
    const fileLevel = (f) => !f.line && !f.snippet;
    relevant = relevant.filter((f) => {
      if (wholeRel.has(f.file)) return true;
      if (fileLevel(f)) return added.length > 0 && !seen.has(seenKey(root, f));
      return f.line && f.snippet && addedText.includes(f.snippet.slice(0, 120));
    });
    for (const f of relevant) if (fileLevel(f)) seen.add(seenKey(root, f));
    saveSeen(seen);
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

if (args.includes("--hook")) {
  runHook();
} else if (args.includes("--list-rules")) {
  for (const r of RULES.all) console.log(`${r.id}\t${r.varies || r.severityOf ? "varies" : r.severity}\t${r.family}\t${r.title}`);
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
