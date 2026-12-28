'use client'

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, MoreHorizontal, Volume2 } from 'lucide-react'
import { Face, seatClass } from '@/components/chat/face'
import { Lookups, SourceRow, withLinks } from '@/components/chat/sources'
import { VerdictCard } from '@/components/chat/verdict'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { looksLikeAsciiArt } from '@/lib/ascii-art'
import { dollars } from '@/lib/pricing'
import { HUMAN_ID, NARRATOR_ID } from '@/lib/outsiders'
import type { Lookup, Source } from '@/lib/providers/types'
import { readList } from '@/lib/sources'
import type { ArenaMessage, CastMember } from '@/lib/use-arena'
import { cn } from '@/lib/utils'
import type { Verdict } from '@/lib/verdict'

export interface ThreadItem extends Pick<ArenaMessage, 'id' | 'personaId' | 'personaName' | 'model' | 'content' | 'thinking' | 'isJudge' | 'createdAt'> {
  typing?: boolean // still being written
  verdict?: string | null // JSON Verdict, from a judge
  costUsd?: number | null
  inputTokens?: number | null
  cachedTokens?: number | null
  outputTokens?: number | null
  sources?: string | null
  lookups?: string | null
}

// "anthropic/claude-opus-5-5" and "org/some-model" both read as their last part
export const shortModel = (model: string) => model.split('/').pop() || model

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

const receipt = ({ inputTokens, cachedTokens, outputTokens }: ThreadItem) =>
  outputTokens
    ? `${inputTokens!.toLocaleString()} tokens read${cachedTokens ? ` (${cachedTokens.toLocaleString()} from cache)` : ''}, ${outputTokens.toLocaleString()} written`
    : undefined

const dayName = (iso: string) => {
  const day = new Date(iso).toDateString()
  if (day === new Date().toDateString()) return 'Today'
  if (day === new Date(Date.now() - 864e5).toDateString()) return 'Yesterday'
  return new Date(iso).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
}

// When a scheduled chat starts. Past this week a weekday alone would be misread
export const startTime = (iso: string, weekday: 'long' | 'short') => {
  const days = Math.round((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5)
  return new Date(iso).toLocaleString([], {
    weekday, ...(days > 6 && { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit',
  })
}

// Members calling each other by name is what makes this read as a group, so
// the first time a message names someone, the name takes their colour.
function withNames(text: string, cast: CastMember[], speakerId: string, seen = new Set<string>()): ReactNode {
  const others = cast.filter((p) => p.id !== speakerId && p.name.trim())
  if (others.length === 0) return text
  const escaped = others.map((p) => p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return text.split(new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join('|')})(?![\\p{L}\\p{N}])`, 'u')).map((part, i) => {
    const seat = i % 2 ? cast.findIndex((p) => p.name === part) : -1
    if (seat < 0 || seen.has(part)) return <Fragment key={i}>{part}</Fragment>
    seen.add(part)
    return <b key={i} className={cn(seatClass(seat), 'who font-semibold')}>{part}</b>
  })
}

const Drawing = ({ children }: { children: string }) => (
  <pre className="overflow-x-auto py-1 font-mono text-xs leading-tight">{children}</pre>
)

// `say` turns plain text into names, links and so on
function Body({ item, say }: { item: ThreadItem; say: (text: string) => ReactNode }) {
  if (item.typing && !item.content) {
    return (
      <span className="typing flex gap-1 py-1.5" aria-label={`${item.personaName} is typing`}>
        <i className="h-2 w-2 rounded-full bg-current" /><i className="h-2 w-2 rounded-full bg-current" /><i className="h-2 w-2 rounded-full bg-current" />
      </span>
    )
  }
  // Drawings and code between ``` lines keep their shape. The last one may
  // still be on its way.
  const parts = item.content.split(/^[ \t]*```[^\n`]*(?:\n|$)/m)
  if (parts.length > 1) {
    return (
      <div className="space-y-2">
        {parts.map((part, i) => {
          const text = i % 2 ? part.trimEnd() : part.trim()
          if (!text.trim()) return null
          return i % 2 ? <Drawing key={i}>{text}</Drawing> : <p key={i} className="whitespace-pre-wrap [overflow-wrap:anywhere]">{say(text)}</p>
        })}
      </div>
    )
  }
  if (looksLikeAsciiArt(item.content)) return <Drawing>{item.content}</Drawing>
  return <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{say(item.content)}</p>
}

// What they thought, beside what they said. Follows along while it's written.
function Thought({ item }: { item: ThreadItem }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (item.typing && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [item.typing, item.thinking?.length])
  return (
    <div ref={box} role="note" aria-label={`What ${item.personaName} was thinking`} className="thought max-h-72 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-dashed px-3.5 py-2 text-[13px] leading-relaxed text-muted-foreground [scrollbar-width:thin]">
      {item.thinking!.replaceAll('**', '').trim()}
    </div>
  )
}

const Marker = ({ children }: { children: ReactNode }) => (
  <p className="mx-auto my-3 w-fit rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">{children}</p>
)

// Whose thoughts are on show, and how to flip that
export interface ThoughtLanes {
  shown(personaId: string): boolean
  toggle(personaId: string): void
}

// What can be done to a message. A replay has none of it.
export interface MessageTools {
  edit(id: string, content: string): Promise<boolean>
  remove(id: string): void
  redo(id: string): void
  branch(id: string): void
}

function Menu({ item, tools, onEdit }: { item: ThreadItem; tools: MessageTools; onEdit?: () => void }) {
  // A verdict stays as it was given
  const change = !item.isJudge
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={change ? `Change what ${item.personaId === HUMAN_ID ? 'you' : item.personaName} said` : 'More about this verdict'}
        className="grid h-7 w-7 shrink-0 place-items-center self-center rounded-full text-muted-foreground opacity-0 hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/message:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-60"
      >
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {change && <DropdownMenuItem onClick={onEdit}>Edit</DropdownMenuItem>}
        {change && item.personaId !== HUMAN_ID && item.personaId !== NARRATOR_ID && (
          <DropdownMenuItem onClick={() => tools.redo(item.id)}>Take it back and say it again</DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => tools.branch(item.id)}>Branch off here</DropdownMenuItem>
        {change && <DropdownMenuItem onClick={() => tools.remove(item.id)}>Delete</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Editor({ item, tools, onDone }: { item: ThreadItem; tools: MessageTools; onDone: () => void }) {
  const [text, setText] = useState(item.content)
  const save = async () => {
    if (text.trim() === item.content || (await tools.edit(item.id, text))) onDone()
  }
  return (
    <form className="w-[min(60ch,100%)] space-y-2 py-1" onSubmit={(e) => { e.preventDefault(); save() }}>
      <textarea
        autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label="Edit the message"
        onKeyDown={(e) => { if (e.key === 'Escape') onDone(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save() } }}
        className="max-h-[50vh] min-h-24 w-full resize-y rounded-lg bg-black/20 p-2 outline-none [field-sizing:content]"
      />
      <div className="flex gap-2">
        <Button size="sm" type="submit" variant="secondary" disabled={!text.trim()}>Save</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}

export function Thread({ items, cast, avatars, thoughts, tools, notes, reading, fromTop, children }: {
  items: ThreadItem[]
  cast: CastMember[]
  avatars: Record<string, string | null>
  thoughts: ThoughtLanes
  tools?: MessageTools
  notes?: Record<string, ReactNode> // shown right after the message with that id
  fromTop?: boolean // start at the first message instead of the latest
  reading?: string | null // the message being read aloud
  children?: ReactNode // shown after the last message
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const thread = useRef<HTMLDivElement>(null)
  const atBottom = useRef(!fromTop)
  const lastTop = useRef(0)
  const [away, setAway] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)

  // Follow whatever is added, messages and notices alike, but only while the
  // reader is already at the bottom
  useEffect(() => {
    const el = scroller.current!
    const observer = new ResizeObserver(() => { if (atBottom.current) el.scrollTop = el.scrollHeight })
    observer.observe(thread.current!)
    return () => observer.disconnect()
  }, [])

  const onScroll = () => {
    const el = scroller.current!
    // Only moving up counts as leaving. Text that has just come in also puts
    // the end out of reach, until the observer catches up.
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) atBottom.current = true
    else if (el.scrollTop < lastTop.current) atBottom.current = false
    lastTop.current = el.scrollTop
    setAway(!atBottom.current)
  }
  const toBottom = () => {
    const el = scroller.current!
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto [scrollbar-width:thin]" role="log">
        <div ref={thread} className={cn('thread mx-auto flex min-h-full max-w-5xl flex-col px-3 py-4 md:px-6', !fromTop && 'justify-end')}>
          {items.map((item, i) => {
            const prev = items[i - 1]
            const next = items[i + 1]
            const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(item.createdAt).toDateString()
            const starts = newDay || prev.personaId !== item.personaId || prev.isJudge !== item.isJudge
            const ends = !next || next.personaId !== item.personaId || next.isJudge !== item.isJudge
            const heard = item.id === reading && 'heard'
            const day = <>{prev && notes?.[prev.id]}{newDay && <Marker>{dayName(item.createdAt)}</Marker>}</>

            if (item.isJudge) {
              const verdict: Verdict | null = item.verdict && !item.typing ? JSON.parse(item.verdict) : null
              return (
                <Fragment key={item.id}>
                  {day}
                  <section className={cn('group/message mx-auto my-4 w-full max-w-xl rounded-2xl border bg-card px-5 py-4 text-sm leading-relaxed', heard)}>
                    <h3 className="mb-1 flex items-center gap-2 font-semibold">
                      <span aria-hidden>{avatars[item.personaId] || '⚖️'}</span> {item.personaName}
                      {verdict && <span className="ml-auto font-normal text-muted-foreground">{verdict.final ? 'Final verdict' : `Round ${verdict.round}`}</span>}
                      {tools && <Menu item={item} tools={tools} />}
                    </h3>
                    {verdict
                      ? <VerdictCard verdict={verdict} cast={cast} />
                      : <p className="whitespace-pre-wrap text-muted-foreground">{item.content.replaceAll('**', '')}</p>}
                  </section>
                </Fragment>
              )
            }

            const editor = tools && editing === item.id && <Editor item={item} tools={tools} onDone={() => setEditing(null)} />
            const menu = tools && !item.typing && !editor && <Menu item={item} tools={tools} onEdit={() => setEditing(item.id)} />

            if (item.personaId === NARRATOR_ID) {
              return (
                <Fragment key={item.id}>
                  {day}
                  <div className="group/message mx-auto my-3 flex max-w-xl justify-center gap-1 text-center text-sm text-muted-foreground">
                    {editor || <p className={cn('whitespace-pre-wrap rounded-2xl px-3 py-1', heard)}>{withNames(item.content, cast, NARRATOR_ID)}</p>}
                    {menu}
                  </div>
                </Fragment>
              )
            }

            if (item.personaId === HUMAN_ID) {
              return (
                <Fragment key={item.id}>
                  {day}
                  <div className={cn('group/message flex justify-end gap-1', starts ? 'mt-3' : 'mt-1')}>
                    {menu}
                    <div className={cn('max-w-[82%] rounded-2xl bg-primary px-3.5 py-2 text-[15px] leading-relaxed text-primary-foreground md:max-w-[70%]', ends && 'rounded-br-md', heard)}>
                      {editor || <Body item={item} say={(text) => withNames(text, [], HUMAN_ID)} />}
                      <time className="mt-0.5 block text-right text-[11px] opacity-80">{time(item.createdAt)}</time>
                    </div>
                  </div>
                </Fragment>
              )
            }

            const seat = cast.findIndex((p) => p.id === item.personaId)
            const lane = Boolean(item.thinking) && thoughts.shown(item.personaId)
            const sources = readList<Source>(item.sources)
            const named = new Set<string>()
            return (
              <Fragment key={item.id}>
                {day}
                <div className={cn(seatClass(seat), 'group/message flex items-end gap-2', starts ? 'mt-3' : 'mt-1')}>
                  {ends ? <Face avatar={avatars[item.personaId]} seat={seat} /> : <span className="w-9 shrink-0" />}
                  <div className={cn('turn min-w-0 max-w-[82%] md:max-w-[74%]', lane && 'has-lane')}>
                  <div className={cn('bubble min-w-0 max-w-full rounded-2xl px-3.5 py-2 text-[15px] leading-relaxed', ends && 'rounded-bl-md', heard)}>
                    {starts && (
                      <div className="flex items-baseline gap-2">
                        <span className="who font-semibold">{item.personaName}</span>
                        <span className="truncate text-xs text-muted-foreground">{shortModel(item.model)}</span>
                      </div>
                    )}
                    {editor || (
                      <Body item={item} say={(text) => withLinks(text, sources, item.typing, (plain) => withNames(plain, cast, item.personaId, named))} />
                    )}
                    {!item.typing && <SourceRow sources={sources} />}
                    <Lookups lookups={readList<Lookup>(item.lookups)} typing={item.typing} />
                    {(!item.typing || item.thinking) && (
                      <div className="mt-0.5 flex items-baseline justify-between gap-4 text-[11px] text-muted-foreground">
                        {item.thinking ? (
                          <button type="button" aria-expanded={lane} onClick={() => thoughts.toggle(item.personaId)} className="underline-offset-2 hover:text-foreground hover:underline">
                            {lane ? 'Hide thoughts' : 'Show thoughts'}
                          </button>
                        ) : <span />}
                        {!item.typing && (
                          <time title={receipt(item)}>
                            {heard && <Volume2 role="img" aria-label="Being read aloud" className="mr-1.5 inline h-3 w-3" />}
                            {item.costUsd ? `${dollars(item.costUsd)}, ` : ''}{time(item.createdAt)}
                          </time>
                        )}
                      </div>
                    )}
                  </div>
                  {lane && <Thought item={item} />}
                  </div>
                  {menu}
                </div>
              </Fragment>
            )
          })}
          {items.length > 0 && notes?.[items[items.length - 1].id]}
          {children}
        </div>
      </div>
      {away && (
        <button
          type="button" onClick={toBottom} aria-label="Jump to the latest message"
          className="absolute bottom-4 right-5 grid h-10 w-10 place-items-center rounded-full border bg-popover shadow-lg hover:bg-accent"
        >
          <ArrowDown className="h-5 w-5" />
        </button>
      )}
    </div>
  )
}

export { Marker }
