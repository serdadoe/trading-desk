"""Run from the dashboard folder: py -m unittest discover scripts"""
import json, random, tempfile, unittest
from pathlib import Path
from unittest import mock

import export
from export import agents, bot, desk, engine

RULE = {"name": "test-rule", "why": "w", "forced": "f", "hold": 48,
        "long": "close > sma(close, 50) and xrank(ret(close, 24)) > 0.4", "short": "close < sma(close, 50) and btc < sma(btc, 50)"}

def panel(hours=3000):
    """Two made-up coins with funding every 8 hours."""
    dice, rows = random.Random(1), {}
    for coin in ("BTCUSDT", "ETHUSDT"):
        price, rows[coin] = 100.0, []
        for i in range(hours):
            new = price * (1 + dice.gauss(0, 0.01))
            rows[coin].append([engine.START + i * engine.HOUR, price, max(price, new) * 1.002, min(price, new) * 0.998, new, 1000,
                               dice.uniform(-0.0005, 0.001) if i % 8 == 7 else ""])
            price = new
    return engine.build(rows)

class Export(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = root = Path(folder.name)
        (root / "ideas").mkdir()
        for target, name, value in ((export, "OUT", root / "out"), (desk, "IDEAS", root / "ideas"), (desk, "TRIALS", root / "trials.csv"),
                                    (bot, "STATE", root / "state.json"), (bot, "TRADES", root / "trades.csv"), (bot, "LOG", root / "bot.log"),
                                    (bot, "GATE_LOG", root / "gate_log.csv"), (bot, "STRATEGIES", root / "strategies"),
                                    (bot, "STOP", root / "STOP"), (bot, "LIVE", root / "live.json"), (export, "LESSONS", root / "lessons.md"),
                                    (export, "JOURNAL", root / "journal"),
                                    (agents, "RECORDS", root / "records"), (agents, "SETTINGS", root / "hunt.json"), (agents, "TRIALS", root / "trials.csv")):
            patch = mock.patch.object(target, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def test_every_trade_adds_up_and_funding_matches_what_was_paid(self):
        p = panel()
        d = export.detail(RULE, "abc", p)
        self.assertGreater(len(d["trades"]), 10)
        for coin, side, start, entry, stop, end, leave, pnl, fees, funding, why in d["trades"]:
            b, gap = p["coins"][engine.COINS[coin]], abs(entry - stop) / entry
            qty = min(engine.RISK / gap, engine.CAP) / entry
            held = range(start, end)  # hours in which the position was open at the close
            paid = sum(side * qty * b["close"][i] * b["paid"][i] for i in held)
            self.assertAlmostEqual(funding, paid, places=5)
            self.assertAlmostEqual(side * qty * (leave - entry) - fees - funding, pnl, places=5)
            self.assertIn(why, ("stop", "time", "rule"))
            if why == "stop":
                self.assertLessEqual(side * (leave - stop), 1e-4 * stop)

    def test_prices_and_other_scales_are_kept_apart(self):
        panes = export.detail(RULE, "abc", panel())["panes"]
        self.assertEqual([p["on"] for p in panes], ["price", "own", "own"])
        self.assertEqual(list(panes[0]["lines"]), ["sma(close, 50)"])  # the candles already show the close
        self.assertEqual(panes[1]["levels"], [0.4])
        self.assertEqual(set(panes[2]["lines"]["sma(btc, 50)"]), {"*"})  # the same for every coin, so stored once

    def test_indicator_is_the_value_at_the_end_of_the_day(self):
        p = panel()
        line = export.detail(RULE, "abc", p)["panes"][0]["lines"]["sma(close, 50)"]["ETHUSDT"]
        self.assertIsNone(line[0])
        self.assertAlmostEqual(line[10], engine.sma(p["coins"]["ETHUSDT"]["close"], 50)[10 * 24 + 23], places=1)

    def test_sealed_prices_are_refused(self):
        p = panel(100)
        p["t"] = [t + engine.VAULT - engine.START for t in p["t"]]
        with self.assertRaises(ValueError):
            export.detail(RULE, "abc", p)

    def test_private_things_stop_the_export(self):
        for text in (r"C:\Users\someone\x", "D:/Trading Agents/bot.py", "mail me@example.com", "k" * 64):
            with self.assertRaises(ValueError, msg=text):
                export.save("x.json", {"text": text})
        self.assertFalse((export.OUT / "x.json").exists())

    def test_nothing_live_and_no_error_details_get_out(self):
        bot.LOG.write_text("2026-12-24 21:00:00 ok: 0 strategies, 0 paper positions, paper account $10,000.00\n"
                           "2026-12-24 22:00:00 live: ALERT down 9.0% from the peak. Closing everything\n"
                           "2026-12-24 22:00:01 ALERT live trading failed:\nTraceback (most recent call last):\n  File \"C:\\Users\\me\\bot.py\"\n"
                           "2026-12-24 22:00:02 live: open a|BTCUSDT 1 at 5 (rule entry)\n"
                           "2026-12-24 23:00:00 ALERT run failed:\nTraceback: secret-detail\n"
                           "2026-12-24 23:30:00 ok: 1 strategies, 1 paper positions, paper account $10,050.50\n")
        bot.STATE.write_text(json.dumps({"paper": {"cash": 10, "pos": {}, "done": {}}, "live": {"cash": 777.77, "pos": {"a|BTCUSDT": {}}}, "ran": 5}))
        head = "time,book,strategy,coin,side,action,qty,expected_price,fill_price,slippage_pct,fee,pnl,worst_pct,best_pct,why\n"
        bot.TRADES.write_text(head + "2026-12-24 22:00:00,live,a,BTCUSDT,long,open,1,5,5,0%,0.1,0,0%,0%,rule entry\n"
                                     "2026-12-24 22:00:00,paper,a,ETHUSDT,long,open,1,5,5,0%,0.1,0,0%,0%,rule entry\n")
        out = export.overview([])
        text = json.dumps(out)
        self.assertEqual([v for _, v in out["equity"]], [10000.0, 10050.5])
        self.assertEqual([a["text"] for a in out["alerts"]], ["run failed"])
        self.assertEqual([t["coin"] for t in out["trades"]], ["ETHUSDT"])
        for private in ("777", "live", "secret-detail", "Traceback", "Users"):
            self.assertNotIn(private, text)

    def test_a_reworked_idea_keeps_the_old_versions_results(self):
        first = engine.rule_id(RULE)
        (desk.IDEAS / "test-rule.json").write_text(json.dumps(RULE))
        row = {"time": "2026-12-24 21:57", "name": "test-rule", "id": first, "sharpe": "1.60", "t": "3.20", "bar": "3.00", "trades": 500, "verdict": "PASS"}
        desk.append(desk.TRIALS, row)
        (desk.IDEAS / "test-rule.skeptic.md").write_text(f"REJECTED {first}\nbecause")
        with mock.patch.object(engine, "load", return_value=panel()) as load:
            export.main()
            export.main()
            self.assertEqual(load.call_count, 1)  # a tested rule never changes, so it is worked out once
            new = RULE | {"hold": 24}
            (desk.IDEAS / "test-rule.json").write_text(json.dumps(new))
            desk.append(desk.TRIALS, row | {"id": engine.rule_id(new), "verdict": "REJECT"})
            export.main()
        old, rework = json.loads((export.OUT / "desk.json").read_text(encoding="utf-8"))["ideas"]
        self.assertEqual((old["rule"]["hold"], rework["rule"]["hold"]), (48, 24))
        self.assertEqual((old["skeptic"]["verdict"], rework["skeptic"]), ("REJECTED", None))

if __name__ == "__main__":
    unittest.main()
