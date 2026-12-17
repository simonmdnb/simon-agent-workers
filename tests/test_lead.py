"""Tests for scripts/lead.py. Run: python3 -m unittest discover -s tests (standard library only)."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "lead.py"
WRAPPER = ROOT / "scripts" / "validate-state.sh"

LEAD = {"last_ts": "1731312345.000100", "channel_id": "C1", "halted": False, "day": "2026-11-25",
        "started_today": 0, "max_tickets_per_day": 10, "max_active": 3, "review_min_lines": 150,
        "digest_enabled": True, "digest_time": "08:30", "started_at": "2026-11-25T08:00:00+00:00"}


def task(ts, status="in_progress", **extra):
    t = {"slack_channel_id": "C1", "slack_thread_ts": ts, "linear_issue": "X-1", "branch": "b",
         "worktree": "/w", "pr": None, "status": status, "assigned_agent": "frontend-dev", "hop_count": 0,
         "fail_loops": 0, "notes_file": "state/tickets/X.md"}
    t.update(extra)
    return t


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.state = Path(self.tmp.name)
        self.now = "2026-11-25T09:00:00+00:00"  # a Wednesday
        self.write(LEAD, {})

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, lead, tasks):
        (self.state / "lead.json").write_text(json.dumps(lead))
        (self.state / "tasks.json").write_text(json.dumps(tasks))

    def read(self, name):
        return json.loads((self.state / name).read_text())

    def run_cmd(self, *args, stdin=None):
        env = dict(os.environ, LEAD_STATE_DIR=str(self.state), LEAD_NOW=self.now)
        p = subprocess.run([sys.executable, str(SCRIPT)] + list(args), env=env, input=stdin,
                           capture_output=True, text=True)
        return p.returncode, (p.stdout + p.stderr).strip()

    def tick(self):
        code, out = self.run_cmd("tick")
        self.assertEqual(code, 0, out)
        return json.loads(out)


class ValidationTests(Base):
    def report(self, **over):
        r = {"type": "READY", "ticket": "PORTM-101", "role": "frontend-dev", "summary": "ok", "pr": 12,
             "evidence": [{"command": "npm test", "output": "pass"}], "needs": ""}
        r.update(over)
        return json.dumps({k: v for k, v in r.items() if v is not None})

    def test_valid_report(self):
        self.assertEqual(self.run_cmd("validate", "report", "-", stdin=self.report()), (0, "report ok"))

    def test_role_type_mismatch(self):
        code, out = self.run_cmd("validate", "report", "-", stdin=self.report(type="PASS"))
        self.assertEqual(code, 1)
        self.assertIn("role may not return this type", out)

    def test_ready_needs_pr(self):
        code, out = self.run_cmd("validate", "report", "-", stdin=self.report(pr=None))
        self.assertEqual(code, 1)
        self.assertIn("missing required property 'pr'", out)

    def test_fail_needs_repro_and_evidence(self):
        bad = self.report(type="FAIL", role="qa", evidence=[])
        code, out = self.run_cmd("validate", "report", "-", stdin=bad)
        self.assertEqual(code, 1)
        self.assertIn("repro", out)
        self.assertIn("evidence", out)

    def test_blocked_needs_needs(self):
        code, out = self.run_cmd("validate", "report", "-", stdin=self.report(type="BLOCKED", needs=""))
        self.assertEqual(code, 1)
        self.assertIn("needs", out)

    def test_maintainer_ready_needs_commit(self):
        bad = self.report(role="maintainer", ticket="META-1", pr=None)
        code, out = self.run_cmd("validate", "report", "-", stdin=bad)
        self.assertEqual(code, 1)
        self.assertIn("'commit'", out)
        good = self.report(role="maintainer", ticket="META-1", pr=None, commit="a1b2c3d", delivery="direct")
        self.assertEqual(self.run_cmd("validate", "report", "-", stdin=good), (0, "report ok"))

    def test_architect_ready_pr_null_ok_but_dev_still_needs_pr(self):
        good = self.report(role="architect", ticket="ILT-9", pr=None, deliverables=["state/designs/ILT-9/plan.md"])
        self.assertEqual(self.run_cmd("validate", "report", "-", stdin=good), (0, "report ok"))
        bad = self.report(role="backend-dev", pr=None)
        code, out = self.run_cmd("validate", "report", "-", stdin=bad)
        self.assertEqual(code, 1)
        self.assertIn("missing required property 'pr'", out)

    def test_bad_json(self):
        self.assertEqual(self.run_cmd("validate", "report", "-", stdin="{nope"), (1, "report: not valid JSON"))

    def test_state_waiting_needs_pr(self):
        self.write(LEAD, {"X-1": task("1.1", status="waiting_qa")})
        code, out = self.run_cmd("validate", "state")
        self.assertEqual(code, 1)
        self.assertIn("X-1", out)
        self.assertIn("pr", out)

    def test_state_waiting_pr_null_exemptions(self):
        for status in ("waiting_qa", "waiting_simon"):
            for agent, ok in (("architect", True), ("maintainer", True),
                              ("frontend-dev", False), ("backend-dev", False)):
                with self.subTest(status=status, agent=agent):
                    self.write(LEAD, {"X-1": task("1.1", status=status, assigned_agent=agent, pr=None)})
                    code, out = self.run_cmd("validate", "state")
                    if ok:
                        self.assertEqual((code, out), (0, "state ok"))
                    else:
                        self.assertEqual(code, 1)
                        self.assertIn("pr", out)

    def test_state_bad_ticket_key_and_hop(self):
        self.write(LEAD, {"nope": task("1.1", hop_count=9)})
        code, out = self.run_cmd("validate", "state")
        self.assertEqual(code, 1)
        self.assertIn("key 'nope'", out)
        self.assertIn("hop_count", out)

    def test_wrapper_script(self):
        env = dict(os.environ, LEAD_STATE_DIR=str(self.state))
        p = subprocess.run([str(WRAPPER), "state"], env=env, capture_output=True, text=True)
        self.assertEqual((p.returncode, p.stdout.strip()), (0, "state ok"))
        p = subprocess.run([str(WRAPPER), "bogus"], env=env, capture_output=True, text=True)
        self.assertEqual(p.returncode, 2)

    def test_metrics_lines_checked(self):
        (self.state / "metrics.jsonl").write_text('{"ticket":"X-1","outcome":"weird"}\n')
        code, out = self.run_cmd("validate", "state")
        self.assertEqual(code, 1)
        self.assertIn("metrics.jsonl line 1", out)


class LimitTests(Base):
    def test_day_rollover_resets_counter(self):
        self.write(dict(LEAD, day="2026-11-24", started_today=7), {})
        self.assertEqual(self.tick()["started_today"], 0)
        self.assertEqual(self.read("lead.json")["day"], "2026-11-25")

    def test_defaults_written_back(self):
        lead = {k: v for k, v in LEAD.items() if k not in ("max_active", "digest_time")}
        self.write(lead, {})
        self.tick()
        saved = self.read("lead.json")
        self.assertEqual((saved["max_active"], saved["digest_time"]), (3, "08:30"))

    def test_admit(self):
        self.assertEqual(self.run_cmd("admit"), (0, "START"))
        self.write(dict(LEAD, started_today=10), {})
        self.assertEqual(self.run_cmd("admit"), (0, "QUEUED daily_limit 10/10"))
        self.write(LEAD, {"A-1": task("1.1"), "A-2": task("2.1", "blocked"), "A-3": task("3.1", "waiting_simon", pr=5)})
        self.assertEqual(self.run_cmd("admit"), (0, "QUEUED active_cap 3/3"))

    def test_new_counts_and_queued_does_not(self):
        args = ["--ts", "1731312345.000200", "--linear", "PORTM-101", "--branch", "b", "--worktree", "/w",
                "--agent", "frontend-dev"]
        code, out = self.run_cmd("new", "PORTM-101", *args)
        self.assertEqual(code, 0, out)
        self.assertEqual(self.read("lead.json")["started_today"], 1)
        saved = self.read("tasks.json")["PORTM-101"]
        self.assertEqual(saved["status"], "in_progress")
        self.assertTrue(saved["slack_thread_url"].endswith("/archives/C1/p1731312345000200"))
        self.assertTrue(saved["started_at"])
        self.run_cmd("new", "PORTM-102", *args, "--queued-reason", "daily_limit")
        self.assertEqual(self.read("lead.json")["started_today"], 1)
        self.assertEqual(self.read("tasks.json")["PORTM-102"]["status"], "queued")
        code, out = self.run_cmd("new", "PORTM-101", *args)
        self.assertEqual(code, 1)
        self.assertIn("already exists", out)

    def test_promotion_oldest_first_and_stops_at_limit(self):
        tasks = {"A-1": task("100.1", "queued", queued_reason="active_cap"),
                 "A-2": task("50.1", "queued", queued_reason="active_cap"),
                 "A-3": task("200.1", "queued", queued_reason="active_cap"),
                 "A-4": task("10.1")}
        self.write(dict(LEAD, max_active=3), tasks)
        self.assertEqual(self.tick()["promote"], ["A-2", "A-1"])  # active 1, room for 2
        self.assertEqual(self.run_cmd("promote", "A-2")[0], 0)
        self.assertEqual(self.run_cmd("promote", "A-1")[0], 0)
        code, out = self.run_cmd("promote", "A-3")
        self.assertEqual(code, 1)
        self.assertIn("active_cap", out)
        self.assertEqual(self.read("lead.json")["started_today"], 2)
        self.assertNotIn("queued_reason", self.read("tasks.json")["A-2"])

    def test_raising_limit_makes_ticket_promotable(self):
        self.write(dict(LEAD, started_today=10), {"A-1": task("1.1", "queued", queued_reason="daily_limit")})
        self.assertEqual(self.tick()["promote"], [])
        code, out = self.run_cmd("limit", "12")
        self.assertEqual(code, 0)
        self.assertIn("max_tickets_per_day 10 -> 12 (started today 10/12)", out)
        self.assertEqual(self.tick()["promote"], ["A-1"])


class SettingsTests(Base):
    def test_set_variants_and_confirmation(self):
        code, out = self.run_cmd("set", "max active", "2")
        self.assertEqual((code, out.splitlines()[0]), (0, "[LEAD -> SIMON] INFO: max_active 3 -> 2"))
        code, out = self.run_cmd("set", "digest_enabled", "off")
        self.assertIn("digest_enabled true -> false", out)
        self.assertFalse(self.read("lead.json")["digest_enabled"])

    def test_rejections_change_nothing(self):
        before = self.read("lead.json")
        for args, reason in ((("max_active", "9"), "integer 1..5"), (("max_tickets_per_day", "51"), "integer 0..50"),
                             (("max_active", "x"), "must be an integer"), (("digest_time", "25:00"), "match"),
                             (("nonsense", "1"), "unknown setting")):
            code, out = self.run_cmd("set", *args)
            self.assertEqual(code, 1, out)
            self.assertIn("rejected", out)
            self.assertIn(reason, out)
        self.assertEqual(self.read("lead.json"), before)

    def test_limit_zero_pauses_intake(self):
        self.run_cmd("limit", "0")
        self.assertEqual(self.run_cmd("admit"), (0, "QUEUED daily_limit 0/0"))

    def test_settings_lists_all(self):
        code, out = self.run_cmd("settings")
        for name in ("max_tickets_per_day", "max_active", "review_min_lines", "digest_enabled", "digest_time"):
            self.assertIn(name, out)


class CounterTests(Base):
    def test_hop_limit(self):
        self.write(LEAD, {"A-1": task("1.1", hop_count=4)})
        self.assertEqual(self.run_cmd("relay", "A-1"), (0, "OK hop 5/6"))
        code, out = self.run_cmd("relay", "A-1")
        self.assertTrue(out.startswith("STOP"))
        self.assertEqual(self.read("tasks.json")["A-1"]["status"], "blocked")
        self.run_cmd("reset-hop", "A-1")
        self.assertEqual(self.read("tasks.json")["A-1"]["hop_count"], 0)

    def test_fail_loops_block_at_three(self):
        self.write(LEAD, {"A-1": task("1.1", "waiting_qa", pr=5)})
        self.assertTrue(self.run_cmd("fail", "A-1")[1].startswith("OK fail loop 1/3"))
        self.assertEqual(self.read("tasks.json")["A-1"]["status"], "in_progress")
        self.run_cmd("fail", "A-1")
        self.assertTrue(self.run_cmd("fail", "A-1")[1].startswith("BLOCK"))
        self.assertEqual(self.read("tasks.json")["A-1"]["status"], "blocked")

    def test_cursor_only_moves_forward(self):
        self.run_cmd("cursor", "1731312345.000200")
        self.run_cmd("cursor", "1731312345.000150")
        self.assertEqual(self.read("lead.json")["last_ts"], "1731312345.000200")
        self.assertEqual(self.run_cmd("cursor", "bad")[0], 1)

    def test_update_validates_before_writing(self):
        self.write(LEAD, {"A-1": task("1.1")})
        self.assertEqual(self.run_cmd("update", "A-1", "status=waiting_qa", "pr=77")[0], 0)
        self.assertEqual(self.read("tasks.json")["A-1"]["pr"], 77)
        code, out = self.run_cmd("update", "A-1", "status=bogus")
        self.assertEqual(code, 1)
        self.assertIn("status", out)
        self.assertEqual(self.read("tasks.json")["A-1"]["status"], "waiting_qa")
        self.assertEqual(self.run_cmd("update", "A-1", "nokey=1")[0], 1)

    def test_halt_resume(self):
        self.run_cmd("halt", "stop_all")
        lead = self.read("lead.json")
        self.assertEqual((lead["halted"], lead["halt_reason"]), (True, "stop_all"))
        self.assertTrue(self.tick()["halted"])
        self.run_cmd("resume")
        self.assertFalse(self.read("lead.json")["halted"])


class ReportingTests(Base):
    def test_status_text(self):
        self.write(dict(LEAD, started_today=2), {"A-1": task("1.1", summary="doing it"),
                                                  "A-2": task("2.1", "done", pr=3)})
        code, out = self.run_cmd("status")
        self.assertEqual(code, 0)
        self.assertIn("A-1 | in_progress | frontend-dev | doing it", out)
        self.assertTrue(out.endswith("today 2/10, active 1/3"))

    def test_metrics_once_per_ticket(self):
        self.write(LEAD, {"A-1": task("1.1", "done", pr=3, started_at="2026-11-25T08:10:00+00:00")})
        self.assertEqual(self.run_cmd("metrics", "A-1", "merged")[0], 0)
        self.assertIn("already recorded", self.run_cmd("metrics", "A-1", "merged")[1])
        lines = (self.state / "metrics.jsonl").read_text().splitlines()
        self.assertEqual(len(lines), 1)
        self.assertEqual(json.loads(lines[0])["pr"], 3)
        self.assertEqual(self.run_cmd("validate", "state"), (0, "state ok"))

    def test_pr_watch_due_after_ten_minutes(self):
        old = "2026-11-25T08:45:00+00:00"
        recent = "2026-11-25T08:55:00+00:00"
        self.write(LEAD, {"A-1": task("1.1", "waiting_simon", pr=1, last_pr_check=old),
                          "A-2": task("2.1", "waiting_simon", pr=2, last_pr_check=recent),
                          "A-3": task("3.1", "waiting_qa", pr=3)})
        self.assertEqual(self.tick()["pr_watch"], ["A-1", "A-3"])

    def test_heartbeat_hourly_and_restart_nudge(self):
        self.write(LEAD, {})
        self.assertEqual(self.run_cmd("heartbeat"), (0, "NONE"))  # nothing open
        self.write(LEAD, {"A-1": task("1.1")})
        self.assertTrue(self.tick()["heartbeat_due"])
        self.assertEqual(self.run_cmd("heartbeat")[1], "DUE alive, 1 active, up 1h")
        self.assertEqual(self.run_cmd("heartbeat"), (0, "NONE"))  # within the hour
        self.write(dict(LEAD, started_at="2026-11-24T07:00:00+00:00"), {"A-1": task("1.1")})
        out = self.run_cmd("heartbeat")[1]
        self.assertIn("restart me", out)
        self.now = "2026-11-25T11:00:00+00:00"
        self.assertNotIn("restart me", self.run_cmd("heartbeat")[1])  # once per day

    def test_digest_due_window(self):
        self.assertTrue(self.tick()["digest_due"])  # Wed 09:00, after 08:30
        self.run_cmd("digest-done")
        self.assertFalse(self.tick()["digest_due"])
        self.write(dict(LEAD, day="2026-11-28"), {})
        self.now = "2026-11-28T09:00:00+00:00"  # Saturday
        self.assertFalse(self.tick()["digest_due"])
        self.now = "2026-11-25T13:00:00+00:00"  # more than 4h after digest_time
        self.write(LEAD, {})
        self.assertFalse(self.tick()["digest_due"])


if __name__ == "__main__":
    unittest.main()
