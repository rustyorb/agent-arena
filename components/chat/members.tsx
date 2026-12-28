'use client'

import { useState } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { Face, seatClass } from '@/components/chat/face'
import { shortModel, ThoughtLanes } from '@/components/chat/thread'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { Arena } from '@/lib/use-arena'
import { HUMAN_ID } from '@/lib/use-arena'
import { cn } from '@/lib/utils'

const MODES: Record<string, string> = {
  free: 'Free conversation', debate: 'Debate', interview: 'Interview', 'round-robin': 'Round robin',
}

export function Members({ arena, thoughts, onClose }: { arena: Arena; thoughts: ThoughtLanes; onClose: () => void }) {
  const { conversation, cast, judge, messages, scoreboard, whisper, setWhisper, live } = arena
  const [writingTo, setWritingTo] = useState<string | null>(null)
  const [note, setNote] = useState('')
  if (!conversation) return null

  const words = (text: string) => text.split(/\s+/).filter(Boolean).length
  const spoken = messages.filter((m) => !m.isJudge && m.personaId !== HUMAN_ID)
  const total = spoken.reduce((n, m) => n + words(m.content), 0)
  const best = Math.max(1, ...cast.map((p) => scoreboard?.totals[p.id]?.total ?? 0))

  return (
    <aside className="absolute inset-0 z-20 flex flex-col border-l bg-[--rail] md:left-auto md:w-[300px] lg:static lg:shrink-0" aria-label="Members">
      <div className="flex h-16 shrink-0 items-center justify-between border-b px-4">
        <h2 className="font-semibold">{cast.length} members</h2>
        <button type="button" onClick={onClose} aria-label="Close members" className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto p-4 [scrollbar-width:thin]">
        <ul className="space-y-4">
          {cast.map((p, seat) => {
            const said = spoken.filter((m) => m.personaId === p.id).reduce((n, m) => n + words(m.content), 0)
            const score = scoreboard?.totals[p.id]?.total ?? 0
            const armed = whisper?.personaId === p.id
            const bar = scoreboard ? score / best : total ? said / total : 0
            return (
              <li key={p.id} className={seatClass(seat)}>
                <div className="flex items-center gap-3">
                  <Face avatar={p.avatar} seat={seat} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <Link href={`/personas/${p.id}`} title={`Edit ${p.name}`} className="who truncate font-semibold hover:underline">{p.name}</Link>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {live?.personaId === p.id ? 'typing' : scoreboard ? `${score} points` : total ? `${Math.round((said / total) * 100)}% of the talk` : ''}
                      </span>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{shortModel(p.model)}, {p.effort} effort</div>
                  </div>
                </div>
                <div className="ml-12 mt-1.5">
                  <div className="h-1 rounded-full bg-muted"><div className="h-1 rounded-full bg-[--c] transition-[width] duration-500" style={{ width: `${bar * 100}%` }} /></div>
                  {armed ? (
                    <div className="mt-2 rounded-xl border border-dashed border-input px-3 py-2 text-sm">
                      <p>{whisper.note}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Waiting for {p.name}’s next turn.{' '}
                        <button type="button" className="underline underline-offset-2" onClick={() => setWhisper(null)}>Take it back</button>
                      </p>
                    </div>
                  ) : writingTo === p.id ? (
                    <form
                      className="mt-2 space-y-2"
                      onSubmit={(e) => {
                        e.preventDefault()
                        setWhisper({ personaId: p.id, note: note.trim() })
                        setNote('')
                        setWritingTo(null)
                      }}
                    >
                      <Textarea
                        autoFocus rows={3} value={note} onChange={(e) => setNote(e.target.value)}
                        placeholder="Start doubting your own story" aria-label={`Whisper to ${p.name}`}
                      />
                      <p className="text-xs text-muted-foreground">Only {p.name} sees this. They act on it next turn and never mention it.</p>
                      <div className="flex gap-2">
                        <Button size="sm" type="submit" disabled={!note.trim()}>Whisper</Button>
                        <Button size="sm" type="button" variant="ghost" onClick={() => setWritingTo(null)}>Cancel</Button>
                      </div>
                    </form>
                  ) : (
                    <div className="mt-1.5 flex gap-4 text-xs text-muted-foreground">
                      <button type="button" className="underline-offset-2 hover:text-foreground hover:underline" onClick={() => { setWritingTo(p.id); setNote('') }}>
                        Whisper to {p.name}
                      </button>
                      {messages.some((m) => m.personaId === p.id && m.thinking) && (
                        <button type="button" className="underline-offset-2 hover:text-foreground hover:underline" onClick={() => thoughts.toggle(p.id)}>
                          {thoughts.shown(p.id) ? 'Hide thoughts' : 'Show thoughts'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>

        {judge && (
          <section className="border-t pt-4">
            <div className="flex items-center gap-3">
              <Face avatar={judge.avatar || '⚖️'} seat={-1} />
              <div className="min-w-0">
                <div className="truncate font-semibold">{judge.name}</div>
                <div className="text-xs text-muted-foreground">Judge, scores every round</div>
              </div>
            </div>
            {scoreboard?.winner ? (
              <p className="mt-3 text-sm"><b className="font-semibold">{scoreboard.winner.name} won.</b> {scoreboard.winner.statement}</p>
            ) : (
              <Button
                size="sm" variant="outline" className="mt-3 w-full"
                disabled={arena.running || arena.judging || arena.turns === 0} onClick={arena.finalVerdict}
              >
                {arena.judging ? 'Judging' : 'Ask for the final verdict'}
              </Button>
            )}
          </section>
        )}

        <section className={cn('border-t pt-4 text-sm')}>
          <h3 className="font-semibold">What they’re talking about</h3>
          <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{conversation.topic}</p>
          <p className="mt-3 text-muted-foreground">{MODES[conversation.mode] ?? conversation.mode}</p>
        </section>
      </div>
    </aside>
  )
}
