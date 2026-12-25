"""Write what the dashboard may show as JSON into public/data. Reads the desk, never changes it.

Kept out on purpose: sealed prices and their scores, keys, everything about a live account, and error details."""
import ast, contextlib, io, json, math, re, sys, time
from pathlib import Path

DASHBOARD = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DASHBOARD.parent))
import agents, bot, desk, engine
from engine import CAP, COINS, FEE, HOUR, RISK, SLIP, START, STOP_VOLS, VAULT

OUT, LESSONS, JOURNAL = DASHBOARD / "public" / "data", engine.ROOT / "lessons.md", engine.ROOT / "journal"
FORMAT = 1  # raise it when detail() changes, so older files are worked out again
PRIVATE = re.compile(r"[A-Za-z]:[\\/]+(Users|Trading)|[\w.+-]+@[\w-]+\.\w+|\b[A-Za-z0-9]{64}\b")  # folders, e-mail addresses, exchange keys

def save(name, data):
    text = json.dumps(data, separators=(",", ":"), allow_nan=False, ensure_ascii=False)
    if found := PRIVATE.search(text.replace("\\\\", "\\")):
        raise ValueError(f"{name} would publish something private: {found[0][:12]}...")
    path = OUT / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")

def short(v, digits=5):
    return float(f"{v:.{digits}g}") if v == v else None

# ---------------------------------------------------------------- one idea

def is_price(node):
    match node:
        case ast.Name(id="open" | "high" | "low" | "close"):
            return True
        case ast.Call(func=ast.Name(id="sma" | "ema" | "lag" | "highest" | "lowest"), args=[x, *_]):
            return is_price(x)
        case ast.BinOp(op=ast.Mult(), left=a, right=b):
            return is_price(a) != is_price(b) and not (names(a) and names(b))
        case ast.BinOp(op=ast.Div(), left=a, right=b):
            return is_price(a) and not names(b)
    return False

def names(node):
    return {n.id for n in ast.walk(node) if isinstance(n, ast.Name)} - set(engine.FUNCS) - {"xrank"}

def panes(rule, panel):
    """Every indicator a rule compares, as one value per day. Prices go on the price chart, the rest in panes of their own."""
    memo, out, ends = {}, {}, range(23, len(panel["t"]), 24)
    for key in ("long", "short", "exit"):
        for node in ast.walk(engine.parse(rule[key])) if rule.get(key) else ():
            if not isinstance(node, ast.Compare) or names(node) <= {"hour", "weekday"}:
                continue
            sides = [node.left, node.comparators[0]]
            lines, levels = [s for s in sides if names(s)], [s for s in sides if not names(s)]
            price = not levels and all(map(is_price, lines))
            pane = out.setdefault("price" if price else ast.unparse(lines[0]), {"on": "price" if price else "own", "lines": {}, "levels": []})
            for line in lines:
                if price and isinstance(line, ast.Name) or ast.unparse(line) in pane["lines"]:
                    continue
                values = engine.evaluate(line, panel, memo)
                if names(line) == {"btc"} and "xrank" not in ast.unparse(line):
                    values = {"*": values["BTCUSDT"]}
                pane["lines"][ast.unparse(line)] = {c: [short(v[i]) for i in ends] for c, v in values.items()}
            for level in levels:
                value = engine.evaluate(level, panel, memo)["BTCUSDT"][0]
                if value not in pane["levels"]:
                    pane["levels"].append(value)
    return sorted((p for p in out.values() if p["lines"]), key=lambda p: p["on"] != "price")

def detail(rule, id, panel):
    """Everything the page shows about one tested rule, from the practice years only."""
    if panel["t"][0] != START or panel["t"][-1] >= VAULT:
        raise ValueError("only the practice years may be published")
    result, trades = engine.simulate(rule, panel), []
    dist = {c: [v * math.sqrt(24) * STOP_VOLS for v in engine.std(engine.ret(b["close"], 1), engine.VOL_BARS)] for c, b in panel["coins"].items()}
    for x in sorted(result["trades"], key=lambda x: x["entry_t"]):
        start, end, side = (x["entry_t"] - START) // HOUR, (x["exit_t"] - START) // HOUR, x["side"]
        gap = dist[x["coin"]][start - 1]  # sized exactly as engine.simulate does it
        qty, stop = min(RISK / gap, CAP) / x["entry"], x["entry"] * (1 - side * gap)
        move, fees = side * qty * (x["exit"] - x["entry"]), qty * (x["entry"] + x["exit"]) * (FEE + SLIP)
        why = "stop" if side * (x["exit"] - stop) <= 1e-9 * stop else "time" if end - start >= rule["hold"] else "rule"
        trades.append([COINS.index(x["coin"]), side, start, short(x["entry"], 7), short(stop, 7), end, short(x["exit"], 7),
                       *(round(v, 7) for v in (x["pnl"], fees, move - fees - x["pnl"])), why])
    account, curve = 1.0, []
    for d in result["daily"]:
        account *= 1 + d
        curve.append(round(account, 4))
    pnl = [x["pnl"] for x in result["trades"]]
    wins, losses = [p for p in pnl if p > 0], [p for p in pnl if p <= 0]
    every = {k: sum(t[i] for t in trades) for k, i in (("net", 7), ("fees", 8), ("funding", 9))}
    s = engine.score(result, panel, START, VAULT)
    return {
        "format": FORMAT, "id": id, "rule": {k: rule.get(k) for k in ("why", "forced", "long", "short", "exit", "hold")},
        "stats": {
            "drawdown": round(s["drawdown"], 4), "yearly_return": round(s["yearly_return"], 4),
            "win_rate": round(len(wins) / max(len(pnl), 1), 4),
            "avg_win": round(sum(wins) / max(len(wins), 1), 6), "avg_loss": round(sum(losses) / max(len(losses), 1), 6),
            "avg_hours": round(sum(t[5] - t[2] for t in trades) / max(len(trades), 1), 1),
            "years": [{"year": y, "sharpe": round(engine.score(result, panel, engine.ms(f"{y}-01-01"), engine.ms(f"{y + 1}-01-01"))["sharpe"], 2)}
                      for y in range(2020, 2024)],
            "coins": {c: round(sum(t[7] for t in trades if t[0] == i), 5) for i, c in enumerate(COINS) if c in panel["coins"]},
            "sides": {k: round(sum(t[7] for t in trades if t[1] == v), 5) for k, v in (("long", 1), ("short", -1))},
            "exits": {k: sum(t[10] == k for t in trades) for k in ("stop", "rule", "time")},
            "parts": {k: round(v, 5) for k, v in {"move": every["net"] + every["fees"] + every["funding"], **every}.items()}},
        "curve": curve, "trades": trades, "panes": panes(rule, panel)}

# ---------------------------------------------------------------- the desk

def stamp(text, pattern="%Y-%m-%d %H:%M:%S"):
    """The desk writes local time; the page wants UTC milliseconds."""
    return int(time.mktime(time.strptime(text, pattern))) * 1000

ACCOUNT = re.compile(r"(\S+ \S+) ok: .* paper account \$([\d,.]+)")
# Only these messages, word for word. Anything else in the log may hold live amounts or file paths.
ALERT = re.compile(r"(\S+ \S+) (?:paper: )?ALERT (the bot was silent for \d+ hours|run failed|down [\d.]+% from the peak"
                   r"|no price for [A-Z0-9]+|[a-z0-9-]+ does not match anything the gate passed)")

def overview(ideas):
    state, paper_rows = bot.read_state(), [r for r in desk.rows(bot.TRADES) if r["book"] == "paper"]
    log, paper = bot.LOG.read_text(encoding="utf-8").splitlines() if bot.LOG.exists() else [], state["paper"]
    # shortcut: one point an hour, about 200 KB a year; keep one a day for old ones if the page gets slow
    equity = {stamp(m[1]): float(m[2].replace(",", "")) for m in map(ACCOUNT.fullmatch, log) if m}
    alerts = [{"time": stamp(m[1]), "text": m[2]} for m in map(ALERT.match, log) if m]
    printed = io.StringIO()
    with contextlib.redirect_stdout(printed):
        desk.status()  # the only source for the sealed test: how many looks and how many passes
    passed, looks = map(int, re.search(r"sealed test: (\d+) of (\d+)", printed.getvalue()).groups())
    lines = LESSONS.read_text(encoding="utf-8").splitlines() if LESSONS.exists() else []
    known = {i["name"] for i in ideas}
    return {
        "exported": int(time.time() * 1000), "ran": state.get("ran"), "stopped": bot.STOP.exists(), "coins": COINS,
        "rules": {"start": START, "end": VAULT, "sharpe": desk.MIN_SHARPE, "t": desk.MIN_T, "trades": desk.MIN_TRADES["practice"],
                  "fee": FEE, "slip": SLIP, "risk": RISK, "cap": CAP, "stop_days": STOP_VOLS, "paper_days": desk.PAPER_DAYS},
        "sealed": {"passed": passed, "looks": looks}, "ideas": ideas,
        "paper": {"start": bot.PAPER_CASH, "equity": paper.get("equity", paper["cash"]), "peak": paper.get("peak", paper["cash"]),
                  "halted": bool(paper.get("halted")),
                  "positions": [dict(zip(("strategy", "coin"), key.split("|"))) | {k: p[k] for k in ("side", "qty", "entry", "stop", "entry_t", "fee", "funding")}
                                for key, p in paper["pos"].items()]},
        "equity": sorted(equity.items()), "alerts": alerts[-20:],
        "trades": [{"time": stamp(r["time"]), "strategy": r["strategy"], "coin": r["coin"], "side": 1 if r["side"] == "long" else -1, "action": r["action"],
                    "qty": float(r["qty"]), "price": float(r["fill_price"]), "fee": float(r["fee"]), "pnl": float(r["pnl"]), "why": r["why"]} for r in paper_rows],
        "notes": [x[2:] for x in lines if x.startswith("- ") and x[2:].split(":")[0] not in known],
        "journal": [{"name": p.stem, "text": p.read_text(encoding="utf-8")} for p in sorted(JOURNAL.glob("*.md"), reverse=True)] if JOURNAL.exists() else [],
        "agents": agents.overview()}

def main():
    accepted, panel, ideas = {n: engine.rule_id(r) for n, r in bot.accepted().items()}, None, []
    lines = LESSONS.read_text(encoding="utf-8").splitlines() if LESSONS.exists() else []
    for row in desk.rows(desk.TRIALS):
        name, id = row["name"], row["id"]
        path, review = OUT / "ideas" / f"{id}.json", desk.IDEAS / f"{name}.skeptic.md"
        known = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        if known.get("format") != FORMAT:
            known = {}
            try:
                rule, now = desk.read_idea(name)
            except (OSError, ValueError, SyntaxError):
                now = None
            if now == id:  # a reworked idea overwrites its file, so an older version can only come from an earlier export
                panel = panel or engine.load("practice")
                known = detail(rule, id, panel)
                save(f"ideas/{id}.json", known)
        text = review.read_text(encoding="utf-8") if review.exists() else ""
        verdict = text.split()[:2]
        ideas.append({
            "name": name, "id": id, "time": stamp(row["time"], "%Y-%m-%d %H:%M"), "verdict": row["verdict"], "trades": int(row["trades"]),
            **{k: float(row[k]) for k in ("sharpe", "t", "bar")}, "rule": known.get("rule"), "stats": known.get("stats"),
            "skeptic": {"verdict": verdict[0], "text": text.split("\n", 1)[-1].strip()} if len(verdict) == 2 and verdict[1] == id else None,
            "accepted": accepted.get(name) == id,
            "lesson": next((x.split(":", 1)[1].strip() for x in lines if x.startswith(f"- {name}:")), None)})
    save("desk.json", overview(ideas))

if __name__ == "__main__":
    main()
