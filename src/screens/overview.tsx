import { useMemo } from 'react'
import { LineChart } from '@/components/charts'
import { Empty, Panel, Stat, Stats } from '@/components/parts'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ago, coinName, dateTime, HOUR, link, money, paperTrades, pct, price, type Desk } from '@/lib/desk'

export function Overview({ desk }: { desk: Desk }) {
  const { paper, ideas, sealed } = desk
  const change = paper.equity / paper.start - 1
  const late = desk.ran === null || Date.now() - desk.ran > 2 * HOUR
  const curve = useMemo(() => [{ name: 'Paper account', slot: 0, points: desk.equity.map(([time, value]) => ({ time, value })) }], [desk])
  const closed = paperTrades(desk).filter((t) => t.end !== null).reverse()
  const steps = [
    { name: 'Tried', count: ideas.length, note: 'on 2020 to 2023 prices, with fees' },
    { name: 'Passed practice', count: ideas.filter((i) => i.verdict === 'PASS').length, note: `Sharpe of at least ${desk.rules.sharpe} and enough trades` },
    { name: 'Passed the Skeptic', count: ideas.filter((i) => i.skeptic?.verdict === 'ACCEPTED').length, note: 'an agent whose job is to reject it' },
    { name: 'Passed the sealed test', count: sealed.passed, note: 'on prices nobody here has seen' },
  ]
  return (
    <div className="space-y-4">
      <Stats>
        <Stat name="Paper account" value={money(paper.equity)} note={`${change > 0 ? '+' : ''}${pct(change, 2)} since the start`} />
        <Stat name="Open positions" value={String(paper.positions.length)} note={`${closed.length} closed so far`} />
        <Stat name="Trading bot" value={late ? 'Late' : 'On time'} tone={late ? 'bad' : undefined} note={desk.ran === null ? 'has never run' : `last ran ${ago(desk.ran)}`} />
        <Stat
          name="Safety brakes" value={desk.stopped ? 'Stopped' : paper.halted ? 'Halted' : 'Not triggered'} tone={desk.stopped || paper.halted ? 'bad' : undefined}
          note={desk.stopped ? 'the kill switch is on' : paper.halted ? 'at the drawdown limit' : 'kill switch off'}
        />
      </Stats>

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <Panel title="Paper account" note="Pretend money at real prices, one point an hour.">
          {desk.equity.length > 1 ? <LineChart series={curve} format={money} hourly label={`Paper account, now ${money(paper.equity)}`} /> : <Empty>The curve starts after the bot's second run.</Empty>}
        </Panel>
        <Panel title="How the ideas fare" note="Each test removes ideas. Most are meant to fail.">
          <ol className="space-y-3">
            {steps.map((s) => (
              <li key={s.name}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span>{s.name}</span>
                  <span className="text-lg font-medium tabular-nums">{s.count}</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-muted" aria-hidden="true">
                  <div className="h-full rounded-full bg-mark" style={{ width: `${(s.count / Math.max(ideas.length, 1)) * 100}%` }} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{s.note}</p>
              </li>
            ))}
          </ol>
        </Panel>
      </div>

      <Panel title="Open positions">
        {paper.positions.length ? (
          <Table>
            <TableHeader>
              <TableRow><TableHead>Coin</TableHead><TableHead>Strategy</TableHead><TableHead>Side</TableHead><TableHead>Opened (UTC)</TableHead><TableHead className="text-right">Entry</TableHead><TableHead className="text-right">Stop</TableHead><TableHead className="text-right">Size</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {paper.positions.map((p) => {
                const idea = ideas.find((i) => i.name === p.strategy && i.accepted)
                return (
                  <TableRow key={`${p.strategy}|${p.coin}`}>
                    <TableCell><a className="underline underline-offset-4" href={link('chart', { idea: idea?.id ?? 'live', coin: p.coin, view: 'paper' })}>{coinName(p.coin)}</a></TableCell>
                    <TableCell>{p.strategy}</TableCell>
                    <TableCell>{p.side > 0 ? 'Long' : 'Short'}</TableCell>
                    <TableCell>{dateTime(p.entry_t)}</TableCell>
                    <TableCell className="text-right tabular-nums">{price(p.entry)}</TableCell>
                    <TableCell className="text-right tabular-nums">{price(p.stop)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(p.qty * p.entry)}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        ) : (
          <Empty>
            {ideas.some((i) => i.accepted)
              ? 'Nothing open right now. The bot is waiting for a signal.'
              : 'Nothing to trade yet. The bot only trades strategies that pass every test, and none has so far.'}
          </Empty>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Latest closed trades">
          {closed.length ? (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Coin</TableHead><TableHead>Closed (UTC)</TableHead><TableHead>Why</TableHead><TableHead className="text-right">Result</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {closed.slice(0, 10).map((t) => (
                  <TableRow key={t.key}>
                    <TableCell>{coinName(t.coin)} {t.side > 0 ? 'long' : 'short'}</TableCell>
                    <TableCell>{dateTime(t.end!)}</TableCell>
                    <TableCell>{t.why}</TableCell>
                    <TableCell className="text-right tabular-nums">{t.pnl}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <Empty>No paper trade has closed yet.</Empty>}
        </Panel>
        <Panel title="Alerts">
          {desk.alerts.length ? (
            <ul className="divide-y text-sm">
              {[...desk.alerts].reverse().map((a) => (
                <li key={`${a.time}${a.text}`} className="flex flex-wrap justify-between gap-x-4 py-2">
                  <span className="first-letter:uppercase">{a.text}</span>
                  <span className="text-muted-foreground tabular-nums">{dateTime(a.time)} UTC</span>
                </li>
              ))}
            </ul>
          ) : <Empty>No alerts. The bot reports missed runs, failed runs and large losses here.</Empty>}
        </Panel>
      </div>
    </div>
  )
}
