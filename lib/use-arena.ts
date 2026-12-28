'use client'

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useToast } from '@/hooks/use-toast'
import { resolveConductor, ConductorSettings } from '@/lib/conductor'
import { initVoices, speak, stopSpeaking } from '@/lib/voice'

export interface ScoreboardData {
  rounds: number
  lastJudgedCount: number
  totals: Record<string, { name: string; logic: number; persuasion: number; style: number; total: number }>
  winner?: { personaId: string; name: string; statement: string }
}

export interface ArenaMessage {
  id: string
  personaId: string
  personaName: string
  model: string
  content: string
  thinking: string | null
  isJudge: boolean
  createdAt: string
  inputTokens: number | null
  cachedTokens: number | null
  outputTokens: number | null
  costUsd: number | null
}

export interface CastMember {
  id: string
  name: string
  avatar: string | null
  provider: string
  model: string
  effort: string
}

export interface Conversation {
  id: string
  title: string
  topic: string
  mode: string
  personas: string // JSON array of persona ids
  judgeId: string | null
  scores: string | null
  budgetUsd: number
  messages: ArenaMessage[]
}

export interface LiveTurn {
  personaId: string
  content: string
  thinking: string
  startedAt: string
}

export const HUMAN_ID = 'human'

// Fired whenever a conversation changes, so the sidebar can catch up
export const CHANGED_EVENT = 'arena:changed'

const readStored = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback
  } catch {
    return fallback
  }
}

// Request credentials and Prompt Lab settings live in this browser and travel
// with every turn.
const requestSettings = () => ({
  apiKeys: readStored<Record<string, string>>('agent-arena-keys', {}),
  apiUrls: readStored<Record<string, string>>('agent-arena-urls', {}),
})
const getConductor = (): ConductorSettings =>
  resolveConductor(readStored<Partial<ConductorSettings>>('agent-arena-conductor', {}))

const spokenTurns = (messages: ArenaMessage[]) =>
  messages.filter((m) => !m.isJudge && m.personaId !== HUMAN_ID).length

// Turns on models we have no price for are counted, not guessed at
export const spendOf = (messages: ArenaMessage[]) => ({
  total: messages.reduce((n, m) => n + (m.costUsd ?? 0), 0),
  unpriced: messages.filter((m) => m.outputTokens && m.costUsd === null).length,
})

const parseScores = (c: Conversation): ScoreboardData =>
  c.scores ? JSON.parse(c.scores) : { rounds: 0, lastJudgedCount: 0, totals: {} }

const postJson = (url: string, body: unknown, signal?: AbortSignal) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })

// Everything a conversation screen can do, with no opinion on how it looks.
export function useArena(id: string) {
  const { toast } = useToast()
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [people, setPeople] = useState<CastMember[]>([])
  const [live, setLive] = useState<LiveTurn | null>(null)
  const [running, setRunning] = useState(false)
  const [judging, setJudging] = useState(false)
  const [auto, setAuto] = useState(false)
  const [delay, setDelay] = useState(2)
  const [cap, setCap] = useState(resolveConductor().messageCap)
  const [whisper, setWhisper] = useState<{ personaId: string; note: string } | null>(null)
  const [voiceOn, setVoiceOn] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const fail = useCallback(
    (title: string, error: unknown) =>
      toast({ title, description: (error as Error).message || String(error), variant: 'destructive' }),
    [toast]
  )

  const load = useCallback(async (): Promise<Conversation> => {
    const res = await fetch(`/api/conversations/${id}`)
    if (!res.ok) throw new Error('This conversation could not be loaded.')
    const data: Conversation = await res.json()
    setConversation(data)
    window.dispatchEvent(new Event(CHANGED_EVENT))
    return data
  }, [id])

  const onMount = useEffectEvent(async () => {
    initVoices()
    setVoiceOn(localStorage.getItem('agent-arena-voice') === 'on')
    setCap(getConductor().messageCap)
    try {
      const [, res] = await Promise.all([load(), fetch('/api/personas')])
      setPeople(await res.json())
    } catch (error) {
      fail('Could not open the conversation', error)
    }
  })
  useEffect(() => {
    onMount()
    return () => {
      abortRef.current?.abort()
      stopSpeaking()
    }
  }, [id])

  const castIds = useMemo<string[]>(
    () => (conversation ? JSON.parse(conversation.personas) : []),
    [conversation]
  )
  const cast = useMemo(
    () => castIds.map((pid) => people.find((p) => p.id === pid)).filter((p): p is CastMember => !!p),
    [castIds, people]
  )
  const judge = people.find((p) => p.id === conversation?.judgeId) ?? null
  const messages = useMemo(() => conversation?.messages ?? [], [conversation])
  const turns = spokenTurns(messages)

  const runJudge = async (final: boolean, current = conversation) => {
    if (!current?.judgeId || judging) return
    setJudging(true)
    try {
      const res = await postJson('/api/chat/judge', {
        conversationId: current.id,
        ...requestSettings(),
        final,
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The judge gave no verdict.')
      await load()
    } catch (error) {
      setAuto(false)
      fail('Judging failed', error)
    } finally {
      setJudging(false)
    }
  }

  const takeTurn = async () => {
    if (!conversation || running || judging) return
    const controller = new AbortController()
    abortRef.current = controller
    setRunning(true)

    try {
      const res = await postJson(
        '/api/chat',
        {
          conversationId: conversation.id,
          ...requestSettings(),
          conductor: getConductor(),
          ...(whisper && { whisper }),
        },
        controller.signal
      )
      if (!res.ok || !res.body) throw new Error((await res.text()) || 'The turn did not start.')

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let finished: { personaId: string; content: string } | null = null

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const { type, data } = JSON.parse(line.slice(6))
          if (type === 'persona') {
            setLive({ personaId: data.id, content: '', thinking: '', startedAt: new Date().toISOString() })
            if (data.whispered) setWhisper(null)
          } else if (type === 'thinking') {
            setLive((prev) => prev && { ...prev, thinking: prev.thinking + data })
          } else if (type === 'content') {
            setLive((prev) => prev && { ...prev, content: prev.content + data })
          } else if (type === 'done') {
            finished = data
          } else if (type === 'error') {
            throw new Error(data)
          }
        }
      }

      if (finished) {
        if (voiceOn) speak(finished.personaId, finished.content)
        const updated = await load()
        setLive(null)
        // One judging round each time everybody has had another turn
        const unjudged = spokenTurns(updated.messages) - parseScores(updated).lastJudgedCount
        if (updated.judgeId && unjudged >= castIds.length) await runJudge(false, updated)
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        setAuto(false) // don't hammer a provider that just refused
        fail('That turn failed', error)
      }
    } finally {
      abortRef.current = null
      setLive(null)
      setRunning(false)
    }
  }

  // Cuts the current turn short. The server doesn't save an unfinished one.
  const pause = () => {
    setAuto(false)
    stopSpeaking()
    abortRef.current?.abort()
  }

  const capReached = cap > 0 && turns >= cap
  const autoTurn = useEffectEvent(takeTurn)
  useEffect(() => {
    if (!auto || running || judging || capReached || !conversation) return
    const timer = setTimeout(() => autoTurn(), delay * 1000)
    return () => clearTimeout(timer)
  }, [auto, running, judging, capReached, delay, conversation])

  const say = async (text: string) => {
    if (!text.trim() || !conversation) return false
    try {
      const res = await postJson(`/api/conversations/${conversation.id}/messages`, {
        content: text.trim(),
        personaId: HUMAN_ID,
        personaName: 'Human',
        model: 'human',
      })
      if (!res.ok) throw new Error('The server did not accept it.')
      await load()
      return true
    } catch (error) {
      fail('Your message was not sent', error)
      return false
    }
  }

  const setBudget = async (budgetUsd: number) => {
    try {
      const res = await fetch(`/api/conversations/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ budgetUsd }),
      })
      if (!res.ok) throw new Error('The server did not accept it.')
      await load()
    } catch (error) {
      fail('The budget was not changed', error)
    }
  }

  const toggleVoice = () => {
    const next = !voiceOn
    setVoiceOn(next)
    localStorage.setItem('agent-arena-voice', next ? 'on' : 'off')
    if (!next) stopSpeaking()
  }

  return {
    conversation,
    messages,
    cast,
    judge,
    live,
    running,
    judging,
    turns,
    cap,
    capReached,
    scoreboard: conversation?.judgeId ? parseScores(conversation) : null,
    auto,
    setAuto,
    delay,
    setDelay,
    takeTurn,
    pause,
    say,
    finalVerdict: () => runJudge(true),
    whisper,
    setWhisper,
    spend: spendOf(messages),
    setBudget,
    voiceOn,
    toggleVoice,
  }
}

export type Arena = ReturnType<typeof useArena>
