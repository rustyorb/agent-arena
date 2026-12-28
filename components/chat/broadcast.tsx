'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { Arena } from '@/lib/use-arena'

const link = 'underline-offset-2 hover:text-foreground hover:underline'

// One note for everybody's next turn. The standing direction below it is the
// one that stays.
export function BroadcastNote({ arena }: { arena: Arena }) {
  const { broadcast, tellEveryone, cast } = arena
  const [draft, setDraft] = useState<string | null>(null)
  const waiting = cast.filter((p) => broadcast?.waiting.includes(p.id))

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold">Tell everyone, once</h3>
        {draft === null && !waiting.length && (
          <button type="button" className={`text-xs text-muted-foreground ${link}`} onClick={() => setDraft('')} aria-label="Write a note to everyone">Write</button>
        )}
      </div>
      {draft !== null ? (
        <form
          className="mt-2 space-y-2"
          onSubmit={async (e) => { e.preventDefault(); if (await tellEveryone(draft.trim())) setDraft(null) }}
        >
          <Textarea autoFocus rows={3} value={draft} placeholder="Answer with a question this time" aria-label="Note to everyone" onChange={(e) => setDraft(e.target.value)} />
          <p className="text-xs text-muted-foreground">Each of them follows it on their next turn, and then it’s gone.</p>
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={!draft.trim()}>Tell them</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      ) : waiting.length ? (
        <div className="mt-2 rounded-xl border border-dashed border-input px-3 py-2">
          <p className="whitespace-pre-wrap">{broadcast!.note}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Still to hear it: {waiting.map((p) => p.name).join(', ')}.{' '}
            <button type="button" className="underline underline-offset-2" onClick={() => tellEveryone(null)}>Take it back</button>
          </p>
        </div>
      ) : (
        <p className="mt-1 text-muted-foreground">A note for each one’s next turn only.</p>
      )}
    </div>
  )
}
