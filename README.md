# Trading desk

The public window on a small trading desk: AI agents suggest trading rules for crypto perpetuals, plain code tests them with real fees, and what survives trades on paper.

- **Overview**: the paper account, open positions, whether the bot is running, alerts
- **Chart**: any coin and timeframe, with every entry, exit and stop, and the rule's own indicators
- **Strategies**: results, costs and parameters side by side
- **Research**: every idea, why it was tried, and why it failed or passed
- **Agents**: what each agent did in the latest hunting rounds, and when the next one starts

Backtests are shown on 2020 to 2023 prices only. Prices after that are the sealed test, so the page never shows how a rule did on them. Nothing here places an order, and nothing here is investment advice.

## Run it

```
npm install
npm run dev
```

The desk's own data goes in `public/data`, which is not in this branch. Without it the page says that the data could not be loaded. Prices come straight from Binance's public API.

## The private page on the desk's own PC

`Open dashboard.cmd` starts `scripts/serve.py` and opens http://localhost:8765. It is the same dashboard, but the agents are live, their reports can be read, and their settings can be changed. It only answers to this PC. The settings go to `hunt.json` in the desk's folder, where every hunting round reads them. That file and the reports are never uploaded.

## How it stays up to date

The desk runs on a private PC, in the folder above this one. Every hour that PC runs `scripts/publish.py`:

1. `scripts/export.py` writes what may be shown to `public/data`. It leaves out the sealed prices, keys, anything about a live account and error details, and it stops if a folder path, e-mail address or key turns up.
2. `npm run build` makes the site.
3. The site replaces the single commit on the `gh-pages` branch, which GitHub Pages serves.

Each run adds a line to `publish.log`. Tests: `py -m unittest discover scripts`

Built with React, Tailwind, shadcn/ui and [Lightweight Charts](https://github.com/tradingview/lightweight-charts) by TradingView.
