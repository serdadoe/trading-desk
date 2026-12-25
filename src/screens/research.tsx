import { useMemo } from 'react'
import { Empty, Panel, Verdict } from '@/components/parts'
import { date, link, num, titles, type Desk } from '@/lib/desk'

export function Research({ desk }: { desk: Desk }) {
  const names = useMemo(() => titles(desk.ideas), [desk])
  const ideas = [...desk.ideas].reverse()
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
      <Panel title="Every idea so far" note={`${ideas.length} tried, newest first. Each one makes the pass mark harder for the next.`}>
        {ideas.length ? (
          <ol className="divide-y">
            {ideas.map((i) => (
              <li key={i.id} className="space-y-2 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className="font-medium">{i.rule ? <a className="underline-offset-4 hover:underline" href={link('strategies', { pick: i.id })}>{names.get(i.id)}</a> : names.get(i.id)}</h3>
                  <Verdict idea={i} />
                  <span className="text-xs text-muted-foreground tabular-nums">{date(i.time)}, Sharpe {num(i.sharpe)}, {i.trades.toLocaleString('en-US')} trades</span>
                </div>
                {i.rule && <p className="text-sm text-pretty"><span className="text-muted-foreground">The idea: </span>{i.rule.why}</p>}
                {i.lesson && <p className="text-sm text-pretty"><span className="text-muted-foreground">The lesson: </span>{i.lesson}</p>}
                {i.skeptic && (
                  <details className="text-sm">
                    <summary className="cursor-pointer py-1 text-muted-foreground hover:text-foreground">Read the Skeptic's review</summary>
                    <div className="mt-1 max-w-prose whitespace-pre-line text-pretty">{i.skeptic.text}</div>
                  </details>
                )}
              </li>
            ))}
          </ol>
        ) : <Empty>No idea has been tested yet.</Empty>}
      </Panel>
      <div className="space-y-4">
        <Panel title="General lessons">
          {desk.notes.length ? <ul className="space-y-3 text-sm text-pretty">{desk.notes.map((n) => <li key={n}>{n}</li>)}</ul> : <Empty>None yet.</Empty>}
        </Panel>
        <Panel title="Coach's journal">
          {desk.journal.length ? (
            desk.journal.map((j) => (
              <details key={j.name} className="text-sm">
                <summary className="cursor-pointer py-1">{j.name}</summary>
                <div className="mt-1 whitespace-pre-line text-pretty">{j.text}</div>
              </details>
            ))
          ) : <Empty>The Coach writes here after paper trades have closed.</Empty>}
        </Panel>
      </div>
    </div>
  )
}
