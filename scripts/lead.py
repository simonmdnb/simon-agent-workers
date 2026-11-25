#!/usr/bin/env python3
"""Deterministic state operations for the Lead. Python 3.9+, standard library only.

The Lead (an LLM) decides what Simon meant and what to post. This script does the counting,
limits, queueing, validation and file writes, so none of that depends on the model following prose.

  validate state | report <file|->     check against shared/schemas/*.json (the single source of truth)
  tick                                 day rollover, defaults, and what needs attention (JSON)
  admit                                START or QUEUED <reason> for a new ticket
  new <ticket> ...                     create a task record (counts toward started_today unless queued)
  promote <ticket>                     start a queued ticket if both limits allow
  update <ticket> key=value ...        change task fields (validated before writing)
  cursor <slack ts>                    move last_ts forward (never backward)
  set <name> <value> | limit [n] | settings
  relay <ticket> | reset-hop <ticket>  hop counter (OK or STOP at 6)
  fail <ticket>                        fail-loop counter (OK or BLOCK at 3)
  halt <stop_all|members> | resume
  status                               ready-to-post STATUS text
  metrics <ticket> <outcome>           append one line to state/metrics.jsonl
  heartbeat                            DUE <text> or NONE (also writes last_heartbeat)
  digest-done                          record that today's digest was posted
  started-today <n>                    rebuild only: set the counter from TASK roots

Every write is validated first. An invalid result is refused and nothing is written.
Exit 0 ok, 1 invalid data or refused request, 2 usage or missing file.

Environment (tests): LEAD_STATE_DIR overrides ./state, LEAD_NOW overrides the clock (ISO time).
"""

import argparse
import datetime
import json
import os
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATE = Path(os.environ.get("LEAD_STATE_DIR") or ROOT / "state")
SCHEMAS = ROOT / "shared" / "schemas"

ACTIVE = ("in_progress", "waiting_qa", "waiting_simon", "blocked")
MAX_HOPS = 6
MAX_FAILS = 3
PR_CHECK_MINUTES = 10
HEARTBEAT_MINUTES = 60
DEFAULT_WORKSPACE = "trustedpartnerstalk"
SETTING_NAMES = ("max_tickets_per_day", "max_active", "review_min_lines", "digest_enabled", "digest_time")


class Refused(Exception):
    """A request that cannot be done. Message is shown to the Lead."""


# ---------------------------------------------------------------- JSON Schema subset

def is_type(v, t):
    if t == "string":
        return isinstance(v, str)
    if t == "integer":
        return (isinstance(v, int) and not isinstance(v, bool)) or (isinstance(v, float) and v.is_integer())
    if t == "number":
        return isinstance(v, (int, float)) and not isinstance(v, bool)
    if t == "boolean":
        return isinstance(v, bool)
    if t == "null":
        return v is None
    if t == "object":
        return isinstance(v, dict)
    if t == "array":
        return isinstance(v, list)
    raise ValueError("unsupported type in schema: %s" % t)


def _ref(ref, root):
    node = root
    for part in ref.lstrip("#/").split("/"):
        node = node[part]
    return node


def _describe(cond):
    parts = []
    for k, sub in cond.get("properties", {}).items():
        if "const" in sub:
            parts.append("%s=%s" % (k, sub["const"]))
        elif "enum" in sub:
            parts.append("%s in [%s]" % (k, ", ".join(map(str, sub["enum"]))))
        elif "not" in sub and "const" in sub["not"]:
            parts.append("%s!=%s" % (k, sub["not"]["const"]))
    return ", ".join(parts)


def check(v, s, root, path=""):
    """Return a list of error strings for value v against schema s (draft 2020-12 subset)."""
    if "$ref" in s:
        return check(v, _ref(s["$ref"], root), root, path)
    where = path or "(root)"
    errs = []
    if "type" in s:
        types = s["type"] if isinstance(s["type"], list) else [s["type"]]
        if not any(is_type(v, t) for t in types):
            return ["%s: must be %s" % (where, " or ".join(types))]
    if "const" in s and v != s["const"]:
        errs.append("%s: must be %s" % (where, json.dumps(s["const"])))
    if "enum" in s and v not in s["enum"]:
        errs.append("%s: must be one of %s" % (where, ", ".join(json.dumps(x) for x in s["enum"])))
    if isinstance(v, str):
        if "minLength" in s and len(v) < s["minLength"]:
            errs.append("%s: must be at least %d characters" % (where, s["minLength"]))
        if "maxLength" in s and len(v) > s["maxLength"]:
            errs.append("%s: must be at most %d characters" % (where, s["maxLength"]))
        if "pattern" in s and not re.search(s["pattern"], v):
            errs.append("%s: must match %s" % (where, s["pattern"]))
    if is_type(v, "number"):
        if "minimum" in s and v < s["minimum"]:
            errs.append("%s: must be >= %s" % (where, s["minimum"]))
        if "maximum" in s and v > s["maximum"]:
            errs.append("%s: must be <= %s" % (where, s["maximum"]))
    if isinstance(v, list):
        if "minItems" in s and len(v) < s["minItems"]:
            errs.append("%s: needs at least %d item(s)" % (where, s["minItems"]))
        if "items" in s:
            for i, item in enumerate(v):
                errs += check(item, s["items"], root, "%s[%d]" % (path, i))
    if isinstance(v, dict):
        for name in s.get("required", []):
            if name not in v:
                errs.append("%s: missing required property '%s'" % (where, name))
        props = s.get("properties", {})
        for k, sub in props.items():
            if k in v:
                errs += check(v[k], sub, root, "%s.%s" % (path, k) if path else k)
        extra = s.get("additionalProperties", True)
        for k in v:
            if k in props:
                continue
            kp = "%s.%s" % (path, k) if path else k
            if extra is False:
                errs.append("%s: unexpected property" % kp)
            elif isinstance(extra, dict):
                errs += check(v[k], extra, root, kp)
        if "propertyNames" in s and "pattern" in s["propertyNames"]:
            for k in v:
                if not re.search(s["propertyNames"]["pattern"], k):
                    errs.append("%s: key '%s' must match %s" % (where, k, s["propertyNames"]["pattern"]))
    for sub in s.get("allOf", []):
        errs += check(v, sub, root, path)
    if "oneOf" in s:
        matches = sum(1 for sub in s["oneOf"] if not check(v, sub, root, path))
        if matches != 1:
            errs.append("%s: %s" % (where, s.get("description", "must match exactly one allowed form")))
    if "not" in s and not check(v, s["not"], root, path):
        errs.append("%s: value not allowed" % where)
    if "if" in s:
        branch = "then" if not check(v, s["if"], root, path) else "else"
        if branch in s:
            why = _describe(s["if"])
            for e in check(v, s[branch], root, path):
                errs.append("%s (when %s)" % (e, why) if why and branch == "then" else e)
    return errs


def load_schema(name):
    return json.loads((SCHEMAS / name).read_text())


def validate_with(value, schema_name):
    schema = load_schema(schema_name)
    return check(value, schema, schema)


# ---------------------------------------------------------------- files

def now():
    raw = os.environ.get("LEAD_NOW")
    if raw:
        d = datetime.datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return d if d.tzinfo else d.astimezone()
    return datetime.datetime.now().astimezone()


def iso(d=None):
    return (d or now()).isoformat(timespec="seconds")


def parse_iso(text):
    try:
        d = datetime.datetime.fromisoformat(text.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        return None
    return d if d.tzinfo else d.astimezone()


def read_json(path):
    if not path.exists():
        raise FileNotFoundError(path)
    return json.loads(path.read_text())


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".tmp-", suffix=".json")
    with os.fdopen(fd, "w") as f:
        json.dump(data, f, indent=2)
        f.write("\n")
    os.replace(tmp, str(path))


def load():
    try:
        tasks = read_json(STATE / "tasks.json")
        lead = read_json(STATE / "lead.json")
    except FileNotFoundError as e:
        raise SystemExit("missing %s (rebuild state, see CLAUDE.md)" % e) from None
    except json.JSONDecodeError as e:
        raise SystemExit("state file is not valid JSON: %s (rebuild state, see CLAUDE.md)" % e) from None
    return tasks, lead


def problems(tasks, lead):
    return (["tasks.json: " + e for e in validate_with(tasks, "task.schema.json")]
            + ["lead.json: " + e for e in validate_with(lead, "lead.schema.json")])


def save(tasks, lead):
    errs = problems(tasks, lead)
    if errs:
        raise Refused("refused, nothing written:\n" + "\n".join(errs))
    write_json(STATE / "tasks.json", tasks)
    write_json(STATE / "lead.json", lead)


def setting(lead, name):
    value = lead.get(name)
    if value is None:
        value = load_schema("lead.schema.json")["properties"][name]["default"]
    return value


def active_count(tasks):
    return sum(1 for t in tasks.values() if t.get("status") in ACTIVE)


def ts_key(ts):
    major, _, minor = ts.partition(".")
    return (int(major), int(minor or 0))


def fits(lead, started, active):
    """None if a new ticket may start, else the queue reason."""
    if started >= setting(lead, "max_tickets_per_day"):
        return "daily_limit"
    if active >= setting(lead, "max_active"):
        return "active_cap"
    return None


def get_task(tasks, key):
    if key not in tasks:
        raise Refused("unknown ticket %s (known: %s)" % (key, ", ".join(sorted(tasks)) or "none"))
    return tasks[key]


def touch(task):
    task["last_activity"] = iso()


# ---------------------------------------------------------------- commands

def cmd_validate(args):
    if args.what == "state":
        errs = []
        for fname, schema in (("tasks.json", "task.schema.json"), ("lead.json", "lead.schema.json")):
            try:
                data = read_json(STATE / fname)
            except FileNotFoundError:
                errs.append("%s: file not found" % fname)
                continue
            except json.JSONDecodeError:
                errs.append("%s: not valid JSON" % fname)
                continue
            errs += ["%s: %s" % (fname, e) for e in validate_with(data, schema)]
        metrics = STATE / "metrics.jsonl"
        if metrics.exists():
            for n, line in enumerate(metrics.read_text().splitlines(), 1):
                if not line.strip():
                    continue
                try:
                    errs += ["metrics.jsonl line %d: %s" % (n, e)
                             for e in validate_with(json.loads(line), "metrics.schema.json")]
                except json.JSONDecodeError:
                    errs.append("metrics.jsonl line %d: not valid JSON" % n)
        ok = "state ok"
    else:
        src = args.file
        if not src:
            raise SystemExit("usage: validate report <file|->")
        text = sys.stdin.read() if src == "-" else Path(src).read_text() if Path(src).exists() else None
        if text is None:
            errs = ["report: file not found: %s" % src]
        else:
            try:
                errs = ["report: " + e for e in validate_with(json.loads(text), "report.schema.json")]
            except json.JSONDecodeError:
                errs = ["report: not valid JSON"]
        ok = "report ok"
    if errs:
        print("\n".join(errs))
        return 1
    print(ok)
    return 0


def cmd_tick(args):
    tasks, lead = load()
    changed = False
    today = now().date().isoformat()
    if lead.get("day") != today:
        lead["day"], lead["started_today"] = today, 0
        changed = True
    for name in SETTING_NAMES:
        if lead.get(name) is None:
            lead[name] = setting(lead, name)
            changed = True
    if changed:
        save(tasks, lead)

    started, active = lead["started_today"], active_count(tasks)
    promote = []
    queued = sorted((k for k, t in tasks.items() if t["status"] == "queued"),
                    key=lambda k: ts_key(tasks[k]["slack_thread_ts"]))
    for k in queued:
        if fits(lead, started, active):
            break
        promote.append(k)
        started, active = started + 1, active + 1

    n = now()
    pr_watch = []
    for k, t in tasks.items():
        if t.get("pr") is not None and t["status"] in ("waiting_qa", "waiting_simon"):
            last = parse_iso(t.get("last_pr_check", ""))
            if last is None or n - last >= datetime.timedelta(minutes=PR_CHECK_MINUTES):
                pr_watch.append(k)

    open_tickets = [k for k, t in tasks.items() if t["status"] != "done"]
    hb = parse_iso(lead.get("last_heartbeat") or "")
    heartbeat_due = bool(open_tickets) and (hb is None or n - hb >= datetime.timedelta(minutes=HEARTBEAT_MINUTES))

    hh, mm = map(int, setting(lead, "digest_time").split(":"))
    due_at = n.replace(hour=hh, minute=mm, second=0, microsecond=0)
    digest_due = (setting(lead, "digest_enabled") and not lead["halted"] and n.isoweekday() <= 5
                  and due_at <= n < due_at + datetime.timedelta(hours=4)
                  and lead.get("last_digest_day") != today)

    print(json.dumps({
        "halted": lead["halted"], "halt_reason": lead.get("halt_reason"),
        "day": today, "started_today": lead["started_today"],
        "max_tickets_per_day": lead["max_tickets_per_day"],
        "active": active_count(tasks), "max_active": lead["max_active"],
        "last_ts": lead.get("last_ts"),
        "read_threads": open_tickets, "promote": promote, "pr_watch": pr_watch,
        "heartbeat_due": heartbeat_due, "digest_due": bool(digest_due),
        "review_min_lines": lead["review_min_lines"],
    }))
    return 0


def cmd_admit(args):
    tasks, lead = load()
    started, active = lead.get("started_today") or 0, active_count(tasks)
    reason = fits(lead, started, active)
    if reason == "daily_limit":
        print("QUEUED daily_limit %d/%d" % (started, setting(lead, "max_tickets_per_day")))
    elif reason == "active_cap":
        print("QUEUED active_cap %d/%d" % (active, setting(lead, "max_active")))
    else:
        print("START")
    return 0


def cmd_new(args):
    tasks, lead = load()
    if args.ticket in tasks and tasks[args.ticket]["status"] != "done":
        raise Refused("%s already exists with status %s" % (args.ticket, tasks[args.ticket]["status"]))
    channel = args.channel or lead["channel_id"]
    workspace = lead.get("slack_workspace") or DEFAULT_WORKSPACE
    task = {
        "slack_channel_id": channel,
        "slack_thread_ts": args.ts,
        "slack_thread_url": "https://%s.slack.com/archives/%s/p%s" % (workspace, channel, args.ts.replace(".", "")),
        "linear_issue": args.linear,
        "branch": args.branch,
        "worktree": args.worktree,
        "pr": None,
        "status": "queued" if args.queued_reason else "in_progress",
        "assigned_agent": args.agent,
        "agent_id": "",
        "hop_count": 0,
        "fail_loops": 0,
        "summary": args.summary or "",
        "notes_file": "state/tickets/%s.md" % args.ticket,
        "linear_notes_doc_id": "",
    }
    touch(task)
    if args.queued_reason:
        task["queued_reason"] = args.queued_reason
    else:
        task["started_at"] = iso()
        lead["started_today"] = (lead.get("started_today") or 0) + 1
    tasks[args.ticket] = task
    save(tasks, lead)
    print("%s created: %s, today %d/%d" % (args.ticket, task["status"], lead.get("started_today") or 0,
                                           setting(lead, "max_tickets_per_day")))
    print(task["slack_thread_url"])
    return 0


def cmd_promote(args):
    tasks, lead = load()
    task = get_task(tasks, args.ticket)
    if task["status"] != "queued":
        raise Refused("%s is %s, not queued" % (args.ticket, task["status"]))
    reason = fits(lead, lead.get("started_today") or 0, active_count(tasks))
    if reason:
        raise Refused("%s does not fit yet: %s" % (args.ticket, reason))
    task["status"] = "in_progress"
    task["started_at"] = iso()
    task.pop("queued_reason", None)
    touch(task)
    lead["started_today"] = (lead.get("started_today") or 0) + 1
    save(tasks, lead)
    print("%s promoted, today %d/%d" % (args.ticket, lead["started_today"], setting(lead, "max_tickets_per_day")))
    return 0


def parse_value(text):
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text


def cmd_update(args):
    tasks, lead = load()
    task = get_task(tasks, args.ticket)
    known = load_schema("task.schema.json")["$defs"]["task"]["properties"]
    for pair in args.pairs:
        key, sep, raw = pair.partition("=")
        if not sep or key not in known:
            raise Refused("bad field %r (use key=value, key one of: %s)" % (pair, ", ".join(sorted(known))))
        task[key] = parse_value(raw)
    touch(task)
    save(tasks, lead)
    print("%s updated: %s" % (args.ticket, ", ".join(p.partition("=")[0] for p in args.pairs)))
    return 0


def cmd_cursor(args):
    tasks, lead = load()
    if not re.match(r"^[0-9]+\.[0-9]+$", args.ts):
        raise Refused("ts must look like 1731312345.000200")
    if lead.get("last_ts") and ts_key(args.ts) <= ts_key(lead["last_ts"]):
        print("last_ts stays %s" % lead["last_ts"])
        return 0
    lead["last_ts"] = args.ts
    save(tasks, lead)
    print("last_ts %s" % args.ts)
    return 0


def parse_setting(name, raw):
    prop = load_schema("lead.schema.json")["properties"][name]
    types = prop["type"] if isinstance(prop["type"], list) else [prop["type"]]
    if "boolean" in types:
        low = raw.strip().lower()
        if low in ("true", "on", "yes", "1"):
            return True
        if low in ("false", "off", "no", "0"):
            return False
        raise Refused("must be true or false")
    if "integer" in types:
        if not re.match(r"^-?[0-9]+$", raw.strip()):
            raise Refused("must be an integer")
        value = int(raw)
    else:
        value = raw.strip()
    errs = check(value, prop, prop, name)
    if errs:
        lo, hi = prop.get("minimum"), prop.get("maximum")
        raise Refused("must be an integer %s..%s" % (lo, hi) if lo is not None else errs[0].split(": ", 1)[1])
    return value


def cmd_set(args):
    tasks, lead = load()
    name = re.sub(r"[\s-]+", "_", args.name.strip().lower())
    text = "%s %s" % (args.name, args.value)
    if name not in SETTING_NAMES:
        print('[LEAD -> SIMON] INFO: rejected "%s": unknown setting (known: %s)' % (text, ", ".join(SETTING_NAMES)))
        return 1
    try:
        value = parse_setting(name, args.value)
    except Refused as e:
        print('[LEAD -> SIMON] INFO: rejected "%s": %s' % (text, e))
        return 1
    old = setting(lead, name)
    lead[name] = value
    save(tasks, lead)
    extra = " (started today %d/%d)" % (lead.get("started_today") or 0, setting(lead, "max_tickets_per_day")) \
        if name == "max_tickets_per_day" else ""
    print("[LEAD -> SIMON] INFO: %s %s -> %s%s" % (name, json.dumps(old), json.dumps(value), extra))
    if name in ("max_tickets_per_day", "max_active"):
        print("run tick: queued tickets may fit now")
    return 0


def cmd_limit(args):
    tasks, lead = load()
    if args.n is None:
        print("[LEAD -> SIMON] INFO: max_tickets_per_day %d, started today %d" % (
            setting(lead, "max_tickets_per_day"), lead.get("started_today") or 0))
        return 0
    return cmd_set(argparse.Namespace(name="max_tickets_per_day", value=args.n))


def cmd_settings(args):
    tasks, lead = load()
    print("[LEAD -> SIMON] INFO: " + ", ".join("%s %s" % (n, json.dumps(setting(lead, n))) for n in SETTING_NAMES))
    return 0


def cmd_relay(args):
    tasks, lead = load()
    task = get_task(tasks, args.ticket)
    if task["hop_count"] < MAX_HOPS:
        task["hop_count"] += 1
    touch(task)
    if task["hop_count"] >= MAX_HOPS:
        task["status"] = "blocked"
        save(tasks, lead)
        print("STOP hop limit reached (%d/%d), status set to blocked" % (task["hop_count"], MAX_HOPS))
    else:
        save(tasks, lead)
        print("OK hop %d/%d" % (task["hop_count"], MAX_HOPS))
    return 0


def cmd_reset_hop(args):
    tasks, lead = load()
    task = get_task(tasks, args.ticket)
    task["hop_count"] = 0
    save(tasks, lead)
    print("%s hop_count 0" % args.ticket)
    return 0


def cmd_fail(args):
    tasks, lead = load()
    task = get_task(tasks, args.ticket)
    if task["fail_loops"] < MAX_FAILS:
        task["fail_loops"] += 1
    touch(task)
    if task["fail_loops"] >= MAX_FAILS:
        task["status"] = "blocked"
        save(tasks, lead)
        print("BLOCK fail loop %d/%d, status set to blocked" % (task["fail_loops"], MAX_FAILS))
    else:
        task["status"] = "in_progress"
        save(tasks, lead)
        print("OK fail loop %d/%d, status set to in_progress" % (task["fail_loops"], MAX_FAILS))
    return 0


def cmd_halt(args):
    tasks, lead = load()
    lead["halted"], lead["halt_reason"] = True, args.reason
    save(tasks, lead)
    print("halted (%s)" % args.reason)
    return 0


def cmd_resume(args):
    tasks, lead = load()
    lead["halted"], lead["halt_reason"] = False, None
    save(tasks, lead)
    print("resumed")
    return 0


def cmd_status(args):
    tasks, lead = load()
    lines = []
    for k, t in sorted(tasks.items(), key=lambda kv: ts_key(kv[1]["slack_thread_ts"])):
        lines.append("%s | %s | %s | %s | %s" % (k, t["status"], t["assigned_agent"], t.get("summary") or "-",
                                                  t.get("slack_thread_url") or "-"))
    lines.append("today %d/%d, active %d/%d" % (lead.get("started_today") or 0, setting(lead, "max_tickets_per_day"),
                                                active_count(tasks), setting(lead, "max_active")))
    print("\n".join(lines))
    return 0


def cmd_metrics(args):
    tasks, lead = load()
    task = get_task(tasks, args.ticket)
    path = STATE / "metrics.jsonl"
    if path.exists():
        for line in path.read_text().splitlines():
            if line.strip() and json.loads(line).get("ticket") == args.ticket:
                print("%s already recorded" % args.ticket)
                return 0
    line = {"ticket": args.ticket, "outcome": args.outcome, "started_at": task.get("started_at"),
            "ready_at": task.get("ready_at"), "closed_at": iso(), "fail_loops": task["fail_loops"],
            "hop_count": task["hop_count"], "pr": task.get("pr")}
    errs = validate_with(line, "metrics.schema.json")
    if errs:
        raise Refused("refused, nothing written:\n" + "\n".join(errs))
    with open(str(path), "a") as f:
        f.write(json.dumps(line) + "\n")
    print("metrics line added for %s (%s)" % (args.ticket, args.outcome))
    return 0


def cmd_heartbeat(args):
    tasks, lead = load()
    open_tickets = [t for t in tasks.values() if t["status"] != "done"]
    n = now()
    hb = parse_iso(lead.get("last_heartbeat") or "")
    if not open_tickets or (hb and n - hb < datetime.timedelta(minutes=HEARTBEAT_MINUTES)):
        print("NONE")
        return 0
    text = "alive, %d active" % active_count(tasks)
    started = parse_iso(lead.get("started_at") or "")
    if started:
        hours = (n - started).total_seconds() / 3600
        since = sum(1 for t in tasks.values()
                    if parse_iso(t.get("started_at", "")) and parse_iso(t["started_at"]) >= started)
        text += ", up %dh" % hours
        today = n.date().isoformat()
        if (hours >= 24 or since >= 15) and lead.get("last_restart_nudge") != today:
            text += ". restart me (up %dh, %d tickets this session). Steps: start-lead.md" % (hours, since)
            lead["last_restart_nudge"] = today
    lead["last_heartbeat"] = iso(n)
    save(tasks, lead)
    print("DUE " + text)
    return 0


def cmd_digest_done(args):
    tasks, lead = load()
    lead["last_digest_day"] = now().date().isoformat()
    save(tasks, lead)
    print("last_digest_day %s" % lead["last_digest_day"])
    return 0


def cmd_started_today(args):
    tasks, lead = load()
    lead["day"], lead["started_today"] = now().date().isoformat(), args.n
    save(tasks, lead)
    print("started_today %d" % args.n)
    return 0


def build_parser():
    p = argparse.ArgumentParser(prog="lead.py", description=__doc__.split("\n\n")[0])
    sub = p.add_subparsers(dest="cmd", required=True)

    v = sub.add_parser("validate")
    v.add_argument("what", choices=["state", "report"])
    v.add_argument("file", nargs="?")
    v.set_defaults(fn=cmd_validate)

    sub.add_parser("tick").set_defaults(fn=cmd_tick)
    sub.add_parser("admit").set_defaults(fn=cmd_admit)

    n = sub.add_parser("new")
    n.add_argument("ticket")
    n.add_argument("--ts", required=True, help="ts of the root TASK or QUEUED message")
    n.add_argument("--linear", required=True, help="Linear key, or none for META tickets")
    n.add_argument("--branch", required=True)
    n.add_argument("--worktree", required=True)
    n.add_argument("--agent", required=True)
    n.add_argument("--channel")
    n.add_argument("--summary")
    n.add_argument("--queued-reason", choices=["daily_limit", "active_cap"])
    n.set_defaults(fn=cmd_new)

    for name, fn in (("promote", cmd_promote), ("relay", cmd_relay), ("reset-hop", cmd_reset_hop),
                     ("fail", cmd_fail)):
        c = sub.add_parser(name)
        c.add_argument("ticket")
        c.set_defaults(fn=fn)

    u = sub.add_parser("update")
    u.add_argument("ticket")
    u.add_argument("pairs", nargs="+")
    u.set_defaults(fn=cmd_update)

    c = sub.add_parser("cursor")
    c.add_argument("ts")
    c.set_defaults(fn=cmd_cursor)

    s = sub.add_parser("set")
    s.add_argument("name")
    s.add_argument("value")
    s.set_defaults(fn=cmd_set)

    lim = sub.add_parser("limit")
    lim.add_argument("n", nargs="?")
    lim.set_defaults(fn=cmd_limit)

    sub.add_parser("settings").set_defaults(fn=cmd_settings)

    h = sub.add_parser("halt")
    h.add_argument("reason", choices=["stop_all", "members"])
    h.set_defaults(fn=cmd_halt)
    sub.add_parser("resume").set_defaults(fn=cmd_resume)
    sub.add_parser("status").set_defaults(fn=cmd_status)

    m = sub.add_parser("metrics")
    m.add_argument("ticket")
    m.add_argument("outcome", choices=["merged", "closed", "blocked", "abandoned"])
    m.set_defaults(fn=cmd_metrics)

    sub.add_parser("heartbeat").set_defaults(fn=cmd_heartbeat)
    sub.add_parser("digest-done").set_defaults(fn=cmd_digest_done)

    st = sub.add_parser("started-today")
    st.add_argument("n", type=int)
    st.set_defaults(fn=cmd_started_today)
    return p


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        return args.fn(args)
    except Refused as e:
        print(e)
        return 1


if __name__ == "__main__":
    sys.exit(main())
