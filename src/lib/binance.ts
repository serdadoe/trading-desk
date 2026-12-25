import { useCallback, useEffect, useRef, useState } from 'react'
import { DAY, HOUR } from './desk'

const API = 'https://fapi.binance.com/fapi/v1'
const PAGE = 1500 // the most candles Binance sends at once

export const FRAMES = { '1h': HOUR, '4h': 4 * HOUR, '1d': DAY }
export type Frame = keyof typeof FRAMES
export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number }
export type Point = { time: number; value: number }

async function get(path: string, params: Record<string, string | number>) {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))
  const r = await fetch(`${API}/${path}?${query}`).catch(() => {
    throw new Error('Binance could not be reached')
  })
  if (r.status === 451 || r.status === 403) throw new Error('Binance does not serve prices to your location')
  if (!r.ok) throw new Error(`Binance answered with error ${r.status}`)
  return r.json()
}

async function page(coin: string, frame: Frame, window: Record<string, number>): Promise<Candle[]> {
  const rows: [number, string, string, string, string, string][] = await get('klines', { symbol: coin, interval: frame, limit: PAGE, ...window })
  return rows.map(([time, open, high, low, close, volume]) => ({ time, open: +open, high: +high, low: +low, close: +close, volume: +volume }))
}

const NONE: never[] = []

/**
 * Candles for one coin, up to `until` (or live when null), starting where `around` can be seen.
 * `more` loads the next stretch when the reader scrolls to an edge.
 */
export function useCandles(coin: string, frame: Frame, until: number | null, around: number | null) {
  const key = `${coin}|${frame}|${until}`
  const step = FRAMES[frame]
  const [state, setState] = useState<{ key: string; rows: Candle[]; error?: string }>({ key: '', rows: NONE })
  // `version` changes with every fresh load, so an answer that arrives late can never be mixed in
  const live = useRef({ key: '', rows: NONE as Candle[], version: 0, busy: false, oldest: false, newest: false })

  useEffect(() => {
    const s = live.current
    const last = s.rows[s.rows.length - 1]
    if (s.key === key && last && (around === null || (s.rows[0].time <= around && around < last.time + step))) return
    const version = ++s.version
    const end = around === null ? until : Math.min(around + 500 * step, until ?? Infinity)
    s.busy = true
    page(coin, frame, end === null ? {} : { endTime: end - 1 }).then(
      (rows) => {
        if (s.version !== version) return
        Object.assign(s, { key, rows, busy: false, oldest: rows.length < PAGE, newest: end === null || end >= (until ?? Date.now()) })
        setState({ key, rows })
      },
      (e: Error) => {
        if (s.version !== version) return
        Object.assign(s, { key: '', rows: NONE, busy: false })
        setState({ key, rows: NONE, error: e.message })
      },
    )
  }, [key, coin, frame, step, until, around])

  const more = useCallback(
    async (edge: 'older' | 'newer') => {
      const s = live.current
      if (s.key !== key || s.busy || !s.rows.length || (edge === 'older' ? s.oldest : s.newest)) return
      const version = s.version
      const first = s.rows[0].time
      const last = s.rows[s.rows.length - 1].time
      s.busy = true
      try {
        const found = await page(coin, frame, edge === 'older' ? { endTime: first - 1 } : { startTime: last + step, ...(until !== null && { endTime: until - 1 }) })
        if (s.version !== version) return
        if (found.length < PAGE) s[edge === 'older' ? 'oldest' : 'newest'] = true
        s.rows = edge === 'older' ? [...found, ...s.rows] : [...s.rows, ...found]
        setState({ key, rows: s.rows })
      } catch {
        // scrolling again tries again
      } finally {
        if (s.version === version) s.busy = false
      }
    },
    [key, coin, frame, step, until],
  )

  useEffect(() => {
    if (until !== null) return
    const timer = setInterval(async () => {
      const s = live.current
      if (document.hidden || s.key !== key || !s.newest || s.busy || !s.rows.length) return
      const version = s.version
      const last = s.rows[s.rows.length - 1].time
      const found = await page(coin, frame, { startTime: last }).catch(() => NONE)
      if (s.version !== version || !found.length) return
      s.rows = [...s.rows.filter((r) => r.time < found[0].time), ...found]
      setState({ key, rows: s.rows })
    }, 15_000)
    return () => clearInterval(timer)
  }, [key, coin, frame, until])

  const mine = state.key === key
  return { rows: mine ? state.rows : NONE, error: mine ? state.error : undefined, more }
}

/** Funding settled between two moments. Loads nothing while `coin` is null. */
export function useFunding(coin: string | null, from: number, to: number): { points: Point[]; error?: string } {
  const [got, set] = useState<{ coin: string; points: Point[]; error?: string }>()
  useEffect(() => {
    if (!coin || !from) return
    let wanted = true
    const load = async () => {
      const points: Point[] = []
      for (let at = from; wanted && at < to; ) {
        const rows: { fundingTime: number; fundingRate: string }[] = await get('fundingRate', { symbol: coin, startTime: at, endTime: to, limit: 1000 })
        points.push(...rows.map((r) => ({ time: r.fundingTime, value: +r.fundingRate })))
        if (rows.length < 1000) break
        at = rows[rows.length - 1].fundingTime + 1
      }
      if (wanted) set({ coin, points })
    }
    load().catch((e: Error) => wanted && set({ coin, points: NONE, error: e.message }))
    return () => {
      wanted = false
    }
  }, [coin, from, to])
  return got && got.coin === coin ? got : { points: NONE }
}
