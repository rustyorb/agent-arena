'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import { Faces } from '@/components/chat/face'
import { Gone } from '@/components/chat/gone'
import { Marker, Thread, ThreadItem } from '@/components/chat/thread'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { SILENCE_EVENT } from '@/lib/speech/use-reader'
import { useArena } from '@/lib/use-arena'

const TICK_MS = 30
const CHARS_PER_TICK = 4

// Re-watch a chat being typed out, at whatever speed. With sound, each message
// is typed for as long as it takes to say.
export default function ReplayPage() {
  const { id } = useParams<{ id: string }>()
  const { conversation, messages, cast, judge, gone, voiceOn, toggleVoice, reader, reading } = useArena(id, { replay: true })
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  // Which message is being typed, and how much of it is out
  const [head, setHead] = useState({ index: 0, chars: 0 })

  // How the message at `index` is being read: still being fetched until it
  // starts, silent when there's nothing in it to say
  const [voice, setVoice] = useState<{ index: number; seconds: number | null; silent?: boolean } | null>(null)
  const [take, setTake] = useState(0) // starting over on the first message reads that again
  const [hidden, setHidden] = useState<string[]>([])

  const finished = messages.length > 0 && head.index >= messages.length
  const current = messages[head.index]
  const currentId = current?.id // stays the same when the chat is loaded again

  const heard = voice?.index === head.index ? voice : null
  const aloud = voiceOn && !heard?.silent

  useEffect(() => {
    if (!playing || !current || (aloud && !heard)) return
    const length = current.content.length
    // A browser voice doesn't say how long it will take
    const seconds = aloud ? (heard!.seconds ?? length / 15) : 0
    const step = seconds ? (length * TICK_MS) / (seconds * 1000) : CHARS_PER_TICK
    const timer = setInterval(() => {
      setHead((now) => {
        const { index, chars } = now
        const next = chars + step * speed
        if (next < length) return { index, chars: next }
        if (!aloud) return { index: index + 1, chars: 0 }
        return chars === length ? now : { index, chars: length } // until they've finished saying it
      })
    }, TICK_MS)
    return () => clearInterval(timer)
  }, [playing, current, speed, aloud, heard])

  const readCurrent = useEffectEvent(() => {
    const { index } = head
    reader.setRate(speed)
    reader.read(messages[index], (seconds) => setVoice({ index, seconds })).then((outcome) => {
      if (outcome === 'silent') setVoice({ index, seconds: null, silent: true })
      if (outcome === 'read') setHead((now) => (now.index === index ? { index: index + 1, chars: 0 } : now))
    })
    const next = messages[index + 1]
    if (next) reader.prepare(next).catch(() => {}) // it's tried again when its turn comes
  })
  useEffect(() => {
    if (!playing || !aloud || !currentId) return
    readCurrent()
    return () => reader.hold()
  }, [playing, aloud, currentId, take, reader])
  useEffect(() => { reader.setRate(speed) }, [reader, speed])
  // Stop everything cuts the line off, and it waits for that line to end
  useEffect(() => {
    if (!voiceOn) return
    const pause = () => setPlaying(false)
    window.addEventListener(SILENCE_EVENT, pause)
    return () => window.removeEventListener(SILENCE_EVENT, pause)
  }, [voiceOn])

  if (gone) return <Gone />
  if (!conversation) return <div className="flex-1" />

  const items: ThreadItem[] = messages.slice(0, head.index)
  if (current && (playing || head.chars > 0)) {
    items.push({ ...current, content: current.content.slice(0, Math.floor(head.chars)), typing: true })
  }
  const restart = () => { reader.stop(); setVoice(null); setTake((n) => n + 1); setHead({ index: 0, chars: 0 }); setPlaying(true) }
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
        items={items} cast={cast} reading={reading}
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
        <Button variant="secondary" className="h-10 rounded-full" aria-pressed={voiceOn} onClick={toggleVoice}>
          {voiceOn ? <Volume2 className="mr-2 h-4 w-4" /> : <VolumeX className="mr-2 h-4 w-4" />}{voiceOn ? 'Sound on' : 'Sound off'}
        </Button>
        <span className="ml-auto text-sm tabular-nums text-muted-foreground">
          {Math.min(head.index + (finished ? 0 : 1), messages.length)} of {messages.length}
        </span>
      </footer>
    </div>
  )
}
