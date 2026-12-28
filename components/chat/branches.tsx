'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { Marker } from '@/components/chat/thread'
import type { ArenaMessage } from '@/lib/use-arena'

export interface Relative {
  id: string
  title: string
  branchedAtId: string | null
}

export interface Relatives {
  isBranch: boolean
  from: Relative | null // null when it has been deleted
  branches: Relative[]
  family: Relative[] // every chat it shares messages with
}

export function useRelatives(id?: string) {
  const [relatives, setRelatives] = useState<Relatives | null>(null)
  useEffect(() => {
    if (!id) return
    let current = true
    fetch(`/api/conversations/${id}/branches`)
      .then((res) => (res.ok ? res.json() : null))
      .then((found) => { if (current) setRelatives(found) })
      .catch(() => {}) // the chat works without them
    return () => { current = false }
  }, [id])
  return relatives
}

const link = 'font-semibold text-foreground underline underline-offset-2 hover:no-underline'

// Where the ways parted, to go in the thread: by message id, and what's left
// when that message is no longer there.
export function branchNotes(id: string, relatives: Relatives | null, messages: ArenaMessage[]) {
  const notes: Record<string, ReactNode> = {}
  const loose: ReactNode[] = []
  if (!relatives) return { notes, loose }

  const { isBranch, from, branches } = relatives
  for (const b of branches) {
    const note = (
      <Marker key={b.id}>
        Branched into <Link href={`/chat/${b.id}`} className={link}>{b.title}</Link>, <Link href={`/chat/${id}/compare/${b.id}`} className={link}>compare</Link>
      </Marker>
    )
    if (b.branchedAtId && messages.some((m) => m.id === b.branchedAtId)) notes[b.branchedAtId] = <>{notes[b.branchedAtId]}{note}</>
    else loose.push(note)
  }

  if (isBranch) {
    const note = (
      <Marker key="from">
        {from ? (
          <>Branched from <Link href={`/chat/${from.id}`} className={link}>{from.title}</Link>, <Link href={`/chat/${id}/compare/${from.id}`} className={link}>compare</Link></>
        ) : 'Branched from a chat that has been deleted'}
      </Marker>
    )
    const last = messages.findLast((m) => m.originId)
    if (last) notes[last.id] = <>{note}{notes[last.id]}</>
    else loose.unshift(note)
  }
  return { notes, loose }
}
