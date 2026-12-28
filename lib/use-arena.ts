'use client'

import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useToast } from '@/hooks/use-toast'
import type { ConductorSettings } from '@/lib/conductor'
import type { LiveTurn, RunCommand, RunEvent, RunState } from '@/lib/run-state'
import { HUMAN_ID, isOutsider } from '@/lib/outsiders'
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
  systemPrompt: string
  position: string | null
  temperature: number
  maxTokens: number
  folder: string | null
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
  direction: string | null
  messages: ArenaMessage[]
}

// Fired whenever a conversation changes, so the sidebar can catch up
export const CHANGED_EVENT = 'arena:changed'

const readStored = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback
  } catch {
    return fallback
  }
}

// Keys and Prompt Lab settings live in this browser. The server gets them with
// each command that makes somebody talk, and keeps the keys in memory only.
const requestSettings = () => ({
  apiKeys: readStored<Record<string, string>>('agent-arena-keys', {}),
  apiUrls: readStored<Record<string, string>>('agent-arena-urls', {}),
  conductor: readStored<Partial<ConductorSettings>>('agent-arena-conductor', {}),
})

const spokenTurns = (messages: ArenaMessage[]) =>
  messages.filter((m) => !m.isJudge && !isOutsider(m.personaId)).length

// Turns on models we have no price for are counted, not guessed at
export const spendOf = (messages: ArenaMessage[]) => ({
  total: messages.reduce((n, m) => n + (m.costUsd ?? 0), 0),
  unpriced: messages.filter((m) => m.outputTokens && m.costUsd === null).length,
})

const parseScores = (c: Conversation): ScoreboardData =>
  c.scores ? JSON.parse(c.scores) : { rounds: 0, lastJudgedCount: 0, totals: {} }

const postJson = async (url: string, body: unknown, method = 'POST') => {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'The server did not accept that.')
  return res.json()
}

// Everything a conversation screen can do, with no opinion on how it looks.
// The server drives the chat; this watches, and passes on what the user wants.
export function useArena(id: string) {
  const { toast } = useToast()
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [people, setPeople] = useState<CastMember[]>([])
  const [run, setRun] = useState<RunState | null>(null)
  const [live, setLive] = useState<LiveTurn | null>(null)
  const [connected, setConnected] = useState(true)
  const [voiceOn, setVoiceOn] = useState(false)

  const fail = useCallback(
    (title: string, error: unknown) =>
      toast({ title, description: (error as Error).message || String(error), variant: 'destructive' }),
    [toast]
  )

  const load = useCallback(async () => {
    const [chat, personas] = await Promise.all([fetch(`/api/conversations/${id}`), fetch('/api/personas')])
    if (!chat.ok) throw new Error('This conversation could not be loaded.')
    setConversation(await chat.json())
    setPeople(await personas.json())
    window.dispatchEvent(new Event(CHANGED_EVENT))
  }, [id])

  const onEvent = useEffectEvent((event: RunEvent) => {
    switch (event.type) {
      case 'state':
        setRun(event.data)
        setLive(event.data.live)
        break
      case 'thinking':
      case 'content':
        setLive((prev) => prev && { ...prev, [event.type]: prev[event.type] + event.data })
        break
      case 'changed':
        load().catch((error) => fail('Could not refresh the conversation', error))
        break
      case 'spoke':
        if (voiceOn) speak(event.data.personaId, event.data.content)
        break
      case 'error':
        fail('Something went wrong', new Error(event.data))
    }
  })

  const onOpen = useEffectEvent(() => {
    // Also after a lost connection, when anything may have happened meanwhile
    setConnected(true)
    load().catch((error) => fail('Could not open the conversation', error))
  })

  useEffect(() => {
    const source = new EventSource(`/api/conversations/${id}/live`)
    source.onopen = () => onOpen()
    source.onmessage = (message) => onEvent(JSON.parse(message.data))
    source.onerror = () => setConnected(false) // the browser keeps retrying
    return () => source.close()
  }, [id])

  const onMount = useEffectEvent(() => {
    initVoices()
    setVoiceOn(localStorage.getItem('agent-arena-voice') === 'on')
  })
  useEffect(() => {
    onMount()
    return () => stopSpeaking()
  }, [])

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

  const send = async (command: RunCommand) => {
    const talks = command.action === 'start' || command.action === 'turn' || command.action === 'verdict' || command.action === 'redo'
    if (command.action === 'pause' || command.action === 'stop') stopSpeaking()
    try {
      setRun(await postJson(`/api/conversations/${id}/run`, { ...command, ...(talks && requestSettings()) }))
    } catch (error) {
      fail('That did not work', error)
    }
  }

  // Says whether it worked, so forms know when to let go of what was typed
  const attempt = async (what: string, request: () => Promise<unknown>) => {
    try {
      await request()
      return true
    } catch (error) {
      fail(what, error)
      return false
    }
  }

  // As the user, the narrator, or any member
  const say = async (text: string, as = HUMAN_ID) =>
    text.trim() !== '' &&
    attempt('Your message was not sent', () => postJson(`/api/conversations/${id}/messages`, { content: text.trim(), personaId: as }))

  const editMessage = (messageId: string, content: string) =>
    attempt('The message was not changed', () => postJson(`/api/conversations/${id}/messages/${messageId}`, { content }, 'PATCH'))

  const removeMessage = (messageId: string) =>
    attempt('The message was not removed', () => postJson(`/api/conversations/${id}/messages/${messageId}`, {}, 'DELETE'))

  const change = (
    what: Partial<Pick<Conversation, 'title' | 'topic' | 'mode' | 'budgetUsd' | 'direction' | 'judgeId'>> & { personas?: string[] }
  ) => attempt('That was not changed', () => postJson(`/api/conversations/${id}`, what, 'PATCH'))

  // Changes the persona itself, so it shows in every chat they're in
  const changePersona = (persona: CastMember, what: Partial<CastMember>) =>
    attempt(`${persona.name} was not changed`, () => postJson(`/api/personas/${persona.id}`, { ...persona, ...what }, 'PUT'))

  const toggleVoice = () => {
    const next = !voiceOn
    setVoiceOn(next)
    localStorage.setItem('agent-arena-voice', next ? 'on' : 'off')
    if (!next) stopSpeaking()
  }

  const status = run?.status ?? 'idle'
  return {
    conversation,
    messages,
    cast,
    judge,
    live,
    run,
    status,
    connected,
    judging: run?.judging ?? false,
    talking: Boolean(live || run?.judging), // somebody has the floor right now
    going: status === 'running' || status === 'pausing',
    turns: spokenTurns(messages),
    scoreboard: conversation?.judgeId ? parseScores(conversation) : null,
    send,
    people,
    say,
    editMessage,
    removeMessage,
    change,
    changePersona,
    whispers: run?.whispers ?? {},
    whisper: (personaId: string, note: string | null) => {
      const { [personaId]: _, ...rest } = run?.whispers ?? {}
      return send({ action: 'set', whispers: note ? { ...rest, [personaId]: note } : rest })
    },
    spend: spendOf(messages),
    voiceOn,
    toggleVoice,
  }
}

export type Arena = ReturnType<typeof useArena>
