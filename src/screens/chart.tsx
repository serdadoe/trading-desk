import { useMemo, useState } from 'react'
import { PriceChart, type Line, type LineLook, type PaneSpec } from '@/components/charts'
import { Empty, Panel, RuleCard, Verdict } from '@/components/parts'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Toggle } from '@/components/ui/toggle'
import { FRAMES, useCandles, useFunding, type Candle, type Frame, type Point } from '@/lib/binance'
import { coinName, date, DAY, HOUR, paperTrades, pct, practiceTrades, price, titles, useJson, useRoute, type Desk, type Detail, type Trade } from '@/lib/desk'

const FRAME_NAMES: Record<Frame, string> = { '1h': '1 hour', '4h': '4 hours', '1d': '1 day' }
const NO_TRADES: Trade[] = []

function average(rows: Candle[], n: number): Point[] {
  let sum = 0
  const out: Point[] = []
  rows.forEach((r, i) => {
    sum += r.close - (i >= n ? rows[i - n].close : 0)
    if (i >= n - 1) out.push({ time: r.time, value: sum / n })
  })
  return out
}

export function ChartScreen({ desk }: { desk: Desk }) {
  const { params, set } = useRoute()
  const names = useMemo(() => titles(desk.ideas), [desk])
  const choices = useMemo(() => desk.ideas.filter((i) => i.rule).sort((a, b) => b.sharpe - a.sharpe), [desk])
  const idea = params.idea === 'live' ? null : (choices.find((i) => i.id === params.idea) ?? choices[0] ?? null)
  const coin = desk.coins.includes(params.coin) ? params.coin : desk.coins[0]
  const frame: Frame = params.frame in FRAMES ? (params.frame as Frame) : '1d'
  const step = FRAMES[frame]
  const paper = !idea || (idea.accepted && params.view === 'paper')
  const until = paper ? null : desk.rules.end

  const [on, setOn] = useState<{ avg?: boolean; volume: boolean; funding: boolean; rule: boolean }>({ volume: true, funding: false, rule: true })
  const averages = on.avg ?? !idea // a strategy brings its own lines, so the plain averages start hidden there
  const [picked, pick] = useState('')

  const detail = useJson<Detail>(idea && !paper ? `data/ideas/${idea.id}.json` : null)
  const trades = useMemo(() => {
    if (!idea) return NO_TRADES
    return (paper ? paperTrades(desk, idea.name) : detail.data ? practiceTrades(detail.data, desk) : NO_TRADES).filter((t) => t.coin === coin)
  }, [idea, paper, desk, detail.data, coin])
  const selected = trades.find((t) => t.key === picked) ?? trades[trades.length - 1] ?? null

  const { rows, error, more } = useCandles(coin, frame, until, selected?.start ?? null)
  const first = rows[0]?.time ?? 0
  const last = rows[rows.length - 1]?.time ?? 0
  const funding = useFunding(on.funding ? coin : null, first, last + step)

  const { overlays, panes } = useMemo(() => {
    const overlays: Line[] = []
    const panes: PaneSpec[] = []
    const daily = (values: (number | null)[]) => // one value per day, read at that day's last hour
      values.flatMap((value, d): Point[] => {
        const time = Math.floor((desk.rules.start + d * DAY + 23 * HOUR) / step) * step
        return value === null || time < first || time > last ? [] : [{ time, value }]
      })
    if (on.rule && detail.data)
      for (const p of detail.data.panes) {
        const lines = Object.entries(p.lines).map(([title, by], i) => ({ title, look: Math.min(i, 2) as LineLook, points: daily(by[coin] ?? by['*'] ?? []) }))
        if (p.on === 'price') overlays.push(...lines)
        else panes.push({ title: lines.map((l, i) => `${l.title}${lines.length > 1 ? [' (solid)', ' (dashed)', ' (dotted)'][Math.min(i, 2)] : ''}`).join(' and '), format: 'number', lines, levels: p.levels })
      }
    if (averages) overlays.push({ title: '20-bar average', look: 3, points: average(rows, 20) }, { title: '50-bar average', look: 4, points: average(rows, 50) })
    if (on.volume) panes.push({ title: 'Volume', format: 'volume', bars: true, levels: [], lines: [{ title: 'Volume', look: 0, points: rows.map((r) => ({ time: r.time, value: r.volume })) }] })
    if (on.funding) {
      const sums = new Map<number, number>()
      for (const p of funding.points) {
        const bar = Math.floor(p.time / step) * step
        if (bar >= first && bar <= last) sums.set(bar, (sums.get(bar) ?? 0) + p.value)
      }
      panes.push({ title: `Funding per bar${funding.error ? ' (not available)' : ''}`, format: 'percent', bars: true, levels: [], lines: [{ title: 'Funding', look: 0, points: [...sums].map(([time, value]) => ({ time, value })) }] })
    }
    return { overlays, panes }
  }, [desk, detail.data, on, averages, rows, first, last, step, coin, funding])

  const winners = trades.filter((t) => t.won).length
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={idea?.id ?? 'live'} onValueChange={(id) => set({ idea: id, view: '' })}>
          <SelectTrigger aria-label="Strategy" className="w-60"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="live">Live prices only</SelectItem>
            {choices.map((i) => <SelectItem key={i.id} value={i.id}>{names.get(i.id)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={coin} onValueChange={(coin) => set({ coin })}>
          <SelectTrigger aria-label="Coin" className="w-28"><SelectValue /></SelectTrigger>
          <SelectContent>{desk.coins.map((c) => <SelectItem key={c} value={c}>{coinName(c)}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={frame} onValueChange={(frame) => set({ frame })}>
          <SelectTrigger aria-label="Candle length" className="w-28"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(FRAME_NAMES).map(([k, name]) => <SelectItem key={k} value={k}>{name}</SelectItem>)}</SelectContent>
        </Select>
        {idea?.accepted && (
          <Button variant="outline" onClick={() => set({ view: paper ? '' : 'paper' })}>{paper ? 'Show practice years' : 'Show paper trading'}</Button>
        )}
        <div className="flex flex-wrap gap-1" role="group" aria-label="Indicators">
          {idea && !paper && <Toggle variant="outline" pressed={on.rule} onPressedChange={(rule) => setOn({ ...on, rule })}>Rule's indicators</Toggle>}
          <Toggle variant="outline" pressed={averages} onPressedChange={(avg) => setOn({ ...on, avg })}>Averages</Toggle>
          <Toggle variant="outline" pressed={on.volume} onPressedChange={(volume) => setOn({ ...on, volume })}>Volume</Toggle>
          <Toggle variant="outline" pressed={on.funding} onPressedChange={(funding) => setOn({ ...on, funding })}>Funding</Toggle>
        </div>
      </div>

      <Panel
        title={`${coinName(coin)} / USDT`}
        action={idea && <Verdict idea={idea} />}
        note={paper ? 'Live prices from Binance, refreshed every 15 seconds.' : `Practice years 2020 to 2023. The rule's own lines hold one value a day, taken at the day's close.`}
      >
        {error ? (
          <Empty>{error}, so there are no candles to draw. The rest of the page still works.</Empty>
        ) : (
          <div className="relative">
            <PriceChart
              id={`${coin}|${frame}|${until}`} rows={rows} step={step} overlays={overlays} panes={panes} trades={trades} selected={selected} live={paper} onSelect={pick} onEdge={more}
              label={`${coinName(coin)} price with ${trades.length} trades${rows.length ? `, last close ${price(rows[rows.length - 1].close)}` : ''}. The trades are listed in the table below.`}
            />
            {!rows.length && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Loading candles from Binance…</p>}
          </div>
        )}
      </Panel>

      {idea && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel
            title={paper ? 'Paper trades on this chart' : 'Practice trades on this chart'}
            note={trades.length ? `${trades.length} ${trades.length === 1 ? 'trade' : 'trades'}, ${pct(winners / trades.length, 0)} with a profit. Pick one to see it on the chart.` : undefined}
          >
            {detail.error && !paper ? <Empty>The trades of this strategy could not be loaded: {detail.error}.</Empty> : trades.length ? (
              <div className="max-h-96 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Opened</TableHead><TableHead>Closed</TableHead><TableHead className="text-right">Entry</TableHead><TableHead className="text-right">Exit</TableHead><TableHead>Closed by</TableHead><TableHead className="text-right">{paper ? 'Result' : 'Of account'}</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...trades].reverse().map((t) => (
                      <TableRow key={t.key} data-state={t.key === selected?.key ? 'selected' : undefined} className="cursor-pointer" onClick={() => pick(t.key)}>
                        <TableCell>
                          <button type="button" aria-pressed={t.key === selected?.key} className="rounded-sm text-left underline-offset-4 outline-ring hover:underline focus-visible:outline-2">
                            {t.side > 0 ? 'Long' : 'Short'}, {date(t.start)}
                          </button>
                        </TableCell>
                        <TableCell>{t.end === null ? 'still open' : date(t.end)}</TableCell>
                        <TableCell className="text-right tabular-nums">{price(t.entry)}</TableCell>
                        <TableCell className="text-right tabular-nums">{t.exit === null ? '' : price(t.exit)}</TableCell>
                        <TableCell>{t.why}</TableCell>
                        <TableCell className="text-right tabular-nums">{t.pnl}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : <Empty>{!paper && !detail.data ? 'Loading trades…' : `No trades on ${coinName(coin)}.`}</Empty>}
          </Panel>
          <Panel title="Rule and parameters" note={names.get(idea.id)}><RuleCard rule={idea.rule!} desk={desk} /></Panel>
        </div>
      )}
    </div>
  )
}
