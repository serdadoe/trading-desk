import { useMemo } from 'react'
import { LineChart, SLOTS, type Series } from '@/components/charts'
import { Bars, Empty, Panel, RuleCard, Verdict } from '@/components/parts'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { coinName, DAY, link, num, pct, titles, useJson, useRoute, type Desk, type Detail, type Idea } from '@/lib/desk'

const growth = (v: number) => `${num(v)}×`
const fall = (v: number) => pct(v, 0)
const file = (id: string) => (id ? `data/ideas/${id}.json` : null)

export function Strategies({ desk }: { desk: Desk }) {
  const { params, set } = useRoute()
  const names = useMemo(() => titles(desk.ideas), [desk])
  const ideas = useMemo(() => [...desk.ideas].sort((a, b) => b.sharpe - a.sharpe), [desk])
  // Three fixed places, so taking one strategy out never changes another one's colour.
  const picks = Array.from({ length: SLOTS }, (_, i) => (params.pick ?? ideas[0]?.id ?? '').split(',')[i] ?? '')
  const chosen = picks.map((id) => ideas.find((i) => i.id === id))
  const a = useJson<Detail>(file(picks[0])), b = useJson<Detail>(file(picks[1])), c = useJson<Detail>(file(picks[2]))
  const full = picks.every(Boolean)

  const flip = (id: string) => {
    const next = [...picks]
    const at = next.indexOf(id)
    if (at >= 0) next[at] = ''
    else next[next.indexOf('')] = id
    set({ pick: next.join(',') })
  }

  const { account, below } = useMemo(() => {
    const account: Series[] = []
    const below: Series[] = []
    ;[a.data, b.data, c.data].forEach((d, slot) => {
      if (!d) return
      const name = names.get(d.id) ?? ''
      let peak = 1
      const points = d.curve.map((value, i) => ({ time: desk.rules.start + i * DAY, value }))
      account.push({ name, slot, points: points.filter((p) => p.value > 0) })
      below.push({ name, slot, points: points.map((p) => ({ time: p.time, value: p.value / (peak = Math.max(peak, p.value)) - 1 })) })
    })
    return { account, below }
  }, [a.data, b.data, c.data, names, desk])

  if (!ideas.length) return <Empty>No strategy has been tested yet.</Empty>
  return (
    <div className="space-y-4">
      <Panel title="All tested strategies" note={`Tested on 2020 to 2023 with fees and funding. Pick up to ${SLOTS} to compare.`}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Compare</TableHead><TableHead>Result</TableHead>
              {['Sharpe', 't-stat', 'A year', 'Worst fall', 'Trades', 'Winners', 'Average hold'].map((h) => <TableHead key={h} className="text-right">{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {ideas.map((i) => {
              const on = picks.includes(i.id)
              const s = i.stats
              return (
                <TableRow key={i.id} data-state={on ? 'selected' : undefined}>
                  <TableCell>
                    <label className="flex items-center gap-2 py-1 font-medium has-disabled:opacity-60">
                      <input type="checkbox" className="size-4 accent-foreground" checked={on} disabled={!on && full} onChange={() => flip(i.id)} />
                      {names.get(i.id)}
                    </label>
                  </TableCell>
                  <TableCell><Verdict idea={i} /></TableCell>
                  {[num(i.sharpe), num(i.t), s && pct(s.yearly_return), s && pct(-s.drawdown), i.trades.toLocaleString('en-US'), s && pct(s.win_rate, 0), s && `${num(s.avg_hours / 24, 1)} days`].map((v, k) => (
                    <TableCell key={k} className="text-right tabular-nums">{v ?? <span className="text-muted-foreground">not measured</span>}</TableCell>
                  ))}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        <p className="mt-3 text-xs text-muted-foreground">
          To pass, a strategy needs a Sharpe of at least {num(desk.rules.sharpe)}, a t-stat above {num(desk.rules.t)} (higher once many ideas have been tried) and {desk.rules.trades} trades.
        </p>
      </Panel>

      {account.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Growth of the account" note="How many times the starting money, on a scale where equal steps are equal percentages.">
            <LineChart series={account} format={growth} log label={`Growth from 2020 to 2023: ${account.map((s) => `${s.name} ends at ${growth(s.points[s.points.length - 1].value)}`).join(', ')}`} />
          </Panel>
          <Panel title="Distance below the peak" note="How far the account had fallen from its best day so far.">
            <LineChart series={below} format={fall} label={`Worst falls: ${below.map((s) => `${s.name} ${fall(Math.min(...s.points.map((p) => p.value)))}`).join(', ')}`} />
          </Panel>
        </div>
      )}

      <div className="grid items-start gap-4 lg:auto-cols-fr lg:grid-flow-col">
        {chosen.map((idea, slot) => idea && <Column key={slot} idea={idea} name={names.get(idea.id) ?? idea.name} desk={desk} />)}
      </div>
    </div>
  )
}

function Column({ idea, name, desk }: { idea: Idea; name: string; desk: Desk }) {
  const s = idea.stats
  if (!s || !idea.rule) return <Panel title={name}><Empty>Only the scores of this version were kept. Its rule was reworked before this page existed.</Empty></Panel>
  const parts = [
    { name: 'Price moves', value: s.parts.move }, { name: 'Fees', value: -s.parts.fees }, { name: 'Funding', value: -s.parts.funding }, { name: 'Left over', value: s.parts.net },
  ]
  const exits = { 'Stop hit': s.exits.stop, 'By the rule': s.exits.rule, 'Time limit': s.exits.time }
  return (
    <Panel title={name} action={<Button asChild variant="outline" size="sm"><a href={link('chart', { idea: idea.id })}>See its trades</a></Button>}>
      <div className="space-y-6">
        <Block title="Sharpe by year"><Bars rows={s.years.map((y) => ({ name: String(y.year), value: y.sharpe }))} format={num} mark={{ value: desk.rules.sharpe, name: 'pass mark' }} /></Block>
        <Block title="Where the result came from" note="All trades added up, in % of the account when each one opened."><Bars rows={parts} format={(v) => pct(v, 0)} /></Block>
        <Block title="By direction"><Bars rows={[{ name: 'Long', value: s.sides.long }, { name: 'Short', value: s.sides.short }]} format={(v) => pct(v, 0)} /></Block>
        <Block title="By coin"><Bars rows={Object.entries(s.coins).sort((x, y) => y[1] - x[1]).map(([coin, value]) => ({ name: coinName(coin), value }))} format={(v) => pct(v, 1)} /></Block>
        <Block title="How trades ended">
          <dl className="grid grid-cols-3 gap-2 text-xs">
            {Object.entries(exits).map(([k, v]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="text-sm tabular-nums">{pct(v / Math.max(idea.trades, 1), 0)}</dd></div>)}
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">The average winner earned {pct(s.avg_win, 2)} of the account, the average loser cost {pct(-s.avg_loss, 2)}.</p>
        </Block>
        <Block title="Rule and parameters"><RuleCard rule={idea.rule} desk={desk} /></Block>
      </div>
    </Panel>
  )
}

function Block({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="text-sm font-medium">{title}</h3>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <div className="mt-2">{children}</div>
    </section>
  )
}
