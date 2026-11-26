import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

HOOK = Path(__file__).with_name("verify_fix_stop_gate.py")
SID = "sess-1"


def iso(delta_h=0):
    return (datetime.now(timezone.utc) - timedelta(hours=delta_h)).isoformat()


class Gate(unittest.TestCase):
    def setUp(self):
        self._t = tempfile.TemporaryDirectory()
        self.root = Path(self._t.name)
        self.run = self.root / ".verify-fix-runs" / "r1"
        self.run.mkdir(parents=True)

    def tearDown(self):
        self._t.cleanup()

    def marker(self, **kw):
        d = {"session_id": SID, "started_at": iso(), "gids": ["g1"], "dry_run": False}
        d.update(kw)
        (self.run / "ACTIVE").write_text(json.dumps(d))

    def call(self, sid=SID, use_env=True, path_prefix=None, **extra):
        env = dict(os.environ)
        env.pop("CLAUDE_PROJECT_DIR", None)
        if use_env:
            env["CLAUDE_PROJECT_DIR"] = str(self.root)
        if path_prefix:
            env["PATH"] = str(path_prefix) + os.pathsep + env.get("PATH", "")
        p = subprocess.run([sys.executable, str(HOOK)], input=json.dumps({"session_id": sid, **extra}),
                           capture_output=True, text=True, env=env)
        self.assertEqual(p.returncode, 0)
        return p.stdout

    def touch(self, *names, gid="g1"):
        d = self.run / gid
        d.mkdir(exist_ok=True)
        for n in names:
            (d / n).write_text("x")

    def test_no_active_noop(self):
        self.assertEqual(self.call(), "")

    def test_no_runs_dir_noop(self):
        self._t.cleanup()
        self._t = tempfile.TemporaryDirectory()
        self.root = Path(self._t.name)
        self.assertEqual(self.call(), "")

    def test_missing_ledger_blocks(self):
        self.marker()
        self.touch("preflight.json", "REPORT.md")
        out = json.loads(self.call())
        self.assertEqual(out["decision"], "block")
        self.assertIn("g1/ledger.json", out["reason"])
        self.assertNotIn("g1/REPORT.md", out["reason"])
        self.assertIn("BLOCKED.md", out["reason"])
        self.assertTrue(out["reason"].endswith("remove ACTIVE."))

    def test_other_session_untouched(self):
        self.marker()
        self.assertEqual(self.call(sid="other"), "")

    def test_complete_allows(self):
        self.marker()
        self.touch("preflight.json", "ledger.json", "ticket-verdict.json", "REPORT.md")
        self.assertEqual(self.call(), "")

    def test_missing_ticket_verdict_blocks(self):
        # C3: a run never ends without a computed verdict
        self.marker()
        self.touch("preflight.json", "ledger.json", "REPORT.md")
        out = json.loads(self.call())
        self.assertEqual(out["decision"], "block")
        self.assertIn("g1/ticket-verdict.json", out["reason"])

    def test_dry_run_needs_preflight_only(self):
        self.marker(dry_run=True)
        self.assertIn("g1/preflight.json", self.call())
        self.touch("preflight.json")
        self.assertEqual(self.call(), "")

    def test_third_block_allows(self):
        self.marker()
        self.assertIn("block", self.call())
        self.assertIn("block", self.call(stop_hook_active=True))
        self.assertEqual(self.call(stop_hook_active=True), "")

    def test_old_active_ignored(self):
        self.marker(started_at=iso(13))
        self.assertEqual(self.call(), "")

    def test_blocked_md_allows(self):
        self.marker()
        (self.run / "BLOCKED.md").write_text("why")
        self.assertEqual(self.call(), "")

    def test_bad_json_ignored(self):
        (self.run / "ACTIVE").write_text("{nope")
        self.assertEqual(self.call(), "")

    def test_multiple_gids_listed(self):
        self.marker(gids=["a", "b"])
        r = json.loads(self.call())["reason"]
        for f in ("a/preflight.json", "b/REPORT.md"):
            self.assertIn(f, r)

    def test_future_dated_ignored(self):
        self.marker(started_at=iso(-2))
        self.assertEqual(self.call(), "")

    def test_gid_traversal_not_followed(self):
        self.marker(gids=["../x", "a/b"])
        self.assertEqual(self.call(), "")

    def test_cwd_fallback_when_env_unset(self):
        self.marker()
        out = self.call(use_env=False, cwd=str(self.root))
        self.assertIn("g1/ledger.json", out)

    # I10: one root rule with run-init.mjs: CLAUDE_PROJECT_DIR, else git top level of cwd, else cwd.
    def test_git_toplevel_when_env_unset(self):
        subprocess.run(["git", "init", "-q", str(self.root)], check=True)
        sub = self.root / "a" / "b"
        sub.mkdir(parents=True)
        self.marker()
        out = self.call(use_env=False, cwd=str(sub))
        self.assertIn("g1/ledger.json", out)

    def fake_git(self):
        """A git on PATH that records each call; returns (bin dir, log file)."""
        b = self.root / "fakebin"
        b.mkdir()
        log = self.root / "git-called"
        g = b / "git"
        g.write_text(f"#!/bin/sh\necho called >> '{log}'\nexit 1\n")
        g.chmod(0o755)
        return b, log

    def test_normal_session_never_spawns_git(self):
        b, log = self.fake_git()
        self.marker()
        self.call(path_prefix=b)  # CLAUDE_PROJECT_DIR set: no git
        plain = Path(tempfile.mkdtemp())
        self.assertEqual(self.call(use_env=False, path_prefix=b, cwd=str(plain)), "")  # no .verify-fix-runs anywhere up
        self.assertFalse(log.exists())

    def test_git_failure_falls_back_to_cwd(self):
        b, log = self.fake_git()
        self.marker()
        out = self.call(use_env=False, path_prefix=b, cwd=str(self.root))
        self.assertIn("g1/ledger.json", out)
        self.assertTrue(log.exists())


if __name__ == "__main__":
    unittest.main()
