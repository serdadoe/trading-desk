import type { ReactNode } from 'react'
import { Check, Hourglass, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { num, pct, verdict, type Desk, type Idea, type Rule, type Tone } from '@/lib/desk'

export function Panel({ title, note, action, className, children }: { title: string; note?: ReactNode; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle><h2>{title}</h2></CardTitle>
        {note && <CardDescription className="col-span-full">{note}</CardDescription>}
        {action && <CardAction className="row-span-1">{action}</CardAction>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

export function Stat({ name, value, note, tone }: { name: string; value: string; note?: string; tone?: 'bad' }) {
  return (
    <div className="bg-card px-4 py-3">
      <dt className="text-xs text-muted-foreground">{name}</dt>
      <dd className={cn('mt-0.5 text-xl font-medium tabular-nums', tone && 'text-destructive')}>{value}</dd>
      {note && <dd className="text-xs text-muted-foreground tabular-nums">{note}</dd>}
    </div>
  )
}

/** Stat tiles in one frame, parted by hairlines. */
export const Stats = ({ children }: { children: ReactNode }) => (
  <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border ring-1 ring-foreground/10 lg:grid-cols-4">{children}</dl>
)

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-sm text-pretty text-muted-foreground">{children}</p>

const ICONS: Record<Tone, typeof Check> = { good: Check, bad: X, wait: Hourglass }

export function Verdict({ idea }: { idea: Idea }) {
  const { text, tone } = verdict(idea)
  const Icon = ICONS[tone]
  return (
    <Badge variant={tone === 'good' ? 'default' : tone === 'bad' ? 'outline' : 'secondary'}>
      <Icon aria-hidden="true" className={tone === 'bad' ? 'text-destructive' : undefined} />
      {text}
    </Badge>
  )
}

/** Bars from a shared zero line, with an optional pass mark. Every value is also written out. */
export function Bars({ rows, format, mark }: { rows: { name: string; value: number }[]; format: (v: number) => string; mark?: { value: number; name: string } }) {
  const low = Math.min(0, ...rows.map((r) => r.value))
  const high = Math.max(0, mark?.value ?? 0, ...rows.map((r) => r.value))
  const at = (v: number) => ((v - low) / (high - low || 1)) * 100
  return (
    <div>
      <ul className="space-y-1.5 text-xs">
        {rows.map((r) => (
          <li key={r.name} className="grid grid-cols-[4.5rem_1fr_3.5rem] items-center gap-2">
            <span className="truncate text-muted-foreground">{r.name}</span>
            <span className="relative h-3.5" aria-hidden="true">
              <span
                className={cn('absolute inset-y-0', r.value < 0 ? 'rounded-l-[3px] bg-down' : 'rounded-r-[3px] bg-up')}
                style={{ left: `${at(Math.min(0, r.value))}%`, width: `${at(Math.max(0, r.value)) - at(Math.min(0, r.value))}%` }}
              />
              <span className="absolute -inset-y-1 w-px bg-foreground/30" style={{ left: `${at(0)}%` }} />
              {mark && <span className="absolute -inset-y-1 border-l border-dashed border-foreground/70" style={{ left: `${at(mark.value)}%` }} />}
            </span>
            <span className="text-right tabular-nums">{format(r.value)}</span>
          </li>
        ))}
      </ul>
      {mark && <p className="mt-2 text-xs text-muted-foreground">Dashed line: {mark.name}, {format(mark.value)}</p>}
    </div>
  )
}

const Code = ({ children }: { children: string }) => <code className="font-mono text-xs break-words">{children}</code>

export function RuleCard({ rule, desk }: { rule: Rule; desk: Desk }) {
  const { risk, cap, stop_days, fee, slip } = desk.rules
  const rows: [string, ReactNode][] = [
    ['Buy when', rule.long && <Code>{rule.long}</Code>],
    ['Sell short when', rule.short && <Code>{rule.short}</Code>],
    ['Close early when', rule.exit && <Code>{rule.exit}</Code>],
    ['Longest hold', `${rule.hold.toLocaleString('en-US')} hours (${num(rule.hold / 24, rule.hold % 24 ? 1 : 0)} days)`],
    ['Stop', `${stop_days} normal days of movement from the entry`],
    ['Size', `loses ${pct(risk)} of the account at the stop, never more than ${pct(cap, 0)} in one coin`],
    ['Costs', `${pct(fee + slip)} each way, plus the real funding`],
    ['Why it might work', rule.why],
    ['Who is forced to trade', rule.forced],
  ]
  return (
    <div>
      <dl className="divide-y text-sm">
        {rows.map(([name, value]) => value && (
          <div key={name} className="grid gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[9rem_1fr]">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="min-w-0 text-pretty">{value}</dd>
          </div>
        ))}
      </dl>
      <details className="mt-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer py-1 hover:text-foreground">How to read a rule</summary>
        <ul className="mt-1 space-y-1">
          <li><Code>sma(close, 48)</Code> is the average price of the last 48 hours. <Code>ema</Code> is the same with more weight on recent hours.</li>
          <li><Code>ret(close, 24)</Code> is the change over 24 hours, so 0.05 means up 5%.</li>
          <li><Code>highest(high, 480)</Code> and <Code>lowest</Code> give the top and bottom of the last 480 hours. <Code>lag(x, 1)</Code> is the value one hour earlier.</li>
          <li><Code>xrank(x)</Code> compares the coin with the other coins right now: 0 is the lowest, 1 the highest.</li>
          <li><Code>rank(x, 720)</Code> compares a value with its own last 720 hours, also from 0 to 1.</li>
          <li><Code>btc</Code> is the Bitcoin price and <Code>funding</Code> is the fee traders last paid to hold a position.</li>
        </ul>
      </details>
    </div>
  )
}
