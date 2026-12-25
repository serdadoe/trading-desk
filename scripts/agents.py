"""What the agents did, read from the records Claude Code keeps of each hunting round, and the user's settings for the next one."""
import csv, functools, html, json, os, re, time
from datetime import datetime, timedelta
from pathlib import Path

DESK = Path(__file__).resolve().parents[2]
SETTINGS, TRIALS = DESK / "hunt.json", DESK / "reports" / "trials.csv"
# The prefix lifts Windows' limit of 260 characters, which the records of a single agent go over.
RECORDS = Path(("\\\\?\\" if os.name == "nt" else "") + str(Path.home() / ".claude" / "projects"))
TASK = '<scheduled-task name="trading-desk-hunt"'
ROLES = ("scout", "quant", "skeptic", "coach")
QUIET = 30 * 60_000  # a round without a sign of life for this long has stopped

# ---------------------------------------------------------------- settings

DEFAULT = {"on": True, "every": 6, "ideas": 3, "focus": "", "agents": {r: {"model": "", "extra": ""} for r in ROLES}}
ALLOWED = {"on": (True, False), "every": (6, 12, 24), "ideas": (1, 2, 3, 4, 5), "model": ("", "haiku", "sonnet", "opus", "fable")}
LONGEST = {"focus": 300, "extra": 1000}

def check(new):
    """The same settings if every one of them is allowed. Anything else is an error, so nothing unknown reaches the hunt."""
    def same_keys(a, b, where):
        if not isinstance(a, dict) or set(a) != set(b):
            raise ValueError(f"{where} must have exactly these settings: {', '.join(b)}")
    same_keys(new, DEFAULT, "the file")
    same_keys(new["agents"], DEFAULT["agents"], "agents")
    for role, agent in new["agents"].items():
        same_keys(agent, DEFAULT["agents"][role], role)
    for key, value in [*new.items(), *(x for a in new["agents"].values() for x in a.items())]:
        if key in ALLOWED and not any(type(value) is type(ok) and value == ok for ok in ALLOWED[key]):
            raise ValueError(f"{key} cannot be {value!r}")
        if key in LONGEST and not (isinstance(value, str) and len(value) <= LONGEST[key]):
            raise ValueError(f"{key} must be text of at most {LONGEST[key]} characters")
    return new

def load():
    return check(json.loads(SETTINGS.read_text(encoding="utf-8"))) if SETTINGS.exists() else DEFAULT

def save(new):
    draft = SETTINGS.with_suffix(".tmp")
    draft.write_text(json.dumps(check(new), indent=2, ensure_ascii=False), encoding="utf-8")
    draft.replace(SETTINGS)  # in one move, so a round never reads half a file

# ---------------------------------------------------------------- rounds

def records(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            try:
                yield json.loads(line)
            except ValueError:
                pass  # the last line of a round that is still being written

def ms(text):
    return int(datetime.fromisoformat(text).timestamp() * 1000)

def blocks(record):
    content = record.get("message", {}).get("content") or []
    return [{"type": "text", "text": content}] if isinstance(content, str) else content

def words(content):
    return content if isinstance(content, str) else "\n".join(b.get("text", "") for b in content or [])

hunts = {}
def is_hunt(path):
    if path not in hunts:
        first = next((r for r in records(path) if r.get("type") == "user"), None)
        if first is None:
            return False  # only just started: look again next time
        hunts[path] = TASK in words(blocks(first))
    return hunts[path]

def plain(report):
    """A report without the marks that only a formatted page would turn into headings and bold text."""
    return re.sub(r"\*\*|`|^#+ ", "", report.strip(), flags=re.M)

def role_of(call):
    named = f"{call.get('subagent_type')} {call.get('description')} {call.get('prompt', '')[:200]}".lower()
    return next((r for r in ROLES if r in named), None)

@functools.lru_cache(maxsize=100)
def read(path, changed):
    """One round. `changed` is the file's time, so a file that grew is read again."""
    calls, start, last, done = {}, None, None, False
    for r in records(path):
        if r.get("type") not in ("user", "assistant") or r.get("isMeta"):
            continue
        at, parts, origin = ms(r["timestamp"]), blocks(r), (r.get("origin") or {}).get("kind")
        results = [b for b in parts if b.get("type") == "tool_result"]
        if start is None:
            start = at
        elif r["type"] == "user" and not results and origin != "task-notification":
            break  # the user went on talking in this session: no longer the round
        last, done = at, r["type"] == "assistant" and r["message"].get("stop_reason") == "end_turn"
        for b in parts:
            if b.get("type") == "tool_use":
                call = b["input"]
                who = role_of(call) if b["name"] == "Agent" else "tests" if re.search(r"desk\.py (practice|gate) ", call.get("command", "")) else None
                if who:
                    calls[b["id"]] = {"who": who, "start": at, "end": None, "report": None, "agent": None}
        for b in results:
            step, extra = calls.get(b["tool_use_id"]), r.get("toolUseResult")
            if step and b.get("is_error"):
                del calls[b["tool_use_id"]]  # refused or failed before it began
            elif step and isinstance(extra, dict) and extra.get("isAsync"):
                step["agent"] = extra["agentId"]  # works in the background and reports later
            elif step:
                step["end"], step["report"] = at, None if step["who"] == "tests" else plain(words(b["content"]))
        if origin == "task-notification":
            text = words(parts)
            id, report = re.search(r"<tool-use-id>(.+?)</tool-use-id>", text), re.search(r"<result>(.*)</result>", text, re.S)
            if id and id[1] in calls:
                calls[id[1]].update(end=at, report=report and plain(html.unescape(report[1])))
    return start, last, done, list(calls.values())

VERBS = {"WebSearch": "Searching the web for", "WebFetch": "Reading", "Read": "Reading", "Write": "Writing", "Edit": "Changing"}

def doing(path):
    """The last thing an agent did, in plain words."""
    last = None
    for r in records(path) if path.exists() else ():
        for b in blocks(r):
            if b.get("type") == "tool_use":
                last = b
    if not last:
        return "Thinking"
    call = last["input"]
    what = call.get("query") or call.get("url") or Path(call.get("file_path", "")).name
    return f"{VERBS[last['name']]} {what}" if last["name"] in VERBS and what else "Looking through the desk's files"

def tests():
    if not TRIALS.exists():
        return []
    with open(TRIALS, encoding="utf-8", newline="") as f:
        return [{"name": r["name"], "id": r["id"], "sharpe": float(r["sharpe"]), "verdict": r["verdict"],
                 "time": int(time.mktime(time.strptime(r["time"], "%Y-%m-%d %H:%M"))) * 1000} for r in csv.DictReader(f)]

def rounds(private=False, now=None):
    """The latest 20 rounds, newest first. Reports and what an agent is doing right now stay on this PC."""
    now, tried, out = now or time.time() * 1000, tests(), []
    files = sorted((p for p in RECORDS.glob("*/*.jsonl") if is_hunt(p)), key=lambda p: p.stat().st_mtime, reverse=True)
    for path in files[:20]:
        start, last, done, calls = read(path, path.stat().st_mtime_ns)
        folder = path.with_suffix("") / "subagents"
        alive = max([last, *(p.stat().st_mtime * 1000 for c in calls if c["agent"] and (p := folder / f"agent-{c['agent']}.jsonl").exists())])
        busy = [c for c in calls if c["end"] is None]
        state = "finished" if done and not busy else "working" if now - alive < QUIET else "stopped"
        if state != "working" and not calls:
            continue  # paused, or not due yet
        steps = {}
        for c in calls:
            s = steps.setdefault(c["who"], {"start": c["start"], "end": c["end"], "ms": 0, "state": "done"})
            s["ms"] += int((c["end"] or (now if state == "working" else alive)) - c["start"])
            s["end"] = c["end"]
            if c["end"] is None:
                s["state"] = state
            if private and c["report"]:
                s.setdefault("reports", []).append(c["report"])
            if private and c["end"] is None and state == "working" and c["agent"]:
                s["doing"] = doing(folder / f"agent-{c['agent']}.jsonl")
        out.append({"id": path.stem[:8], "start": start, "end": last if state == "finished" else None, "seen": int(alive), "state": state, "steps": steps,
                    "ideas": [{k: t[k] for k in ("name", "id", "sharpe", "verdict")} for t in tried if start - 60_000 < t["time"] <= last]})
    return sorted(out, key=lambda r: r["start"], reverse=True)

def due(settings, now=None):
    """When the next round starts. The task wakes at 0, 6, 12 and 18 o'clock and goes back to sleep if a round is not due."""
    if not settings["on"]:
        return None
    wait = settings["every"] - 3 if settings["every"] > 6 else 0  # hours since the last test, the same as in the task
    now, last = now or datetime.now(), max((t["time"] for t in tests()), default=0)
    slot = now.replace(minute=0, second=0, microsecond=0) - timedelta(hours=now.hour % 6)
    while (slot := slot + timedelta(hours=6)).timestamp() * 1000 < last + wait * 3_600_000:
        pass
    return int(slot.timestamp() * 1000)

def overview(private=False):
    settings = load()
    shown = settings if private else {k: settings[k] for k in ("on", "every", "ideas")}  # what the user typed stays here
    return {"rounds": rounds(private), "next": due(settings), "settings": shown}
