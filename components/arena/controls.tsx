'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ChatStats } from '@/components/chat-stats'
import type { Arena } from '@/lib/use-arena'

// The same controls in every look; each look styles the .ar-* classes.
export function Controls({ arena }: { arena: Arena }) {
  const { running, judging, auto, setAuto, delay, setDelay, capReached, cap } = arena
  return (
    <div className="ar-controls">
      <button
        type="button"
        className="ar-go"
        disabled={judging}
        onClick={() => (running ? arena.pause() : arena.takeTurn())}
      >
        {judging ? 'Judging' : running ? 'Pause' : 'Next turn'}
      </button>

      <label className="ar-auto">
        <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
        Keep going
      </label>
      {auto && (
        <label className="ar-delay">
          <input
            type="range" min={0.5} max={10} step={0.5} value={delay}
            onChange={(e) => setDelay(Number(e.target.value))}
            aria-label="Seconds between turns"
          />
          {delay}s
        </label>
      )}
      {auto && capReached && <span className="ar-note">Stopped at the {cap}-turn cap. Raise it in Settings.</span>}

      <SayBox arena={arena} />
      <Whisper arena={arena} />
      <More arena={arena} />
    </div>
  )
}

function SayBox({ arena }: { arena: Arena }) {
  const [text, setText] = useState('')
  return (
    <form
      className="ar-say"
      onSubmit={async (e) => {
        e.preventDefault()
        if (await arena.say(text)) setText('')
      }}
    >
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Say something to them"
        aria-label="Say something to them"
        disabled={arena.running}
      />
      {text.trim() && <button type="submit" disabled={arena.running}>Say it</button>}
    </form>
  )
}

function Whisper({ arena }: { arena: Arena }) {
  const { whisper, setWhisper, cast } = arena
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState('')
  const [note, setNote] = useState('')
  const armedFor = cast.find((p) => p.id === whisper?.personaId)

  if (armedFor) {
    return (
      <button type="button" className="ar-armed" onClick={() => setWhisper(null)} title="Click to take it back">
        Whisper waiting for {armedFor.name}
      </button>
    )
  }
  const personaId = target || cast[0]?.id
  return (
    <>
      <button type="button" className="ar-quiet" onClick={() => setOpen(true)}>Whisper</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="ar-dialog">
          <DialogHeader>
            <DialogTitle>Whisper to one of them</DialogTitle>
            <DialogDescription>
              They follow your note on their next turn and never mention it. Nobody else sees it.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setWhisper({ personaId, note: note.trim() })
              setNote('')
              setOpen(false)
            }}
          >
            <div className="ar-targets" role="radiogroup" aria-label="Who hears it">
              {cast.map((p) => (
                <button
                  key={p.id} type="button" role="radio" aria-checked={p.id === personaId}
                  onClick={() => setTarget(p.id)}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <textarea
              value={note} onChange={(e) => setNote(e.target.value)} rows={3} autoFocus
              placeholder="Start doubting your own story" aria-label="Your note"
            />
            <button type="submit" className="ar-go" disabled={!note.trim()}>Whisper it</button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

function More({ arena }: { arena: Arena }) {
  const { conversation, messages, judge, scoreboard, voiceOn } = arena
  const [stats, setStats] = useState(false)
  if (!conversation) return null
  const exportUrl = (format: string) => `/api/conversations/${conversation.id}/export?format=${format}`
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="ar-quiet">More</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="ar-menu">
          {judge && !scoreboard?.winner && (
            <DropdownMenuItem disabled={arena.running || arena.judging || !arena.turns} onClick={arena.finalVerdict}>
              Ask {judge.name} for a final verdict
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={arena.toggleVoice}>
            {voiceOn ? 'Stop reading turns aloud' : 'Read turns aloud'}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setStats(true)}>Statistics</DropdownMenuItem>
          {messages.length > 0 && (
            <DropdownMenuItem asChild><Link href={`/chat/${conversation.id}/replay`}>Watch the replay</Link></DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild><a href={exportUrl('markdown')} download>Export as Markdown</a></DropdownMenuItem>
          <DropdownMenuItem asChild><a href={exportUrl('json')} download>Export as JSON</a></DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild><Link href="/chat">All conversations</Link></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={stats} onOpenChange={setStats}>
        <DialogContent className="ar-dialog max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Statistics</DialogTitle></DialogHeader>
          <ChatStats messages={messages} />
        </DialogContent>
      </Dialog>
    </>
  )
}
