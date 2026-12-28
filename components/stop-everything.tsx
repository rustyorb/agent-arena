'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { usePathname } from 'next/navigation'
import { OctagonX } from 'lucide-react'
import { startTime } from '@/components/chat/thread'
import { useToast } from '@/hooks/use-toast'
import type { Going } from '@/lib/run-state'
import { CHANGED_EVENT } from '@/lib/use-arena'
import { SILENCE_EVENT } from '@/lib/speech/use-reader'

const doing = ({ what, startAt }: Going) => ({
  talking: 'Talking',
  retrying: 'Trying again',
  judging: 'Judging',
  waiting: 'Waiting for a key',
  recording: 'Making a podcast',
  measuring: 'Reading along',
  scheduled: startAt ? `Starts ${startTime(startAt, 'short')}` : 'Due to start',
})[what]

const was = ({ what, startAt }: Going) => ({
  talking: 'was talking',
  retrying: 'was trying again',
  judging: 'was being judged',
  waiting: 'was waiting for a key',
  recording: 'was being made into a podcast',
  measuring: 'was being read for its Dynamics page',
  scheduled: startAt ? `was to start ${startTime(startAt, 'long')}` : 'was due to start',
})[what]

const chats = (n: number) => (n === 1 ? '1 chat' : `${n} chats`)

function summary(going: Going[]) {
  if (going.length === 1) return `${doing(going[0])}: ${going[0].title}`
  const due = going.filter((c) => c.what === 'scheduled').length
  const on = going.length - due
  return [on && `${chats(on)} going`, due && `${chats(due)} due`].filter(Boolean).join(', ')
}

const list = (going: Going[]) =>
  going.slice(0, 5).map((c) => `${c.title} ${was(c)}.`).join(' ') + (going.length > 5 ? ` And ${going.length - 5} more.` : '')

// A strip across the top of every page, there only while something is going
// or due. One press stops all of it.
export function StopEverything() {
  const path = usePathname()
  const { toast } = useToast()
  const [going, setGoing] = useState<Going[]>([])
  const [armed, setArmed] = useState(false)
  const [stopping, setStopping] = useState(false)
  const shown = going.length > 0

  const refresh = useEffectEvent(async () => {
    const res = await fetch('/api/runs/stop').catch(() => null)
    if (res?.ok) setGoing(await res.json())
  })
  useEffect(() => {
    const look = () => { if (!document.hidden) refresh() }
    look()
    const timer = setInterval(look, 4000)
    window.addEventListener(CHANGED_EVENT, look)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(timer)
      window.removeEventListener(CHANGED_EVENT, look)
      document.removeEventListener('visibilitychange', look)
    }
  }, [path])

  // It pushes the page down when it appears, so it could land under a finger
  // that was on its way to something else
  useEffect(() => {
    if (!shown) return
    const timer = setTimeout(() => setArmed(true), 800)
    return () => { clearTimeout(timer); setArmed(false) }
  }, [shown])

  const stop = async () => {
    if (!armed || stopping) return
    setStopping(true)
    window.dispatchEvent(new Event(SILENCE_EVENT))
    try {
      const res = await fetch('/api/runs/stop', { method: 'POST' })
      if (!res.ok) throw new Error()
      const { stopped, failed }: { stopped: Going[]; failed: Going[] } = await res.json()
      setGoing(failed)
      if (failed.length) {
        toast({
          title: `${chats(failed.length)} did not stop`, variant: 'destructive',
          description: `${failed.map((c) => c.title).join(', ')}. Press it again. ${stopped.length ? `Stopped: ${stopped.map((c) => c.title).join(', ')}.` : ''}`,
        })
      } else {
        toast({ title: stopped.length ? `Stopped ${chats(stopped.length)}` : 'Nothing was going any more', description: list(stopped) })
      }
    } catch {
      toast({ title: 'The server did not answer', description: 'They may still be going. Press it again.', variant: 'destructive' })
    }
    setStopping(false)
    window.dispatchEvent(new Event(CHANGED_EVENT))
  }

  if (!shown) return null
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b bg-card pl-4 pr-2 text-sm">
      <span className="h-2 w-2 shrink-0 rounded-full bg-[#5fbf7f]" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-muted-foreground" role="status">{summary(going)}</span>
      <button
        type="button" onClick={stop} disabled={stopping}
        className="flex h-9 shrink-0 items-center gap-2 rounded-full border border-destructive px-4 font-semibold hover:bg-destructive hover:text-destructive-foreground disabled:opacity-60"
      >
        <OctagonX className="h-4 w-4" /> {stopping ? 'Stopping' : 'Stop everything'}
      </button>
    </div>
  )
}
