'use client'

import { useEffect, useRef, useState } from 'react'
import { Pause, Play, SlidersHorizontal, Square, StepForward, Timer } from 'lucide-react'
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
          <Button variant="secondary" className={round} disabled={talking} onClick={() => send({ action: 'turn' })} aria-label="One turn" title="One person speaks, then they wait">
            <StepForward className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">One turn</span>
          </Button>
          <Button className={cn(round, 'min-w-[108px]')} disabled={talking} onClick={() => send({ action: 'start' })} title="They keep talking, even with this page closed">
            <Play className="mr-2 h-4 w-4" />{status === 'paused' ? 'Resume' : turns ? 'Go on' : 'Start'}
          </Button>
        </>
      )}
      {run && <Pace delay={run.delay} onChange={(delay) => send({ action: 'set', delay })} />}
      {!going && <button
        type="button" aria-label="How they run" aria-expanded={options} onClick={() => setOptions((o) => !o)}
        className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <SlidersHorizontal className="h-[18px] w-[18px]" />
      </button>}
      {options && run && !going && <Options arena={arena} onClose={() => setOptions(false)} />}
    </div>
  )
}

const PACES = [0, 2, 5, 10, 20, 30, 60, 120, 300]
const paceName = (s: number) => (s === 0 ? 'No wait' : s < 60 ? `${s}s` : `${Number((s / 60).toFixed(1))} min`)

// How long they wait between turns. Counts at once, also while they talk.
function Pace({ delay, onChange }: { delay: number; onChange: (seconds: number) => void }) {
  return (
    <label title="Wait between turns" className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-secondary pl-3 pr-2 text-sm font-medium focus-within:ring-2 focus-within:ring-ring">
      <Timer className="h-4 w-4 text-muted-foreground" aria-hidden />
      <select aria-label="Wait between turns" value={delay} onChange={(e) => onChange(Number(e.target.value))} className="cursor-pointer bg-secondary outline-none">
        {[...new Set([...PACES, delay])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>{paceName(s)}</option>)}
      </select>
    </label>
  )
}

// "2026-12-28T22:00" in local time, as datetime-local wants it
const localTime = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

function Options({ arena, onClose }: { arena: Arena; onClose: () => void }) {
  const { run, cast, going, send } = arena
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
      {!going && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            send({ action: 'start', turns: Number(turns) || null, startAt: at ? new Date(at).toISOString() : null, daily: daily && !!at })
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
