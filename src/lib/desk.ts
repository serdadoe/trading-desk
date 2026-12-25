import { createContext, useEffect, useState, useSyncExternalStore } from 'react'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR

// ---------------------------------------------------------------- what scripts/export.py writes

export type Rule = { why: string; forced: string; long: string | null; short: string | null; exit: string | null; hold: number }

export type Stats = {
  drawdown: number
  yearly_return: number
  win_rate: number
  avg_win: number
  avg_loss: number
  avg_hours: number
  years: { year: number; sharpe: number }[]
  coins: Record<string, number>
  sides: { long: number; short: number }
  exits: { stop: number; rule: number; time: number }
  parts: { move: number; fees: number; funding: number; net: number }
}

export type Idea = {
  name: string
  id: string
  time: number
  verdict: 'PASS' | 'REJECT'
  sharpe: number
  t: number
  bar: number
  trades: number
  rule: Rule | null
  stats: Stats | null
  skeptic: { verdict: string; text: string } | null
  accepted: boolean
  lesson: string | null
}

export type Position = { strategy: string; coin: string; side: 1 | -1; qty: number; entry: number; stop: number; entry_t: number; fee: number; funding: number }
export type Fill = { time: number; strategy: string; coin: string; side: 1 | -1; action: 'open' | 'close'; qty: number; price: number; fee: number; pnl: number; why: string }

export type Desk = {
  exported: number
  ran: number | null
  stopped: boolean
  coins: string[]
  rules: { start: number; end: number; sharpe: number; t: number; trades: number; fee: number; slip: number; risk: number; cap: number; stop_days: number; paper_days: number }
  sealed: { passed: number; looks: number }
  ideas: Idea[]
  paper: { start: number; equity: number; peak: number; halted: boolean; positions: Position[] }
  equity: [number, number][]
  alerts: { time: number; text: string }[]
  trades: Fill[]
  notes: string[]
  journal: { name: string; text: string }[]
  agents: Crew
}

export type Role = 'scout' | 'quant' | 'skeptic' | 'coach'
export type Settings = { on: boolean; every: number; ideas: number; focus: string; agents: Record<Role, { model: string; extra: string }> }

/** `doing` and `reports` only come from the private page on the desk's own PC. */
export type Step = { start: number; end: number | null; ms: number; state: 'done' | 'working' | 'stopped'; doing?: string; reports?: string[] }
export type Round = {
  id: string
  start: number
  end: number | null
  seen: number
  state: 'finished' | 'working' | 'stopped'
  steps: Partial<Record<Role | 'tests', Step>>
  ideas: { name: string; id: string; sharpe: number; verdict: 'PASS' | 'REJECT' }[]
}
export type Crew = { rounds: Round[]; next: number | null; settings: Pick<Settings, 'on' | 'every' | 'ideas'> }

/** `lines` holds one value per practice day for each coin, or under "*" when every coin shares it. */
export type Pane = { on: 'price' | 'own'; lines: Record<string, Record<string, (number | null)[]>>; levels: number[] }
type Row = [coin: number, side: 1 | -1, start: number, entry: number, stop: number, end: number, exit: number, pnl: number, fees: number, funding: number, why: string]
export type Detail = { id: string; curve: number[]; trades: Row[]; panes: Pane[] }

/** One round trip on the chart, from the practice years or from the paper account. */
export type Trade = { key: string; coin: string; side: 1 | -1; start: number; entry: number; stop: number | null; end: number | null; exit: number | null; won: boolean | null; pnl: string; why: string }

const REASONS: Record<string, string> = { stop: 'Stop hit', time: 'Time limit', rule: 'Rule' }

export function practiceTrades(detail: Detail, desk: Desk): Trade[] {
  const at = (hours: number) => desk.rules.start + hours * HOUR
  return detail.trades.map(([coin, side, start, entry, stop, end, exit, pnl, , , why]) => ({
    key: `${coin}-${start}`, coin: desk.coins[coin], side, start: at(start), entry, stop, end: at(end), exit, won: pnl > 0, pnl: pct(pnl, 2), why: REASONS[why] ?? why,
  }))
}

export function paperTrades(desk: Desk, strategy?: string): Trade[] {
  const open = new Map<string, Fill>()
  const trades: Trade[] = []
  for (const f of desk.trades) {
    if (strategy && f.strategy !== strategy) continue
    const key = `${f.strategy}|${f.coin}`
    if (f.action === 'open') {
      open.set(key, f)
      continue
    }
    const from = open.get(key)
    open.delete(key)
    if (from) trades.push({ key: `${key}|${from.time}`, coin: f.coin, side: f.side, start: from.time, entry: from.price, stop: null, end: f.time, exit: f.price, won: f.pnl > 0, pnl: money(f.pnl, true), why: f.why })
  }
  for (const p of desk.paper.positions)
    if (!strategy || p.strategy === strategy)
      trades.push({ key: `${p.strategy}|${p.coin}|open`, coin: p.coin, side: p.side, start: p.entry_t, entry: p.entry, stop: p.stop, end: null, exit: null, won: null, pnl: 'open', why: '' })
  return trades
}

/** A reworked idea keeps its name, so later versions get a number. */
export function titles(ideas: Idea[]) {
  const seen = new Map<string, number>()
  return new Map(ideas.map((i) => {
    const n = (seen.get(i.name) ?? 0) + 1
    seen.set(i.name, n)
    return [i.id, n > 1 ? `${i.name} v${n}` : i.name]
  }))
}

export type Tone = 'good' | 'bad' | 'wait'

export function verdict(i: Idea): { text: string; tone: Tone } {
  if (i.accepted) return { text: 'On paper', tone: 'good' }
  if (i.verdict === 'REJECT') return { text: 'Failed practice', tone: 'bad' }
  if (!i.skeptic) return { text: 'Waiting for the Skeptic', tone: 'wait' }
  return i.skeptic.verdict === 'ACCEPTED' ? { text: 'Passed the Skeptic', tone: 'wait' } : { text: 'Rejected by the Skeptic', tone: 'bad' }
}

// ---------------------------------------------------------------- loading and routing

/** Loads JSON and, with `every`, loads it again. A failed refresh keeps what is already on screen. */
export function useJson<T>(url: string | null, every = 0): { data?: T; error?: string } {
  const [got, set] = useState<{ url: string; data?: T; error?: string }>()
  useEffect(() => {
    if (!url) return
    const stop = new AbortController()
    const load = () =>
      fetch(url, { cache: 'no-cache', signal: stop.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`the server answered ${r.status}`))))
        .then((data: T) => set({ url, data }))
        .catch((e: Error) => {
          if (!stop.signal.aborted) set((old) => (old?.url === url && old.data ? old : { url, error: e.message }))
        })
    load()
    const timer = every ? setInterval(load, every) : undefined
    return () => {
      stop.abort()
      clearInterval(timer)
    }
  }, [url, every])
  return got && got.url === url ? got : {}
}

const onHash = (changed: () => void) => {
  addEventListener('hashchange', changed)
  return () => removeEventListener('hashchange', changed)
}

/** Addresses look like #/chart?idea=slow-trend, because GitHub Pages can only serve one real page. */
export function useRoute() {
  const [page = '', query = ''] = useSyncExternalStore(onHash, () => location.hash).replace(/^#\/?/, '').split('?')
  const params = Object.fromEntries(new URLSearchParams(query))
  const set = (change: Record<string, string>) => location.replace(link(page, { ...params, ...change }))
  return { page, params, set }
}

export function link(page: string, params: Record<string, string> = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '')).toString()
  return `#/${page}${query && `?${query}`}`
}

export const Dark = createContext(false)

// ---------------------------------------------------------------- numbers and dates

const sign = (v: number) => (v < 0 ? '−' : '')
export const pct = (v: number, digits = 1) => `${sign(v)}${Math.abs(v * 100).toFixed(digits)}%`.replace(/^−([0.]+%)$/, '$1')
export const num = (v: number, digits = 2) => `${sign(v)}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
export const money = (v: number, plus = false) => `${v < 0 ? '−' : plus && v > 0 ? '+' : ''}$${num(Math.abs(v))}`
export const digitsFor = (price: number) => (price >= 1000 ? 1 : price >= 10 ? 2 : price >= 1 ? 3 : 5)
export const price = (v: number) => num(v, digitsFor(Math.abs(v)))
export const coinName = (coin: string) => coin.replace(/USDT$/, '')

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
export const date = (ms: number) => day.format(ms)
export const dateTime = (ms: number) => `${day.format(ms)}, ${clock.format(ms)}`

export function ago(ms: number, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - ms) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`
  return `${Math.round(minutes / 1440)} days ago`
}
