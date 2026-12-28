'use client'

import { useEffect } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useArena } from '@/lib/use-arena'
import { arenaFonts } from '@/components/arena/fonts'
import { Stage } from '@/components/arena/stage'
import { Tracks } from '@/components/arena/tracks'
import { Wall } from '@/components/arena/wall'
import './arena.css'

const LOOKS = { stage: Stage, tracks: Tracks, wall: Wall }
type Look = keyof typeof LOOKS

export default function ArenaPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const asked = useSearchParams().get('look') as Look
  const look: Look = asked in LOOKS ? asked : 'stage'
  const View = LOOKS[look]
  const arena = useArena(id)

  // Dialogs and menus render outside this page, so the look goes on <html>
  useEffect(() => {
    const root = document.documentElement
    root.dataset.look = look
    root.classList.add(...arenaFonts.split(' '))
    return () => {
      delete root.dataset.look
      root.classList.remove(...arenaFonts.split(' '))
    }
  }, [look])

  return (
    <div className="arena">
      {arena.conversation && <View arena={arena} />}
      <div className="look-switch" role="group" aria-label="Look">
        {(Object.keys(LOOKS) as Look[]).map((l) => (
          <button key={l} type="button" aria-pressed={l === look} onClick={() => router.replace(`?look=${l}`)}>
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}
