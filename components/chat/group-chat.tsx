'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, MoreVertical, Pause, Play, SendHorizontal, Users, Volume2 } from 'lucide-react'
import { ChatStats } from '@/components/chat-stats'
import { Faces } from '@/components/chat/face'
import { Members } from '@/components/chat/members'
import { Marker, ThoughtLanes, Thread, ThreadItem } from '@/components/chat/thread'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import { dollars } from '@/lib/pricing'
import type { Arena } from '@/lib/use-arena'

const icon = 'grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground'

export function GroupChat({ arena }: { arena: Arena }) {
  const { conversation, messages, cast, judge, live, judging, turns, cap, capReached } = arena
  // Open beside the chat where there's room, tucked away where it would cover it
  const [membersOpen, setMembersOpen] = useState(() => window.matchMedia('(min-width: 1200px)').matches)
  const [stats, setStats] = useState(false)
  // Lanes start open where there's room for them beside the bubbles
  const [lanes, setLanes] = useState<Record<string, boolean>>({})
  const [roomy] = useState(() => window.matchMedia('(min-width: 1000px)').matches)
  const thoughts: ThoughtLanes = {
    shown: (id) => lanes[id] ?? roomy,
    toggle: (id) => setLanes((prev) => ({ ...prev, [id]: !(prev[id] ?? roomy) })),
  }
  if (!conversation) return null

  const avatars = Object.fromEntries([...cast, ...(judge ? [judge] : [])].map((p) => [p.id, p.avatar]))
  const speaker = cast.find((p) => p.id === live?.personaId)
  const items: ThreadItem[] = speaker
    ? [...messages, {
        id: 'live', personaId: speaker.id, personaName: speaker.name, model: speaker.model,
        content: live!.content, thinking: live!.thinking, isJudge: false, createdAt: live!.startedAt, typing: true,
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
                {speaker ? `${speaker.name} is ${live!.thinking && !live!.content ? 'thinking' : 'typing'}…` : judging ? `${judge?.name} is judging the round…` : cast.map((p) => p.name).join(', ')}
              </span>
            </span>
          </button>
          <span className="hidden shrink-0 text-sm text-muted-foreground sm:block">
            {turns}{cap ? ` of ${cap}` : ''} turns{arena.spend.total ? `, ${dollars(arena.spend.total)}` : ''}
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
              {messages.length > 0 && <DropdownMenuItem asChild><Link href={`/chat/${conversation.id}/replay`}>Watch the replay</Link></DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild><a href={exportUrl('markdown')} download>Export as Markdown</a></DropdownMenuItem>
              <DropdownMenuItem asChild><a href={exportUrl('json')} download>Export as JSON</a></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <Thread items={items} cast={cast} avatars={avatars} thoughts={thoughts}>
          {items.length === 0 && (
            <div className="my-auto text-center">
              <p className="text-lg font-semibold">{conversation.topic}</p>
              <p className="mt-1 text-muted-foreground">Nobody has said anything yet. Take the first turn, or open with a message of your own.</p>
            </div>
          )}
          {capReached && !live && <Marker>That’s the {cap}-turn cap, so they won’t keep going on their own. Raise it in Settings.</Marker>}
        </Thread>

        <Composer arena={arena} />
      </div>

      {membersOpen && <Members arena={arena} thoughts={thoughts} onClose={() => setMembersOpen(false)} />}

      <Dialog open={stats} onOpenChange={setStats}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Statistics</DialogTitle></DialogHeader>
          <ChatStats messages={messages} />
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Composer({ arena }: { arena: Arena }) {
  const { running, judging, auto, setAuto, delay, setDelay } = arena
  const [text, setText] = useState('')
  const canSend = !!text.trim() && !running

  const send = async () => {
    if (canSend && (await arena.say(text))) setText('')
  }

  return (
    <footer className="shrink-0 border-t bg-[--rail] px-3 py-3 md:px-6">
      <div className="mx-auto flex max-w-5xl flex-wrap items-end justify-end gap-x-3 gap-y-2.5">
        <form
          className="flex min-w-0 flex-[1_1_300px] items-end rounded-3xl border border-input bg-background pl-4 pr-1 focus-within:border-ring"
          onSubmit={(e) => { e.preventDefault(); send() }}
        >
          <textarea
            rows={1} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
            }}
            placeholder="Message the group" aria-label="Message the group"
            className="max-h-40 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-[15px] leading-normal outline-none [field-sizing:content] placeholder:text-muted-foreground"
          />
          <button
            type="submit" disabled={!canSend} aria-label="Send"
            title={running && text.trim() ? 'You can send once they finish typing' : 'Send'}
            className="my-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-primary-foreground transition-colors enabled:bg-primary enabled:hover:brightness-110 disabled:text-muted-foreground/60"
          >
            <SendHorizontal className="h-[18px] w-[18px]" />
          </button>
        </form>

        <div className="flex h-11 items-center gap-3">
          {auto && (
            <label className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
              <input
                type="range" min={0.5} max={10} step={0.5} value={delay} onChange={(e) => setDelay(Number(e.target.value))}
                aria-label="Seconds between turns" className="w-20 accent-primary"
              />
              every {delay}s
            </label>
          )}
          <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap text-sm">
            <Switch checked={auto} onCheckedChange={setAuto} /> Keep going
          </label>
          <Button
            variant={running ? 'secondary' : 'default'} className="h-10 min-w-[118px] rounded-full" disabled={judging}
            onClick={() => (running ? arena.pause() : arena.takeTurn())}
          >
            {running ? <Pause className="mr-2 h-4 w-4" /> : <Play className="mr-2 h-4 w-4" />}
            {judging ? 'Judging' : running ? 'Pause' : 'Next turn'}
          </Button>
        </div>
      </div>
    </footer>
  )
}
