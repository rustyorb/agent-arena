'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft, Pause, Play, RotateCcw } from 'lucide-react'
import { Faces } from '@/components/chat/face'
import { Gone } from '@/components/chat/gone'
import { Marker, Thread, ThreadItem } from '@/components/chat/thread'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { useArena } from '@/lib/use-arena'

const TICK_MS = 30
const CHARS_PER_TICK = 4

// Re-watch a chat being typed out, at whatever speed
export default function ReplayPage() {
  const { id } = useParams<{ id: string }>()
  const { conversation, messages, cast, judge, gone } = useArena(id)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  // Which message is being typed, and how much of it is out
  const [head, setHead] = useState({ index: 0, chars: 0 })

  const [hidden, setHidden] = useState<string[]>([])

  const finished = messages.length > 0 && head.index >= messages.length
  const current = messages[head.index]

  useEffect(() => {
    if (!playing || !current) return
    const timer = setInterval(() => {
      setHead(({ index, chars }) => {
        const next = chars + Math.max(1, Math.round(CHARS_PER_TICK * speed))
        return next >= current.content.length ? { index: index + 1, chars: 0 } : { index, chars: next }
      })
    }, TICK_MS)
    return () => clearInterval(timer)
  }, [playing, current, speed])

  if (gone) return <Gone />
  if (!conversation) return <div className="flex-1" />

  const items: ThreadItem[] = messages.slice(0, head.index)
  if (current && (playing || head.chars > 0)) {
    items.push({ ...current, content: current.content.slice(0, head.chars), typing: true })
  }
  const restart = () => { setHead({ index: 0, chars: 0 }); setPlaying(true) }
  const active = playing && !finished

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b bg-[--rail] px-2 md:px-4">
        <Link href={`/chat/${id}`} aria-label="Back to the chat" className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground">
          <ChevronLeft className="h-5 w-5" />
        </Link>
        <Faces avatars={cast.map((p) => p.avatar)} ring="ring-[--rail]" />
        <div className="min-w-0">
          <h1 className="truncate font-semibold">{conversation.title}</h1>
          <p className="text-sm text-muted-foreground">Replay</p>
        </div>
      </header>

      <Thread
        items={items} cast={cast}
        thoughts={{
          shown: (p) => !hidden.includes(p),
          toggle: (p) => setHidden((h) => (h.includes(p) ? h.filter((x) => x !== p) : [...h, p])),
        }}
        avatars={Object.fromEntries([...cast, ...(judge ? [judge] : [])].map((p) => [p.id, p.avatar]))}
      >
        {items.length === 0 && (
          <p className="my-auto text-center text-muted-foreground">
            {messages.length ? 'Press play to watch it unfold.' : 'Nothing to replay yet. Nobody has said anything.'}
          </p>
        )}
        {finished && <Marker>That’s everything they said</Marker>}
      </Thread>

      <footer className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-t bg-[--rail] px-4 py-3 md:px-6">
        <div className="flex items-center gap-2">
          <Button
            className="h-10 min-w-[118px] rounded-full" disabled={messages.length === 0}
            onClick={() => (finished ? restart() : setPlaying((p) => !p))}
          >
            {finished ? <RotateCcw className="mr-2 h-4 w-4" /> : active ? <Pause className="mr-2 h-4 w-4" /> : <Play className="mr-2 h-4 w-4" />}
            {finished ? 'Play again' : active ? 'Pause' : 'Play'}
          </Button>
          {!finished && (
            <Button
              variant="secondary" className="h-10 w-10 rounded-full p-0" disabled={head.index === 0 && head.chars === 0}
              onClick={restart} aria-label="Start over" title="Start over"
            >
              <RotateCcw className="h-4 w-4" />
            </Button>
          )}
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted-foreground">Speed</span>
          <Slider aria-label="Speed" value={[speed]} onValueChange={([v]) => setSpeed(v)} min={0.5} max={4} step={0.5} className="w-28" />
          <span className="w-8 tabular-nums">{speed}×</span>
        </div>
        <span className="ml-auto text-sm tabular-nums text-muted-foreground">
          {Math.min(head.index + (finished ? 0 : 1), messages.length)} of {messages.length}
        </span>
      </footer>
    </div>
  )
}
