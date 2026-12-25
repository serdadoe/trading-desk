import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { Empty } from '@/components/parts'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ago, Dark, link, useJson, useRoute, type Desk } from '@/lib/desk'
import { cn } from '@/lib/utils'
import { Agents } from '@/screens/agents'
import { ChartScreen } from '@/screens/chart'
import { Overview } from '@/screens/overview'
import { Research } from '@/screens/research'
import { Strategies } from '@/screens/strategies'

const PAGES = [
  { path: '', name: 'Overview', Screen: Overview },
  { path: 'chart', name: 'Chart', Screen: ChartScreen },
  { path: 'strategies', name: 'Strategies', Screen: Strategies },
  { path: 'research', name: 'Research', Screen: Research },
  { path: 'agents', name: 'Agents', Screen: Agents },
]

export default function App() {
  const { page } = useRoute()
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const { data: desk, error } = useJson<Desk>('data/desk.json', 5 * 60_000)
  const current = PAGES.find((p) => p.path === page) ?? PAGES[0]

  useEffect(() => {
    scrollTo(0, 0) // in braces: Chrome returns a promise here, which React would take for a clean-up
  }, [page])

  const flip = () => {
    document.documentElement.classList.toggle('dark', !dark)
    localStorage.setItem('theme', dark ? 'light' : 'dark')
    setDark(!dark)
  }

  return (
    <Dark value={dark}>
      <header className="sticky top-0 z-20 border-b bg-background">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 px-4">
          <h1 className="py-3 font-medium">Trading desk</h1>
          <nav aria-label="Main" className="order-last -mx-1 flex w-full justify-between overflow-x-auto [scrollbar-width:none] sm:order-none sm:mx-0 sm:w-auto">
            {PAGES.map((p) => (
              <a
                key={p.path} href={link(p.path)} aria-current={p === current ? 'page' : undefined}
                className={cn('border-b-2 border-transparent px-1 py-3 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground sm:px-3', p === current && 'border-foreground text-foreground')}
              >
                {p.name}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
            {desk && <span>Updated {ago(desk.exported)}</span>}
            <Button variant="ghost" size="icon" onClick={flip} aria-label={dark ? 'Use the light theme' : 'Use the dark theme'}>{dark ? <Sun /> : <Moon />}</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-4">
        {desk ? <current.Screen desk={desk} /> : error ? (
          <Empty>The desk's data could not be loaded: {error}. Reload the page to try again.</Empty>
        ) : (
          <div className="space-y-4" aria-label="Loading"><Skeleton className="h-20" /><Skeleton className="h-80" /><Skeleton className="h-40" /></div>
        )}
      </main>
      <footer className="mx-auto max-w-7xl px-4 pt-2 pb-8 text-xs text-pretty text-muted-foreground">
        Paper trading and backtests, not investment advice. Strategies are shown on 2020 to 2023 prices only, so the sealed test stays sealed.
      </footer>
    </Dark>
  )
}
