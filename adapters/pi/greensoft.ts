// GreenSoft extension for the Pi coding agent (EXPERIMENTAL, untested against a live Pi).
// After each write/edit, runs the bundled scanner on the touched file and appends any green
// anti-pattern signals to the tool result so the model sees them.
//
// Install: copy to .pi/extensions/greensoft.ts (project) or ~/.pi/agent/extensions/ (global),
// and install the skills too (node scripts/install.mjs --target pi) so the scanner is present.
// The tool_result fields used here (toolName, input, content, isError) come from Pi's extension
// docs; the exact input field names for write/edit could not be verified, so several spellings
// are tried. Check against your Pi version.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const REL = path.join("green-audit", "scripts", "green-scan.mjs");

function findScanner(cwd: string): string | undefined {
  const candidates = [
    process.env.GREENSOFT_SCAN,
    path.join(cwd, ".pi", "skills", REL),
    path.join(cwd, ".agents", "skills", REL),
    path.join(os.homedir(), ".pi", "agent", "skills", REL),
    path.join(os.homedir(), ".agents", "skills", REL),
  ];
  return candidates.find((c) => c && fs.existsSync(c));
}

export default function (pi: ExtensionAPI) {
  pi.on("tool_result", async (event: any, ctx: any) => {
    if ((event.toolName !== "write" && event.toolName !== "edit") || event.isError) return;
    const input = event.input ?? {};
    const file = input.path ?? input.file_path ?? input.filePath;
    if (typeof file !== "string") return;
    const cwd: string = ctx?.cwd ?? process.cwd(); // session cwd, which may differ from the process cwd
    const scanner = findScanner(cwd);
    if (!scanner) return;

    const tool_input: Record<string, unknown> = { file_path: file };
    if (Array.isArray(input.edits)) tool_input.edits = input.edits.map((e: any) => ({ new_string: e.newText }));
    else if (typeof input.content === "string") tool_input.content = input.content;

    let out = "";
    try {
      out = execFileSync("node", [scanner, "--hook", "--format", "copilot"], {
        input: JSON.stringify({ cwd, tool_name: event.toolName, tool_input }),
        encoding: "utf8",
        timeout: 15000,
      });
    } catch {
      return;
    }
    if (!out.trim()) return;
    const msg = JSON.parse(out).additionalContext as string | undefined;
    if (!msg) return;
    return { content: [...(event.content ?? []), { type: "text", text: msg }] };
  });
}
