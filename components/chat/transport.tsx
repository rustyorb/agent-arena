'use client'

import { useEffect, useRef, useState } from 'react'
import { Pause, Play, SlidersHorizontal, Square, StepForward } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import type { Arena } from '@/lib/use-arena'
import { cn } from '@/lib/utils'

const round = 'h-10 rounded-full'

// Start, pause, stop. They act on the server, so they mean the same in every
// open tab.
export function Transport({ arena }: { arena: Arena }) {
  const { status, talking, going, judging, run, send, turns } = arena
  const [options, setOptions] = useState(false)

  return (
    <div className="relative flex h-11 items-center gap-2">
      {going ? (
        <>
          <Button
            variant="secondary" className={cn(round, 'min-w-[108px]')} disabled={status === 'pausing'}
            onClick={() => send({ action: 'pause' })} title="Let the speaker finish, then hold"
          >
            <Pause className="mr-2 h-4 w-4" />{status === 'pausing' ? 'Finishing' : 'Pause'}
          </Button>
          <Button variant="secondary" className={round} onClick={() => send({ action: 'stop' })} title="Cut them off now. An unfinished turn isn’t kept">
            <Square className="mr-2 h-4 w-4" />Stop
          </Button>
        </>
      ) : status === 'scheduled' || status === 'waiting' ? (
        <>
          <Button className={round} onClick={() => send({ action: 'start' })}><Play className="mr-2 h-4 w-4" />Start now</Button>
          <Button variant="secondary" className={round} onClick={() => send({ action: 'stop' })}>Call it off</Button>
        </>
      ) : judging ? (
        <Button variant="secondary" className={round} onClick={() => send({ action: 'stop' })} title="Cut the judge off. There won’t be a verdict">
          <Square className="mr-2 h-4 w-4" />Stop
        </Button>
      ) : (
        <>
          <Button variant="secondary" className={round} disabled={talking} onClick={() => send({ action: 'turn' })} title="One person speaks, then they wait">
            <StepForward className="mr-2 h-4 w-4" />One turn
          </Button>
          <Button className={cn(round, 'min-w-[108px]')} disabled={talking} onClick={() => send({ action: 'start' })} title="They keep talking, even with this page closed">
            <Play className="mr-2 h-4 w-4" />{status === 'paused' ? 'Resume' : turns ? 'Go on' : 'Start'}
          </Button>
        </>
      )}
      <button
        type="button" aria-label="How they run" aria-expanded={options} onClick={() => setOptions((o) => !o)}
        className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <SlidersHorizontal className="h-[18px] w-[18px]" />
      </button>
      {options && run && <Options arena={arena} onClose={() => setOptions(false)} />}
    </div>
  )
}

// "2026-12-28T22:00" in local time, as datetime-local wants it
const localTime = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

function Options({ arena, onClose }: { arena: Arena; onClose: () => void }) {
  const { run, cast, going, send } = arena
  const [delay, setDelay] = useState(run!.delay)
  const [turns, setTurns] = useState('')
  const [at, setAt] = useState('')
  const [daily, setDaily] = useState(run!.daily)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!box.current?.parentElement?.contains(e.target as Node)) onClose() }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [onClose])

  const label = 'flex items-center justify-between gap-3 text-sm'
  return (
    <div ref={box} role="dialog" aria-label="How they run" className="absolute bottom-full right-0 z-30 mb-3 w-[300px] space-y-4 rounded-2xl border bg-popover p-4 shadow-xl">
      <label className={label}>
        <span>Pause between turns</span>
        <span className="flex items-center gap-2 tabular-nums text-muted-foreground">
          <input
            type="range" min={0} max={30} step={1} value={delay} className="w-24 accent-primary"
            onChange={(e) => setDelay(Number(e.target.value))}
            onPointerUp={() => send({ action: 'set', delay })} onKeyUp={() => send({ action: 'set', delay })}
          />
          {delay}s
        </span>
      </label>
      {!going && (
        <form
          className="space-y-4 border-t pt-4"
          onSubmit={(e) => {
            e.preventDefault()
            send({ action: 'start', delay, turns: Number(turns) || null, startAt: at ? new Date(at).toISOString() : null, daily: daily && !!at })
            onClose()
          }}
        >
          <label className={label}>
            <span>Stop after</span>
            <span className="flex items-center gap-2 text-muted-foreground">
              <Input type="number" min={1} value={turns} onChange={(e) => setTurns(e.target.value)} placeholder="no limit" className="h-8 w-24" /> turns
            </span>
          </label>
          <label className={label}>
            <span>Start at</span>
            <Input type="datetime-local" min={localTime(new Date())} value={at} onChange={(e) => setAt(e.target.value)} className="h-8 w-[185px] dark:[color-scheme:dark]" />
          </label>
          {at && (
            <label className={label}>
              <span>Every day at that time</span>
              <Switch checked={daily} onCheckedChange={setDaily} />
            </label>
          )}
          {at && cast.some((p) => p.provider === 'claude-code') && (
            <p className="text-xs text-muted-foreground">Claude Code is on your own plan. Check Anthropic’s terms before leaving it running unattended.</p>
          )}
          {at && <p className="text-xs text-muted-foreground">This computer has to be on and Agent Arena running.</p>}
          <Button type="submit" size="sm" className="w-full">{at ? 'Schedule it' : 'Start like this'}</Button>
        </form>
      )}
    </div>
  )
}
