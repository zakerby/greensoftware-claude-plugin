#!/usr/bin/env node
// Install the GreenSoft skills (Agent Skills format) into the folder a harness reads.
//
//   node install.mjs --target agents|codex|copilot|antigravity|pi|claude [--global] [--dest DIR]
//
// Without --global the skills go into the current project; with it, into the user profile.
// Skills are plain folders (SKILL.md + scripts/ + references/), so installing is a copy.
// Hooks and agents are harness-specific and live in ../adapters/ (see the README).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const skillsSrc = path.resolve(here, "..", "skills");
const home = os.homedir();

// target -> [project dir, user dir], from each harness's skills documentation.
const TARGETS = {
  agents: [".agents/skills", path.join(home, ".agents/skills")], // shared convention
  codex: [".agents/skills", path.join(home, ".agents/skills")],
  copilot: [".github/skills", path.join(home, ".copilot/skills")],
  antigravity: [".agents/skills", path.join(home, ".gemini/config/skills")],
  pi: [".pi/skills", path.join(home, ".pi/agent/skills")],
  claude: [".claude/skills", path.join(home, ".claude/skills")],
};

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const target = opt("--target");
if (!target || !TARGETS[target]) {
  console.error(`Usage: node install.mjs --target ${Object.keys(TARGETS).join("|")} [--global] [--dest DIR]`);
  process.exit(1);
}
const dest = path.resolve(opt("--dest") || (args.includes("--global") ? TARGETS[target][1] : TARGETS[target][0]));

fs.mkdirSync(dest, { recursive: true });
for (const name of fs.readdirSync(skillsSrc)) {
  const from = path.join(skillsSrc, name);
  if (!fs.statSync(from).isDirectory()) continue;
  fs.cpSync(from, path.join(dest, name), { recursive: true, force: true });
  console.log(`installed ${name} -> ${path.join(dest, name)}`);
}
console.log(`\nDone. The scanner is at ${path.join(dest, "green-audit/scripts/green-scan.mjs")}.`);
console.log("Optional hook/agent templates for this harness are in plugins/greensoft/adapters/.");
