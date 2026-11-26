#!/usr/bin/env python3
"""Rebuild plugins/verify-fix/ from a qa_automation checkout.

Usage: python3 -I tools/export-from-qa-automation.py <qa_automation checkout>

Source of truth is qa_automation (branch verify-fix/v3.1 until it merges). This script copies the
skill set into the plugin layout and rewrites repo-relative paths to <plugin_root>/… and skill /
agent names to their plugin form (verify-fix:preflight, verify-fix:executor, …). It never edits
the source checkout. Re-run it after every change there; do not hand-edit plugins/verify-fix/.
"""
import os
import re
import shutil
import sys

SIBLINGS = ["preflight", "testplan", "report", "file-asana", "kb"]
AGENTS = ["understand", "executor", "reporter"]
TEXT_EXT = (".md", ".mjs", ".js", ".json", ".yaml", ".yml", ".sh", ".py", ".txt")
PLUGIN_ROOT_LINE = (
    "`<plugin_root>` = `${CLAUDE_PLUGIN_ROOT}` (this plugin's install dir). Commands run from the "
    "qa_automation repo root; pass `plugin_root` in every subagent prompt.\n"
)
AGENT_ROOT_LINE = (
    "`<plugin_root>` is the `plugin_root` value given in your prompt (the verify-fix plugin's "
    "install dir). No value given → stop and return `blocked_needs: \"plugin_root not provided\"`.\n"
)
KB_NOTE = (
    "Plugin build: `<plugin_root>/knowledge/` is a read-only snapshot. Write-backs go to the "
    "qa_automation checkout's `.claude/skills/verify-fix/knowledge/` via `kb-merge.sh` when that "
    "directory exists; otherwise leave the `kb-delta-<gid>.md` files in the run dir and say so in the report.\n"
)
CLASSIFY_IMPORT = re.compile(
    r"import \{ classifyTicket, releaseBranchFromVersion \} from '[^']*run-tools\.mjs';"
)
CLASSIFY_LOADER = """// Plugin build: run-tools.mjs lives in the qa_automation checkout, not in the plugin.
import { execFileSync as __efs } from 'node:child_process';
import { existsSync as __ex } from 'node:fs';
import { join as __join } from 'node:path';
import { pathToFileURL as __url } from 'node:url';
const __qaRoot = (() => {
  if (process.env.QA_AUTOMATION_DIR) return process.env.QA_AUTOMATION_DIR;
  try { return __efs('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return process.cwd(); }
})();
const __runTools = __join(__qaRoot, 'e2e-tests/shell_scripts/skills/verify_fix/lib/run-tools.mjs');
if (!__ex(__runTools)) {
  console.error(`verify-fix: qa_automation checkout not found (looked for ${__runTools}). Run from the qa_automation repo root or set QA_AUTOMATION_DIR.`);
  process.exit(2);
}
const { classifyTicket, releaseBranchFromVersion } = await import(__url(__runTools).href);"""


def rewrite(text, is_agent=False):
    t = text
    # skill-internal tree → plugin root
    t = t.replace(".claude/skills/verify-fix/SKILL.md", "<plugin_root>/skills/verify-fix/SKILL.md")
    t = t.replace(".claude/skills/verify-fix/phases/", "<plugin_root>/skills/verify-fix/phases/")
    t = re.sub(r"\.claude/skills/verify-fix-(x|" + "|".join(SIBLINGS) + r")/", r"<plugin_root>/skills/\1/", t)
    t = t.replace(".claude/skills/verify-fix/", "<plugin_root>/")
    t = t.replace(".claude/skills/verify-fix`", "<plugin_root>`")
    t = re.sub(r"\.claude/agents/verify-fix-(\{[^}]*\}|" + "|".join(AGENTS) + r")\.md", r"<plugin_root>/agents/\1.md", t)
    t = t.replace("e2e-tests/scripts/claude_hooks/verify_fix_stop_gate.py", "<plugin_root>/hooks/verify_fix_stop_gate.py")
    t = t.replace(".claude/hooks/verify_fix_stop_gate.py", "<plugin_root>/hooks/verify_fix_stop_gate.py")
    t = t.replace("verify-fix-x`", "verify-fix:x`")
    t = t.replace('repo="$(cd "$here/../../../.." && pwd)"', 'repo="${QA_AUTOMATION_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"')
    # names
    for s in SIBLINGS:
        t = re.sub(r"(?<![\w/.-])verify-fix-" + re.escape(s) + r"(?![\w-])", "verify-fix:" + s, t)
    for a in AGENTS:
        t = re.sub(r"(?<![\w/.-])verify-fix-" + a + r"(?![\w-])", "verify-fix:" + a, t)
    return t


def front_matter_name(text, new_name):
    return re.sub(r"(?m)\A(---\n(?:.*\n)*?)name: .*\n", lambda m: m.group(1) + f"name: {new_name}\n", text, count=1)


def insert_after_title(text, line):
    m = re.search(r"(?m)^# .*\n", text)
    if not m:
        m = re.search(r"\A---\n(?:.*\n)*?---\n", text)
    if not m:
        return line + "\n" + text
    return text[: m.end()] + "\n" + line + text[m.end():]


def copy_tree(src, dst, skip=()):
    for root, dirs, files in os.walk(src):
        dirs[:] = [d for d in dirs if d not in ("out", "node_modules", "__pycache__")]
        rel = os.path.relpath(root, src)
        if rel != "." and rel.split(os.sep)[0] in skip:
            continue
        for f in files:
            if rel == "." and f in skip:
                continue
            s = os.path.join(root, f)
            d = os.path.join(dst, rel, f) if rel != "." else os.path.join(dst, f)
            os.makedirs(os.path.dirname(d), exist_ok=True)
            if f.endswith(TEXT_EXT) and f != "selector-index.json":
                with open(s, encoding="utf-8") as fh:
                    t = rewrite(fh.read())
                if f == "classify.mjs":
                    t, n = CLASSIFY_IMPORT.subn(CLASSIFY_LOADER, t)
                    if n != 1:
                        sys.exit("export: classify.mjs import line not found — update CLASSIFY_IMPORT")
                with open(d, "w", encoding="utf-8") as fh:
                    fh.write(t)
                shutil.copymode(s, d)
            else:
                shutil.copy2(s, d)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    qa = os.path.abspath(sys.argv[1])
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.join(here, "plugins", "verify-fix")
    S = os.path.join(qa, ".claude/skills/verify-fix")
    if not os.path.isfile(os.path.join(S, "SKILL.md")):
        sys.exit(f"export: {S}/SKILL.md not found")
    keep_manifest = None
    mf = os.path.join(out, ".claude-plugin", "plugin.json")
    if os.path.isfile(mf):
        keep_manifest = open(mf, encoding="utf-8").read()
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)

    # 1. skill-internal tree (checks, knowledge, evals, defaults.yaml, jenkins, …) → plugin root
    copy_tree(S, out, skip=("SKILL.md", "phases", "harmonisation"))
    # 2. orchestrator skill
    copy_tree(os.path.join(S, "phases"), os.path.join(out, "skills/verify-fix/phases"))
    t = rewrite(open(os.path.join(S, "SKILL.md"), encoding="utf-8").read())
    t = insert_after_title(front_matter_name(t, "verify-fix"), PLUGIN_ROOT_LINE)
    os.makedirs(os.path.join(out, "skills/verify-fix"), exist_ok=True)
    open(os.path.join(out, "skills/verify-fix/SKILL.md"), "w", encoding="utf-8").write(t)
    # 3. sibling skills
    for s in SIBLINGS:
        src = os.path.join(qa, f".claude/skills/verify-fix-{s}")
        copy_tree(src, os.path.join(out, "skills", s))
        p = os.path.join(out, "skills", s, "SKILL.md")
        t = open(p, encoding="utf-8").read()
        t = insert_after_title(front_matter_name(t, s), PLUGIN_ROOT_LINE + (KB_NOTE if s == "kb" else ""))
        open(p, "w", encoding="utf-8").write(t)
    # 4. agents
    os.makedirs(os.path.join(out, "agents"))
    for a in AGENTS:
        t = rewrite(open(os.path.join(qa, f".claude/agents/verify-fix-{a}.md"), encoding="utf-8").read(), True)
        t = insert_after_title(front_matter_name(t, a), AGENT_ROOT_LINE)
        open(os.path.join(out, "agents", f"{a}.md"), "w", encoding="utf-8").write(t)
    # 5. stop gate hook
    os.makedirs(os.path.join(out, "hooks"))
    for f in ("verify_fix_stop_gate.py", "test_verify_fix_stop_gate.py"):
        shutil.copy2(os.path.join(qa, "e2e-tests/scripts/claude_hooks", f), os.path.join(out, "hooks", f))
    open(os.path.join(out, "hooks/hooks.json"), "w", encoding="utf-8").write(
        '{\n  "description": "verify-fix stop gate: a verify-fix run cannot end before its evidence files exist. No-op for every other session; fails open.",\n'
        '  "hooks": {\n    "Stop": [\n      {\n        "hooks": [\n          {\n            "type": "command",\n'
        '            "command": "python3 \\"${CLAUDE_PLUGIN_ROOT}/hooks/verify_fix_stop_gate.py\\" || true",\n'
        '            "timeout": 5\n          }\n        ]\n      }\n    ]\n  }\n}\n'
    )
    # 6. manifest
    os.makedirs(os.path.join(out, ".claude-plugin"))
    open(mf, "w", encoding="utf-8").write(
        keep_manifest
        or '{\n  "name": "verify-fix",\n  "version": "3.2.0",\n  "description": "Validate Asana tickets on the Prophecy web app: preflight gate, exact repro + full QA plan, evidence-backed verdicts. Requires a qa_automation checkout."\n}\n'
    )
    # leftovers that would break in a plugin
    bad = []
    for root, _, files in os.walk(out):
        for f in files:
            if f.endswith(TEXT_EXT) and f != "selector-index.json":
                p = os.path.join(root, f)
                for i, line in enumerate(open(p, encoding="utf-8"), 1):
                    if (".claude/skills/verify-fix" in line or ".claude/agents/verify-fix" in line) and "Plugin build:" not in line:
                        bad.append(f"{os.path.relpath(p, out)}:{i}")
    print(f"exported to {out}")
    print(f"unrewritten repo paths: {len(bad)}")
    for b in bad[:40]:
        print("  " + b)


if __name__ == "__main__":
    main()
