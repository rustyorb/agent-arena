'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { Faces } from '@/components/chat/face'
import { Gone } from '@/components/chat/gone'
import { About, Details, Subject } from '@/components/dynamics/details'
import { Echoes } from '@/components/dynamics/echoes'
import { InShort } from '@/components/dynamics/in-short'
import { Setup } from '@/components/dynamics/setup'
import { Timeline } from '@/components/dynamics/timeline'
import type { Reading } from '@/lib/measure'
import { useArena } from '@/lib/use-arena'

const EVERY = 2000 // ms between two looks at the measurements

// How a chat develops, read along by a small model: who stands where, who gives
// way, and who repeats whom. Everything opens up into what it's based on.
export default function DynamicsPage() {
  const { id } = useParams<{ id: string }>()
  const arena = useArena(id)
  const { conversation, cast, measured, gone } = arena
  const [reading, setReading] = useState<Reading | null>(null)
  const [failed, setFailed] = useState(false)
  const [subject, setSubject] = useState<Subject | null>(null)

  // There's news with every label, and a long chat takes a while to work out.
  // So one look at a time, and what happens meanwhile waits for the next.
  const look = useRef(() => {})
  useEffect(() => {
    let current = true
    let resting = false
    let again = false
    look.current = async () => {
      if (resting) { again = true; return }
      resting = true
      again = false
      try {
        const res = await fetch(`/api/conversations/${id}/dynamics`)
        if (!res.ok) throw new Error()
        const read = await res.json()
        if (current) { setReading(read); setFailed(false) }
      } catch {
        if (current) setFailed(true)
      }
      setTimeout(() => {
        resting = false
        if (current && again) look.current()
      }, EVERY)
    }
    return () => { current = false }
  }, [id])
  useEffect(() => { look.current() }, [id, measured, conversation])

  if (gone) return <Gone />
  if (!conversation) return <div className="flex-1" />

  const show = (what: Subject) => setSubject(what)
  const about = (topic: About) => setSubject({ about: topic })
  const labelled = reading?.turns.some((t) => t.label) ?? false
  const compared = reading?.turns.some((t) => t.parts) ?? false

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b bg-[--rail] px-2 md:px-4">
        <Link href={`/chat/${id}`} aria-label="Back to the chat" className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground">
          <ChevronLeft className="h-5 w-5" />
        </Link>
        <Faces avatars={cast.map((p) => p.avatar)} ring="ring-[--rail]" />
        <div className="min-w-0">
          <h1 className="truncate font-semibold">{conversation.title}</h1>
          <p className="text-sm text-muted-foreground">Dynamics</p>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className={`min-w-0 flex-1 overflow-y-auto [scrollbar-width:thin] ${subject ? 'max-lg:pb-[55dvh]' : ''}`}>
          <div className="mx-auto max-w-5xl space-y-8 px-4 py-5 md:px-6">
            {failed && <p className="text-sm text-muted-foreground">The measurements could not be loaded. They’ll be back when the server is.</p>}
            {reading && <Setup key={`${reading.labelModel}${reading.embedModel}`} arena={arena} reading={reading} />}
            {reading && (labelled || compared) && (
              <>
                <InShort reading={reading} show={show} />
                <Timeline
                  reading={reading} cast={cast} labelled={labelled} compared={compared} about={about}
                  selected={subject && 'turn' in subject ? subject.turn : null} onSelect={(turn) => show({ turn })}
                />
                {compared && <Echoes reading={reading} cast={cast} show={show} />}
              </>
            )}
          </div>
        </div>
        {reading && subject && (
          <Details reading={reading} cast={cast} messages={arena.messages} subject={subject} show={show} onClose={() => setSubject(null)} />
        )}
      </div>
    </div>
  )
}
