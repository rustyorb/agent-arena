'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft, MoreVertical, SendHorizontal, Users, Volume2 } from 'lucide-react'
import { ChatStats } from '@/components/chat-stats'
import { branchNotes, useRelatives } from '@/components/chat/branches'
import { Face, Faces } from '@/components/chat/face'
import { Members } from '@/components/chat/members'
import { Podcast } from '@/components/chat/podcast'
import { Marker, MessageTools, startTime, ThoughtLanes, Thread, ThreadItem } from '@/components/chat/thread'
import { Transport } from '@/components/chat/transport'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { HUMAN_ID, NARRATOR_ID } from '@/lib/outsiders'
import { dollars } from '@/lib/pricing'
import { type Arena, readable } from '@/lib/use-arena'

const icon = 'grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground'

// Between two turns: how long until the next one
function Waiting({ until }: { until: string | null }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])
  const left = until ? Math.ceil((new Date(until).getTime() - now) / 1000) : 0
  if (left < 2) return 'Talking among themselves'
  return <span aria-hidden>Next one in {left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${left}s`}</span>
}

export function GroupChat({ arena }: { arena: Arena }) {
  const { conversation, messages, cast, judge, live, judging, turns, run } = arena
  // Open beside the chat where there's room, tucked away where it would cover it
  const [membersOpen, setMembersOpen] = useState(() => window.matchMedia('(min-width: 1200px)').matches)
  const [stats, setStats] = useState(false)
  const [podcast, setPodcast] = useState(false)
  // Lanes start open where there's room for them beside the bubbles
  const [lanes, setLanes] = useState<Record<string, boolean>>({})
  const [roomy] = useState(() => window.matchMedia('(min-width: 1000px)').matches)
  const thoughts: ThoughtLanes = {
    shown: (id) => lanes[id] ?? roomy,
    toggle: (id) => setLanes((prev) => ({ ...prev, [id]: !(prev[id] ?? roomy) })),
  }
  const router = useRouter()
  const relatives = useRelatives(conversation?.id)
  if (!conversation) return null

  const { notes, loose } = branchNotes(conversation.id, relatives, messages)
  const tools: MessageTools = {
    edit: arena.editMessage,
    remove: arena.removeMessage,
    redo: (messageId) => {
      const later = messages.length - 1 - messages.findIndex((m) => m.id === messageId)
      if (later && !confirm(`This also removes the ${later === 1 ? 'message' : `${later} messages`} after it. Go ahead?`)) return
      arena.send({ action: 'redo', messageId })
    },
    branch: async (messageId) => {
      const branch = await arena.branchOff(messageId)
      if (branch) router.push(`/chat/${branch}`)
    },
  }
  const avatars = Object.fromEntries([...cast, ...(judge ? [judge] : [])].map((p) => [p.id, p.avatar]))
  const speaker = cast.find((p) => p.id === live?.personaId)
  const heard = messages.find((m) => m.id === arena.reading)?.personaName
  const items: ThreadItem[] = speaker
    ? [...messages, {
        id: 'live', personaId: speaker.id, personaName: speaker.name, model: speaker.model,
        content: live!.content, thinking: live!.thinking, isJudge: false, createdAt: live!.startedAt, typing: true, lookups: JSON.stringify(live!.lookups),
      }]
    : messages
  const exportUrl = (format: string) => `/api/conversations/${conversation.id}/export?format=${format}`

  return (
    <div className="relative flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-2 border-b bg-[--rail] px-2 md:px-4">
          <Link href="/chat" aria-label="Back to chats" className={`${icon} md:hidden`}><ChevronLeft className="h-5 w-5" /></Link>
          <button type="button" onClick={() => setMembersOpen((o) => !o)} className="flex min-w-0 flex-1 items-center gap-3 text-left" title="Show the members">
            <Faces avatars={cast.map((p) => p.avatar)} ring="ring-[--rail]" />
            <span className="min-w-0">
              <span className="block truncate font-semibold">{conversation.title}</span>
              <span className="block truncate text-sm text-muted-foreground" role="status">
                {speaker ? `${speaker.name} is ${live!.lookups.at(-1)?.status === 'running' ? 'looking something up' : live!.thinking && !live!.content ? 'thinking' : 'typing'}…` : judging ? `${judge?.name} is judging the round…` : heard ? `Listening to ${heard}` : run?.status === 'running' ? <Waiting until={run.nextAt} /> : cast.map((p) => p.name).join(', ')}
              </span>
            </span>
          </button>
          <span className="hidden shrink-0 text-sm text-muted-foreground sm:block">
            {turns} turns{arena.spend.total ? `, ${dollars(arena.spend.total)}` : ''}
          </span>
          {arena.voiceOn && (
            <button type="button" onClick={arena.toggleVoice} aria-label="Stop reading turns aloud" title="Reading turns aloud" className={icon}><Volume2 className="h-5 w-5" /></button>
          )}
          <button type="button" onClick={() => setMembersOpen((o) => !o)} aria-label="Members" aria-expanded={membersOpen} className={icon}><Users className="h-5 w-5" /></button>
          <DropdownMenu>
            <DropdownMenuTrigger aria-label="More" className={icon}><MoreVertical className="h-5 w-5" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={arena.toggleVoice}>{arena.voiceOn ? 'Stop reading turns aloud' : 'Read turns aloud'}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setStats(true)}>Statistics</DropdownMenuItem>
              <DropdownMenuItem asChild><Link href={`/chat/${conversation.id}/dynamics`}>Dynamics</Link></DropdownMenuItem>
              {messages.length > 0 && <DropdownMenuItem asChild><Link href={`/chat/${conversation.id}/replay`}>Watch the replay</Link></DropdownMenuItem>}
              {relatives?.from && <DropdownMenuItem asChild><Link href={`/chat/${relatives.from.id}`}>Open the chat this branched from</Link></DropdownMenuItem>}
              {relatives?.family[0] && (
                <DropdownMenuItem asChild><Link href={`/chat/${conversation.id}/compare/${(relatives.from ?? relatives.family[0]).id}`}>Compare branches</Link></DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              {messages.length > 0 && <DropdownMenuItem onClick={() => setPodcast(true)}>Make a podcast of it</DropdownMenuItem>}
              <DropdownMenuItem asChild><a href={exportUrl('markdown')} download>Export as Markdown</a></DropdownMenuItem>
              <DropdownMenuItem asChild><a href={exportUrl('json')} download>Export as JSON</a></DropdownMenuItem>
              <DropdownMenuItem asChild><a href={exportUrl('jsonl')} download>Export as JSONL, one message a line</a></DropdownMenuItem>
              <DropdownMenuItem asChild><a href={exportUrl('csv')} download>Export as CSV, for spreadsheets</a></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <Thread items={items} cast={cast} avatars={avatars} thoughts={thoughts} tools={tools} notes={notes} reading={arena.reading}>
          {items.length === 0 && (
            <div className="my-auto text-center">
              <p className="text-lg font-semibold">{readable(conversation.topic)}</p>
              <p className="mt-1 text-muted-foreground">Nobody has said anything yet. Take the first turn, or open with a message of your own.</p>
            </div>
          )}
          {loose}
          {!arena.connected && <Marker>Lost the server. Trying to reconnect.</Marker>}
          {run?.note && <Marker>{run.note}</Marker>}
          {run?.status === 'scheduled' && run.startAt && <Marker>They start {startTime(run.startAt, 'long')}{run.daily ? ', and every day at that time' : ''}.</Marker>}
        </Thread>

        <Composer arena={arena} />
      </div>

      {membersOpen && <Members arena={arena} thoughts={thoughts} onClose={() => setMembersOpen(false)} />}

      <Podcast chatId={conversation.id} open={podcast} onOpenChange={setPodcast} />

      <Dialog open={stats} onOpenChange={setStats}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Statistics</DialogTitle></DialogHeader>
          <ChatStats messages={messages} cast={cast.map((p) => p.id)} />
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Composer({ arena }: { arena: Arena }) {
  const { live, cast } = arena
  const [text, setText] = useState('')
  const [as, setAs] = useState(HUMAN_ID)
  const seat = cast.findIndex((p) => p.id === as)
  const speaker = cast[seat]
  const canSend = !!text.trim()

  const send = async () => {
    if (!canSend) return
    const sent = text
    setText('')
    // Put it back if it didn't arrive, unless something new was typed meanwhile
    if (!(await arena.say(sent, as))) setText((now) => now || sent)
  }

  const hint =
    as === NARRATOR_ID ? 'Something happens' : speaker ? `Put words in ${speaker.name}’s mouth` : live ? 'Cut in' : 'Message the group'

  return (
    <footer className="shrink-0 border-t bg-[--rail] px-3 py-3 md:px-6">
      <div className="mx-auto flex max-w-5xl flex-wrap items-end justify-end gap-x-3 gap-y-2.5">
        <form
          className="flex min-w-0 flex-[1_1_300px] items-end rounded-3xl border border-input bg-background px-1 focus-within:border-ring"
          onSubmit={(e) => { e.preventDefault(); send() }}
        >
          <DropdownMenu>
            <DropdownMenuTrigger aria-label={`Speaking as ${speaker?.name ?? (as === NARRATOR_ID ? 'the narrator' : 'yourself')}. Change`} title="Who says it" className="my-1 rounded-full">
              <Face avatar={speaker?.avatar ?? (as === NARRATOR_ID ? '🎬' : '🙂')} seat={seat} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top">
              <DropdownMenuItem onClick={() => setAs(HUMAN_ID)}>As yourself</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setAs(NARRATOR_ID)}>As the narrator</DropdownMenuItem>
              <DropdownMenuSeparator />
              {cast.map((p) => <DropdownMenuItem key={p.id} onClick={() => setAs(p.id)}>As {p.name}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <textarea
            rows={1} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
            }}
            placeholder={hint} aria-label="Message the group"
            className="max-h-40 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2.5 text-[15px] leading-normal outline-none [field-sizing:content] placeholder:text-muted-foreground"
          />
          <button
            type="submit" disabled={!canSend} aria-label="Send"
            className="my-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-primary-foreground transition-colors enabled:bg-primary enabled:hover:brightness-110 disabled:text-muted-foreground/60"
          >
            <SendHorizontal className="h-[18px] w-[18px]" />
          </button>
        </form>
        <Transport arena={arena} />
      </div>
    </footer>
  )
}
