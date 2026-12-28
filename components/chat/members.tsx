'use client'

import { useState } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { BroadcastNote } from '@/components/chat/broadcast'
import { Face, seatClass } from '@/components/chat/face'
import { MemberForm } from '@/components/chat/member-form'
import { shortModel, ThoughtLanes } from '@/components/chat/thread'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { Arena } from '@/lib/use-arena'
import { dollars } from '@/lib/pricing'
import { isAgent } from '@/lib/providers/directory'
import { isOutsider } from '@/lib/outsiders'
import { ArenaMessage, paidHere, readable, spendOf } from '@/lib/use-arena'
import { leader, MARKS } from '@/lib/verdict'

const spent = (all: ArenaMessage[], provider: string) => {
  const messages = paidHere(all)
  if (isAgent(provider)) return messages.some((m) => m.outputTokens) ? 'on your plan' : ''
  const { total, unpriced } = spendOf(messages)
  return total ? dollars(total) : unpriced ? 'price unknown' : messages.some((m) => m.outputTokens) ? 'free' : ''
}

function Budget({ arena }: { arena: Arena }) {
  const { conversation, spend, change } = arena
  const messages = paidHere(arena.messages)
  const limit = conversation!.budgetUsd
  const [draft, setDraft] = useState<string | null>(null)
  const read = messages.reduce((n, m) => n + (m.inputTokens ?? 0), 0)
  const cached = messages.reduce((n, m) => n + (m.cachedTokens ?? 0), 0)
  const save = () => {
    // An emptied box means never mind. No limit takes a typed 0
    if (draft?.trim() && Number(draft) !== limit) change({ budgetUsd: Number(draft) })
    setDraft(null)
  }
  return (
    <section className="border-t pt-4 text-sm">
      <h3 className="font-semibold">Cost</h3>
      <div className="mt-2 flex items-center justify-between gap-3">
        <span>{dollars(spend.total)} spent</span>
        <label className="flex items-center gap-1.5 text-muted-foreground">
          stop at $
          <input
            type="number" min={0} step={0.5} value={draft ?? limit} onChange={(e) => setDraft(e.target.value)}
            onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="w-16 rounded-md border border-input bg-background px-2 py-1 tabular-nums text-foreground"
          />
        </label>
      </div>
      {limit > 0 && (
        <div className="mt-2 h-1 rounded-full bg-muted">
          <div className="h-1 rounded-full bg-foreground transition-[width]" style={{ width: `${Math.min(100, (spend.total / limit) * 100)}%` }} />
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {limit > 0 ? '' : 'No limit set. '}
        {conversation!.sideCostUsd >= 0.01 && `${dollars(conversation!.sideCostUsd)} of it went to reading along, or to verdicts that failed. `}
        {cached > 0 && `${Math.round((cached / read) * 100)}% of what they re-read came from cache. `}
        {spend.unpriced > 0 && `${spend.unpriced} turns ran on models with no known price and aren’t counted. `}
        {spend.speech.total > 0 && `${dollars(spend.speech.total)} of it went to voices. `}
        {spend.speech.unpriced > 0 && `${spend.speech.unpriced} lines were read by a service with no known price and aren’t counted.`}
      </p>
    </section>
  )
}

const MODES: Record<string, string> = {
  free: 'Free conversation', debate: 'Debate', interview: 'Interview', 'round-robin': 'Round robin',
}

export function Members({ arena, thoughts, onClose }: { arena: Arena; thoughts: ThoughtLanes; onClose: () => void }) {
  const { conversation, cast, judge, messages, scoreboard, whispers, whisper, live, run, send, change, people } = arena
  const [writingTo, setWritingTo] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [changing, setChanging] = useState<string | null>(null)
  if (!conversation) return null

  const words = (text: string) => text.split(/\s+/).filter(Boolean).length
  const spoken = messages.filter((m) => !m.isJudge && !isOutsider(m.personaId))
  const total = spoken.reduce((n, m) => n + words(m.content), 0)
  const ahead = scoreboard && leader(scoreboard)
  const kin = judge ? cast.filter((p) => p.provider === judge.provider && p.model === judge.model) : []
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
            const marks = scoreboard?.totals[p.id]
            const score = marks?.total ?? 0
            const armed = whispers[p.id]
            const bar = scoreboard?.rounds ? score / best : total ? said / total : 0
            return (
              <li key={p.id} className={seatClass(seat)}>
                <div className="flex items-center gap-3">
                  <Face avatar={p.avatar} seat={seat} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <Link href={`/personas/${p.id}`} title={`Edit ${p.name}`} className="who truncate font-semibold hover:underline">{p.name}</Link>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {live?.personaId === p.id ? 'typing' : run?.nextSpeakerId === p.id ? 'up next' : scoreboard?.rounds ? `${score.toFixed(1)} of 30` : total ? `${Math.round((said / total) * 100)}% of the talk` : ''}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate">{shortModel(p.model)}, {p.effort} effort</span>
                      <span className="shrink-0">{spent(messages.filter((m) => m.personaId === p.id), p.provider)}</span>
                    </div>
                  </div>
                </div>
                <div className="ml-12 mt-1.5">
                  <div className="h-1 rounded-full bg-muted"><div className="h-1 rounded-full bg-[--c] transition-[width] duration-500" style={{ width: `${bar * 100}%` }} /></div>
                  {marks && <p className="mt-1.5 text-xs text-muted-foreground">On average: {MARKS.map((m) => `${m} ${marks[m].toFixed(1)}`).join(', ')}</p>}
                  {armed ? (
                    <div className="mt-2 rounded-xl border border-dashed border-input px-3 py-2 text-sm">
                      <p>{armed}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Waiting for {p.name}’s next turn.{' '}
                        <button type="button" className="underline underline-offset-2" onClick={() => whisper(p.id, null)}>Take it back</button>
                      </p>
                    </div>
                  ) : writingTo === p.id ? (
                    <form
                      className="mt-2 space-y-2"
                      onSubmit={async (e) => {
                        e.preventDefault()
                        if (await whisper(p.id, note.trim())) setWritingTo((now) => (now === p.id ? null : now))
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
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <button type="button" className={link} onClick={() => { setWritingTo(p.id); setNote('') }} aria-label={`Whisper to ${p.name}`}>Whisper</button>
                      {run?.nextSpeakerId === p.id ? (
                        <button type="button" className={link} onClick={() => send({ action: 'set', nextSpeakerId: null })}>Not next after all</button>
                      ) : (
                        <button type="button" className={link} onClick={() => send({ action: 'set', nextSpeakerId: p.id })} aria-label={`Let ${p.name} speak next`}>Speak next</button>
                      )}
                      <button type="button" className={link} aria-expanded={changing === p.id} onClick={() => setChanging(changing === p.id ? null : p.id)} aria-label={`Change ${p.name}`}>Change</button>
                      {cast.length > 2 && (
                        <button type="button" className={link} onClick={() => change({ personas: cast.filter((x) => x.id !== p.id).map((x) => x.id) })} aria-label={`Remove ${p.name} from this chat`}>Remove</button>
                      )}
                      {messages.some((m) => m.personaId === p.id && m.thinking) && (
                        <button type="button" className={link} onClick={() => thoughts.toggle(p.id)}>
                          {thoughts.shown(p.id) ? 'Hide thoughts' : 'Show thoughts'}
                        </button>
                      )}
                    </div>
                  )}
                  {changing === p.id && <MemberForm arena={arena} persona={p} onDone={() => setChanging(null)} />}
                </div>
              </li>
            )
          })}
        </ul>

        {people.some((p) => !cast.includes(p) && p.id !== judge?.id) && (
          <label className="block">
            <span className="sr-only">Bring someone in</span>
            <select
              value="" className="h-9 w-full rounded-full border border-input bg-background px-3 text-sm"
              onChange={(e) => e.target.value && change({ personas: [...cast.map((p) => p.id), e.target.value] })}
            >
              <option value="">Bring someone in</option>
              {people.filter((p) => !cast.includes(p) && p.id !== judge?.id).map((p) => <option key={p.id} value={p.id}>{p.avatar} {p.name}</option>)}
            </select>
          </label>
        )}

        {judge && (
          <section className="border-t pt-4">
            <div className="flex items-center gap-3">
              <Face avatar={judge.avatar || '⚖️'} seat={-1} />
              <div className="min-w-0">
                <div className="truncate font-semibold">{judge.name}</div>
                <div className="text-xs text-muted-foreground">Judge, scores every round</div>
              </div>
            </div>
            {kin.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Runs on the same model as {kin.map((p) => p.name).join(' and ')}. Judges tend to favour their own.</p>}
            {scoreboard?.winner ? (
              <p className="mt-3 text-sm"><b className="font-semibold">{scoreboard.winner.name} won.</b> {scoreboard.winner.statement}{ahead && ahead.personaId !== scoreboard.winner.personaId && ` The best average was ${ahead.name}’s.`}</p>
            ) : (
              <Button
                size="sm" variant="outline" className="mt-3 w-full"
                disabled={arena.going || arena.judging || arena.turns === 0} onClick={() => arena.send({ action: 'verdict' })}
              >
                {arena.judging ? 'Judging' : 'Ask for the final verdict'}
              </Button>
            )}
          </section>
        )}

        <Budget arena={arena} />

        <section className="space-y-4 border-t pt-4 text-sm">
          <Changeable label="What they’re talking about" value={readable(conversation.topic)} onSave={(topic) => change({ topic })} required />
          <label className="block space-y-1.5">
            <span className="font-semibold">How they take turns</span>
            <select value={conversation.mode} onChange={(e) => change({ mode: e.target.value })} className="h-9 w-full rounded-md border border-input bg-background px-2">
              {Object.entries(MODES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <BroadcastNote arena={arena} />
          <Changeable
            label="Tell everyone, always" value={conversation.direction ?? ''} onSave={(direction) => change({ direction })}
            empty="None. Add one to steer all of them on every turn, until you clear it." placeholder="The power just went out and nobody mentions it"
          />
          <Changeable label="Name of this chat" value={conversation.title} onSave={(title) => change({ title })} required />
        </section>
      </div>
    </aside>
  )
}

const link = 'underline-offset-2 hover:text-foreground hover:underline'

// Text that turns into a field when you want to change it
function Changeable({ label, value, onSave, empty, placeholder, required }: {
  label: string; value: string; onSave: (value: string) => Promise<boolean>; empty?: string; placeholder?: string; required?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) {
    return (
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-semibold">{label}</h3>
          <button type="button" className={`text-xs text-muted-foreground ${link}`} onClick={() => setDraft(value)} aria-label={`Change: ${label}`}>
            {value ? 'Change' : 'Add'}
          </button>
        </div>
        <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{value || empty}</p>
      </div>
    )
  }
  return (
    <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await onSave(draft.trim())) setDraft(null) }}>
      <h3 className="font-semibold">{label}</h3>
      <Textarea autoFocus rows={3} value={draft} placeholder={placeholder} aria-label={label} onChange={(e) => setDraft(e.target.value)} />
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={required && !draft.trim()}>Save</Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
      </div>
    </form>
  )
}
