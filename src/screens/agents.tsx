import { useState, type ReactNode } from 'react'
import { Check, Hourglass, LoaderCircle, Minus, X } from 'lucide-react'
import { Empty, Panel, Stat, Stats } from '@/components/parts'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ago, dateTime, link, num, useJson, type Crew, type Desk, type Role, type Round, type Settings } from '@/lib/desk'
import { cn } from '@/lib/utils'

const HERE = ['localhost', '127.0.0.1'].includes(location.hostname) // only the private page has live agents and settings

const TEAM: { who: Role | 'tests'; name: string; job: string }[] = [
  { who: 'scout', name: 'Scout', job: 'Searches the web for new ideas that have a reason behind them.' },
  { who: 'quant', name: 'Quant', job: 'Turns each idea into exact rules.' },
  { who: 'tests', name: 'Tests', job: 'Not an agent: plain code runs each rule on past prices with fees.' },
  { who: 'skeptic', name: 'Skeptic', job: 'Tries to reject every idea that passed practice.' },
  { who: 'coach', name: 'Coach', job: 'Reviews closed paper trades and writes down a lesson.' },
]

const LOOKS = {
  done: { Icon: Check, className: 'text-up' },
  working: { Icon: LoaderCircle, className: 'motion-safe:animate-spin' },
  stopped: { Icon: X, className: 'text-destructive' },
  waiting: { Icon: Hourglass, className: 'text-muted-foreground' },
  skipped: { Icon: Minus, className: 'text-muted-foreground' },
}

function took(ms: number) {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`
}

const passed = (round: Round) => round.ideas.filter((i) => i.verdict === 'PASS').length
const tested = (round: Round) => `${round.ideas.length} tested, ${passed(round)} passed`

function Steps({ round, desk }: { round: Round; desk: Desk }) {
  const missing = (who: Role | 'tests') => {
    if (round.state === 'working') return 'Waiting'
    if (who === 'skeptic' && !passed(round)) return 'Not needed, nothing passed practice'
    if (who === 'coach' && !desk.trades.some((t) => t.action === 'close')) return 'Not needed, no paper trades have closed'
    return 'Did not run'
  }
  return (
    <ol className="divide-y">
      {TEAM.map(({ who, name, job }) => {
        const step = round.steps[who]
        const { Icon, className } = LOOKS[step?.state ?? (round.state === 'working' ? 'waiting' : 'skipped')]
        return (
          <li key={who} className="grid grid-cols-[1.25rem_1fr] gap-x-3 py-3 first:pt-0 last:pb-0">
            <Icon aria-hidden="true" className={cn('mt-0.5 size-5', className)} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h3 className="font-medium">{name}</h3>
                <span className="text-sm tabular-nums">
                  {!step ? <span className="text-muted-foreground">{missing(who)}</span>
                    : step.state === 'done' ? `Done in ${took(step.ms)}`
                    : step.state === 'working' ? `Working, ${took(step.ms)}` : 'Stopped before the end'}
                </span>
              </div>
              <p className="text-sm text-pretty text-muted-foreground">{job}</p>
              {step?.doing && <p className="mt-1 text-sm break-words">Now: {step.doing}</p>}
              {step?.reports?.map((report, i) => (
                <details key={i} className="mt-1 text-sm">
                  <summary className="cursor-pointer py-1 text-muted-foreground hover:text-foreground">Read the {name}'s report{step.reports!.length > 1 && ` ${i + 1}`}</summary>
                  <div className="mt-1 max-w-prose break-words whitespace-pre-line">{report}</div>
                </details>
              ))}
              {who === 'tests' && round.ideas.length > 0 && (
                <ul className="mt-1.5 space-y-1 text-sm">
                  {round.ideas.map((i) => (
                    <li key={i.id} className="flex flex-wrap gap-x-3">
                      <a className="underline underline-offset-4" href={link('strategies', { pick: i.id })}>{i.name}</a>
                      <span className="text-muted-foreground tabular-nums">Sharpe {num(i.sharpe)}, {i.verdict === 'PASS' ? 'passed practice' : 'failed practice'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

const FIELD = 'w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30'

function Pick<T extends string | number | boolean>({ name, value, options, onPick }: { name: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium" aria-hidden="true">{name}</div>
      <Select value={String(options.findIndex(([v]) => v === value))} onValueChange={(i) => onPick(options[Number(i)][0])}>
        <SelectTrigger aria-label={name} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{options.map(([, text], i) => <SelectItem key={text} value={String(i)}>{text}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  )
}

const Labelled = ({ name, note, children }: { name: string; note?: string; children: ReactNode }) => (
  <label className="block space-y-1.5">
    <span className="block text-sm font-medium">{name}</span>
    {children}
    {note && <span className="block text-xs text-pretty text-muted-foreground">{note}</span>}
  </label>
)

function SettingsForm({ saved }: { saved: Settings }) {
  const [form, setForm] = useState(saved)
  const [result, setResult] = useState<{ ok: boolean; text: string }>()
  const change = (part: Partial<Settings>) => {
    setForm({ ...form, ...part })
    setResult(undefined)
  }
  const changeAgent = (who: Role, part: Partial<Settings['agents'][Role]>) => change({ agents: { ...form.agents, [who]: { ...form.agents[who], ...part } } })

  const save = async () => {
    try {
      const answer = await fetch('api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
      if (!answer.ok) throw new Error((await answer.json()).error)
      setResult({ ok: true, text: 'Saved. The next round uses these settings.' })
    } catch (e) {
      setResult({ ok: false, text: `Not saved: ${(e as Error).message}. Open the dashboard again and retry.` })
    }
  }

  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save() }}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Pick name="Hunting" value={form.on} options={[[true, 'On'], [false, 'Paused']]} onPick={(on) => change({ on })} />
        <Pick name="How often" value={form.every} options={[[6, 'Every 6 hours'], [12, 'Every 12 hours'], [24, 'Once a day']]} onPick={(every) => change({ every })} />
        <Pick name="New ideas per round" value={form.ideas} options={[1, 2, 3, 4, 5].map((n) => [n, `At most ${n}`])} onPick={(ideas) => change({ ideas })} />
      </div>
      <Labelled name="Look here first" note="Topics for the Scout. Leave it empty to let it look anywhere.">
        <input className={FIELD} value={form.focus} maxLength={300} placeholder="Example: funding rates, liquidations" onChange={(e) => change({ focus: e.target.value })} />
      </Labelled>
      <div className="grid gap-x-6 gap-y-5 lg:grid-cols-2">
        {TEAM.filter((t): t is typeof t & { who: Role } => t.who !== 'tests').map(({ who, name }) => (
          <fieldset key={who} className="space-y-3 border-t pt-4">
            <legend className="sr-only">{name}</legend>
            <h3 className="font-medium" aria-hidden="true">{name}</h3>
            <Pick name={`${name}'s model`} value={form.agents[who].model} onPick={(model) => changeAgent(who, { model })}
              options={[['', 'Same as the hunt'], ['haiku', 'Haiku'], ['sonnet', 'Sonnet'], ['opus', 'Opus'], ['fable', 'Fable']]} />
            <Labelled name={`Extra instructions for the ${name}`}>
              <textarea className={cn(FIELD, 'min-h-20')} value={form.agents[who].extra} maxLength={1000} onChange={(e) => changeAgent(who, { extra: e.target.value })} />
            </Labelled>
          </fieldset>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" size="lg" disabled={JSON.stringify(form) === JSON.stringify(saved)}>Save settings</Button>
        <p role="status" className={cn('text-sm', result && !result.ok && 'text-destructive')}>{result?.text}</p>
      </div>
      <p className="text-xs text-pretty text-muted-foreground">
        Locked on purpose: the Sharpe pass mark, the fees, the sealed test, the risk limits and your approval for live trading. More ideas per round also raise the pass mark faster.
      </p>
    </form>
  )
}

export function Agents({ desk }: { desk: Desk }) {
  const live = useJson<Crew & { settings: Settings }>(HERE ? 'api/agents' : null, 3000)
  const { rounds, next, settings } = live.data ?? desk.agents
  const [latest, ...older] = rounds
  const often = settings.every === 24 ? 'Once a day' : `Every ${settings.every} hours`
  const working = latest?.state === 'working'
  return (
    <div className="space-y-4">
      <Stats>
        <Stat name="Right now" value={working ? 'Working' : settings.on ? 'Resting' : 'Paused'} note={working ? `for ${took(Math.max(0, Date.now() - latest.start))}` : 'between rounds'} />
        <Stat name="Last round" value={latest ? ago(latest.start) : 'None yet'} note={latest && tested(latest)} />
        <Stat name="Next round" value={next ? `${dateTime(next).split(', ')[1]} UTC` : 'Not planned'} note={next ? 'if the Claude app is open' : 'hunting is paused'} />
        <Stat name="Plan" value={often} note={`at most ${settings.ideas} new idea${settings.ideas === 1 ? '' : 's'} per round`} />
      </Stats>
      <Panel
        title={working ? 'Round in progress' : 'Latest round'}
        note={latest && `Started ${dateTime(latest.start)} UTC${latest.end ? `, took ${took(latest.end - latest.start)}` : ''}. ${live.data ? 'Updates by itself.' : 'Updated once an hour.'}`}
      >
        {latest?.state === 'stopped' && <p className="mb-4 text-sm text-pretty text-destructive">This round went quiet {ago(latest.seen)}. Open it in the Claude app: it may be waiting for your OK.</p>}
        {latest ? <Steps round={latest} desk={desk} /> : <Empty>No hunting round has been recorded yet.</Empty>}
      </Panel>
      <Panel title="Settings" note={live.data && "Only on this PC. The public site can't change them."}>
        {live.data ? <SettingsForm saved={live.data.settings} /> : (
          <p className="text-sm text-pretty">
            {HERE ? 'The settings are not running. Double-click "Open dashboard.cmd" in the dashboard folder.' : 'This page is public, so it only shows the agents. Their settings can only be changed on the PC that runs the desk.'}
          </p>
        )}
      </Panel>
      {older.length > 0 && (
        <Panel title="Earlier rounds">
          <ol className="divide-y">
            {older.map((r) => (
              <li key={r.id}>
                <details className="py-3">
                  <summary className="cursor-pointer text-sm tabular-nums">{dateTime(r.start)} UTC: {tested(r)}{r.state === 'stopped' && ', stopped early'}</summary>
                  <div className="mt-4"><Steps round={r} desk={desk} /></div>
                </details>
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </div>
  )
}
