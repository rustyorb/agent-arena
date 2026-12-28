import { useEffect, useRef, useState } from 'react'
import { useToast } from '@/hooks/use-toast'
import { HUMAN_ID, NARRATOR_ID } from '@/lib/outsiders'
import { Reader } from './reader'

interface Around {
  chat: { personas: string; judgeId: string | null } | null
  people: Array<{ id: string; voice: string | null }>
  onTaken: () => void
}

export const SILENCE_EVENT = 'arena:silence' // stop everything means the voices too

// A Reader for as long as the screen is open, and the line it's reading
export function useReader(around: Around) {
  const { toast } = useToast()
  const [reading, setReading] = useState<string | null>(null)
  const latest = useRef(around)
  useEffect(() => { latest.current = around })
  const [reader] = useState(
    () =>
      new Reader({
        onLine: setReading,
        onNote: (title, description) => toast({ title, description }),
        onTaken: () => latest.current.onTaken(),
        seatOf: (id) => {
          const { chat } = latest.current
          return Math.max(0, [...JSON.parse(chat?.personas ?? '[]'), chat?.judgeId, NARRATOR_ID, HUMAN_ID].indexOf(id))
        },
        hasVoice: (id) => Boolean(latest.current.people.find((p) => p.id === id)?.voice),
      })
  )
  useEffect(() => {
    const hush = () => reader.stop()
    window.addEventListener(SILENCE_EVENT, hush)
    return () => {
      window.removeEventListener(SILENCE_EVENT, hush)
      reader.close()
    }
  }, [reader])
  return { reader, reading }
}
