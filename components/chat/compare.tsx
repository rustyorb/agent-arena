'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { useRelatives } from '@/components/chat/branches'
import { Marker, Thread, ThoughtLanes } from '@/components/chat/thread'
import { pointsIn, sharedCount, tally, Tally } from '@/lib/compare'
import { dollars } from '@/lib/pricing'
import type { Arena } from '@/lib/use-arena'
import { cn } from '@/lib/utils'

const quiet = 'text-muted-foreground underline-offset-2 hover:text-foreground hover:underline'

// Two branches side by side, from where they part. One at a time where there's
// no room for both.
export function Compare({ a, b }: { a: Arena; b: Arena }) {
  const router = useRouter()
  const chat = a.conversation!, other = b.conversation!
  const relatives = useRelatives(chat.id)
  const [side, setSide] = useState<'a' | 'b'>('a')
  const [whole, setWhole] = useState(false)
  const [numbers, setNumbers] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  const [lanes, setLanes] = useState<string[]>([])
  const thoughts: ThoughtLanes = {
    shown: (p) => lanes.includes(p),
    toggle: (p) => setLanes((all) => (all.includes(p) ? all.filter((x) => x !== p) : [...all, p])),
  }

  const shared = sharedCount(a.messages, b.messages)
  const family = relatives?.family ?? []

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-2 border-b bg-[--rail] px-2 md:px-4">
        <Link href={`/chat/${chat.id}`} aria-label="Back to the chat" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground">
          <ChevronLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold">Compare branches</h1>
          <p className="truncate text-sm text-muted-foreground">{chat.title}</p>
        </div>
        {family.length > 1 && (
          <select
            aria-label="Compare with" value={other.id} onChange={(e) => router.replace(`/chat/${chat.id}/compare/${e.target.value}`)}
            className="h-9 min-w-0 max-w-[45%] rounded-full border border-input bg-background px-3 text-sm"
          >
            {!family.some((c) => c.id === other.id) && <option value={other.id}>{other.title}</option>}
            {family.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        )}
      </header>

      <section className="shrink-0 border-b bg-[--rail] px-4 py-2.5 text-sm md:px-6" aria-label="Differences">
        <div className="mx-auto flex max-w-5xl flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p>
            {shared ? `They share the first ${shared === 1 ? 'message' : `${shared} messages`}. ` : 'They have no messages in common any more.'}
            {shared > 0 && <button type="button" className={quiet} aria-expanded={whole} onClick={() => setWhole((w) => !w)}>{whole ? 'Fold them away' : 'Show them'}</button>}
          </p>
          <button type="button" className={quiet} aria-expanded={numbers} onClick={() => setNumbers((n) => !n)}>{numbers ? 'Hide the numbers' : 'Show the numbers'}</button>
        </div>
        {numbers && <Numbers a={a} b={b} shared={shared} />}
      </section>

      <div role="tablist" aria-label="Which branch" className="flex shrink-0 gap-1 border-b bg-[--rail] p-1.5 lg:hidden">
        {([['a', chat], ['b', other]] as const).map(([key, c]) => (
          <button
            key={key} type="button" role="tab" aria-selected={side === key} onClick={() => setSide(key)}
            className={cn('h-10 min-w-0 flex-1 truncate rounded-lg px-3 text-sm font-semibold', side === key ? 'bg-accent' : 'text-muted-foreground')}
          >
            {c.title}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 lg:divide-x">
        {([['a', a], ['b', b]] as const).map(([key, arena]) => (
          <Column key={key} arena={arena} from={whole ? 0 : shared} shared={shared} thoughts={thoughts} className={side === key ? 'flex' : 'hidden lg:flex'} />
        ))}
      </div>
    </div>
  )
}

function Column({ arena, from, shared, thoughts, className }: {
  arena: Arena; from: number; shared: number; thoughts: ThoughtLanes; className: string
}) {
  const { conversation, messages, cast, judge } = arena
  const items = messages.slice(from)
  const parting = from < shared ? messages[shared - 1] : undefined
  return (
    <section className={cn('min-w-0 flex-1 flex-col', className)} aria-label={conversation!.title}>
      <h2 className="hidden shrink-0 truncate border-b px-6 py-2.5 text-sm font-semibold lg:block">
        <Link href={`/chat/${conversation!.id}`} className="underline-offset-4 hover:underline">{conversation!.title}</Link>
      </h2>
      <Thread
        fromTop items={items} cast={cast} thoughts={thoughts}
        avatars={Object.fromEntries([...cast, ...(judge ? [judge] : [])].map((p) => [p.id, p.avatar]))}
        notes={parting && { [parting.id]: <Marker>They part here</Marker> }}
      >
        {messages.length === shared && <Marker>Nothing has been said since</Marker>}
      </Thread>
    </section>
  )
}

const share = (t: Tally, id: string) => {
  const all = [...t.speakers.values()].reduce((n, s) => n + s.words, 0)
  const s = t.speakers.get(id)
  if (!s) return 'nothing'
  return `${s.turns === 1 ? '1 message' : `${s.turns} messages`}, ${all ? Math.round((s.words / all) * 100) : 0}% of the words`
}

const points = (t?: { total: number }) => (t ? `${t.total.toFixed(1)} out of 30` : 'none')

const cost = (t: Tally) => `${dollars(t.cost)}${t.unpriced ? `, and ${t.unpriced} with no known price` : ''}`

// Counted from the messages after the split. Points are averages over all of a
// branch's rounds, because that's how a judge keeps score.
function Numbers({ a, b, shared }: { a: Arena; b: Arena; shared: number }) {
  const [x, y] = [a, b].map((arena) => tally(arena.messages.slice(shared)))
  const names = new Map([...x.speakers, ...y.speakers].map(([id, s]) => [id, s.name]))
  const [p, q] = [a, b].map((arena) => pointsIn(arena.conversation!))
  const scored = new Map(Object.entries({ ...p, ...q }).map(([id, t]) => [id, t.name]))
  const rows: Array<[string, string, string]> = [
    ['Turns since', String(x.turns), String(y.turns)],
    ['Cost since', cost(x), cost(y)],
    ...[...names].map(([id, name]): [string, string, string] => [name, share(x, id), share(y, id)]),
    ...[...scored].map(([id, name]): [string, string, string] => [`${name}’s points`, points(p?.[id]), points(q?.[id])]),
  ]
  return (
    <table className="mx-auto mt-2 w-full max-w-5xl table-fixed text-left">
      <thead>
        <tr className="text-muted-foreground">
          <th className="w-[28%] py-1 font-normal"><span className="sr-only">What</span></th>
          <th className="truncate py-1 pr-3 font-semibold text-foreground">{a.conversation!.title}</th>
          <th className="truncate py-1 font-semibold text-foreground">{b.conversation!.title}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, left, right]) => (
          <tr key={name} className="border-t align-top">
            <th className="py-1 pr-3 font-normal text-muted-foreground [overflow-wrap:anywhere]">{name}</th>
            <td className="py-1 pr-3">{left}</td>
            <td className="py-1">{right}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
