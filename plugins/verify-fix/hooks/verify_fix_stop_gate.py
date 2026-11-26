#!/usr/bin/env python3
"""
verify-fix stop gate — Claude Code Stop hook.

Blocks a session from ending while its verify-fix run is missing evidence files.
Project root rule (single, shared with checks/run-init.mjs projectRoot): CLAUDE_PROJECT_DIR if set,
else `git rev-parse --show-toplevel` from the hook input "cwd", else that cwd.
.verify-fix-runs is created under that same root.
Speed: a normal session never spawns git. CLAUDE_PROJECT_DIR set (always, for hooks) -> no git. Unset -> git
runs only when cwd or one of its ancestors holds a .verify-fix-runs dir (the git top level is always cwd or an
ancestor, so without one there is nothing to gate); 2 s timeout, any failure -> cwd.
Acts only when <project>/.verify-fix-runs/<runid>/ACTIVE names this session_id;
every other session is a silent no-op. Any error exits 0 silently.

ACTIVE: {"session_id": "...", "started_at": "<ISO>", "gids": [...], "dry_run": false}
Required per gid (<run-dir>/<gid>/): preflight.json, ledger.json, ticket-verdict.json, REPORT.md
(dry_run: preflight.json only). BLOCKED.md in the run dir => allow.
At most MAX_BLOCKS blocks per run (counter file .stop-gate-count).
"""
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

MAX_BLOCKS = 2
MAX_AGE_S = 12 * 3600
REQUIRED = ("preflight.json", "ledger.json", "ticket-verdict.json", "REPORT.md")


def _age_ok(marker: Path, data: dict) -> bool:
    ts = None
    try:
        s = str(data.get("started_at", "")).replace("Z", "+00:00")
        d = datetime.fromisoformat(s)
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        ts = d.timestamp()
    except Exception:
        ts = marker.stat().st_mtime
    age = time.time() - ts
    return 0 <= age <= MAX_AGE_S  # future-dated (negative age) => ignored


def project_root(cwd: Path):
    env = os.environ.get("CLAUDE_PROJECT_DIR")
    if env:
        return Path(env)
    # cheap stat walk first: no .verify-fix-runs at cwd or above -> nothing to gate, never spawn git
    if not any((d / ".verify-fix-runs").is_dir() for d in (cwd, *cwd.parents)):
        return None
    try:
        p = subprocess.run(["git", "-C", str(cwd), "rev-parse", "--show-toplevel"],
                           capture_output=True, text=True, timeout=2)
        top = p.stdout.strip()
        if p.returncode == 0 and top:
            return Path(top)
    except Exception:
        pass
    return cwd


def main() -> None:
    hook = json.loads(sys.stdin.read() or "{}")
    sid = hook.get("session_id")
    if not sid:
        return
    root = project_root(Path(hook.get("cwd") or os.getcwd()))
    if root is None:
        return
    runs = root / ".verify-fix-runs"
    if not runs.is_dir():
        return
    for marker in sorted(runs.glob("*/ACTIVE")):
        try:
            data = json.loads(marker.read_text())
            if not isinstance(data, dict) or data.get("session_id") != sid:
                continue
            if not _age_ok(marker, data):
                continue
            run_dir = marker.parent
            if (run_dir / "BLOCKED.md").exists():
                continue
            need = REQUIRED[:1] if data.get("dry_run") else REQUIRED
            missing = []
            for gid in data.get("gids") or []:
                g = str(gid)
                if not g or g in (".", "..") or "/" in g or "\\" in g:
                    continue  # unsafe gid: never look outside the run dir
                for f in need:
                    if not (run_dir / str(gid) / f).exists():
                        missing.append(f"{gid}/{f}")
            if not missing:
                continue
            counter = run_dir / ".stop-gate-count"
            try:
                n = int(counter.read_text().strip())
            except Exception:
                n = 0
            if n >= MAX_BLOCKS:
                continue
            counter.write_text(str(n + 1))
            reason = (
                "verify-fix run incomplete. Missing: " + ", ".join(missing) + ". "
                f"Finish them, or if the run cannot continue write {run_dir}/BLOCKED.md "
                "with the reason and remove ACTIVE."
            )
            print(json.dumps({"decision": "block", "reason": reason}))
            return
        except Exception:
            continue


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
    sys.exit(0)
