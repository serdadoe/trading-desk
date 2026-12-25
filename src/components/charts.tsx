import { useContext, useEffect, useRef, useState } from 'react'
import {
  CandlestickSeries, ColorType, createChart, createSeriesMarkers, createTextWatermark, HistogramSeries, LineSeries, LineStyle, PriceScaleMode,
  type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesMarker, type Time, type UTCTimestamp,
} from 'lightweight-charts'
import type { Candle, Point } from '@/lib/binance'
import { Dark, date, dateTime, digitsFor, num, price, type Trade } from '@/lib/desk'

// Blue, orange and aqua stay apart for colour-blind readers in both themes; everything else on a chart is grey.
const COLORS = {
  light: { text: '#666666', grid: '#f0f0f0', edge: '#dddddd', up: '#00b894', down: '#f47230', mark: '#257de0', ink: '#333333', soft: '#9a9a9a', bar: '#d4d4d4' },
  dark: { text: '#9c9c9c', grid: '#262626', edge: '#3a3a3a', up: '#00a888', down: '#e76624', mark: '#338ced', ink: '#e5e5e5', soft: '#7d7d7d', bar: '#4a4a4a' },
}
type Palette = (typeof COLORS)['light']
const useColors = () => COLORS[useContext(Dark) ? 'dark' : 'light']
const slots = (c: Palette) => [c.mark, c.down, c.up]
export const SLOTS = 3

const base = (c: Palette) => ({
  autoSize: true,
  layout: {
    background: { type: ColorType.Solid, color: 'transparent' }, textColor: c.text, fontSize: 14, fontFamily: "'Geist Variable', sans-serif",
    panes: { separatorColor: c.edge, enableResize: false },
  },
  grid: { vertLines: { visible: false }, horzLines: { color: c.grid } },
  rightPriceScale: { borderVisible: false },
  timeScale: { borderColor: c.edge },
  localization: { locale: 'en-GB' },
})
const quiet = { lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false } as const
const sec = (ms: number) => (ms / 1000) as UTCTimestamp

/** Two inks and four dash patterns, so lines differ without colour. 0-2 belong to a rule, 3-4 to the averages. */
export type LineLook = 0 | 1 | 2 | 3 | 4
const DASHES = ['', '6 4', '2 3', '', '6 4']
const look = (c: Palette, l: LineLook) => ({
  color: l < 3 ? c.ink : c.soft,
  lineWidth: (l < 3 ? 2 : 1) as 1 | 2,
  lineStyle: [LineStyle.Solid, LineStyle.Dashed, LineStyle.Dotted, LineStyle.Solid, LineStyle.Dashed][l],
})

function LineKey({ color, dash = '', width = 2 }: { color: string; dash?: string; width?: number }) {
  return (
    <svg width="18" height="8" aria-hidden="true" className="shrink-0">
      <line x1="0" x2="18" y1="4" y2="4" stroke={color} strokeWidth={width} strokeDasharray={dash} />
    </svg>
  )
}

const small = (v: number) => num(v, Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 1 ? 2 : Math.abs(v) >= 0.01 || v === 0 ? 3 : 5)
const FORMATS = {
  volume: { type: 'volume' as const },
  percent: { type: 'custom' as const, minMove: 0.000001, formatter: (v: number) => `${num(v * 100, 3)}%` },
  number: { type: 'custom' as const, minMove: 0.000001, formatter: small },
}

export type Line = { title: string; look: LineLook; points: Point[] }
export type PaneSpec = { title: string; format: keyof typeof FORMATS; bars?: boolean; lines: Line[]; levels: number[] }

type PriceChartProps = {
  id: string // changes when the chart shows something else, so the view starts afresh
  label: string
  rows: Candle[]
  step: number
  overlays: Line[]
  panes: PaneSpec[]
  trades: Trade[]
  selected: Trade | null
  live: boolean
  onSelect: (key: string) => void
  onEdge: (edge: 'older' | 'newer') => void
}
type Handles = {
  chart: IChartApi
  candles: ISeriesApi<'Candlestick'>
  marks: ISeriesMarkersPluginApi<Time>
  lines: ISeriesApi<'Line' | 'Histogram'>[]
  path: ISeriesApi<'Line'>
  stop: ISeriesApi<'Line'>
}

export function PriceChart(props: PriceChartProps) {
  const { id, label, rows, step, overlays, panes, trades, selected, live } = props
  const c = useColors()
  const box = useRef<HTMLDivElement>(null)
  const handles = useRef<Handles>(null)
  const latest = useRef(props)
  const view = useRef<{ id: string; first: number; range: { from: number; to: number } | null }>({ id: '', first: 0, range: null })
  const focused = useRef('')
  const [hover, setHover] = useState<number | null>(null)
  const shape = JSON.stringify([overlays.map((l) => l.look), panes.map((p) => [p.title, p.levels, p.lines.map((l) => l.look)])])

  useEffect(() => {
    latest.current = props
  })

  // Build the chart. Runs again only when the theme or the set of lines changes.
  useEffect(() => {
    const { overlays, panes } = latest.current
    const kept = view.current
    const chart = createChart(box.current!, { ...base(c), timeScale: { borderColor: c.edge, timeVisible: true }, handleScroll: { vertTouchDrag: false } })
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: 'rgba(0,0,0,0)', borderUpColor: c.up, wickUpColor: c.up, downColor: c.down, borderDownColor: c.down, wickDownColor: c.down,
    })
    const lines: Handles['lines'] = overlays.map((l) => chart.addSeries(LineSeries, { ...quiet, ...look(c, l.look) }))
    panes.forEach((p, i) => {
      const added = p.lines.map((l) =>
        p.bars
          ? chart.addSeries(HistogramSeries, { ...quiet, color: c.bar, priceFormat: FORMATS[p.format] }, i + 1)
          : chart.addSeries(LineSeries, { ...quiet, ...look(c, l.look), priceFormat: FORMATS[p.format] }, i + 1),
      )
      for (const level of p.levels) added[0].createPriceLine({ price: level, color: c.soft, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '' })
      lines.push(...added)
      const pane = chart.panes()[i + 1]
      pane.setStretchFactor(0.22)
      createTextWatermark(pane, { horzAlign: 'left', vertAlign: 'top', lines: [{ text: p.title, color: c.text, fontSize: 14, fontFamily: "'Geist Variable', sans-serif" }] })
    })
    const path = chart.addSeries(LineSeries, { ...quiet, color: c.mark, lineWidth: 2, lineStyle: LineStyle.Dashed })
    const stop = chart.addSeries(LineSeries, { ...quiet, color: c.down, lineWidth: 2, lineStyle: LineStyle.Dotted })
    handles.current = { chart, candles, marks: createSeriesMarkers(candles, []), lines, path, stop }

    chart.subscribeCrosshairMove((e) => setHover(e.time === undefined ? null : (e.time as number) * 1000))
    chart.subscribeClick((e) => typeof e.hoveredInfo?.objectId === 'string' && latest.current.onSelect(e.hoveredInfo.objectId))
    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      const { rows, onEdge } = latest.current
      if (!range || !rows.length) return
      if (range.from < 20) onEdge('older')
      if (range.to > rows.length - 5) onEdge('newer')
    })
    return () => {
      kept.range = chart.timeScale().getVisibleLogicalRange()
      handles.current = null
      chart.remove()
    }
  }, [c, shape])

  // Fill it, and keep the reader looking at the same candles when older ones arrive.
  useEffect(() => {
    const h = handles.current
    if (!h) return
    const scale = h.chart.timeScale()
    const range = view.current.range ?? scale.getVisibleLogicalRange()
    view.current.range = null
    h.candles.setData(rows.map((r) => ({ ...r, time: sec(r.time) })))
    const points = [...overlays, ...panes.flatMap((p) => p.lines)].map((l) => l.points)
    h.lines.forEach((s, i) => s.setData(points[i].map((p) => ({ time: sec(p.time), value: p.value }))))
    if (!rows.length) return
    const digits = digitsFor(rows[rows.length - 1].close)
    h.candles.applyOptions({ lastValueVisible: live, priceLineVisible: live, priceFormat: { type: 'price', precision: digits, minMove: 10 ** -digits } })

    const first = rows[0].time
    const last = rows[rows.length - 1].time
    const bar = (t: number) => Math.floor(t / step) * step
    const shown = (t: number | null): t is number => t !== null && bar(t) >= first && bar(t) <= last
    const marks: SeriesMarker<Time>[] = []
    for (const t of trades) {
      if (shown(t.start)) marks.push({ id: t.key, time: sec(bar(t.start)), position: t.side > 0 ? 'belowBar' : 'aboveBar', shape: t.side > 0 ? 'arrowUp' : 'arrowDown', color: c.mark })
      if (shown(t.end)) marks.push({ id: t.key, time: sec(bar(t.end)), position: t.side > 0 ? 'aboveBar' : 'belowBar', shape: t.won ? 'circle' : 'square', color: t.won ? c.up : c.down })
    }
    h.marks.setMarkers(marks.sort((a, b) => (a.time as number) - (b.time as number)))

    if (view.current.id !== id || !range) scale.setVisibleLogicalRange({ from: rows.length - 140, to: rows.length + 4 })
    else {
      const added = Math.round((view.current.first - first) / step)
      scale.setVisibleLogicalRange({ from: range.from + added, to: range.to + added })
    }
    view.current.id = id
    view.current.first = first
  }, [c, shape, id, rows, step, overlays, panes, trades, live])

  // Draw the chosen trade, and bring it into view once.
  useEffect(() => {
    const h = handles.current
    if (!h) return
    const at = (t: number) => (rows.length ? Math.floor((t - rows[0].time) / step) : -1)
    const from = selected ? at(selected.start) : -1
    if (!selected || from < 0 || from >= rows.length) {
      h.path.setData([])
      h.stop.setData([])
      return
    }
    const to = Math.min(selected.end === null ? rows.length - 1 : at(selected.end), rows.length - 1)
    const span = (a: number, b: number) => (to > from ? [{ time: sec(rows[from].time), value: a }, { time: sec(rows[to].time), value: b }] : [])
    h.path.setData(span(selected.entry, selected.exit ?? rows[to].close))
    h.stop.setData(selected.stop === null ? [] : span(selected.stop, selected.stop))
    const key = `${id}|${selected.key}`
    if (focused.current === key) return
    focused.current = key
    const pad = Math.max(35, (to - from) / 2)
    const right = Math.min(to + pad, rows.length + 4)
    h.chart.timeScale().setVisibleLogicalRange({ from: right - (to - from) - 2 * pad, to: right })
  }, [c, shape, id, rows, step, selected])

  // Without a pointer on the chart: the latest candle when live, otherwise the one the selected trade opened on.
  const time = hover ?? (live || !selected ? null : Math.floor(selected.start / step) * step)
  const row = rows.find((r) => r.time === time) ?? rows[rows.length - 1]
  const valueAt = (l: Line) => row && l.points.findLast((p) => p.time <= row.time)?.value
  return (
    <div>
      <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums sm:min-h-5">
        {row && (
          <>
            <span className="text-foreground">{step < 86_400_000 ? `${dateTime(row.time)} UTC` : date(row.time)}</span>
            {(['open', 'high', 'low', 'close'] as const).map((k) => (
              <span key={k}>{k[0].toUpperCase() + k.slice(1)} <span className="text-foreground">{price(row[k])}</span></span>
            ))}
            {overlays.map((l) => (
              <span key={l.title} className="flex items-center gap-1.5">
                <LineKey color={look(c, l.look).color} dash={DASHES[l.look]} width={look(c, l.look).lineWidth} />
                {l.title} <span className="text-foreground">{((v) => (v === undefined ? '' : price(v)))(valueAt(l))}</span>
              </span>
            ))}
          </>
        )}
      </div>
      <div ref={box} role="img" aria-label={label} className="mt-2" style={{ height: `calc(clamp(300px, 48vh, 480px) + ${panes.length * 110}px)` }} />
      {trades.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <Key color={c.mark} d="M5 1 9 9H1Z">Buy (long)</Key>
          <Key color={c.mark} d="M5 9 1 1H9Z">Sell short</Key>
          <Key color={c.up} d="M5 1a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z">Closed with a profit</Key>
          <Key color={c.down} d="M1 1H9V9H1Z">Closed with a loss</Key>
          <li className="flex items-center gap-1.5"><LineKey color={c.mark} dash="6 4" />Selected trade</li>
          <li className="flex items-center gap-1.5"><LineKey color={c.down} dash="2 3" />Its stop</li>
        </ul>
      )}
    </div>
  )
}

function Key({ color, d, children }: { color: string; d: string; children: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <svg width="10" height="10" aria-hidden="true"><path d={d} fill={color} /></svg>
      {children}
    </li>
  )
}

export type Series = { name: string; slot: number; points: Point[] }

/** One to three lines on one scale, with the values under the pointer in the legend. */
export function LineChart({ series, label, format, log = false, hourly = false, height = 320 }: { series: Series[]; label: string; format: (v: number) => string; log?: boolean; hourly?: boolean; height?: number }) {
  const c = useColors()
  const box = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const chart = createChart(box.current!, {
      ...base(c), handleScroll: false, handleScale: false, timeScale: { borderColor: c.edge, timeVisible: hourly },
      rightPriceScale: { borderVisible: false, mode: log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal },
    })
    // Keeps the axis of a flat line readable. The library only takes powers of ten here.
    const minMove = 10 ** Math.floor(Math.log10(Math.max(1, ...series.flatMap((s) => s.points.map((p) => p.value))) / 1e4))
    for (const s of series)
      chart
        .addSeries(LineSeries, { ...quiet, crosshairMarkerVisible: true, color: slots(c)[s.slot], lineWidth: 2, priceFormat: { type: 'custom', minMove, formatter: (v: number) => format(v) } })
        .setData(s.points.map((p) => ({ time: sec(p.time), value: p.value })))
    chart.timeScale().fitContent()
    chart.subscribeCrosshairMove((e) => setHover(e.time === undefined ? null : (e.time as number) * 1000))
    return () => chart.remove()
  }, [c, series, log, hourly, format])

  const last = Math.max(0, ...series.map((s) => s.points[s.points.length - 1]?.time ?? 0))
  const time = hover ?? last
  return (
    <div>
      <div className="flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
        {last > 0 && <span>{date(time)}</span>}
        {series.map((s) => {
          const value = s.points.findLast((p) => p.time <= time)?.value
          return (
            <span key={s.slot} className="flex items-center gap-1.5">
              <LineKey color={slots(c)[s.slot]} />
              {s.name} <span className="text-foreground">{value === undefined ? '' : format(value)}</span>
            </span>
          )
        })}
      </div>
      <div ref={box} role="img" aria-label={label} className="mt-2" style={{ height }} />
    </div>
  )
}
