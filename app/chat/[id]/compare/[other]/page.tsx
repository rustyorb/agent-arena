'use client'

import { useParams } from 'next/navigation'
import { Compare } from '@/components/chat/compare'
import { Gone } from '@/components/chat/gone'
import { useArena } from '@/lib/use-arena'

export default function ComparePage() {
  const { id, other } = useParams<{ id: string; other: string }>()
  return <Both key={`${id} ${other}`} id={id} other={other} />
}

function Both({ id, other }: { id: string; other: string }) {
  const a = useArena(id, { quiet: true })
  const b = useArena(other, { quiet: true })
  if (a.gone || b.gone) return <Gone />
  if (!a.conversation || !b.conversation) return <div className="flex-1" />
  return <Compare a={a} b={b} />
}
