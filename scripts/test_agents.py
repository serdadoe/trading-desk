"""Run from the dashboard folder: py -m unittest discover scripts"""
import copy, http.client, json, tempfile, threading, unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

import agents, serve

NOON = datetime(2026, 12, 25, 12, tzinfo=timezone.utc)

def at(minute):
    return (NOON + timedelta(minutes=minute)).isoformat()

def user(minute, content, kind=None, **extra):
    return {"type": "user", "timestamp": at(minute), "message": {"content": content}, "origin": kind and {"kind": kind}, **extra}

def says(minute, stop, *tools):
    return {"type": "assistant", "timestamp": at(minute), "message": {"stop_reason": stop, "content": [
        {"type": "tool_use", "id": i, "name": n, "input": x} for i, n, x in tools]}}

def result(minute, id, extra="ok", error=False):
    return user(minute, [{"type": "tool_result", "tool_use_id": id, "content": "the report", "is_error": error}], toolUseResult=extra)

START = user(0, f"rules\n{agents.TASK} file=x>do one round")
SCOUT = [says(1, "tool_use", ("a", "Agent", {"subagent_type": "scout", "prompt": "find ideas"})), result(1, "a", {"isAsync": True, "agentId": "s1"}), says(1, "end_turn")]
REPORT = user(5, "<task-notification><tool-use-id>a</tool-use-id><result>## **Three ideas**\n`close &gt; 5`</result></task-notification>", "task-notification")
TESTS = [says(6, "tool_use", ("x", "Bash", {"command": "py desk.py practice one"})), result(6, "x", error=True),  # refused, then sent again
         says(7, "tool_use", ("y", "Bash", {"command": "py desk.py practice one"})), result(9, "y")]

class Agents(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        for name, value in (("RECORDS", self.root), ("SETTINGS", self.root / "hunt.json"), ("TRIALS", self.root / "trials.csv")):
            patch = mock.patch.object(agents, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def round(self, *lines, minutes=10, private=True):
        path = self.root / "desk" / "12345678-session.jsonl"
        path.parent.mkdir(exist_ok=True)
        path.write_text("\n".join(map(json.dumps, lines)) + '\n{"type": "assi', encoding="utf-8")  # always caught in the middle of a line
        agents.read.cache_clear()
        agents.hunts.clear()
        return agents.rounds(private, (NOON + timedelta(minutes=minutes)).timestamp() * 1000)

    def test_a_round_from_start_to_finish(self):
        [r] = self.round(START, *SCOUT, minutes=3)
        self.assertEqual((r["state"], r["steps"]["scout"]["state"], r["steps"]["scout"]["ms"]), ("working", "working", 120_000))
        [r] = self.round(START, *SCOUT, REPORT)
        self.assertEqual((r["state"], r["steps"]["scout"]["state"], r["steps"]["scout"]["reports"]), ("working", "done", ["Three ideas\nclose > 5"]))
        later = user(500, "thanks, what does Sharpe mean?")
        [r] = self.round(START, *SCOUT, REPORT, *TESTS, says(10, "end_turn"), later)
        self.assertEqual((r["state"], r["end"] - r["start"], r["steps"]["tests"]["ms"]), ("finished", 600_000, 120_000))
        [r] = self.round(START, *SCOUT, minutes=40)
        self.assertEqual((r["state"], r["steps"]["scout"]["state"]), ("stopped", "stopped"))

    def test_paused_rounds_and_other_sessions_are_left_out(self):
        self.assertEqual(self.round(START, says(1, "end_turn")), [])
        self.assertEqual(self.round(user(0, "hello"), *SCOUT), [])

    def test_the_public_site_gets_no_reports_and_no_typed_text(self):
        agents.save({**copy.deepcopy(agents.DEFAULT), "focus": "my secret topic"})
        self.round(START, *SCOUT, REPORT)
        text = json.dumps(agents.overview())
        self.assertIn("scout", text)
        self.assertNotIn("Three ideas", text)
        self.assertNotIn("secret", text)

    def test_only_known_settings_are_saved(self):
        for change in ({"every": 1}, {"ideas": 50}, {"ideas": True}, {"on": 1}, {"focus": "x" * 301}, {"sharpe": 0.5}, {"agents": {}}):
            with self.assertRaises(ValueError, msg=change):
                agents.save({**copy.deepcopy(agents.DEFAULT), **change})
        self.assertFalse(agents.SETTINGS.exists())

    def test_the_next_round_keeps_to_the_plan(self):
        agents.TRIALS.write_text("time,name,id,sharpe,t,bar,trades,verdict\n2026-12-25 00:07,one,abc,0.89,1.79,3.0,378,REJECT\n", encoding="utf-8")
        now, hour = datetime(2026, 12, 25, 1), lambda n: int(datetime(2026, 12, 25 + n // 24, n % 24).timestamp() * 1000)
        for every in (6, 12, 24):
            self.assertEqual(agents.due({"on": True, "every": every}, now), hour(every))
        self.assertIsNone(agents.due({"on": False, "every": 6}, now))

    def test_only_this_pc_can_change_settings(self):
        with mock.patch.object(serve, "HOSTS", set()) as hosts, serve.Server(("127.0.0.1", 0), serve.Page) as server:
            home = f"localhost:{server.server_address[1]}"
            hosts.add(home)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            self.addCleanup(server.shutdown)

            def ask(method, path, body=None, **headers):
                c = http.client.HTTPConnection("127.0.0.1", server.server_address[1])
                c.request(method, path, body, {"Host": home, **{k.replace("_", "-"): v for k, v in headers.items()}})
                status = c.getresponse().status
                c.close()
                return status
            good, kind = json.dumps({**agents.DEFAULT, "ideas": 2}), "application/json"
            self.assertEqual(ask("GET", "/api/agents", Host="evil.example"), 403)
            self.assertEqual(ask("POST", "/api/settings", good, Origin="https://evil.example", Content_Type=kind), 403)
            self.assertEqual(ask("POST", "/api/settings", good, Content_Type=kind), 403)
            self.assertEqual(ask("POST", "/api/settings", good, Origin=f"http://{home}", Content_Type="text/plain"), 400)
            self.assertEqual(ask("POST", "/api/settings", '{"ideas": 2}', Origin=f"http://{home}", Content_Type=kind), 400)
            self.assertFalse(agents.SETTINGS.exists())
            self.assertEqual(ask("POST", "/api/settings", good, Origin=f"http://{home}", Content_Type=kind), 200)
            self.assertEqual(agents.load()["ideas"], 2)
            self.assertEqual(ask("GET", "/api/agents"), 200)

if __name__ == "__main__":
    unittest.main()
