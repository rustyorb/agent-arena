'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { dollars } from '@/lib/pricing'
import { postSpeech, speechChoice } from '@/lib/speech/browser'
import type { PodcastQuote, PodcastState } from '@/lib/speech/podcast-state'

const lineCount = (n: number) => (n === 1 ? '1 line' : `${n} lines`)
const length = (minutes: number) => (minutes < 1 ? 'under a minute' : minutes < 90 ? `about ${Math.round(minutes)} min` : `about ${(minutes / 60).toFixed(1)} hours`)

const price = ({ costUsd, unpriced, lines, ready }: PodcastQuote) => {
  if (ready === lines) return 'Nothing more, it has all been read before'
  if (unpriced === lines - ready) return 'Unknown, the service doesn’t publish its price'
  if (costUsd === 0 && !unpriced) return 'Free'
  return `Roughly ${dollars(costUsd)}${unpriced ? `, plus ${lineCount(unpriced)} at an unknown price` : ''}`
}

// The whole chat as one sound file. The server makes it, so this can be closed
// meanwhile.
export function Podcast({ chatId, open, onOpenChange }: { chatId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Make a podcast of it</DialogTitle>
          <DialogDescription>Everything said so far as one sound file, with a voice for each member. The voices are AI-generated, and the file says so.</DialogDescription>
        </DialogHeader>
        {open && <Studio chatId={chatId} />}
      </DialogContent>
    </Dialog>
  )
}

function Studio({ chatId }: { chatId: string }) {
  const url = `/api/conversations/${chatId}/podcast`
  const [quote, setQuote] = useState<PodcastQuote | null>(null)
  const [state, setState] = useState<PodcastState | null>(null)
  const [error, setError] = useState<string | null>(null)

  const ask = useCallback(async () => {
    setError(null)
    setQuote(null)
    try {
      const going: PodcastState | null = await (await fetch(url)).json()
      if (going?.status === 'making') return setState(going)
      const now: PodcastQuote = await (await postSpeech(url, { speech: speechChoice(), quote: true })).json()
      // One made earlier will do, unless something has been said since
      setState(going?.status === 'ready' && now.ready === now.lines && going.total === now.lines ? going : null)
      setQuote(now)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [url])
  useEffect(() => { ask() }, [ask])

  const making = state?.status === 'making'
  useEffect(() => {
    if (!making) return
    const timer = setInterval(async () => {
      try {
        const now: PodcastState | null = await (await fetch(url)).json()
        if (now) return setState(now)
        setState(null)
        setError('It was interrupted. What was already read is kept, so starting again picks up from there.')
      } catch {} // the server is away for a moment
    }, 1000)
    return () => clearInterval(timer)
  }, [making, url])

  const start = async () => {
    setError(null)
    try {
      setState(await (await postSpeech(url, { speech: speechChoice() })).json())
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const cancel = async () => {
    await fetch(url, { method: 'DELETE' }).catch(() => {})
    ask()
  }

  if (making) {
    return (
      <div className="space-y-4">
        <div>
          <p className="mb-2 flex justify-between text-sm"><span>Reading it aloud</span><span className="tabular-nums text-muted-foreground">{state.done} of {state.total}</span></p>
          <div role="progressbar" aria-label="Lines read" aria-valuenow={state.done} aria-valuemin={0} aria-valuemax={state.total} className="h-1.5 rounded-full bg-muted">
            <div className="h-1.5 rounded-full bg-primary transition-[width]" style={{ width: `${(state.done / state.total) * 100}%` }} />
          </div>
        </div>
        <p className="text-sm text-muted-foreground">You can close this. It goes on, and shows up here when you come back.</p>
        <Button variant="secondary" onClick={cancel}>Cancel</Button>
      </div>
    )
  }

  if (state?.status === 'ready') {
    return (
      <div className="space-y-4">
        <p className="text-sm">It’s ready.</p>
        <Button asChild><a href={`${url}/file`} download><Download className="mr-2 h-4 w-4" />Download</a></Button>
      </div>
    )
  }

  const problem = state?.error ?? error ?? quote?.refusal
  return (
    <div className="space-y-4">
      {!quote && !error && <p className="text-sm text-muted-foreground">Working out how long it will be</p>}
      {quote && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Length</dt><dd>{lineCount(quote.lines)}, {length(quote.minutes)}</dd>
          <dt className="text-muted-foreground">Cost</dt><dd>{price(quote)}</dd>
        </dl>
      )}
      {problem && (
        <p role="alert" className="text-sm">
          {problem}{state?.error && ' What was already read is kept.'}
          {/Settings/.test(problem) && <> <Link href="/settings#voices" className="underline underline-offset-2">Open Settings</Link></>}
        </p>
      )}
      {quote && !quote.refusal && <Button onClick={start}>{state?.error ? 'Try again' : 'Make it'}</Button>}
      {!quote && error && <Button variant="secondary" onClick={ask}>Try again</Button>}
    </div>
  )
}
